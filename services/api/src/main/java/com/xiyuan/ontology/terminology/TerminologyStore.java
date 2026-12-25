package com.xiyuan.ontology.terminology;

import static com.xiyuan.ontology.terminology.TerminologyRules.*;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.channels.*;
import java.nio.file.*;
import java.util.*;
import jakarta.annotation.PreDestroy;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.ObjectProvider;
import java.util.function.Function;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ArrayNode;
import tools.jackson.databind.node.ObjectNode;

/** One atomic snapshot contains all three directories and their relationships. */
@Component
public class TerminologyStore implements AutoCloseable {
	private final Path directory;
	private ObjectNode current;
	private FileChannel lockChannel;
	private FileLock lease;
	private String problem;
	@Autowired private ObjectProvider<DomainReferenceGuard> domainGuards;
	public TerminologyStore(@Value("${xiyuan.workspace.dir}") String workspace) {
		directory = Path.of(workspace).toAbsolutePath().normalize().resolve("terminology");
		try {
			Files.createDirectories(directory);
			if (Files.isSymbolicLink(directory)) throw new IOException("Symbolic directory");
			lockChannel = FileChannel.open(directory.resolve("store.lock"), StandardOpenOption.CREATE, StandardOpenOption.WRITE);
			lease = lockChannel.tryLock(); if (lease == null) throw new IOException("Store already open");
			Path file = directory.resolve("current.json");
			if (Files.exists(file)) {
				if (Files.isSymbolicLink(file)) throw new IOException("Symbolic file");
				JsonNode data = JSON.readTree(Files.readAllBytes(file));
				if (!(data instanceof ObjectNode node)) throw new IOException("Invalid catalog");
				validateStored(node); current = node;
			} else {
				current = object().put("schemaVersion", 1).put("revision", 0);
				for (String kind : List.of("terms", "vocabularies", "domains")) current.putArray(kind);
			}
		} catch (Exception e) { problem = "术语存储不可用，请检查文件完整性、目录权限及独占锁；原文件已保留"; close(); }
	}
	public synchronized String problem() { return problem; }
	private void ready() { if (problem != null) throw new TerminologyFailure(503, "TM_STORAGE_UNAVAILABLE", problem); }
	public synchronized ObjectNode read() { ready(); return response(current); }
	/** Lock order is directory then consumer storage, including deletion and model writes. */
	public synchronized <T> T withCatalog(Function<ObjectNode, T> action) { ready(); return action.apply(response(current)); }
	private ObjectNode response(ObjectNode state) {
		ObjectNode result = state.deepCopy();
		for (String kind : List.of("vocabularies", "domains")) for (JsonNode n : result.path(kind)) ((ObjectNode)n).put("termCount", count(state, kind, n.path("id").asText()));
		return result;
	}
	public synchronized ObjectNode write(String kind, String id, String expected, JsonNode body, boolean delete) {
		ready();
		if (!List.of("terms", "vocabularies", "domains").contains(kind)) throw new TerminologyFailure(404, "TM_NOT_FOUND", "资源不存在");
		if (expected == null) throw new TerminologyFailure(428, "TM_IF_MATCH_REQUIRED", "保存需要目录版本，请刷新后重试");
		if (!expected.matches("(?:[0-9]+|\"[0-9]+\")")) throw new TerminologyFailure(400, "TM_IF_MATCH_INVALID", "目录版本格式错误");
		if (!expected.replace("\"", "").equals(current.path("revision").asText())) throw new TerminologyFailure(409, "TM_REVISION_CONFLICT", "目录已在其他页面更新，本次输入已保留。请刷新目录后重试");
		ObjectNode next = current.deepCopy();
		if (id != null && find(next, kind, id) == null) throw new TerminologyFailure(404, "TM_NOT_FOUND", "条目已不存在，请刷新目录");
		if (delete && kind.equals("domains")) {
			long usage = count(next, kind, id);
			if (usage > 0) throw new TerminologyFailure(409, "TM_DOMAIN_IN_USE", "该领域被" + usage + "个术语使用，请先调整术语所属领域");
			if (domainGuards != null && domainGuards.orderedStream().anyMatch(guard -> guard.usesDomain(id)))
				throw new TerminologyFailure(409, "TM_DOMAIN_IN_USE", "该领域仍被对象或模型包引用，请先处理领域引用");
		}
		ArrayNode entries = (ArrayNode)next.path(kind);
		ObjectNode value = delete ? null : entry(kind, body, next, id == null ? "TM-" + UUID.randomUUID() : id);
		for (int i = 0; i < entries.size(); i++) if (entries.get(i).path("id").asText().equals(id)) { entries.remove(i); break; }
		if (value != null) entries.add(value);
		if (delete && kind.equals("vocabularies")) for (JsonNode term : next.path("terms")) {
			ArrayNode memberships = (ArrayNode)term.path("vocabularyIds");
			for (int i = memberships.size() - 1; i >= 0; i--) if (memberships.get(i).asText().equals(id)) memberships.remove(i);
		}
		next.put("revision", current.path("revision").asLong() + 1);
		persist(next);
		return response(current);
	}

