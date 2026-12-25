package com.xiyuan.ontology;

import java.nio.file.Path;
import java.util.UUID;
import java.util.concurrent.*;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import com.xiyuan.ontology.modeling.ModelReferenceCoordinator;
import com.xiyuan.ontology.modeling.service.ModelingService;
import com.xiyuan.ontology.objectfact.service.FactCommands;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ObjectNode;
import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.http.MediaType.APPLICATION_JSON;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;

@SpringBootTest(properties = { "logging.level.root=WARN", "xiyuan.rules.seed-demo=false" })
@AutoConfigureMockMvc
class TypeInheritanceIntegrationTests {
	private static final Path WORKSPACE = Path.of("target/test-workspaces/inheritance-" + UUID.randomUUID()).toAbsolutePath();
	@DynamicPropertySource static void workspace(DynamicPropertyRegistry registry) { registry.add("xiyuan.workspace.dir", WORKSPACE::toString); }
	@Autowired MockMvc http;
	@Autowired ModelingService models;
	@Autowired FactCommands facts;
	@Autowired com.xiyuan.ontology.rulemodel.storage.RuleStorage rules;
	@Autowired com.xiyuan.ontology.eventmodel.storage.EventModelStore events;
	@Autowired com.xiyuan.ontology.modeling.ModelingReadFacade catalog;
	private final JsonMapper json = JsonMapper.builder().build();

	@Test void wholeObjectAttributeEditsPreserveMetadataAndReferenceNamesAreIndependentOfPredicates() throws Exception {
		type("M-Source", false, "", true); type("M-Target", false, "", true);
		ObjectNode relation = node("{\"id\":\"M-Link\",\"name\":\"关联\",\"sourceType\":\"M-Source\",\"targetType\":\"M-Target\"}");
		call(post("/api/v1/relationships"), relation, 200);
		ObjectNode attribute = node("{\"id\":\"M-Address\",\"name\":\"来源\",\"dataType\":\"String\",\"logicalType\":\"URI\",\"valueFormat\":\"uri\",\"businessRequirement\":\"有则填\",\"cardinality\":{\"min\":0,\"max\":1}}");
		call(post("/api/v1/object-types/M-Source/attributes"), attribute, 200);
		ObjectNode reference = node("{\"id\":\"M-Reference\",\"name\":\"关联对象\",\"dataType\":\"Reference\",\"referenceTarget\":[\"M-Target\"],\"relationRef\":\"M-Link\",\"cardinality\":{\"min\":0,\"max\":\"N\"}}");
		call(post("/api/v1/object-types/M-Source/attributes"), reference, 200);
		JsonNode original = call(get("/api/v1/object-types/M-Source"), null, 200).path("data");
		ObjectNode update = json.createObjectNode();
		var attrs = update.putArray("attributes");
		for (JsonNode value : original.path("attributes")) {
			ObjectNode copy = (ObjectNode) value.deepCopy();
			if (copy.path("id").asString().equals("M-Address")) copy.remove(java.util.List.of("logicalType", "valueFormat", "businessRequirement"));
			if (copy.path("id").asString().equals("M-Reference")) copy.put("name", "目标清单");
			attrs.add(copy);
		}
		JsonNode changed = call(patch("/api/v1/object-types/M-Source").header("If-Match", original.path("revision").asInt()), update, 200).path("data");
		JsonNode saved = changed.path("attributes").valueStream().filter(a -> a.path("id").asString().equals("M-Address")).findFirst().orElseThrow();
		assertEquals("URI", saved.path("logicalType").asString());
		assertEquals("uri", saved.path("valueFormat").asString());
		assertEquals("有则填", saved.path("businessRequirement").asString());
		assertTrue(changed.path("attributes").valueStream().anyMatch(a -> a.path("id").asString().equals("M-Reference") && a.path("name").asString().equals("目标清单")));
		JsonNode unchanged = call(get("/api/v1/relationships/M-Link"), null, 200).path("data");
		assertEquals("关联", unchanged.path("name").asString()); assertEquals(1, unchanged.path("revision").asInt());
		type("M-Child", false, "M-Source", false);
		JsonNode child = call(get("/api/v1/object-types/M-Child"), null, 200).path("data").path("effective");
		assertTrue(child.path("attributes").valueStream().anyMatch(a -> a.path("name").asString().equals("目标清单") && a.path("inherited").asBoolean()));
	}

