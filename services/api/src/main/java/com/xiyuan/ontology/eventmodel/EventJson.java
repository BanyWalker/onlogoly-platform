package com.xiyuan.ontology.eventmodel;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.HexFormat;
import java.util.TreeSet;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ArrayNode;
import tools.jackson.databind.node.ObjectNode;

public final class EventJson {
	private EventJson() { }
	public static final JsonMapper JSON = JsonMapper.builder().findAndAddModules().build();
	public static ObjectNode object() { return JSON.createObjectNode(); }
	public static ArrayNode array() { return JSON.createArrayNode(); }
	public static String hash(JsonNode node) {
		try { return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(canonical(node).toString().getBytes(StandardCharsets.UTF_8))); }
		catch (java.security.NoSuchAlgorithmException e) { throw new IllegalStateException(e); }
	}
	private static JsonNode canonical(JsonNode node) {
		if (node.isObject()) { var result = object(); for (String key : new TreeSet<>(node.propertyNames())) result.set(key, canonical(node.path(key))); return result; }
		if (node.isArray()) { var result = array(); node.forEach(value -> result.add(canonical(value))); return result; }
		return node.deepCopy();
	}
	public static void expect(boolean valid, int status, String code, String message) { if (!valid) throw new EventFailure(status, code, message); }
	public static void revision(String etag, long current) {
		expect(etag != null, 428, "EVT_REVISION_REQUIRED", "请携带当前修订号 If-Match");
		expect(etag.matches("\"?\\d+\"?"), 400, "EVT_REVISION_INVALID", "修订号格式错误");
		expect(etag.replace("\"", "").equals(Long.toString(current)), 412, "EVT_REVISION_CONFLICT", "内容已被更新，请保留草稿并重新加载");
	}
}
