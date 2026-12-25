package com.xiyuan.ontology.objectfact.validate;

import com.xiyuan.ontology.modeling.AttributeTypes;
import com.xiyuan.ontology.modeling.TemporalValues;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

import com.xiyuan.ontology.objectfact.service.FactCatalog;
import com.xiyuan.ontology.objectfact.service.FactPolicy;
import com.xiyuan.ontology.objectfact.service.RelationRecords;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.JsonNodeFactory;
import tools.jackson.databind.node.ObjectNode;

/** Shared by imports, create, edit and consistency checks. It never mutates facts. */
public final class FactValidator {
	public record Violation(String instanceKey, String fieldPath, String rule, String message, List<String> conflicts) {
		public Violation(String key, String path, String rule, String message) { this(key, path, rule, message, List.of()); }
	}

	public List<Violation> properties(JsonNode instance, FactCatalog catalog) {
		List<Violation> errors = new ArrayList<>();
		String key = key(instance);
		JsonNode displayName = instance.path("displayName");
		if (!displayName.isString() || displayName.asString().isBlank())
			errors.add(new Violation(key, "displayName", "DISPLAY_NAME_REQUIRED", "请提供实例固定字段展示名称，不能放在业务属性中"));
		else if (displayName.asString().codePointCount(0, displayName.asString().length()) > 80)
			errors.add(new Violation(key, "displayName", "DISPLAY_NAME_TOO_LONG", "展示名称最多80个字符，请使用简称或简明名称"));
		JsonNode type = catalog.objects.get(instance.path("objectTypeRef").asString());
		if (!FactCatalog.active(type)) {
			errors.add(new Violation(key, "objectTypeRef", "TYPE_NOT_FOUND", "对象类型未定义或已废弃"));
			return errors;
		}
		if (type.path("isAbstract").asBoolean()) errors.add(new Violation(key, "objectTypeRef", "ABSTRACT_TYPE_NOT_INSTANTIABLE", "抽象类型不能创建实例，请选择具体子类型"));
		errors.addAll(values(instance.path("propertyValues"), type, key, false, catalog, null, null));
		return errors;
	}

	/** Both entity and relation records use the same scalar/null/enum/cardinality validation. */
	public List<Violation> values(JsonNode values, JsonNode type, String key, boolean byId) {
		return values(values, type, key, byId, null, null, null);
	}
	public List<Violation> values(JsonNode values, JsonNode type, String key, boolean byId, FactCatalog catalog, String sourceType, String targetType) {
		List<Violation> errors = new ArrayList<>();
		if (!values.isObject()) { errors.add(new Violation(key, "propertyValues", "STRUCT_INVALID", "属性取值必须是 JSON 对象")); return errors; }
		for (String name : values.propertyNames()) {
			JsonNode attribute = FactCatalog.attribute(type, name);
			if (attribute == null || !name.equals(attribute.path(byId ? "id" : "name").asString())) errors.add(new Violation(key, "propertyValues." + name, "PROPERTY_NOT_FOUND", "属性未在类型中定义"));
			else if (AttributeTypes.instanceReference(attribute)) errors.add(new Violation(key, "propertyValues." + name, "REFERENCE_PROPERTY_DUAL_WRITE", "引用型属性由关系派生，请通过关系编辑"));
		}
		for (JsonNode attribute : type.path("attributes")) {
			if (AttributeTypes.instanceReference(attribute)) continue;
			String name = attribute.path(byId ? "id" : "name").asString();
			JsonNode value = values.path(name);
			String path = "propertyValues." + name;
			boolean required = attribute.path("required").asBoolean(false);
			if (value.isMissingNode()) {
				if (required) errors.add(new Violation(key, path, "PROPERTY_REQUIRED_MISSING", "必填属性未提供"));
				continue;
			}
			boolean nullObject = value.isObject() && value.has("value") && value.path("value").isNull();
			if (value.isNull() || nullObject) {
				String reason = value.isObject() ? value.path("nullReason").asString("") : "";
				String expected = attribute.path("nullMeaning").asString("");
				if (!attribute.path("nullable").asBoolean(false)) errors.add(new Violation(key, path, "PROPERTY_REQUIRED_MISSING", "属性不允许空值"));
				else if (!reason.equals(expected) || (!expected.isBlank() && !Set.of("UNKNOWN", "NOT_PROVIDED", "NOT_APPLICABLE").contains(reason)))
					errors.add(new Violation(key, path, "NULL_MEANING_MISMATCH", "空值原因必须符合模型声明：" + expected));
				continue;
			}
			if (value.isString() && value.asString().isBlank() && required) errors.add(new Violation(key, path, "PROPERTY_REQUIRED_MISSING", "必填属性不可为空字符串"));
			int count = value.isArray() ? value.size() : 1;
			int min = attribute.path("cardinality").path("min").asInt(required ? 1 : 0);
			int max = maximum(attribute.path("cardinality"));
			if (count < min || count > max) errors.add(new Violation(key, path, count < min ? "PROPERTY_MINIMUM" : "PROPERTY_CARDINALITY", "属性取值数量超出 " + min + ".." + (max == Integer.MAX_VALUE ? "N" : max)));
			List<JsonNode> items = new ArrayList<>();
			if (value.isArray()) value.forEach(items::add); else items.add(value);
			for (JsonNode item : items) {
				String dataType = AttributeTypes.valueType(attribute);
				boolean matches = switch (dataType) {
					case "String", "Enumeration" -> item.isString();
					case "Integer" -> item.isIntegralNumber();
					case "Decimal" -> item.isNumber();
					case "Boolean" -> item.isBoolean();
					case "Date", "DateTime" -> item.isString() && TemporalValues.valid(dataType, item.asString(), "OFFSET_REQUIRED".equals(attribute.path("timeZonePolicy").asString()));
					case "Reference", "FieldReference" -> {
						String scope = attribute.path("fieldReference").path("scope").asString("ANY");
						String endpoint = "SOURCE".equals(scope) ? sourceType : "TARGET".equals(scope) ? targetType : null;
						yield catalog != null && catalog.validFieldReference(item, attribute, endpoint);
					}
					default -> false;
				};
				if (!matches) errors.add(new Violation(key, path, "PROPERTY_TYPE_MISMATCH", "属性取值不符合 " + dataType + " 类型"));
				if ("Enumeration".equals(dataType) && matches) {
					boolean allowed = false;
					for (JsonNode choice : attribute.path("allowedValues")) if (item.asString().equals(choice.isString() ? choice.asString() : choice.path("code").asString())) allowed = true;
					if (!allowed) errors.add(new Violation(key, path, "ENUM_OUT_OF_RANGE", "值 " + item.asString() + " 不在模型枚举范围内"));
				}
			}
		}
		return errors;
	}

