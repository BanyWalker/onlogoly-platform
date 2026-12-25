package com.xiyuan.ontology.modeling;

import java.text.Normalizer;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

import com.xiyuan.ontology.modeling.api.ApiException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ArrayNode;
import tools.jackson.databind.node.JsonNodeFactory;
import tools.jackson.databind.node.ObjectNode;

/** Compiles detached effective schemas. Declared definitions are never rewritten. */
public final class TypeSchema {
	private final Map<String, ObjectNode> types = new LinkedHashMap<>();
	private final Map<String, ObjectNode> relations = new LinkedHashMap<>();
	private final Map<String, String> idsByKey = new LinkedHashMap<>();
	private final Map<String, ObjectNode> compiled = new LinkedHashMap<>();
	private final ObjectNode snapshot;

	public TypeSchema(ObjectNode snapshot) {
		this.snapshot = snapshot;
		for (JsonNode type : snapshot.path("objects")) {
			String id = type.path("id").asString();
			types.put(id, (ObjectNode) type);
			if (type.hasNonNull("elementKey")) idsByKey.put(type.path("elementKey").asString(), id);
		}
		for (JsonNode relation : snapshot.path("relations")) {
			relations.put(relation.path("id").asString(), (ObjectNode) relation);
			if (relation.hasNonNull("elementKey")) idsByKey.put(relation.path("elementKey").asString(), relation.path("id").asString());
		}
	}

	public String resolve(String ref) { return idsByKey.getOrDefault(ref, ref); }
	public String parent(JsonNode type) { return resolve(type.path("parentTypeRef").asString(type.path("parentTypeId").asString(""))); }
	public boolean assignable(String actual, String expected) {
		Set<String> visited = new LinkedHashSet<>();
		for (String id = resolve(actual); !id.isBlank() && visited.add(id); id = types.containsKey(id) ? parent(types.get(id)) : "")
			if (id.equals(resolve(expected))) return true;
		return false;
	}
	public ObjectNode effective(String id) { return compile(resolve(id), new LinkedHashSet<>()).deepCopy(); }
	public ObjectNode factSnapshot() {
		ObjectNode result = snapshot.deepCopy();
		ArrayNode objects = result.putArray("objects");
		for (String id : types.keySet()) {
			ObjectNode type = types.get(id).deepCopy(), schema = effective(id);
			type.set("attributes", schema.path("attributes"));
			type.set("identitySpec", schema.path("identitySpec"));
			type.remove("relationRoles");
			type.set("ancestorIds", schema.path("ancestorIds"));
			type.set("identityFamilyRef", schema.path("identityFamilyRef"));
			type.put("parentTypeId", parent(type));
			objects.add(type);
		}
		ArrayNode links = result.putArray("relations");
		for (ObjectNode relation : relations.values()) links.add(ModelPayloads.relation(relation));
		return result;
	}
	public void validate() {
		for (String id : types.keySet()) effective(id);
		for (JsonNode type : types.values()) {
			String parent = parent(type);
			if (!parent.isBlank() && active(type) && !"RETIRED".equals(type.path("lifecycle").asString()) && (!active(types.get(parent)) || "RETIRED".equals(types.get(parent).path("lifecycle").asString()))) fail("TYPE_PARENT_RETIRED", "在用子类型不能继承已停用的父类型");
		}
	}