	@Test void inheritedDocumentContentKeepsNewlinesAndUsesItsTitleWithoutADuplicateDisplayField() throws Exception {
		ObjectNode document = typeBody("C-Document", false, "", true);
		ObjectNode title = document.withArray("attributes").addObject().put("id", "C-Title").put("name", "标题").put("dataType", "String").put("displayAsName", true);
		title.putObject("cardinality").put("min", 0).put("max", 1);
		ObjectNode content = document.withArray("attributes").addObject().put("id", "C-Content").put("name", "资料内容").put("dataType", "String").put("textFormat", "multiline");
		content.putObject("cardinality").put("min", 0).put("max", 1);
		call(post("/api/v1/object-types"), document, 200);
		type("C-Report", false, "C-Document", false);
		JsonNode effective = call(get("/api/v1/object-types/C-Report"), null, 200).path("data").path("effective");
		assertTrue(effective.path("attributes").valueStream().anyMatch(a -> a.path("name").asString().equals("资料内容") && a.path("inherited").asBoolean() && a.path("textFormat").asString().equals("multiline")));
		String body = "第一段原文\n第二段 <原始标记>\n".repeat(500);
		ObjectNode fact = instance("C-Report", "report");
		fact.withObject("propertyValues").put("标题", "公司研究原文").put("资料内容", body);
		String id = call(post("/api/v1/facts/instances"), fact, 200).path("data").path("instanceId").asString();
		JsonNode detail = call(get("/api/v1/facts/instances/" + id), null, 200).path("data");
		assertEquals(body, detail.path("propertyValues").path("资料内容").asString());
		assertEquals("公司研究原文", detail.path("fullName").asString());
		assertEquals("report", detail.path("displayName").asString());
		assertFalse(detail.path("propertyValues").has("显示名称"));
		ObjectNode invalid = document.deepCopy();
		((ObjectNode) invalid.path("attributes").get(2)).put("dataType", "Decimal");
		call(patch("/api/v1/object-types/C-Document").header("If-Match", 1), invalid, 400);
		ObjectNode duplicate = typeBody("C-DuplicateName", false, "C-Document", false);
		duplicate.putArray("attributes").add(title.deepCopy().put("id", "C-OtherTitle").put("name", "其他标题"));
		call(post("/api/v1/object-types"), duplicate, 400);
		assertEquals(1, call(get("/api/v1/object-types/C-Document"), null, 200).path("data").path("revision").asInt());
	}

	@Test void inheritedSchemaIsReadOnlyProjectionAndParentRenameKeepsStableReference() throws Exception {
		type("I-Parent", true, "", true); type("I-Child", false, "I-Parent", false);
		JsonNode child = call(get("/api/v1/object-types/I-Child"), null, 200).path("data");
		assertTrue(child.path("attributes").isEmpty());
		assertEquals(1, child.path("effective").path("attributes").size());
		assertTrue(child.path("effective").path("attributes").get(0).path("inherited").asBoolean());
		assertEquals("I-Parent", child.path("effective").path("attributes").get(0).path("originTypeId").asString());
		call(patch("/api/v1/object-types/I-Parent").header("If-Match", 1), node("{\"id\":\"I-Renamed\"}"), 200);
		assertEquals("I-Renamed", call(get("/api/v1/object-types/I-Child"), null, 200).path("data").path("parentTypeId").asString());
		JsonNode attr = node("{\"id\":\"I-Duplicate\",\"name\":\"code\",\"dataType\":\"String\",\"required\":true,\"nullable\":false,\"cardinality\":{\"min\":1,\"max\":1}}");
		assertEquals("TYPE_ATTRIBUTE_OVERRIDE", call(post("/api/v1/object-types/I-Child/attributes"), attr, 400).path("code").asString());
		assertTrue(call(get("/api/v1/object-types/I-Child"), null, 200).path("data").path("attributes").isEmpty());
	}

