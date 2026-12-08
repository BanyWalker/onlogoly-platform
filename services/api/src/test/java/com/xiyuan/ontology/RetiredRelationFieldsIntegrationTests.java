package com.xiyuan.ontology;

import java.nio.file.Path;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import com.xiyuan.ontology.modeling.ModelingReadFacade;
import com.xiyuan.ontology.modeling.codec.ModelJsonCodec;
import com.xiyuan.ontology.modeling.storage.ModelStorage;
import com.xiyuan.ontology.objectfact.storage.FactStorage;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ObjectNode;
import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.http.MediaType.APPLICATION_JSON;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;

@SpringBootTest(properties = { "logging.level.root=WARN", "debug=false", "xiyuan.rules.seed-demo=false" })
@AutoConfigureMockMvc
class RetiredRelationFieldsIntegrationTests {
	private static final Path WORKSPACE = Path.of("target/test-workspaces/retired-fields-" + UUID.randomUUID()).toAbsolutePath();
	@DynamicPropertySource static void workspace(DynamicPropertyRegistry registry) { registry.add("xiyuan.workspace.dir", WORKSPACE::toString); }
	@Autowired MockMvc http;
	@Autowired ModelStorage models;
	@Autowired FactStorage facts;
	@Autowired ModelingReadFacade facade;
	private final JsonMapper json = JsonMapper.builder().build();
	private final ModelJsonCodec codec = new ModelJsonCodec();

	@Test void oldDefinitionsRemainReadableWithoutReactivatingRemovedSemanticsAndNormalEditsPreserveArchive() throws Exception {
		String source = "LegacySource", target = "LegacyTarget", relation = "LegacyLink";
		type(source); type(target); link(relation, source, target);
		models.write("ENV-OM-001", session -> {
			var old = session.objects().findById(source).orElseThrow();
			ObjectNode node = codec.json(old);
			node.putArray("relationRoles").addObject().put("relationRef", "missing-historical-relation").put("targetTypeRef", "missing-historical-target").put("roleId", "OLD");
			ObjectNode archived = node.deepCopy(); archived.remove(java.util.List.of("id", "revision"));
			session.revisions().append(new com.xiyuan.ontology.modeling.model.RevisionRecord(old.elementKey(), source, 0, "IMPORT", "legacy property-only snapshot", "test", java.time.Instant.now(), codec.properties(archived), java.util.Map.of()));
			session.objects().save(codec.definition(old.elementKey(), old.kind(), node));
			var existing = session.relations().findById(relation).orElseThrow();
			session.relations().save(codec.definition(existing.elementKey(), existing.kind(), codec.json(existing).put("rolePolicy", "BY_SOURCE_TYPE")));
			return null;
		});
		long version = modelVersion();
		JsonNode detail = data(get("/api/v1/object-types/" + source), null, 200);
		assertFalse(detail.has("relationRoles")); assertFalse(detail.path("effective").has("relationRoles"));
		assertFalse(data(get("/api/v1/relationships/" + relation), null, 200).has("rolePolicy"));
		for (var snapshot : java.util.List.of(facade.snapshot(), facade.ruleCatalog())) {
			for (JsonNode object : snapshot.path("objects")) assertFalse(object.has("relationRoles"));
			for (JsonNode link : snapshot.path("relations")) assertFalse(link.has("rolePolicy"));
		}
		assertEquals(version, modelVersion(), "Reading must not migrate stored definitions");
		assertTrue(facade.ruleCatalog().path("objects").valueStream().anyMatch(value -> source.equals(value.path("id").asString()) && value.path("historical").asBoolean() && value.path("revision").asInt() == 0), "Archived identities come from the revision envelope even for property-only snapshots");
		assertTrue(archivedObject(source).has("relationRoles"));
		assertEquals("BY_SOURCE_TYPE", archivedRelation(relation).path("rolePolicy").asString());
		ObjectNode rename = json.createObjectNode().put("name", "Ordinary edit");
		JsonNode updated = data(patch("/api/v1/object-types/" + source).header("If-Match", detail.path("revision").asInt()), rename, 200);
		assertFalse(updated.has("relationRoles")); assertTrue(archivedObject(source).has("relationRoles"));
		JsonNode unused = data(get("/api/v1/object-types/" + source + "/deletion-preview"), null, 200);
		assertFalse(unused.path("blockers").toString().contains("\"kind\":\"role\""));
		ObjectNode rawExport = (ObjectNode) data(get("/api/v1/object-model/export"), null, 200);
		assertTrue(rawExport.path("objects").valueStream().anyMatch(value -> source.equals(value.path("id").asString()) && value.has("relationRoles")));
	}