	private ObjectNode compile(String id, Set<String> visiting) {
		if (compiled.containsKey(id)) return compiled.get(id);
		ObjectNode type = types.get(id);
		if (type == null) throw ApiException.badRequest("TYPE_PARENT_MISSING", "类型不存在：" + id);
		if (!visiting.add(id)) fail("TYPE_INHERITANCE_CYCLE", "继承形成循环：" + String.join(" → ", visiting) + " → " + id);
		if (visiting.size() > 8) fail("TYPE_DEPTH_EXCEEDED", "继承最多允许 8 层");
		String parentId = parent(type);
		ObjectNode inherited = parentId.isBlank() ? JsonNodeFactory.instance.objectNode() : compile(parentId, visiting);
		ObjectNode result = JsonNodeFactory.instance.objectNode();
		result.put("typeId", id); result.put("parentTypeId", parentId);
		ArrayNode ancestors = result.putArray("ancestorIds");
		inherited.path("ancestorIds").forEach(ancestors::add);
		if (!parentId.isBlank()) ancestors.add(parentId);
		result.put("depth", ancestors.size() + 1);
		if (ancestors.size() >= 8) fail("TYPE_DEPTH_EXCEEDED", "继承最多允许 8 层");
		ArrayNode attributes = result.putArray("attributes");
		Set<String> attributeNames = new LinkedHashSet<>(), attributeIds = new LinkedHashSet<>();
		for (JsonNode attribute : inherited.path("attributes")) {
			attributes.add(((ObjectNode) attribute.deepCopy()).put("inherited", true));
			attributeNames.add(normalize(attribute.path("name").asString())); attributeIds.add(attribute.path("id").asString());
		}
		for (JsonNode attribute : type.path("attributes")) {
			boolean sameName = !attributeNames.add(normalize(attribute.path("name").asString())), sameId = !attributeIds.add(attribute.path("id").asString());
			if ((sameName || sameId) && !parentId.isBlank()) fail("TYPE_ATTRIBUTE_OVERRIDE", "子类型不能覆盖或重复继承属性：" + attribute.path("name").asString());
			attributes.add(((ObjectNode) attribute.deepCopy()).put("originTypeId", id).put("inherited", false));
		}
		JsonNode ownIdentity = type.path("identitySpec"), parentIdentity = inherited.path("identitySpec");
		boolean inheritsIdentity = !parentIdentity.path("attributes").isEmpty();
		if (inheritsIdentity && !ownIdentity.path("attributes").isEmpty() && !ownIdentity.equals(parentIdentity)) fail("TYPE_IDENTITY_OVERRIDE", "继承族共享父类型业务标识，子类型不能另设标识");
		result.set("identitySpec", inheritsIdentity ? parentIdentity.deepCopy() : ownIdentity.deepCopy());
		result.put("identityFamilyRef", inheritsIdentity ? inherited.path("identityFamilyRef").asString() : type.path("elementKey").asString(id));
		for (JsonNode ref : result.path("identitySpec").path("attributes")) {
			if (!attributeIds.contains(ref.asString())) fail("OBJ_IDENTITY_REF_MISSING", "业务标识引用的属性不存在：" + ref.asString());
			for (JsonNode field : attributes) if (ref.asString().equals(field.path("id").asString()) && AttributeTypes.fieldReference(field))
				fail("OBJ_ATTR_COMBO_INVALID", "字段引用不能作为业务标识");
		}
		int displayNames = 0;
		for (JsonNode attribute : attributes) {
			boolean text = "String".equals(attribute.path("dataType").asString());
			if (attribute.hasNonNull("textFormat") && (!text || !Set.of("singleline", "multiline").contains(attribute.path("textFormat").asString()))) fail("OBJ_ATTR_COMBO_INVALID", "文本展示仅适用于文本属性，须为singleline或multiline");
			if (attribute.hasNonNull("displayAsName") && !attribute.path("displayAsName").isBoolean()) fail("OBJ_ATTR_COMBO_INVALID", "实例名称配置须为布尔值");
			if (attribute.path("displayAsName").asBoolean()) {
				if (!text || !attribute.path("cardinality").path("max").isIntegralNumber() || attribute.path("cardinality").path("max").asInt() != 1) fail("OBJ_ATTR_COMBO_INVALID", "实例名称须使用单值文本属性");
				if (++displayNames > 1) fail("OBJ_ATTR_COMBO_INVALID", "含继承属性在内只能指定一个实例名称属性");
			}
		}
		ArrayNode applicable = result.putArray("relations");
		for (ObjectNode relation : relations.values()) if (active(relation) && (assignable(id, relation.path("sourceType").asString()) || targets(relation).stream().anyMatch(target -> assignable(id, target)))) {
			ObjectNode item = ModelPayloads.relation(relation);
			item.put("inherited", !id.equals(relation.path("sourceType").asString()) && !targets(relation).contains(id));
			applicable.add(item);
		}
		String lifecycle = type.path("lifecycle").asString("ACTIVE");
		if (!Set.of("ACTIVE", "RETIRED").contains(lifecycle)) fail("TYPE_LIFECYCLE_INVALID", "类型生命周期只能为 ACTIVE 或 RETIRED");
		visiting.remove(id); compiled.put(id, result);
		return result;
	}
	public static List<String> targets(JsonNode relation) {
		List<String> result = new ArrayList<>();
		JsonNode target = relation.path("targetType");
		if (target.isArray()) target.forEach(item -> result.add(item.asString())); else result.add(target.asString());
		return result;
	}
	private static boolean active(JsonNode node) { return node != null && !"deprecated".equals(node.path("status").asString()); }
	private static String normalize(String value) { return Normalizer.normalize(value, Normalizer.Form.NFKC).trim().toLowerCase(Locale.ROOT); }
	private static void bounds(JsonNode value) {
		if (!value.isObject() || !value.path("min").isIntegralNumber() || value.path("min").asInt() < 0 || !("N".equals(value.path("max").asString()) || (value.path("max").isIntegralNumber() && value.path("max").asInt() >= value.path("min").asInt()))) fail("RELATION_PROPERTY_INVALID", "须提供合法基数 0 ≤ min ≤ max");
	}
	private static void fail(String code, String message) { throw ApiException.badRequest(code, message); }
}
