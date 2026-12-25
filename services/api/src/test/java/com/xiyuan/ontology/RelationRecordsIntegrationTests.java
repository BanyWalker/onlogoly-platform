package com.xiyuan.ontology;

import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import com.xiyuan.ontology.modeling.codec.ModelJsonCodec;
import com.xiyuan.ontology.modeling.model.ModelDefinition.Kind;
import com.xiyuan.ontology.modeling.storage.ModelStorage;
import com.xiyuan.ontology.objectfact.storage.FactStorage;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ObjectNode;
import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.http.MediaType.APPLICATION_JSON;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;

@SpringBootTest(properties = {"logging.level.root=WARN", "debug=false", "xiyuan.rules.seed-demo=false"})
@AutoConfigureMockMvc
class RelationRecordsIntegrationTests {
	private static final Path WORKSPACE = Path.of("target/test-workspaces/relation-records-" + UUID.randomUUID()).toAbsolutePath();
	@DynamicPropertySource static void workspace(DynamicPropertyRegistry registry) { registry.add("xiyuan.workspace.dir", WORKSPACE::toString); }
	@Autowired MockMvc http;
	@Autowired ModelStorage models;
	@Autowired FactStorage facts;
	private final JsonMapper json = JsonMapper.builder().build();
	private final ModelJsonCodec codec = new ModelJsonCodec();
	private ObjectNode fixture;
	private final List<String> instances = new ArrayList<>();