	@Test void removedModelFieldsAreRejectedBeforeAnyCommit() throws Exception {
		type("RejectedSource"); type("RejectedTarget"); link("RejectedLink", "RejectedSource", "RejectedTarget");
		long version = modelVersion();
		ObjectNode create = typeBody("ShouldNotExist"); create.putArray("relationRoles");
		assertEquals("FIELD_REMOVED", response(post("/api/v1/object-types"), create, 400).path("code").asString());
		assertEquals("FIELD_REMOVED", response(patch("/api/v1/object-types/RejectedSource").header("If-Match", 1), json.createObjectNode().set("relationRoles", json.createArrayNode()), 400).path("code").asString());
		ObjectNode legacy = linkBody("ShouldNotExistLink", "RejectedSource", "RejectedTarget").put("rolePolicy", "BY_SOURCE_TYPE");
		assertEquals("FIELD_REMOVED", response(post("/api/v1/relationships"), legacy, 400).path("code").asString());
		assertEquals("FIELD_REMOVED", response(patch("/api/v1/relationships/RejectedLink").header("If-Match", 1), json.createObjectNode().put("rolePolicy", "NONE"), 400).path("code").asString());
		ObjectNode properties = linkBody("RejectedProperties", "RejectedSource", "RejectedTarget");
		properties.putArray("properties");
		assertEquals("FIELD_REMOVED", response(post("/api/v1/relationships"), properties, 400).path("code").asString());
		assertEquals("FIELD_REMOVED", response(patch("/api/v1/relationships/RejectedLink").header("If-Match", 1), properties, 400).path("code").asString());
		assertEquals(version, modelVersion());
	}

	@Test void retiredRelationPropertiesAreInactiveAndEdgePropertyWritesAreAtomicRejections() throws Exception {
		type("PropertySource"); type("PropertyTarget"); link("PropertyLink", "PropertySource", "PropertyTarget");
		models.write("ENV-OM-001", session -> {
			var old = session.relations().findById("PropertyLink").orElseThrow();
			ObjectNode definition = codec.json(old);
			definition.putArray("properties").addObject().put("id", "OldRequired").put("name", "old").put("dataType", "String").put("required", true);
			session.relations().save(codec.definition(old.elementKey(), old.kind(), definition));
			return null;
		});
		long version = modelVersion();
		assertFalse(data(get("/api/v1/relationships/PropertyLink"), null, 200).has("properties"));
		assertFalse(data(get("/api/v1/facts/object-types"), null, 200).path("relations").valueStream().anyMatch(value -> value.has("properties")));
		assertEquals(version, modelVersion());
		String source = instance("PropertySource", "source"), target = instance("PropertyTarget", "target");
		ObjectNode body = json.createObjectNode();
		ObjectNode edge = body.putArray("relationOps").addObject().put("op", "add").put("relationTypeRef", "PropertyLink").put("targetInstanceId", target);
		edge.putObject("propertyValues").put("old", "retired");
		long revision = factRevision();
		assertEquals("OF_FIELD_REMOVED", response(patch("/api/v1/facts/instances/" + source).header("If-Match", revision), body, 400).path("code").asString());
		assertEquals(revision, factRevision());
		ObjectNode imported = json.createObjectNode().put("schemaVersion", "1.0").put("kind", "instance-topology").put("sourceRef", "test");
		imported.putArray("instances");
		imported.putArray("relations").addObject().put("relationTypeRef", "PropertyLink").put("sourceKey", "source").put("targetKey", "target").putObject("propertyValues");
		assertEquals("OF_FIELD_REMOVED", response(post("/api/v1/facts/import").header("If-Match", revision), imported, 400).path("code").asString());
		assertEquals(revision, factRevision(), "Rejected imports must not write data or operation records");
		edge.remove("propertyValues");
		data(patch("/api/v1/facts/instances/" + source).header("If-Match", revision), body, 200);
		facts.write(null, state -> {
			state.path("relationInstances").valueStream().filter(value -> source.equals(value.path("sourceInstanceId").asString())).map(value -> (ObjectNode) value).forEach(value -> value.putObject("propertyValues").put("old", "historical"));
			return null;
		});
		JsonNode detail = data(get("/api/v1/facts/instances/" + source), null, 200);
		assertFalse(detail.path("outbound").get(0).has("propertyValues"));
		for (JsonNode value : data(get("/api/v1/facts/graph"), null, 200).path("edges")) assertFalse(value.has("propertyValues"));
		data(patch("/api/v1/relationships/PropertyLink").header("If-Match", 1), json.createObjectNode().put("name", "Plain link"), 200);
		assertTrue(archivedRelation("PropertyLink").has("properties"), "Legacy storage stays readable without running old validation");
	}