	@Test void cyclesDepthAndParentRetirementAreRejectedAtomically() throws Exception {
		type("C-A", true, "", false); type("C-B", false, "C-A", false);
		assertEquals("TYPE_INHERITANCE_CYCLE", call(patch("/api/v1/object-types/C-A").header("If-Match", 1), node("{\"parentTypeId\":\"C-B\"}"), 400).path("code").asString());
		assertEquals("TYPE_PARENT_RETIRED", call(patch("/api/v1/object-types/C-A").header("If-Match", 1), node("{\"lifecycle\":\"RETIRED\"}"), 400).path("code").asString());
		call(patch("/api/v1/object-types/C-B").header("If-Match", 1), node("{\"lifecycle\":\"RETIRED\"}"), 200);
		call(patch("/api/v1/object-types/C-A").header("If-Match", 1), node("{\"lifecycle\":\"RETIRED\"}"), 200);
		String parent = "";
		for (int i = 0; i < 8; i++) { type("Depth-" + i, true, parent, false); parent = "Depth-" + i; }
		ObjectNode ninth = typeBody("Depth-9", false, parent, false);
		assertEquals("TYPE_DEPTH_EXCEEDED", call(post("/api/v1/object-types"), ninth, 400).path("code").asString());
	}

	@Test void abstractInstancesAndDuplicateIdentityAcrossSiblingTypesAreRejected() throws Exception {
		type("F-Party", true, "", true); type("F-Company", false, "F-Party", false); type("F-Person", false, "F-Party", false);
		assertEquals("ABSTRACT_TYPE_NOT_INSTANTIABLE", call(post("/api/v1/facts/instances"), instance("F-Party", "abstract"), 422).path("details").get(0).path("rule").asString());
		call(post("/api/v1/facts/instances"), instance("F-Company", "same-party"), 200);
		JsonNode duplicate = call(post("/api/v1/facts/instances"), instance("F-Person", "same-party"), 422);
		assertTrue(duplicate.path("details").toString().contains("IDENTITY_DUPLICATE"));
		assertEquals(0, call(get("/api/v1/facts/instances").param("type", "F-Party"), null, 200).path("data").path("total").asInt());
		assertEquals(1, call(get("/api/v1/facts/instances").param("type", "F-Party").param("includeSubtypes", "true"), null, 200).path("data").path("total").asInt());
		JsonNode preview = call(get("/api/v1/object-types/F-Company/deletion-preview"), null, 200).path("data");
		assertFalse(preview.path("canDelete").asBoolean()); assertEquals("facts", preview.path("blockers").get(0).path("kind").asString());
	}