	@BeforeEach void reset() throws Exception {
		fixture = (ObjectNode) json.readTree(getClass().getResourceAsStream("/fix-relation-records/model.json"));
		String domainId = data(get("/api/v1/domains"), null, 200).get(0).path("domainId").asString();
		((ObjectNode) fixture.path("domains").get(0)).put("domainId", domainId);
		for (JsonNode type : fixture.path("objects")) ((ObjectNode) type).put("domainId", domainId);
		for (JsonNode type : fixture.path("relations")) ((ObjectNode) type).put("domainId", domainId);
		models.write("ENV-OM-001", session -> {
			session.relations().findAll().forEach(value -> session.relations().delete(value.elementKey()));
			session.objects().findAll().forEach(value -> session.objects().delete(value.elementKey()));
			session.domains().findAll().forEach(value -> session.domains().delete(value.elementKey()));
			session.layout().save(new com.xiyuan.ontology.modeling.model.LayoutState(session.layout().get().revision() + 1, Map.of(), Map.of()), session.layout().get().revision());
			fixture.path("domains").forEach(value -> session.domains().save(codec.definition(UUID.randomUUID(), Kind.DOMAIN, (ObjectNode) value)));
			fixture.path("objects").forEach(value -> session.objects().save(codec.definition(UUID.randomUUID(), Kind.OBJECT, (ObjectNode) value)));
			fixture.path("relations").forEach(value -> session.relations().save(codec.definition(UUID.randomUUID(), Kind.RELATION, (ObjectNode) value)));
			return null;
		});
		facts.write(null, state -> { state.putArray("instances"); state.putArray("relationInstances"); state.putArray("records"); state.withObject("meta").remove("constraintMode"); return null; });
		instances.clear();
		for (JsonNode input : fixture.path("instances")) instances.add(data(post("/api/v1/facts/instances"), input, 200).path("instanceId").asString());
	}
	@Test void groupsUseTypeAndBothDirectedInstanceIdsWhileReferencesDeduplicate() throws Exception {
		JsonNode first = create(0, 0, 1), second = create(1, 0, 1);
		assertEquals(first.path("groupId"), second.path("groupId"));
		create(0, 0, 2); create(0, 2, 1); create(0, 1, 0);
		ObjectNode other = body(0, 0, 1); other.put("relationTypeRef", fixture.path("relations").get(1).path("id").asString()); other.putObject("propertyValues");
		data(post("/api/v1/facts/relation-records"), other, 200);
		JsonNode graph = data(get("/api/v1/facts/graph"), null, 200);
		assertEquals(5, graph.path("edges").size()); assertEquals(6, graph.path("relationCount").asInt());
		JsonNode index = data(get("/api/v1/facts/graph/index"), null, 200);
		assertEquals(graph.path("nodes"), index.path("nodes"));
		assertEquals(graph.path("revision"), index.path("revision"));
		assertFalse(index.path("truncated").asBoolean());
		assertEquals(graph.path("edges").size(), index.path("edges").size());
		for (JsonNode group : index.path("edges")) {
			JsonNode original = graph.path("edges").valueStream().filter(e -> e.path("groupId").equals(group.path("groupId"))).findFirst().orElseThrow();
			for (String key : java.util.List.of("sourceInstanceId", "targetInstanceId", "recordIds", "recordCount", "relationTypeRef", "relationName"))
				assertEquals(original.path(key), group.path(key));
			assertTrue(group.path("recordPreview").isEmpty());
			assertFalse(group.has("propertyValues"));
		}
		assertEquals(1, graph.path("edges").valueStream().filter(edge -> edge.path("recordCount").asInt() == 2).count());
		JsonNode detail = data(get("/api/v1/facts/instances/" + instances.get(0)), null, 200);
		assertEquals(2, detail.path("referenceValues").path("关联主体").size());
		// Instance references are grouped exactly like the graph: same endpoints collapse, other endpoints stay apart.
		assertEquals(3, detail.path("outbound").size()); assertEquals(1, detail.path("inbound").size());
		JsonNode grouped = detail.path("outbound").valueStream().filter(edge -> edge.path("recordCount").asInt() == 2).findFirst().orElseThrow();
		assertEquals(first.path("groupId"), grouped.path("groupId"));
		assertFalse(grouped.has("relationId")); assertFalse(grouped.has("propertyValues"));
		assertEquals(2, grouped.path("recordIds").size()); assertEquals(2, grouped.path("recordPreview").size());
		assertEquals(instances.get(1), grouped.path("other").path("instanceId").asString());
		JsonNode single = detail.path("outbound").valueStream().filter(edge -> edge.path("recordCount").asInt() == 1).findFirst().orElseThrow();
		assertTrue(single.has("relationId")); assertEquals(1, single.path("recordIds").size());
		JsonNode references = data(get("/api/v1/facts/instances/" + instances.get(0) + "/references"), null, 200);
		assertEquals(3, references.path("outbound").size()); assertEquals(1, references.path("inbound").size());
		JsonNode group = data(get("/api/v1/facts/relation-groups/" + first.path("groupId").asString() + "/records"), null, 200);
		assertEquals(2, group.path("total").asInt());
		assertNotEquals(group.path("items").get(0).path("recordId"), group.path("items").get(1).path("recordId"));
	}
	@Test void propertiesIdentityReferencesAndReadOnlyFailuresAreAtomic() throws Exception {
		ObjectNode input = body(0, 0, 1); input.putObject("referenceLinks").putArray("RP-RR-EVIDENCE").add(instances.get(3));
		JsonNode first = data(post("/api/v1/facts/relation-records"), input, 200); long before = revision();
		data(post("/api/v1/facts/relation-records"), input, 422); assertEquals(before, revision());
		ObjectNode invalid = body(1, 0, 1); invalid.withObject("propertyValues").put("RP-RR-ROLE", "INVALID");
		data(post("/api/v1/facts/relation-records"), invalid, 422); assertEquals(before, revision());
		assertEquals(409, http.perform(delete("/api/v1/facts/instances/" + instances.get(3)).header("X-Xiyuan-Role", "MODELER").header("If-Match", revision())).andReturn().getResponse().getStatus());
		ObjectNode patch = json.createObjectNode(); patch.putObject("propertyValues").put("RP-RR-KEY", "CHANGED");
		data(patch("/api/v1/facts/relation-records/" + first.path("recordId").asString()), patch, 422); assertEquals(before, revision());
		assertEquals(instances.get(3), data(get("/api/v1/facts/relation-records/" + first.path("recordId").asString()), null, 200).path("referenceValues").path("RP-RR-EVIDENCE").get(0).path("instanceId").asString());
	}
	@Test void modelCanTightenCardinalityWithoutRemovingExistingFactsInRelaxedMode() throws Exception {
		create(0, 0, 1);
		create(1, 0, 2);
		String url = "/api/v1/relationships/" + fixture.path("relations").get(0).path("id").asString();
		int version = data(get(url), null, 200).path("revision").asInt();
		ObjectNode patch = json.createObjectNode();
		patch.putObject("sourceCardinality").put("min", 0).put("max", 1);
		data(put("/api/v1/facts/constraint-mode"), json.createObjectNode().put("mode", "STRICT"), 200);
		data(patch(url).header("If-Match", version), patch, 409);
		data(put("/api/v1/facts/constraint-mode"), json.createObjectNode().put("mode", "RELAXED"), 200);
		data(patch(url).header("If-Match", version), patch, 200);
		JsonNode report = data(post("/api/v1/facts/check"), null, 200);
		assertTrue(report.path("warnings").toString().contains("CARDINALITY_OUT_OF_RANGE"));
		assertEquals(2, data(get("/api/v1/facts/export"), null, 200).path("relations").size());
	}
	@Test void missingRecordPropertiesCanBeReviewedAndRepaired() throws Exception {
		ObjectNode input = body(0, 0, 1);
		input.withObject("propertyValues").remove("RP-RR-ROLE");
		JsonNode created = data(post("/api/v1/facts/relation-records"), input, 200);
		assertTrue(created.path("warnings").toString().contains("PROPERTY_REQUIRED_MISSING"));
		assertTrue(data(get("/api/v1/facts/graph/index"), null, 200).toString().contains("DEVIATION"));
		ObjectNode patch = json.createObjectNode();
		patch.putObject("propertyValues").put("RP-RR-ROLE", "DIRECTOR");
		data(patch("/api/v1/facts/relation-records/" + created.path("recordId").asString()), patch, 200);
		assertFalse(data(get("/api/v1/facts/graph/index"), null, 200).toString().contains("DEVIATION"));
	}
	@Test void recordConditionsMustMatchOneRecordAndPathsDoNotMultiply() throws Exception {
		create(0, 0, 1); create(1, 0, 1);
		ObjectNode query = json.createObjectNode().put("mode", "PATHS").put("source", instances.get(0)).put("target", instances.get(1));
		assertEquals(1, data(post("/api/v1/facts/graph/query"), query, 200).path("paths").size());
		var filters = query.putArray("relationFilters");
		filters.addObject().put("property", "RP-RR-ROLE").put("operator", "EQ").put("value", "DIRECTOR");
		filters.addObject().put("property", "RP-RR-DATE").put("operator", "EQ").put("value", "2025-01-01");
		assertFalse(data(post("/api/v1/facts/graph/query"), query, 200).path("found").asBoolean());
		((ObjectNode) filters.get(0)).put("value", "ADVISOR");
		JsonNode result = data(post("/api/v1/facts/graph/query"), query, 200);
		assertTrue(result.path("found").asBoolean()); assertEquals(1, result.path("edges").get(0).path("matchedRecordCount").asInt()); assertEquals(2, result.path("edges").get(0).path("visibleRecordCount").asInt());
	}
	@Test void idempotencyUpdateAndDeletionPreserveIdentityAndHistory() throws Exception {
		ObjectNode input = body(0, 0, 1); String key = UUID.randomUUID().toString(); long before = revision();
		JsonNode first = data(post("/api/v1/facts/relation-records").header("Idempotency-Key", key), input, 200);
		JsonNode retried = data(post("/api/v1/facts/relation-records").header("Idempotency-Key", key).header("If-Match", before), input, 200);
		assertEquals(first.path("recordId"), retried.path("recordId")); assertEquals(before + 1, revision());
		JsonNode second = create(1, 0, 1); String id = first.path("recordId").asString();
		ObjectNode patch = json.createObjectNode(); patch.putObject("propertyValues").put("RP-RR-VALUE", 40);
		JsonNode updated = data(patch("/api/v1/facts/relation-records/" + id), patch, 200); assertEquals(id, updated.path("recordId").asString());
		data(delete("/api/v1/facts/relation-records/" + id), null, 200); assertEquals(1, data(get("/api/v1/facts/graph"), null, 200).path("edges").get(0).path("recordCount").asInt());
		data(delete("/api/v1/facts/relation-records/" + second.path("recordId").asString()), null, 200); assertEquals(0, data(get("/api/v1/facts/graph"), null, 200).path("edges").size());
		assertEquals(3, data(get("/api/v1/facts/relation-records/" + id + "/history"), null, 200).path("items").size());
	}
	@Test void modelSchemaRoundTripsWithStablePropertyIdsAndDistinctTargetCardinality() throws Exception {
		String type = fixture.path("relations").get(0).path("id").asString();
		ObjectNode definition = (ObjectNode) data(get("/api/v1/relationships/" + type), null, 200);
		definition.withObject("sourceCardinality").put("max", 1);
		data(patch("/api/v1/relationships/" + type).header("If-Match", definition.path("revision").asInt()), definition, 200);
		JsonNode first = create(0, 0, 1); create(1, 0, 1);
		data(put("/api/v1/facts/constraint-mode"), json.createObjectNode().put("mode", "STRICT"), 200);
		data(post("/api/v1/facts/relation-records"), body(0, 0, 2), 422);
		ObjectNode schema = (ObjectNode) definition.path("recordSchema").deepCopy(); ((ObjectNode) schema.path("attributes").get(3)).put("name", "改名后的数值");
		ObjectNode patch = json.createObjectNode(); patch.set("recordSchema", schema);
		data(patch("/api/v1/relationships/" + type).header("If-Match", 2), patch, 200);
		assertEquals(20, data(get("/api/v1/facts/relation-records/" + first.path("recordId").asString()), null, 200).path("propertyValues").path("RP-RR-VALUE").asInt());
		assertEquals(1, data(get("/api/v1/facts/instances/" + instances.get(0)), null, 200).path("referenceValues").path("关联主体").size());
	}
	@Test void exportAndRestoreKeepRecordsIdsPropertiesAndReferences() throws Exception {
		ObjectNode input = body(0, 0, 1); input.putObject("referenceLinks").putArray("RP-RR-EVIDENCE").add(instances.get(3));
		JsonNode first = data(post("/api/v1/facts/relation-records"), input, 200); create(1, 0, 1);
		JsonNode exported = data(get("/api/v1/facts/export"), null, 200);
		facts.write(null, state -> { state.putArray("instances"); state.putArray("relationInstances"); return null; });
		assertFalse(exported.at("/relations/0").has("domainId"));
		assertFalse(data(get("/api/v1/relationships/" + first.path("relationTypeRef").asString()),null,200).has("domainId"));
		((ObjectNode)exported.at("/relations/0")).put("domainId", "retired");
		JsonNode restored = data(post("/api/v1/facts/import"), exported, 200); assertEquals("ACCEPTED", restored.path("result").asString(), restored.toString());
		JsonNode record = data(get("/api/v1/facts/relation-records/" + first.path("recordId").asString()), null, 200);
		assertFalse(record.has("domainId"));
		assertEquals(first.path("recordRevision"),record.path("recordRevision"));
		assertFalse(data(get("/api/v1/facts/relation-records/" + first.path("recordId").asString() + "/history"),null,200).path("items").isEmpty());
		assertEquals(first.path("propertyValues"), record.path("propertyValues")); assertEquals(first.path("referenceLinks"), record.path("referenceLinks"));
		JsonNode graph = data(get("/api/v1/facts/graph"), null, 200); assertEquals(1, graph.path("edges").size()); assertEquals(2, graph.path("edges").get(0).path("recordCount").asInt());
	}
	@Test void typedDatesAndFieldReferencesRoundTripAndRejectInvalidValues() throws Exception {
		String relationId = fixture.path("relations").get(0).path("id").asString();
		ObjectNode definition = (ObjectNode) data(get("/api/v1/relationships/" + relationId), null, 200);
		ObjectNode schema = (ObjectNode) definition.path("recordSchema").deepCopy();
		ObjectNode field = schema.withArray("attributes").addObject().put("id", "RP-RR-FIELD").put("name", "所选字段").put("dataType", "FieldReference").put("required", true).put("nullable", false);
		field.putObject("cardinality").put("min", 1).put("max", 1);
		field.putObject("fieldReference").put("scope", "TARGET").putArray("dataTypes").add("String");
		ObjectNode date = schema.withArray("attributes").addObject().put("id", "RP-RR-LOCAL-DATE").put("name", "日期").put("dataType", "Date").put("required", true).put("nullable", false);
		date.putObject("cardinality").put("min", 1).put("max", 1);
		ObjectNode patch = json.createObjectNode(); patch.set("recordSchema", schema);
		JsonNode saved = data(patch("/api/v1/relationships/" + relationId).header("If-Match", definition.path("revision").asInt()), patch, 200);
		JsonNode attributes = saved.at("/recordSchema/attributes");
		assertEquals("Reference", attributes.get(attributes.size()-2).path("dataType").asString());
		assertEquals("DateTime", attributes.get(attributes.size()-1).path("dataType").asString());
		assertEquals("DATE_ONLY", attributes.get(attributes.size()-1).path("timeZonePolicy").asString());
		JsonNode catalog = data(get("/api/v1/object-model/field-catalog"), null, 200);
		JsonNode owner = catalog.path("objects").valueStream().filter(type -> "OBJ-RR-ENTITY".equals(type.path("id").asString()) && !type.path("historical").asBoolean()).findFirst().orElseThrow();
		ObjectNode input = body(0, 0, 1), values = input.withObject("propertyValues");
		values.put("RP-RR-LOCAL-DATE", "2024-02-29");
		values.putObject("RP-RR-FIELD").put("ownerKey", owner.path("elementKey").asString()).put("ownerRevision", owner.path("revision").asInt()).put("memberId", "ATTR-RR-CODE");
		JsonNode record = data(post("/api/v1/facts/relation-records"), input, 200);
		assertEquals(values.path("RP-RR-FIELD"), record.path("propertyValues").path("RP-RR-FIELD"));
		ObjectNode description = json.createObjectNode().put("valueSemantics", "固定版本仍可解析");
		data(patch("/api/v1/object-types/OBJ-RR-ENTITY/attributes/ATTR-RR-CODE"), description, 200);
		ObjectNode historic = body(1, 0, 1);
		historic.withObject("propertyValues").put("RP-RR-LOCAL-DATE", "2024-03-01");
		historic.withObject("propertyValues").set("RP-RR-FIELD", values.path("RP-RR-FIELD"));
		data(post("/api/v1/facts/relation-records"), historic, 200);
		ObjectNode refreshedRelation = (ObjectNode) data(get("/api/v1/relationships/" + relationId), null, 200);
		ObjectNode unchangedSchema = json.createObjectNode(); unchangedSchema.set("recordSchema", refreshedRelation.path("recordSchema").deepCopy());
		data(patch("/api/v1/relationships/" + relationId).header("If-Match", refreshedRelation.path("revision").asInt()), unchangedSchema, 200);
		JsonNode exportedModel = data(get("/api/v1/object-model/export"), null, 200);
		long modelVersion = data(get("/api/v1/object-model/field-catalog"), null, 200).path("version").asLong();
			JsonNode importedModel = data(put("/api/v1/object-model/import").header("If-Match", modelVersion), exportedModel, 200);
			assertTrue(importedModel.path("relationCount").asInt() >= 1);
		ObjectNode invalid = body(1, 0, 1); invalid.withObject("propertyValues").put("RP-RR-LOCAL-DATE", "2025-02-29");
		invalid.withObject("propertyValues").set("RP-RR-FIELD", values.path("RP-RR-FIELD"));
		data(post("/api/v1/facts/relation-records"), invalid, 422);
		invalid.withObject("propertyValues").put("RP-RR-LOCAL-DATE", "2025-02-28");
		invalid.withObject("propertyValues").withObject("RP-RR-FIELD").put("memberId", "ATTR-RR-TARGETS");
		data(post("/api/v1/facts/relation-records"), invalid, 422);
	}
	@Test void objectFieldsEnforceNewDatetimePolicyAndCanReferToRelationAttributes() throws Exception {
		ObjectNode time = json.createObjectNode().put("id", "ATTR-RR-WHEN").put("name", "when").put("dataType", "DateTime").put("required", false).put("nullable", true);
		time.putObject("cardinality").put("min", 0).put("max", 1);
		assertEquals("OFFSET_REQUIRED", data(post("/api/v1/object-types/OBJ-RR-ENTITY/attributes"), time, 200).path("timeZonePolicy").asString());
		ObjectNode field = json.createObjectNode().put("id", "ATTR-RR-SELECTED").put("name", "selected").put("dataType", "Reference").put("required", false).put("nullable", true);
		field.putObject("cardinality").put("min", 0).put("max", 1);
		field.putObject("fieldReference").put("scope", "ANY").putArray("dataTypes").add("Decimal");
		data(post("/api/v1/object-types/OBJ-RR-ENTITY/attributes"), field, 200);
		JsonNode catalog = data(get("/api/v1/object-model/field-catalog"), null, 200);
		JsonNode relation = catalog.path("relations").valueStream().filter(item -> "REL-RR-LINK".equals(item.path("id").asString()) && !item.path("historical").asBoolean()).findFirst().orElseThrow();
		ObjectNode input = json.createObjectNode().put("objectTypeRef", "OBJ-RR-ENTITY").put("displayName", "样例主体");
		ObjectNode values = input.putObject("propertyValues").put("code", "NEW").put("when", "2026-12-16T09:30:00+08:00");
		values.putObject("selected").put("ownerKey", relation.path("elementKey").asString()).put("ownerRevision", relation.path("revision").asInt()).put("memberId", "RP-RR-VALUE");
		JsonNode created = data(post("/api/v1/facts/instances"), input, 200);
		assertEquals(values.path("selected"), created.path("propertyValues").path("selected"));
		values.put("code", "INVALID").put("when", "2026-12-16T09:30:00");
		data(post("/api/v1/facts/instances"), input, 422);
	}
	private ObjectNode body(int record, int source, int target) { ObjectNode input = (ObjectNode) fixture.path("records").get(record).deepCopy(); input.put("sourceInstanceId", instances.get(source)); input.put("targetInstanceId", instances.get(target)); return input; }
	private JsonNode create(int record, int source, int target) throws Exception { return data(post("/api/v1/facts/relation-records"), body(record, source, target), 200); }
	private long revision() { return facts.read(state -> state.path("revision").asLong()); }
	private JsonNode data(MockHttpServletRequestBuilder request, JsonNode body, int status) throws Exception {
		request.header("X-Xiyuan-Role", "MODELER");
		if (!"GET".equals(request.buildRequest(new org.springframework.mock.web.MockServletContext()).getMethod()) && request.buildRequest(new org.springframework.mock.web.MockServletContext()).getHeader("If-Match") == null) request.header("If-Match", revision());
		if (body != null) request.contentType(APPLICATION_JSON).content(body.toString());
		var response = http.perform(request).andReturn().getResponse(); assertEquals(status, response.getStatus(), response.getContentAsString(java.nio.charset.StandardCharsets.UTF_8));
		return json.readTree(response.getContentAsString(java.nio.charset.StandardCharsets.UTF_8)).path("data");
	}
}
