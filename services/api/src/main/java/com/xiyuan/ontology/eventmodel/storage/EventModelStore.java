package com.xiyuan.ontology.eventmodel.storage;

import static com.xiyuan.ontology.eventmodel.EventJson.*;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.channels.FileChannel;
import java.nio.channels.FileLock;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.util.UUID;
import java.util.function.Function;
import jakarta.annotation.PreDestroy;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import com.xiyuan.ontology.eventmodel.EventFailure;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ObjectNode;

/** Detached candidate + immutable commit + atomic pointer; failed callbacks never mutate authority. */
@Component
public class EventModelStore {
	private final Path directory;
	private ObjectNode state;
	private FileChannel channel;
	private FileLock lock;
	private String problem;
	public EventModelStore(@Value("${xiyuan.workspace.dir}") String workspace) {
		directory = Path.of(workspace).resolve(".event-model-store");
		try {
			Files.createDirectories(directory.resolve("commits"));
			channel = FileChannel.open(directory.resolve("writer.lock"), StandardOpenOption.CREATE, StandardOpenOption.WRITE);
			lock = channel.tryLock();
			if (lock == null) throw new IOException("另一个进程正在使用事件定义目录");
			if (Files.exists(directory.resolve("current.json"))) {
				var pointer = JSON.readTree(Files.readString(directory.resolve("current.json")));
				String digest = pointer.path("hash").asText("");
				if (!digest.matches("[a-f0-9]{64}")) throw new IOException("提交指针无效");
				state = (ObjectNode) JSON.readTree(Files.readString(directory.resolve("commits").resolve(digest + ".json")));
				if (!hash(state).equals(digest) || state.path("schemaVersion").asInt() != 1 || !state.path("resources").isArray()) throw new IOException("事件定义校验失败");
			} else {
				state = object().put("schemaVersion", 1).put("commitVersion", 0);
				for (String key : new String[] { "resources", "operations", "audit" }) state.putArray(key);
				persist(state);
			}
		} catch (Exception e) { problem = "事件存储不可用：" + e.getMessage(); close(); }
	}
	public String problem() { return problem; }
	public synchronized <T> T read(Function<ObjectNode, T> action) { ready(); return action.apply(state.deepCopy()); }
	@SuppressWarnings("unchecked")
	public synchronized <T> T write(Function<ObjectNode, T> action) {
		ready(); ObjectNode next = state.deepCopy(); T result = action.apply(next);
		// Idempotent retries return their original receipt without advancing the commit pointer.
		if (next.equals(state)) return result;
		next.put("commitVersion", state.path("commitVersion").asLong() + 1);
		try { persist(next); }
		catch (IOException error) {
			try { if (!JSON.readTree(Files.readString(directory.resolve("current.json"))).path("hash").asText().equals(hash(next))) throw error; }
			catch (Exception unresolved) { problem = "提交状态待核实，请重启后按原请求键查询"; throw new EventFailure(503, "EVT_STORAGE_UNAVAILABLE", problem); }
		}
		state = next;
		return result instanceof JsonNode node ? (T) node.deepCopy() : result;
	}
	private void ready() { expect(problem == null, 503, "EVT_STORAGE_UNAVAILABLE", problem == null ? "" : problem); }
	private void persist(ObjectNode value) throws IOException {
		String digest = hash(value); Path commit = directory.resolve("commits").resolve(digest + ".json");
		String serialized = value.toString();
		expect(hash(JSON.readTree(serialized)).equals(digest), 422, "EVT_ENCODING", "数据序列化后无法稳定回读，未提交");
		if (!Files.exists(commit)) atomic(commit, serialized);
		atomic(directory.resolve("current.json"), object().put("hash", digest).put("schemaVersion", 1).toString());
	}
	private void atomic(Path target, String value) throws IOException {
		Path temp = target.resolveSibling(target.getFileName() + "." + UUID.randomUUID() + ".tmp");
		try {
			try (var file = FileChannel.open(temp, StandardOpenOption.CREATE_NEW, StandardOpenOption.WRITE)) {
				ByteBuffer bytes = StandardCharsets.UTF_8.encode(value); while (bytes.hasRemaining()) file.write(bytes); file.force(true);
			}
			Files.move(temp, target, StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
		} finally { Files.deleteIfExists(temp); }
	}
	@PreDestroy public synchronized void close() {
		try { if (lock != null && lock.isValid()) lock.release(); if (channel != null) channel.close(); } catch (IOException ignored) { }
	}
}
