package com.xiyuan.ontology.rulemodel;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.HexFormat;
import java.util.TreeSet;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ArrayNode;
import tools.jackson.databind.node.ObjectNode;

public final class RuleJson {
	private RuleJson() { }
	public static final JsonMapper MAPPER = JsonMapper.builder().findAndAddModules().build();
	public static ObjectNode object() { return MAPPER.createObjectNode(); }
	public static ArrayNode array() { return MAPPER.createArrayNode(); }
	public static String hash(JsonNode value) {
		try { return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(canonical(value).toString().getBytes(StandardCharsets.UTF_8))); }
		catch (java.security.NoSuchAlgorithmException e) { throw new IllegalStateException(e); }
	}
	private static JsonNode canonical(JsonNode value) {
		if (value.isObject()) { ObjectNode result = object(); for (String key : new TreeSet<>(value.propertyNames())) result.set(key, canonical(value.path(key))); return result; }
		if (value.isArray()) { ArrayNode result = array(); value.forEach(item -> result.add(canonical(item))); return result; }
		return value.deepCopy();
	}
	public static JsonNode semantic(JsonNode payload) {
		JsonNode result = payload.deepCopy();
		if (result instanceof ObjectNode root) {
			root.remove(java.util.List.of("changeReason", "editorNotes", "conversionStash"));
			if (root.path("meta") instanceof ObjectNode meta) meta.remove(java.util.List.of("name", "description"));
		}
		return result;
	}
}
