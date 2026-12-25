package com.xiyuan.ontology.objectfact.service;

import com.xiyuan.ontology.modeling.AttributeTypes;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import com.xiyuan.ontology.objectfact.api.FactException;
import com.xiyuan.ontology.objectfact.validate.FactValidator;
import com.xiyuan.ontology.objectfact.validate.FactValidator.Violation;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.JsonNodeFactory;
import tools.jackson.databind.node.ObjectNode;

/** Record identity and the directed, typed endpoint projection share one definition. */
public final class RelationRecords {
	private RelationRecords() { }
	public static boolean enabled(JsonNode type) { return type != null && type.path("recordSchema").isObject(); }
	public static String groupId(JsonNode record) {
		ObjectNode tuple = JsonNodeFactory.instance.objectNode();
		// Relation IDs are immutable in the public model. This also groups pre-upgrade records.
		tuple.set("type", record.path("relationTypeRef"));
		tuple.set("source", record.path("sourceInstanceId")); tuple.set("target", record.path("targetInstanceId"));
		return "RGRP-" + FactCatalog.digest(tuple);
	}
	public static Map<String, List<JsonNode>> groups(Iterable<? extends JsonNode> records) {
		Map<String, List<JsonNode>> groups = new LinkedHashMap<>();
		for (JsonNode record : records) groups.computeIfAbsent(groupId(record), ignored -> new ArrayList<>()).add(record);
		return groups;
	}
	public static ObjectNode view(JsonNode record, JsonNode type) {
		ObjectNode result = ((ObjectNode) record).deepCopy(); result.remove(List.of("binding", "roleId", "roleName", "domainId", "crossDomainDeclared"));
		result.put("recordId", record.path("relationId").asString()); result.put("groupId", groupId(record));
		if (!enabled(type)) result.remove(List.of("propertyValues", "referenceLinks"));
		else if (!record.has("recordSchemaVersion")) { result.putObject("propertyValues"); result.putObject("referenceLinks"); }
		return result;
	}
	public static void apply(ObjectNode record, JsonNode input, JsonNode type, boolean creating) {
		if (!enabled(type)) {
			if (input.has("propertyValues") || input.has("referenceLinks")) throw new FactException(400, "OF_FIELD_REMOVED", "请先在关系定义中启用关系记录属性");
			if (type != null) record.put("binding", FactCatalog.relationSignature(type));
			if (creating) { record.put("recordRevision", 1); record.put("createdAt", Instant.now().toString()); }
			record.put("updatedAt", Instant.now().toString());
			return;
		}
		if (!record.has("recordSchemaVersion")) { record.putObject("propertyValues"); record.putObject("referenceLinks"); }
		record.put("recordSchemaVersion", "1.0");
		ObjectNode values = record.has("propertyValues") ? record.withObject("propertyValues") : record.putObject("propertyValues");
		if (creating) for (JsonNode attribute : type.path("recordSchema").path("attributes"))
			if (!AttributeTypes.instanceReference(attribute) && attribute.hasNonNull("defaultValue")) values.set(attribute.path("id").asString(), attribute.path("defaultValue").deepCopy());
		for (String field : List.of("propertyValues", "referenceLinks")) {
			if (input.has(field) && !input.path(field).isObject()) throw new FactException(400, "OF_FILE_INVALID", field + " 必须是对象");
			ObjectNode target = record.has(field) ? record.withObject(field) : record.putObject(field);
			for (String id : input.path(field).propertyNames()) {
				JsonNode attribute = FactCatalog.attribute(type.path("recordSchema"), id);
				if (!creating && attribute != null && !attribute.path("readOnlyNature").asString("").isBlank() && !target.path(id).equals(input.path(field).path(id)))
					throw new FactException(422, "EDIT_READ_ONLY", "只读关系属性不可修改：" + attribute.path("name").asString());
				target.set(id, input.path(field).path(id).deepCopy());
			}
		}
		if (input.has("unsetProperties") && !input.path("unsetProperties").isArray()) throw new FactException(400, "OF_FILE_INVALID", "unsetProperties 必须是属性标识数组");
		for (JsonNode id : input.path("unsetProperties")) {
			JsonNode attribute = FactCatalog.attribute(type.path("recordSchema"), id.asString());
			if (!id.isString() || attribute == null) throw new FactException(400, "OF_FILE_INVALID", "移除属性须提供有效属性标识");
			if (!attribute.path("readOnlyNature").asString("").isBlank()) throw new FactException(422, "EDIT_READ_ONLY", "只读属性不可移除");
			values.remove(id.asString()); record.withObject("referenceLinks").remove(id.asString());
		}
		if (creating) { record.put("recordRevision", 1); record.put("createdAt", Instant.now().toString()); }
		else record.put("recordRevision", record.path("recordRevision").asInt(1) + 1);
		record.put("updatedAt", Instant.now().toString());
		record.put("binding", FactCatalog.relationSignature(type));
	}
	public static List<Violation> validate(JsonNode record, JsonNode type, Map<String, JsonNode> instances, FactCatalog catalog) {
		List<Violation> errors = new ArrayList<>();
		if (!enabled(type)) return errors;
		String key = record.path("relationId").asString(), path = "relations." + key;
		JsonNode schema = type.path("recordSchema");
		JsonNode values = record.has("recordSchemaVersion") ? record.path("propertyValues") : JsonNodeFactory.instance.objectNode();
		JsonNode source = instances.get(record.path("sourceInstanceId").asString()), targetInstance = instances.get(record.path("targetInstanceId").asString());
		String sourceType = source == null ? null : source.path("objectTypeRef").asString();
		String targetType = targetInstance == null ? null : targetInstance.path("objectTypeRef").asString();
		for (Violation error : new FactValidator().values(values, schema, key, true, catalog, sourceType, targetType))
			errors.add(new Violation(record.path("sourceInstanceId").asString(), path + "." + error.fieldPath(), error.rule(), error.message()));
		JsonNode links = record.has("recordSchemaVersion") ? record.path("referenceLinks") : JsonNodeFactory.instance.objectNode();
		for (String id : links.propertyNames()) {
			JsonNode attribute = FactCatalog.attribute(schema, id);
			if (attribute == null || !id.equals(attribute.path("id").asString()) || !AttributeTypes.instanceReference(attribute))
				errors.add(new Violation(key, path + ".referenceLinks." + id, "PROPERTY_NOT_FOUND", "引用属性标识未定义"));
		}
		for (JsonNode attribute : schema.path("attributes")) if (AttributeTypes.instanceReference(attribute)) {
			String id = attribute.path("id").asString(); JsonNode targets = links.path(id);
			int min = Math.max(attribute.path("required").asBoolean() ? 1 : 0, attribute.path("cardinality").path("min").asInt());
			int max = "N".equals(attribute.path("cardinality").path("max").asString()) ? Integer.MAX_VALUE : attribute.path("cardinality").path("max").asInt(1);
			if ((!targets.isMissingNode() && !targets.isArray()) || targets.size() < min || targets.size() > max)
				errors.add(new Violation(key, path + ".referenceLinks." + id, (targets.isMissingNode() || targets.isArray()) && targets.size() < min ? "PROPERTY_MINIMUM" : "PROPERTY_CARDINALITY", "引用数量不符合属性声明"));
			java.util.Set<String> seen = new java.util.HashSet<>();
			for (JsonNode target : targets) {
				JsonNode instance = instances.get(target.asString());
				boolean compatible = instance != null && attribute.path("referenceTarget").valueStream().anyMatch(expected -> catalog.assignable(instance.path("objectTypeRef").asString(), expected.asString()));
				if (!target.isString() || !seen.add(target.asString()) || !compatible) errors.add(new Violation(key, path + ".referenceLinks." + id, "REFERENCE_DANGLING", "引用须为存在且类型匹配的不重复实例"));
			}
		}
		for (JsonNode ref : schema.path("identitySpec").path("attributes")) {
			JsonNode value = values.path(ref.asString());
			if (value.isMissingNode() || value.isNull() || value.isContainer() || (value.isString() && value.asString().isBlank())) errors.add(new Violation(key, path + ".propertyValues." + ref.asString(), "IDENTITY_MISSING", "关系记录业务标识须为非空标量"));
		}
		return errors;
	}
}