	@Test void ordinaryLinksValidateSubtypeTargetsWithoutRelationProperties() throws Exception {
		type("R-Matter", true, "", true); type("R-Case", false, "R-Matter", false);
		type("R-Party", true, "", true); type("R-Company", false, "R-Party", false); type("R-Person", false, "R-Party", false);
		ObjectNode relation = node("{\"id\":\"R-Participates\",\"name\":\"参与方\",\"sourceType\":\"R-Matter\",\"targetType\":\"R-Party\",\"sourceCardinality\":{\"min\":0,\"max\":\"N\"},\"targetCardinality\":{\"min\":0,\"max\":\"N\"}}");
		call(post("/api/v1/relationships"), relation, 200);
		String source = createFact("R-Case", "case"), company = createFact("R-Company", "company");
		call(put("/api/v1/facts/constraint-mode").header("If-Match", factRevision()), json.createObjectNode().put("mode", "STRICT"), 200);
		assertRelationError(source, source, "RELATION_TYPE_MISMATCH");
		call(put("/api/v1/facts/constraint-mode").header("If-Match", factRevision()), json.createObjectNode().put("mode", "RELAXED"), 200);
		call(patch("/api/v1/facts/instances/" + source).header("If-Match", factRevision()), addEdge(company), 200);
		assertRelationError(source, company, "RELATION_DUPLICATE");
		assertFalse(call(get("/api/v1/relationships/R-Participates/deletion-preview"), null, 200).path("data").path("canDelete").asBoolean());
		JsonNode detail = call(get("/api/v1/facts/instances/" + source), null, 200).path("data");
		assertEquals(1, detail.path("outbound").size()); assertFalse(detail.path("outbound").get(0).has("roleId"));
		assertFalse(detail.path("outbound").get(0).has("propertyValues"));
	}

	@Test void deletionRechecksDependenciesAndOnlyUnusedDraftsCanBeRemoved() throws Exception {
		type("D-Parent", true, "", false);
		assertTrue(call(get("/api/v1/object-types/D-Parent/deletion-preview"), null, 200).path("data").path("canDelete").asBoolean());
		type("D-Child", false, "D-Parent", false);
		call(delete("/api/v1/object-types/D-Parent").param("mode", "delete").header("If-Match", 1), null, 409);
		call(delete("/api/v1/object-types/D-Child").param("mode", "delete").header("If-Match", 99), null, 409);
		call(delete("/api/v1/object-types/D-Child").param("mode", "delete").header("If-Match", 1), null, 200);
		call(get("/api/v1/object-types/D-Child"), null, 404);
		call(delete("/api/v1/object-types/D-Parent").param("mode", "delete").header("If-Match", 1), null, 200);
	}

	@Test void creationAndDeletionShareReferenceLockAndCannotLeaveDanglingFacts() throws Exception {
		type("Lock-Type", false, "", true);
		CountDownLatch entered = new CountDownLatch(1), release = new CountDownLatch(1);
		try (var executor = Executors.newFixedThreadPool(2)) {
			var create = executor.submit(() -> ModelReferenceCoordinator.read("ENV-OM-001", () -> {
				entered.countDown();
				try { if (!release.await(5, TimeUnit.SECONDS)) throw new IllegalStateException("timeout"); } catch (InterruptedException e) { throw new RuntimeException(e); }
				return facts.create(instanceUnchecked("Lock-Type", "locked"), "test", null);
			}));
			assertTrue(entered.await(5, TimeUnit.SECONDS));
			var remove = executor.submit(() -> models.deleteDraftObject("Lock-Type", 1));
			release.countDown(); assertNotNull(create.get(10, TimeUnit.SECONDS));
			ExecutionException rejected = assertThrows(ExecutionException.class, () -> remove.get(10, TimeUnit.SECONDS));
			assertInstanceOf(com.xiyuan.ontology.modeling.api.ApiException.class, rejected.getCause());
			assertEquals("Lock-Type", models.getObjectType("Lock-Type").path("id").asString());
		}
	}

	@Test void retainedReferencesInRulesAndEventsBlockDeletionIncludingStableKeys() throws Exception {
		type("Ref-Rule", false, "", false); type("Ref-Event", false, "", false);
		String key = "";
		for (JsonNode type : catalog.ruleCatalog().path("objects")) if ("Ref-Rule".equals(type.path("id").asString())) key = type.path("elementKey").asString();
		final String ownerKey = key;
		rules.write(state -> { state.withArray("resources").addObject().put("resourceKey", "Rule-Reference-Test").putObject("payload").putObject("typeRef").put("ownerKey", ownerKey); return null; });
		events.write(state -> { state.withArray("resources").addObject().put("resourceKey", "Event-Reference-Test").putObject("payload").put("objectTypeRef", "Ref-Event"); return null; });
		assertTrue(call(get("/api/v1/object-types/Ref-Rule/deletion-preview"), null, 200).path("data").path("blockers").toString().contains("rule"));
		assertTrue(call(get("/api/v1/object-types/Ref-Event/deletion-preview"), null, 200).path("data").path("blockers").toString().contains("event"));
		call(delete("/api/v1/object-types/Ref-Rule").param("mode", "delete").header("If-Match", 1), null, 409);
		call(delete("/api/v1/object-types/Ref-Event").param("mode", "delete").header("If-Match", 1), null, 409);
	}