	@Test void ordinaryInstanceLinksNeedNoSpecialRoleAndOldEdgeMetadataIsNotExposedOrRewritten() throws Exception {
		type("FactSource"); type("FactTarget"); link("FactLink", "FactSource", "FactTarget");
		String source = instance("FactSource", "source"), target = instance("FactTarget", "target");
		ObjectNode body = json.createObjectNode();
		body.putArray("relationOps").addObject().put("op", "add").put("relationTypeRef", "FactLink").put("targetInstanceId", target);
		data(patch("/api/v1/facts/instances/" + source).header("If-Match", factRevision()), body, 200);
		facts.write(null, state -> { ((ObjectNode) state.path("relationInstances").get(0)).put("roleId", "OLD").put("roleName", "Historical role"); return null; });
		long revision = factRevision();
		JsonNode detail = data(get("/api/v1/facts/instances/" + source), null, 200);
		assertFalse(detail.path("outbound").get(0).has("roleId")); assertFalse(detail.path("outbound").get(0).has("roleName"));
		for (JsonNode edge : data(get("/api/v1/facts/graph"), null, 200).path("edges")) assertFalse(edge.has("roleId"));
		assertEquals(revision, factRevision());
		assertEquals("OLD", facts.read(state -> state.path("relationInstances").get(0).path("roleId").asString()));
		((ObjectNode) body.path("relationOps").get(0)).put("roleId", "NEW");
		assertEquals("OF_FIELD_REMOVED", response(patch("/api/v1/facts/instances/" + source).header("If-Match", revision), body, 400).path("code").asString());
		assertEquals(revision, factRevision(), "Rejected role writes must not mutate facts");
	}

	private ObjectNode archivedObject(String id) { return models.read("ENV-OM-001", session -> codec.json(session.objects().findById(id).orElseThrow())); }
	private ObjectNode archivedRelation(String id) { return models.read("ENV-OM-001", session -> codec.json(session.relations().findById(id).orElseThrow())); }
	private long modelVersion() { return models.read("ENV-OM-001", session -> session.metadata().commitVersion()); }
	private long factRevision() { return facts.read(state -> state.path("revision").asLong()); }
	private String instance(String id, String code) throws Exception {
		ObjectNode body = json.createObjectNode().put("objectTypeRef", id).put("displayName", code); body.putObject("propertyValues").put("code", code);
		return data(post("/api/v1/facts/instances"), body, 200).path("instanceId").asString();
	}
	private void type(String id) throws Exception { data(post("/api/v1/object-types"), typeBody(id), 200); }
	private ObjectNode typeBody(String id) throws Exception {
		String domain = data(get("/api/v1/domains"), null, 200).get(0).path("domainId").asString();
		ObjectNode body = json.createObjectNode().put("id", id).put("name", id).put("definition", "test type").put("domainId", domain);
		body.putArray("attributes").addObject().put("id", id + "-Code").put("name", "code").put("dataType", "String").put("required", true).put("nullable", false).putObject("cardinality").put("min", 1).put("max", 1);
		body.putObject("identitySpec").put("mode", "SINGLE").putArray("attributes").add(id + "-Code"); return body;
	}
	private void link(String id, String source, String target) throws Exception { data(post("/api/v1/relationships"), linkBody(id, source, target), 200); }
	private ObjectNode linkBody(String id, String source, String target) {
		return json.createObjectNode().put("id", id).put("name", id).put("sourceType", source).put("targetType", target);
	}
	private JsonNode data(MockHttpServletRequestBuilder request, JsonNode body, int status) throws Exception { return response(request, body, status).path("data"); }
	private JsonNode response(MockHttpServletRequestBuilder request, JsonNode body, int status) throws Exception {
		request.header("X-Xiyuan-Role", "MODELER"); if (body != null) request.contentType(APPLICATION_JSON).content(body.toString());
		var result = http.perform(request).andReturn().getResponse(); assertEquals(status, result.getStatus(), result.getContentAsString());
		return json.readTree(result.getContentAsString());
	}
}
