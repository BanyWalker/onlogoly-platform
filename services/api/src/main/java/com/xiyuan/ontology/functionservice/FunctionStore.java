package com.xiyuan.ontology.functionservice;

import static com.xiyuan.ontology.functionservice.FunctionJson.*;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.channels.FileChannel;
import java.nio.channels.FileLock;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.util.*;
import java.util.function.Function;
import jakarta.annotation.PreDestroy;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ObjectNode;

/** Single writer, checksummed transaction journal. Only touched records are copied per command. */
@Component
public class FunctionStore implements AutoCloseable {
	private final Map<String, Map<String, ObjectNode>> data = new HashMap<>();
	private FileChannel lockChannel, journal;
	private FileLock lease;
	private long sequence;
	private String previous = "ROOT", problem;
	private final Path directory;
	public FunctionStore(@Value("${xiyuan.workspace.dir}") String workspace) {
		directory = Path.of(workspace).toAbsolutePath().normalize().resolve("function-service");
		try {
			Files.createDirectories(directory);
			if (Files.isSymbolicLink(directory)) throw new IOException("Symbolic store directory");
			lockChannel = FileChannel.open(directory.resolve("store.lock"), StandardOpenOption.CREATE, StandardOpenOption.WRITE);
			lease = lockChannel.tryLock(); if (lease == null) throw new IOException("Store locked");
			journal = FileChannel.open(directory.resolve("journal.jsonl"), StandardOpenOption.CREATE, StandardOpenOption.READ, StandardOpenOption.WRITE);
			recover();
		} catch (Exception e) { problem = "函数存储不可用，请检查独占锁及日志完整性"; close(); }
	}
	public synchronized String problem() { return problem; }
	private void ready() { if (problem != null) throw new FunctionFailure(503, "FS_STORAGE_UNAVAILABLE", problem); }
	public synchronized ObjectNode get(String bucket, String key) { ready(); ObjectNode value = data.getOrDefault(bucket, Map.of()).get(key); return value == null ? null : value.deepCopy(); }
	public synchronized List<ObjectNode> list(String bucket) { ready(); return data.getOrDefault(bucket, Map.of()).values().stream().map(ObjectNode::deepCopy).toList(); }
	public final class Transaction {
		private final ObjectNode changes = object();
		public ObjectNode get(String bucket, String key) {
			if (changes.path(bucket).has(key)) { JsonNode n = changes.path(bucket).path(key); return n.isNull() ? null : (ObjectNode)n.deepCopy(); }
			return FunctionStore.this.get(bucket, key);
		}
		public void put(String bucket, String key, ObjectNode value) { changes.withObject("/" + bucket).set(key, value == null ? JSON.nullNode() : value.deepCopy()); }
		public List<ObjectNode> list(String bucket) { Map<String,ObjectNode> values = new LinkedHashMap<>(); FunctionStore.this.list(bucket).forEach(v -> values.put(v.path("id").asText(), v)); changes.path(bucket).properties().forEach(e -> { if(e.getValue().isNull()) values.remove(e.getKey()); else values.put(e.getKey(), (ObjectNode)e.getValue().deepCopy()); }); return new ArrayList<>(values.values()); }
	}
	public synchronized <T> T transact(String actor, String action, Function<Transaction, T> command) {
		ready(); Transaction tx = new Transaction(); T result = command.apply(tx);
		if (tx.changes.isEmpty()) return result;
		ObjectNode payload = object().put("actor", actor).put("action", action).put("time", now()); payload.set("changes", tx.changes);
		ObjectNode frame = object().put("schemaVersion", 1).put("sequence", sequence + 1).put("previous", previous); frame.set("payload", payload);
		String digest = hash(frame); frame.put("hash", digest); byte[] bytes = (frame + "\n").getBytes(StandardCharsets.UTF_8);
		if (bytes.length > 16 * 1024 * 1024) throw new FunctionFailure(413, "FS_COMMAND_TOO_LARGE", "单次存储事务过大");
		try { journal.position(journal.size()); ByteBuffer b = ByteBuffer.wrap(bytes); while(b.hasRemaining()) journal.write(b); journal.force(true); }
		catch (IOException e) { problem = "函数日志提交失败，执行已关闭"; throw new FunctionFailure(503, "FS_AUDIT_UNAVAILABLE", problem); }
		apply(tx.changes); sequence++; previous = digest; return result;
	}
	private void apply(JsonNode changes) { changes.properties().forEach(bucket -> bucket.getValue().properties().forEach(e -> { var entries = data.computeIfAbsent(bucket.getKey(), k -> new LinkedHashMap<>()); if(e.getValue().isNull()) entries.remove(e.getKey()); else entries.put(e.getKey(), (ObjectNode)e.getValue().deepCopy()); })); }
	private void recover() throws IOException {
		// Stream bounded lines; a partial final frame is preserved before truncation. Interior corruption fails closed.
		journal.position(0); long committed = 0; java.io.ByteArrayOutputStream line = new java.io.ByteArrayOutputStream(); ByteBuffer buffer = ByteBuffer.allocate(8192);
		while(journal.read(buffer) > 0) { buffer.flip(); while(buffer.hasRemaining()) {
			byte b = buffer.get(); if(b != '\n') { line.write(b); if(line.size() > 16*1024*1024) throw new IOException("Oversize frame"); continue; }
			byte[] bytes = line.toByteArray(); line.reset();
			ObjectNode frame = (ObjectNode)JSON.readTree(bytes); String digest = frame.path("hash").asText(); frame.remove("hash");
			if(frame.path("schemaVersion").asInt() != 1 || frame.path("sequence").asLong() != sequence+1 || !frame.path("previous").asText().equals(previous) || !hash(frame).equals(digest)) throw new IOException("Corrupt journal");
			apply(frame.path("payload").path("changes")); sequence++; previous = digest; committed += bytes.length+1;
		} buffer.clear(); }
		if(line.size() > 0) { Files.write(directory.resolve("incomplete-" + System.currentTimeMillis() + ".bin"), line.toByteArray(), StandardOpenOption.CREATE_NEW); journal.truncate(committed); journal.force(true); }
		// Never dispatch an unfinished run again after restart.
		for(ObjectNode run : list("runs")) if(Set.of("PENDING","RUNNING").contains(run.path("status").asText())) {
			run.put("status", "FAILED").put("effectStatus", run.path("effect").asText().equals("WRITE") ? "UNKNOWN" : "NONE").put("needsReview", run.path("effect").asText().equals("WRITE"));
			run.set("error", object().put("type", "RECOVERY_UNCERTAIN").put("message", "运行中断，未重新派发").put("retryable", false));
			transact("system", "RECOVERY", tx -> { tx.put("runs", run.path("id").asText(), run); return null; });
		}
	}
	@PreDestroy public synchronized void close() { try { if(journal != null) journal.close(); if(lease != null && lease.isValid()) lease.release(); if(lockChannel != null) lockChannel.close(); } catch(IOException ignored) { } }
}