	public ObjectNode identity(JsonNode instance, FactCatalog catalog, List<Violation> errors) {
		ObjectNode identity = JsonNodeFactory.instance.objectNode();
		JsonNode type = catalog.objects.get(instance.path("objectTypeRef").asString());
		if (!FactCatalog.active(type)) return identity;
		if (type.path("identitySpec").path("attributes").isEmpty()) errors.add(new Violation(key(instance), "businessIdentity", "IDENTITY_MISSING", "对象模型尚未声明业务标识，请先完善对象建模"));
		for (JsonNode reference : type.path("identitySpec").path("attributes")) {
			JsonNode attribute = FactCatalog.attribute(type, reference.asString());
			String name = attribute == null ? reference.asString() : attribute.path("name").asString();
			JsonNode value = instance.path("propertyValues").path(name);
			if (value.isMissingNode() || value.isNull() || value.isContainer() || (value.isString() && value.asString().isBlank()))
				errors.add(new Violation(key(instance), "propertyValues." + name, "IDENTITY_MISSING", "业务标识必须提供非空标量值"));
			else identity.set(name, value);
		}
		return identity;
	}

	public List<Violation> unique(List<JsonNode> instances, FactCatalog catalog, Set<String> changed) {
		List<Violation> errors = new ArrayList<>();
		Map<String, List<JsonNode>> groups = new LinkedHashMap<>();
		for (JsonNode instance : instances) {
			List<Violation> missing = new ArrayList<>();
			ObjectNode identity = identity(instance, catalog, missing);
			if (changed.contains(instance.path("instanceId").asString())) errors.addAll(missing);
			if (missing.isEmpty()) groups.computeIfAbsent(catalog.identityFamily(instance) + ":" + FactCatalog.digest(identity), ignored -> new ArrayList<>()).add(instance);
		}
		for (List<JsonNode> group : groups.values()) if (group.size() > 1) {
			List<String> conflicts = group.stream().map(FactValidator::key).toList();
			for (JsonNode instance : group) if (changed.contains(instance.path("instanceId").asString()))
				errors.add(new Violation(key(instance), "businessIdentity", "IDENTITY_DUPLICATE", "同类型内业务标识重复：" + String.join("、", conflicts), conflicts));
		}
		return errors;
	}

