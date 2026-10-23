package com.xiyuan.ontology.terminology;

import java.text.Normalizer;
import java.util.*;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ObjectNode;
import tools.jackson.databind.node.ArrayNode;

/** SRS-TM-001 v0.3.0: identities and memberships have one source of truth. */
public final class TerminologyRules {
	private TerminologyRules() { }
	public static final JsonMapper JSON = JsonMapper.builder().build();
	public static ObjectNode object() { return JSON.createObjectNode(); }
	public static String trim(String value) { return value.replaceAll("^[\\s\\p{Z}\\uFEFF]+|[\\s\\p{Z}\\uFEFF]+$", ""); }
	public static String normalize(String value) { return trim(Normalizer.normalize(value, Normalizer.Form.NFKC)).toLowerCase(Locale.ROOT); }
	private static TerminologyFailure invalid(String field, String message) { return new TerminologyFailure(422, "TM_VALIDATION", message, field); }
	private static String text(JsonNode body, String field, int max, boolean required) {
		JsonNode value = body.path(field);
		if (!value.isString() && !(value.isMissingNode() && !required)) throw invalid(field, "请输入文本");
		String result = trim(value.asText(""));
		if (required && result.isEmpty()) throw invalid(field, "此项不能为空");
		if (result.codePointCount(0, result.length()) > max) throw invalid(field, "最多允许" + max + "个字符");
		return result;
	}
	private static ArrayNode strings(JsonNode body, String field) {
		JsonNode values = body.path(field);
		if (!values.isArray()) throw invalid(field, "请选择有效的选项");
		ArrayNode result = JSON.createArrayNode(); Set<String> seen = new HashSet<>();
		for (JsonNode n : values) {
			if (!n.isString() || n.asText().isEmpty()) throw invalid(field, "选项必须是非空文本");
			if (seen.add(n.asText())) result.add(n.asText());
		}
		return result;
	}
	public static ObjectNode entry(String kind, JsonNode body, ObjectNode catalog, String id) {
		if (!body.isObject()) throw new TerminologyFailure(400, "TM_BODY_INVALID", "请求必须为JSON对象");
		Set<String> fields = switch (kind) {
			case "terms" -> Set.of("name", "definition", "aliases", "domainIds", "vocabularyIds");
			case "vocabularies" -> Set.of("name", "description");
			case "domains" -> Set.of("name", "code", "description");
			default -> throw new TerminologyFailure(404, "TM_NOT_FOUND", "资源不存在");
		};
		for (String field : body.propertyNames()) if (!fields.contains(field)) throw invalid(field, "不支持此字段");
		String name = text(body, "name", 200, true);
		ObjectNode result = object().put("id", id).put("name", name);
		if (kind.equals("terms")) {
			result.put("definition", text(body, "definition", 10000, true));
			JsonNode aliases = body.path("aliases");
			if (!aliases.isArray()) throw invalid("aliases", "别名必须为文本列表");
			ArrayNode values = result.putArray("aliases"); Set<String> seen = new HashSet<>(); seen.add(normalize(name));
			for (JsonNode alias : aliases) {
				if (!alias.isString()) throw invalid("aliases", "别名必须为文本");
				String value = trim(alias.asText());
				if (value.isEmpty() || value.codePointCount(0, value.length()) > 200) throw invalid("aliases", "每个别名需为1–200个字符");
				if (seen.add(normalize(value))) values.add(value);
			}
			if (values.size() > 50) throw invalid("aliases", "最多允许50个别名");
			for (String field : List.of("domainIds", "vocabularyIds")) {
				ArrayNode ids = strings(body, field);
				if (field.equals("domainIds") && ids.isEmpty()) throw invalid(field, "请至少选择一个领域");
				String target = field.equals("domainIds") ? "domains" : "vocabularies";
				for (JsonNode key : ids) if (find(catalog, target, key.asText()) == null) throw invalid(field, "所选" + (target.equals("domains") ? "领域" : "词表") + "已不存在，请刷新目录");
				result.set(field, ids);
			}
		} else {
			result.put("description", text(body, "description", 2000, false));
			unique(catalog, kind, "name", name, id);
			if (kind.equals("domains")) {
				String code = text(body, "code", 32, true);
				if (!code.matches("^[A-Z][A-Z0-9_-]{1,31}$")) throw invalid("code", "编码须为2–32位大写字母、数字、下划线或短横线，并以字母开头");
				unique(catalog, kind, "code", code, id); result.put("code", code);
			}
		}
		return result;
	}
	private static void unique(ObjectNode catalog, String kind, String field, String value, String id) {
		for (JsonNode entry : catalog.path(kind)) if (!entry.path("id").asText().equals(id) && normalize(entry.path(field).asText()).equals(normalize(value))) throw invalid(field, (field.equals("code") ? "编码" : "名称") + "已存在");
	}
	public static ObjectNode find(ObjectNode catalog, String kind, String id) {
		for (JsonNode n : catalog.path(kind)) if (n.path("id").asText().equals(id)) return (ObjectNode)n;
		return null;
	}
	public static long count(ObjectNode catalog, String kind, String id) {
		String field = kind.equals("domains") ? "domainIds" : "vocabularyIds";
		return catalog.path("terms").valueStream().filter(t -> t.path(field).valueStream().anyMatch(v -> v.asText().equals(id))).count();
	}
	/** Fail closed on an invalid saved catalog; never silently repair or replace user data. */
	public static void validateStored(ObjectNode catalog) {
		if (catalog.path("schemaVersion").asInt() != 1 || !catalog.path("revision").isIntegralNumber() || catalog.path("revision").asLong(-1) < 0) throw new IllegalArgumentException("Invalid catalog header");
		Set<String> ids = new HashSet<>();
		for (String kind : List.of("domains", "vocabularies", "terms")) {
			if (!catalog.path(kind).isArray()) throw new IllegalArgumentException("Invalid collection");
			for (JsonNode n : catalog.path(kind)) {
				if (!n.isObject() || !n.path("id").isString() || n.path("id").asText().isBlank() || !ids.add(n.path("id").asText())) throw new IllegalArgumentException("Invalid identity");
				ObjectNode payload = ((ObjectNode)n).deepCopy(); payload.remove("id");
				if (!entry(kind, payload, catalog, n.path("id").asText()).equals(n)) throw new IllegalArgumentException("Invalid entry");
			}
		}
	}
}
