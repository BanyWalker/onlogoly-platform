package com.xiyuan.ontology.rulemodel.storage;

import static com.xiyuan.ontology.rulemodel.RuleJson.*;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.channels.FileChannel;
import java.nio.channels.FileLock;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.nio.file.StandardOpenOption;
import java.util.UUID;
import java.util.function.Function;
import jakarta.annotation.PreDestroy;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import com.xiyuan.ontology.rulemodel.RuleFailure;
import tools.jackson.databind.node.ObjectNode;

/** A single atomic pointer commits definitions, evidence, reports and receipts together. */
@Component
public final class JsonRuleStorage implements RuleStorage {
	private final Path directory;
	private ObjectNode state;
	private FileChannel lockChannel;
	private FileLock writerLock;
	private String unavailable;

	public JsonRuleStorage(@Value("${xiyuan.workspace.dir}") String workspace) {
		directory = Path.of(workspace).resolve(".rules-store");
		try {
			Files.createDirectories(directory.resolve("commits"));
			lockChannel = FileChannel.open(directory.resolve("writer.lock"), StandardOpenOption.CREATE, StandardOpenOption.WRITE);
			writerLock = lockChannel.tryLock();
			if (writerLock == null) throw new IOException("规则目录已由另一个进程占用");
			if (Files.exists(directory.resolve("current.json"))) {
				ObjectNode pointer = (ObjectNode) MAPPER.readTree(Files.readString(directory.resolve("current.json")));
				String digest = pointer.path("hash").asText("");
				if (!digest.matches("[a-f0-9]{64}")) throw new IOException("规则提交指针格式错误");
				state = (ObjectNode) MAPPER.readTree(Files.readString(directory.resolve("commits").resolve(digest + ".json")));
				if (!hash(state).equals(digest) || state.path("storageSchemaVersion").asInt(0) != 1) throw new IOException("规则提交校验和或版本错误");
			} else {
				state = object().put("storageSchemaVersion", 1).put("commitVersion", 0);
				for (String key : new String[] { "resources", "requests", "audit" }) state.putArray(key);
				persist(state);
			}
			// A process may have stopped after accepting an operation. Never silently publish it again.
			ObjectNode recovered = state.deepCopy(); boolean changed = false;
			for (var request : recovered.path("requests")) if ("PENDING".equals(request.path("state").asText(""))) {
				((ObjectNode) request).put("state", "INTERRUPTED").put("message", "服务重启中断了发布，请重新发起发布"); changed = true;
			}
			if (changed) { recovered.put("commitVersion", state.path("commitVersion").asLong(0) + 1); persist(recovered); state = recovered; }
			mirror();
		} catch (Exception e) { unavailable = "规则存储不可用：" + e.getMessage(); close(); }
	}

	@Override public synchronized String unavailableReason() { return unavailable; }
	@Override public synchronized <T> T read(Function<ObjectNode, T> action) { ready(); return action.apply(state.deepCopy()); }
	@SuppressWarnings("unchecked")
	@Override public synchronized <T> T write(Function<ObjectNode, T> action) {
		ready(); ObjectNode next = state.deepCopy(); T result = action.apply(next);
		next.put("commitVersion", state.path("commitVersion").asLong(0) + 1);
		try { persist(next); }
		catch (IOException e) {
			// Resolve an ambiguous rename by reading back the authoritative pointer.
			try {
				var pointer = MAPPER.readTree(Files.readString(directory.resolve("current.json")));
				if (!hash(next).equals(pointer.path("hash").asText(""))) throw e;
			} catch (Exception verification) { unavailable = "规则提交状态待核实，请重启服务"; throw new RuleFailure(503, "RULE_STORAGE_UNAVAILABLE", unavailable); }
		}
		state = next; mirror(); return result instanceof tools.jackson.databind.JsonNode node ? (T) node.deepCopy() : result;
	}
	private void ready() { if (unavailable != null) throw new RuleFailure(503, "RULE_STORAGE_UNAVAILABLE", unavailable); }
	private void persist(ObjectNode next) throws IOException {
		String digest = hash(next); Path commit = directory.resolve("commits").resolve(digest + ".json");
		if (!Files.exists(commit)) atomicFile(commit, next.toString());
		atomicFile(directory.resolve("current.json"), object().put("storageSchemaVersion", 1).put("hash", digest).put("commitVersion", next.path("commitVersion").asLong(0)).toString());
	}
	private void atomicFile(Path target, String content) throws IOException {
		Path temp = target.resolveSibling(target.getFileName() + "." + UUID.randomUUID() + ".tmp");
		try {
			try (var channel = FileChannel.open(temp, StandardOpenOption.CREATE_NEW, StandardOpenOption.WRITE)) {
				ByteBuffer bytes = StandardCharsets.UTF_8.encode(content); while (bytes.hasRemaining()) channel.write(bytes); channel.force(true);
			}
			Files.move(temp, target, StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
		} finally { Files.deleteIfExists(temp); }
	}
	private void mirror() {
		try { atomicFile(directory.getParent().resolve("rule-catalog.json"), state.path("resources").toPrettyString()); }
		catch (IOException e) { org.slf4j.LoggerFactory.getLogger(getClass()).warn("规则提交已成功，查看副本刷新失败"); }
	}
	@PreDestroy public synchronized void close() {
		try { if (writerLock != null && writerLock.isValid()) writerLock.release(); if (lockChannel != null) lockChannel.close(); }
		catch (IOException ignored) { /* process shutdown */ }
	}
}
