package com.xiyuan.ontology.objectfact.service;

import com.xiyuan.ontology.modeling.AttributeTypes;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import com.xiyuan.ontology.modeling.ModelingReadFacade;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.JsonNodeFactory;
import tools.jackson.databind.node.ObjectNode;

public final class FactCatalog {
	public final Map<String, JsonNode> objects = new LinkedHashMap<>();
	public final Map<String, JsonNode> relations = new LinkedHashMap<>();
	public final Map<String, JsonNode> domains = new LinkedHashMap<>();
	public final long version;
	private final Map<String, JsonNode> revisions = new LinkedHashMap<>();

	public FactCatalog(ObjectNode snapshot) {
		this(snapshot, snapshot.path("fieldReferenceHistory") instanceof ObjectNode history ? history : snapshot);
	}
	public static FactCatalog load(ModelingReadFacade models) {
		ObjectNode snapshot = models.snapshot();
		boolean needsHistory = false;
		for (JsonNode owner : snapshot.path("objects")) for (JsonNode attribute : owner.path("attributes"))
			needsHistory |= AttributeTypes.fieldReference(attribute);
		for (JsonNode owner : snapshot.path("relations")) for (JsonNode attribute : owner.path("recordSchema").path("attributes"))
			needsHistory |= AttributeTypes.fieldReference(attribute);
		return new FactCatalog(snapshot, needsHistory ? models.ruleCatalog() : snapshot);
	}
	public FactCatalog(ObjectNode snapshot, ObjectNode history) {
		version = snapshot.path("version").asLong();
		snapshot.path("objects").forEach(value -> objects.put(value.path("id").asString(), value));
		snapshot.path("relations").forEach(value -> relations.put(value.path("id").asString(), value));
		snapshot.path("domains").forEach(value -> domains.put(value.path("domainId").asString(), value));
		for (String kind : List.of("objects", "relations")) for (JsonNode value : history.path(kind))
			if (value.hasNonNull("elementKey")) revisions.put(value.path("elementKey").asString() + ":" + value.path("revision").asInt(), value);
	}
	public JsonNode fieldOwner(JsonNode reference) {
		if (!reference.isObject() || reference.size() != 3 || !reference.path("ownerKey").isString()
				|| !reference.path("ownerRevision").isIntegralNumber() || reference.path("ownerRevision").asInt() < 1
				|| !reference.path("memberId").isString() || reference.path("memberId").asString().isBlank()) return null;
		return revisions.get(reference.path("ownerKey").asString() + ":" + reference.path("ownerRevision").asInt());
	}
	public boolean validFieldReference(JsonNode reference, JsonNode attribute, String endpointType) {
		JsonNode owner = fieldOwner(reference);
		if (owner == null) return false;
		JsonNode fields = owner.has("recordSchema") ? owner.path("recordSchema").path("attributes") : owner.path("attributes");
		JsonNode field = null;
		for (JsonNode candidate : fields) if (reference.path("memberId").asString().equals(candidate.path("id").asString())) { field = candidate; break; }
		if (field == null || AttributeTypes.fieldReference(field)) return false;
		JsonNode config = attribute.path("fieldReference");
		boolean allowed = false;
		for (JsonNode type : config.path("dataTypes")) if (type.asString().equals(field.path("dataType").asString())) allowed = true;
		if (!allowed) return false;
		String scope = config.path("scope").asString("ANY");
		if ("ANY".equals(scope)) return true;
		if (endpointType == null || owner.has("recordSchema")) return false;
		for (JsonNode current : objects.values()) if (current.path("elementKey").asString().equals(reference.path("ownerKey").asString()))
			return endpointType.equals(current.path("id").asString());
		return false;
	}

	public static boolean active(JsonNode node) { return node != null && !"deprecated".equals(node.path("status").asString()); }
	public boolean assignable(String actual, String expected) {
		if (actual.equals(expected)) return true;
		JsonNode type = objects.get(actual);
		if (type != null) for (JsonNode ancestor : type.path("ancestorIds")) if (expected.equals(ancestor.asString())) return true;
		return false;
	}
	public String identityFamily(JsonNode instance) {
		String id = instance.path("objectTypeRef").asString();
		JsonNode type = objects.get(id);
		return type == null ? id : type.path("identityFamilyRef").asString(id);
	}
	public static List<String> targets(JsonNode relation) {
		JsonNode target = relation.path("targetType");
		return target.isArray() ? java.util.stream.StreamSupport.stream(target.spliterator(), false).map(JsonNode::asString).toList() : List.of(target.asString());
	}
	public static JsonNode attribute(JsonNode type, String reference) {
		for (JsonNode value : type.path("attributes"))
			if (reference.equals(value.path("id").asString()) || reference.equals(value.path("name").asString())) return value;
		return null;
	}
	public static String signature(JsonNode value, String... fields) {
		ObjectNode semantic = JsonNodeFactory.instance.objectNode();
		for (String field : fields) semantic.set(field, value.path(field));
		return digest(semantic);
	}
	public static String digest(JsonNode value) {
		try { return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(canonical(value).toString().getBytes(StandardCharsets.UTF_8))); }
		catch (Exception error) { throw new IllegalStateException(error); }
	}
	private static JsonNode canonical(JsonNode value) {
		if (value.isObject()) {
			ObjectNode output = JsonNodeFactory.instance.objectNode();
			value.propertyNames().stream().sorted().forEach(key -> output.set(key, canonical(value.path(key))));
			return output;
		}
		if (value.isArray()) {
			var output = JsonNodeFactory.instance.arrayNode();
			value.forEach(item -> output.add(canonical(item)));
			return output;
		}
		return value.isMissingNode() ? JsonNodeFactory.instance.nullNode() : value;
	}
	public static String attributeSignature(JsonNode attribute) {
		return signature(attribute, "id", "name", "dataType", "timeZonePolicy", "fieldReference", "required", "nullable", "nullMeaning", "cardinality", "allowedValues", "readOnlyNature", "relationRef", "referenceTarget");
	}
	public static String relationSignature(JsonNode relation) {
		if (!RelationRecords.enabled(relation)) return signature(relation, "id", "sourceType", "targetType", "sourceCardinality", "targetCardinality");
		ObjectNode semantic = (ObjectNode) relation.deepCopy();
		for (JsonNode attribute : semantic.path("recordSchema").path("attributes")) ((ObjectNode) attribute).remove(List.of("name", "termRefs", "valueSemantics", "displayAsName", "textFormat"));
		return signature(semantic, "id", "sourceType", "targetType", "sourceCardinality", "targetCardinality", "recordSchema", "recordPolicy");
	}
	public ObjectNode binding(JsonNode instance) {
		ObjectNode output = JsonNodeFactory.instance.objectNode();
		JsonNode type = objects.get(instance.path("objectTypeRef").asString());
		if (type == null) return output;
		output.put("identity", digest(type.path("identitySpec")));
		ObjectNode attributes = output.putObject("attributes");
		for (JsonNode attribute : type.path("attributes")) attributes.put(attribute.path("name").asString(), attributeSignature(attribute));
		return output;
	}
}
