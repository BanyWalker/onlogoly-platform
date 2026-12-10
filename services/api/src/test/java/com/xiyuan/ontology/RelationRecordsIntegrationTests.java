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
		facts.write(null, state -> { state.putArray("instances"); state.putArray("relationInstances"); state.putArray("records"); return null; });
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
		JsonNode restored = data(post("/api/v1/facts/import"), exported, 200); assertEquals("ACCEPTED", restored.path("result").asString(), restored.toString());
		JsonNode record = data(get("/api/v1/facts/relation-records/" + first.path("recordId").asString()), null, 200);
		assertEquals(first.path("propertyValues"), record.path("propertyValues")); assertEquals(first.path("referenceLinks"), record.path("referenceLinks"));
		JsonNode graph = data(get("/api/v1/facts/graph"), null, 200); assertEquals(1, graph.path("edges").size()); assertEquals(2, graph.path("edges").get(0).path("recordCount").asInt());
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