	/** Resolve all domain declarations under the directory lock. Preview never persists the candidate. */
	public synchronized <T> T withModelDomains(String modelId, JsonNode declarations, boolean publish,
			java.util.function.BiFunction<ArrayNode, ArrayNode, T> action) {
		ready();
		ObjectNode previous = current, next = current.deepCopy();
		ArrayNode domains = (ArrayNode)next.path("domains"), bindings = JSON.createArrayNode();
		Set<String> selected = new HashSet<>();
		for (JsonNode declaration : declarations) {
			String key = declaration.path("id").asString(), name = declaration.path("name").asString();
			String code = declaration.path("code").asString("");
			String uid = UUID.nameUUIDFromBytes((modelId + "/" + key).getBytes(java.nio.charset.StandardCharsets.UTF_8)).toString();
			JsonNode bound = null;
			for (JsonNode domain : domains) {
				String id = domain.path("id").asString();
				if (id.equals(key) || id.equals("TM-" + uid) || domain.path("code").asString().equals(code)
						|| normalize(domain.path("name").asString()).equals(normalize(name))) {
					if (bound != null) throw new TerminologyFailure(400, "TM_DOMAIN_CONFLICT", "领域名称和标识匹配到不同条目：" + name);
					bound = domain;
				}
			}
			boolean create = bound == null;
			if (create) {
				if (code.isBlank()) code = "D_" + uid.substring(0, 12).replace("-", "").toUpperCase(Locale.ROOT);
				ObjectNode body = object().put("name", name).put("code", code).put("description", declaration.path("description").asString(""));
				bound = entry("domains", body, next, "TM-" + uid);
				domains.add(bound);
			}
			String target = bound.path("id").asString();
			if (!selected.add(target)) throw new TerminologyFailure(400, "TM_DOMAIN_CONFLICT", "多个领域重复绑定：" + name);
			bindings.addObject().put("id", key).put("domainId", target).put("name", bound.path("name").asString())
				.put("code", bound.path("code").asString()).put("create", create);
		}
		if (!publish || domains.size() == previous.path("domains").size()) return action.apply(domains.deepCopy(), bindings);
		next.put("revision", previous.path("revision").asLong() + 1);
		persist(next);
		try {
			return action.apply(domains.deepCopy(), bindings);
		} catch (RuntimeException failure) {
			persist(previous);
			throw failure;
		}
	}

	private void persist(ObjectNode next) {
		Path temp = directory.resolve("pending-" + UUID.randomUUID() + ".json");
		try {
			byte[] bytes = JSON.writerWithDefaultPrettyPrinter().writeValueAsBytes(next);
			try (FileChannel file = FileChannel.open(temp, StandardOpenOption.CREATE_NEW, StandardOpenOption.WRITE)) {
				ByteBuffer buffer = ByteBuffer.wrap(bytes); while (buffer.hasRemaining()) file.write(buffer); file.force(true);
			}
			Files.move(temp, directory.resolve("current.json"), StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
		} catch (Exception e) {
			try { Files.deleteIfExists(temp); } catch (IOException ignored) { }
			throw new TerminologyFailure(503, "TM_STORAGE_WRITE_FAILED", "保存失败，原数据与输入已保留，请检查存储空间和写入权限后重试");
		}
		current = next;
	}
	@PreDestroy public synchronized void close() {
		try { if (lease != null && lease.isValid()) lease.release(); } catch (IOException ignored) { }
		try { if (lockChannel != null) lockChannel.close(); } catch (IOException ignored) { }
	}
}
