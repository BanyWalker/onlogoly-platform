package com.xiyuan.ontology.functionservice;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.HexFormat;
import java.util.TreeSet;
import tools.jackson.core.StreamReadFeature;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ArrayNode;
import tools.jackson.databind.node.ObjectNode;

public final class FunctionJson {
	private FunctionJson() { }
	public static final JsonMapper JSON = JsonMapper.builder().enable(StreamReadFeature.STRICT_DUPLICATE_DETECTION).build();
	public static ObjectNode object() { return JSON.createObjectNode(); }
	public static ArrayNode array() { return JSON.createArrayNode(); }
	public static JsonNode parse(String text) { try { return JSON.readTree(text); } catch (Exception e) { throw new FunctionFailure(422, "FS_JSON_INVALID", "JSON格式错误或存在重复键"); } }
	public static String hash(JsonNode node) { return hash(canonical(node).toString().getBytes(StandardCharsets.UTF_8)); }
	public static String hash(byte[] bytes) { try { return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes)); } catch (Exception e) { throw new IllegalStateException(e); } }
	private static JsonNode canonical(JsonNode n) {
		if (n.isObject()) { ObjectNode r = object(); for (String key : new TreeSet<>(n.propertyNames())) r.set(key, canonical(n.path(key))); return r; }
		if (n.isArray()) { ArrayNode r = array(); n.forEach(x -> r.add(canonical(x))); return r; }
		return n.deepCopy();
	}
	public static String id(String prefix) { return prefix + java.util.UUID.randomUUID().toString().replace("-", ""); }
	public static String now() { return java.time.Instant.now().toString(); }
	public static JsonNode redact(JsonNode n) {
		if (n.isObject()) { ObjectNode r = object(); n.properties().forEach(e -> r.set(e.getKey(), e.getKey().matches("(?i).*(password|secret|token|credential|authorization|cookie|api.?key).* ".trim()) ? JSON.getNodeFactory().textNode("***") : redact(e.getValue()))); return r; }
		if (n.isArray()) { ArrayNode r = array(); n.forEach(x -> r.add(redact(x))); return r; }
		return n.deepCopy();
	}
}
