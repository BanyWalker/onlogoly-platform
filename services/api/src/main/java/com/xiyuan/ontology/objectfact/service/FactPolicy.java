package com.xiyuan.ontology.objectfact.service;

import java.util.HashSet;
import java.util.List;
import java.util.Set;

import com.xiyuan.ontology.objectfact.api.FactException;
import com.xiyuan.ontology.objectfact.validate.FactValidator.Violation;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.JsonNodeFactory;
import tools.jackson.databind.node.ObjectNode;

/** Stored with the fact revision. Only explicitly listed completeness/semantic issues can be deferred. */
public enum FactPolicy {
	STRICT, RELAXED, EXPLORE;

	public static FactPolicy of(JsonNode state) {
		return parse(state.path("meta").path("constraintMode").asString("RELAXED"));
	}

	static FactPolicy parse(String value) {
		for (FactPolicy policy : values()) if (policy.name().equals(value)) return policy;
		throw new FactException(400, "OF_MODE_INVALID", "约束模式须为 STRICT、RELAXED 或 EXPLORE");
	}

	boolean advisory(Violation issue) {
		if (this == STRICT) return false;
		return switch (issue.rule()) {
			case "CUSTOM_RELATION", "RELATION_TYPE_MISMATCH", "CARDINALITY_OUT_OF_RANGE", "RECORD_LIMIT_EXCEEDED" -> true;
			case "PROPERTY_REQUIRED_MISSING", "PROPERTY_MINIMUM" -> this == EXPLORE || issue.fieldPath().startsWith("relations.");
			default -> false;
		};
	}

	// Switching to strict must still allow incremental repairs of a previously relaxed graph.
	// Limits apply to the resulting group, while record-level completeness applies to the edited records.
	static List<Violation> relevant(List<Violation> issues, Iterable<? extends JsonNode> changes) {
		Set<String> groups = new HashSet<>(), records = new HashSet<>();
		for (JsonNode change : changes) {
			groups.add("relations." + change.path("relationTypeRef").asString());
			records.add("relations." + change.path("relationId").asString());
		}
		return issues.stream().filter(issue -> {
			if ("CARDINALITY_OUT_OF_RANGE".equals(issue.rule())) return groups.contains(issue.fieldPath());
			if (!RELAXED.advisory(issue) || "RECORD_LIMIT_EXCEEDED".equals(issue.rule())) return true;
			String path = issue.fieldPath();
			int end = path.indexOf('.', "relations.".length());
			return records.contains(end < 0 ? path : path.substring(0, end));
		}).toList();
	}

	JsonNode enforce(List<Violation> issues) {
		var errors = issues.stream().filter(issue -> !advisory(issue)).toList();
		if (!errors.isEmpty()) throw new FactException(422, "OF_VALIDATION_FAILED", "实例校验未通过", errors);
		return FactCommands.violations(issues);
	}

	// A misspelled formal ID never implicitly creates a new predicate.
	public static String customId(String name) {
		return "CUSTOM-" + FactCatalog.digest(JsonNodeFactory.instance.textNode(name));
	}

	public static boolean custom(JsonNode record) {
		String name = record.path("customName").asString("").strip();
		return !name.isEmpty() && customId(name).equals(record.path("relationTypeRef").asString());
	}

	static void describe(ObjectNode edge, JsonNode input, FactCatalog catalog) {
		if (input.has("note")) edge.put("note", text(input, "note", 1000));
		if (!input.has("customName")) return;
		String name = text(input, "customName", 80);
		String id = customId(name);
		if (name.isEmpty() || (input.has("relationTypeRef") && !id.equals(input.path("relationTypeRef").asString()))
				|| catalog.relations.containsKey(id) || input.has("propertyValues") || input.has("referenceLinks"))
			throw new FactException(400, "OF_CUSTOM_INVALID", "模型外关系须提供名称，不能混用模型标识或记录属性");
		edge.put("customName", name).put("relationTypeRef", id);
		if (input.has("sourceRef")) edge.put("sourceRef", text(input, "sourceRef", 300));
	}

	private static String text(JsonNode input, String key, int limit) {
		String value = input.path(key).asString("").strip();
		if (!input.path(key).isString() || value.codePointCount(0, value.length()) > limit)
			throw new FactException(400, "OF_CUSTOM_INVALID", key + " 须为不超过 " + limit + " 字的文本");
		return value;
	}
}