	public List<Violation> relations(List<JsonNode> instances, List<JsonNode> relations, FactCatalog catalog, Set<String> affected, boolean minima) {
		List<Violation> errors = new ArrayList<>();
		Map<String, JsonNode> byId = new HashMap<>();
		instances.forEach(instance -> byId.put(instance.path("instanceId").asString(), instance));
		Map<String, Integer> out = new HashMap<>(), in = new HashMap<>();
		Set<String> duplicates = new HashSet<>();
		Map<String, Integer> pairCounts = new HashMap<>();
		Set<String> identities = new HashSet<>();
		Set<String> externalIds = new HashSet<>();
		for (JsonNode edge : relations) {
			String source = edge.path("sourceInstanceId").asString(), target = edge.path("targetInstanceId").asString(), ref = edge.path("relationTypeRef").asString();
			boolean relevant = affected.contains(source) || affected.contains(target);
			JsonNode definition = catalog.relations.get(ref);
			String key = byId.containsKey(source) ? key(byId.get(source)) : source;
			String path = "relations." + edge.path("relationId").asString();
			boolean custom = FactPolicy.custom(edge);
			if (!custom && !FactCatalog.active(definition)) { if (relevant) errors.add(new Violation(key, path, "RELATION_NOT_FOUND", "关系类型未定义或已废弃：" + ref)); continue; }
			if (!byId.containsKey(source) || !byId.containsKey(target)) { if (relevant) errors.add(new Violation(key, path, "REFERENCE_DANGLING", "关系两端实例必须存在")); continue; }
			String sourceType = byId.get(source).path("objectTypeRef").asString(), targetType = byId.get(target).path("objectTypeRef").asString();
			if (custom) {
				if (relevant) errors.add(new Violation(key, path, "CUSTOM_RELATION", "模型外关系：" + edge.path("customName").asString()));
				definition = JsonNodeFactory.instance.objectNode();
			} else if (!catalog.assignable(sourceType, definition.path("sourceType").asString()) || FactCatalog.targets(definition).stream().noneMatch(expected -> catalog.assignable(targetType, expected))) {
				if (relevant) errors.add(new Violation(key, path, "RELATION_TYPE_MISMATCH", definition.path("name").asString() + "的源或目标类型不符合关系定义"));
			}
			String triple = RelationRecords.groupId(edge);
			int count = pairCounts.merge(triple, 1, Integer::sum);
			JsonNode maximum = definition.path("recordPolicy").path("maxRecordsPerPair");
			int max = RelationRecords.enabled(definition) ? ("N".equals(maximum.asString("N")) ? Integer.MAX_VALUE : maximum.asInt(1)) : 1;
			if (count > max && relevant) errors.add(new Violation(key, path, RelationRecords.enabled(definition) ? "RECORD_LIMIT_EXCEEDED" : "RELATION_DUPLICATE", "同一对实例的关系记录数量超过限制"));
			if (duplicates.add(triple)) { out.merge(ref + ":" + source, 1, Integer::sum); in.merge(ref + ":" + target, 1, Integer::sum); }
			if (relevant) errors.addAll(RelationRecords.validate(edge, definition, byId, catalog));
			ObjectNode identity = JsonNodeFactory.instance.objectNode();
			for (JsonNode attribute : definition.path("recordSchema").path("identitySpec").path("attributes")) identity.set(attribute.asString(), edge.path("propertyValues").path(attribute.asString()));
			if (!identity.isEmpty() && !identities.add(triple + ":" + FactCatalog.digest(identity)) && relevant)
				errors.add(new Violation(key, path, "IDENTITY_DUPLICATE", "相同端点的关系记录业务标识重复"));
			if (edge.has("externalRecordId")) {
				JsonNode external = edge.path("externalRecordId");
				String externalKey = FactCatalog.digest(JsonNodeFactory.instance.arrayNode().add(edge.path("sourceRef").asString()).add(external.asString()));
				if ((!external.isString() || external.asString().isBlank() || !externalIds.add(externalKey)) && relevant)
					errors.add(new Violation(key, path, "IDENTITY_DUPLICATE", "外部关系记录须有非空且在来源系统内唯一的标识"));
			}
		}
		for (JsonNode instance : instances) {
			String id = instance.path("instanceId").asString(), type = instance.path("objectTypeRef").asString();
			if (!affected.contains(id)) continue;
			for (JsonNode definition : catalog.relations.values()) {
				if (!FactCatalog.active(definition)) continue;
				String ref = definition.path("id").asString();
				if (catalog.assignable(type, definition.path("sourceType").asString())) cardinality(errors, instance, definition, "sourceCardinality", "出向", out.getOrDefault(ref + ":" + id, 0), minima);
				if (FactCatalog.targets(definition).stream().anyMatch(expected -> catalog.assignable(type, expected))) cardinality(errors, instance, definition, "targetCardinality", "入向", in.getOrDefault(ref + ":" + id, 0), minima);
			}
		}
		return errors;
	}

	private void cardinality(List<Violation> errors, JsonNode instance, JsonNode definition, String field, String direction, int count, boolean minima) {
		JsonNode bounds = definition.path(field);
		if ((minima && count < bounds.path("min").asInt(0)) || count > maximum(bounds))
			errors.add(new Violation(key(instance), "relations." + definition.path("id").asString(), "CARDINALITY_OUT_OF_RANGE", definition.path("name").asString() + " " + direction + "数量 " + count + " 不符合 " + bounds.path("min").asInt(0) + ".." + bounds.path("max").asString("N")));
	}
	public static String key(JsonNode instance) {
		return instance.path("instanceId").asString(instance.path("instanceKey").asString());
	}
	private static int maximum(JsonNode bounds) { return bounds.path("max").isNumber() ? bounds.path("max").asInt() : Integer.MAX_VALUE; }
}