	@Test void retirementPreservesReadsAndBlocksNewInstancesAndUsedStructuralChanges() throws Exception {
		type("Retired-Type", false, "", true);
		String instance = createFact("Retired-Type", "existing");
		call(patch("/api/v1/object-types/Retired-Type").header("If-Match", 1), node("{\"isAbstract\":true}"), 409);
		call(patch("/api/v1/object-types/Retired-Type").header("If-Match", 1), node("{\"lifecycle\":\"RETIRED\"}"), 200);
		call(get("/api/v1/facts/instances/" + instance), null, 200);
		assertEquals("TYPE_RETIRED", call(post("/api/v1/facts/instances"), instance("Retired-Type", "new"), 422).path("code").asString());
	}

	private void assertRelationError(String source, String target, String code) throws Exception {
		JsonNode response = call(patch("/api/v1/facts/instances/" + source).header("If-Match", factRevision()), addEdge(target), 422);
		assertTrue(response.path("details").toString().contains(code), response.toString());
	}
	private ObjectNode addEdge(String target) {
		ObjectNode body = json.createObjectNode(), edge = body.putArray("relationOps").addObject();
		edge.put("op", "add").put("relationTypeRef", "R-Participates").put("targetInstanceId", target);
		return body;
	}
	private long factRevision() throws Exception { return call(get("/api/v1/facts/instances"), null, 200).path("data").path("revision").asLong(); }
	private String createFact(String type, String code) throws Exception { return call(post("/api/v1/facts/instances"), instance(type, code), 200).path("data").path("instanceId").asString(); }
	private void type(String id, boolean abstractType, String parent, boolean identity) throws Exception { call(post("/api/v1/object-types"), typeBody(id, abstractType, parent, identity), 200); }
	private ObjectNode typeBody(String id, boolean abstractType, String parent, boolean identity) throws Exception {
		String domain = call(get("/api/v1/domains"), null, 200).path("data").get(0).path("domainId").asString();
		ObjectNode body = json.createObjectNode().put("id", id).put("name", id).put("definition", "test type").put("domainId", domain).put("isAbstract", abstractType).put("parentTypeId", parent);
		if (identity) {
			ObjectNode attr = body.putArray("attributes").addObject().put("id", id + "-Code").put("name", "code").put("dataType", "String").put("required", true).put("nullable", false);
			attr.putObject("cardinality").put("min", 1).put("max", 1);
			body.putObject("identitySpec").put("mode", "SINGLE").putArray("attributes").add(id + "-Code");
		}
		return body;
	}
	private ObjectNode instance(String type, String code) { return instanceUnchecked(type, code); }
	private ObjectNode instanceUnchecked(String type, String code) { ObjectNode body = json.createObjectNode().put("objectTypeRef", type).put("displayName", code); body.putObject("propertyValues").put("code", code); return body; }
	private ObjectNode node(String value) throws Exception { return (ObjectNode) json.readTree(value); }
	private JsonNode call(MockHttpServletRequestBuilder request, JsonNode body, int expected) throws Exception {
		request.header("X-Xiyuan-Role", "MODELER");
		if (body != null) request.contentType(APPLICATION_JSON).content(body.toString());
		var response = http.perform(request).andReturn().getResponse();
		assertEquals(expected, response.getStatus(), response.getContentAsString());
		return json.readTree(response.getContentAsString());
	}
}
