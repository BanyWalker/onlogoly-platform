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
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ObjectNode;
import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.http.MediaType.APPLICATION_JSON;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;

@SpringBootTest(properties = {"logging.level.root=WARN", "debug=false", "xiyuan.rules.seed-demo=false"})
@AutoConfigureMockMvc
class ClassificationInheritanceIntegrationTests {
	private static final Path WORKSPACE = Path.of("target/test-workspaces/classification-" + UUID.randomUUID()).toAbsolutePath();
	private static final String API = "/api/v1/facts/";
	@DynamicPropertySource static void workspace(DynamicPropertyRegistry registry) { registry.add("xiyuan.workspace.dir", WORKSPACE::toString); }
	@Autowired MockMvc http;
	@Autowired com.xiyuan.ontology.objectfact.storage.FactStorage facts;
	private final JsonMapper mapper = JsonMapper.builder().build();

	private JsonNode call(MockHttpServletRequestBuilder request, int expected) throws Exception {
		var response = http.perform(request.header("X-Xiyuan-Role", "MODELER").contentType(APPLICATION_JSON)).andReturn().getResponse();
		assertEquals(expected, response.getStatus(), response.getContentAsString());
		return mapper.readTree(response.getContentAsByteArray()).path("data");
	}

	private JsonNode write(MockHttpServletRequestBuilder request, JsonNode body, int expected) throws Exception {
		return call(request.header("If-Match", facts.snapshot().revision()).content(body.toString()), expected);
	}

	private void inherit(String type, boolean linked, int expected, String... dimensions) throws Exception {
		var body = mapper.createObjectNode().put("op", "inherit").put("objectTypeRef", type).put("linked", linked);
		var ids = body.putArray("ids");
		for (String id : dimensions) ids.add(id);
		write(post(API + "classifications"), body, expected);
	}

	private int count(String dim, String term, boolean children) throws Exception {
		return call(get(API + "instances").param("type","Dim-A").param("includeSubtypes", Boolean.toString(children))
				.param("dimensionId",dim).param("termId",term), 200).path("total").asInt();
	}

	@Test void optInIsPerEdgeAndAllWritesAndQueriesShareScope() throws Exception {
		JsonNode fixture = mapper.readTree(getClass().getResourceAsStream("/fix-classification.json"));
		String domain = call(get("/api/v1/domains"), 200).get(0).path("domainId").asString();
		for (JsonNode type : fixture.path("types"))
			call(post("/api/v1/object-types").content(((ObjectNode) type).put("domainId",domain).toString()), 200);
		var directory = mapper.createObjectNode().put("schemaVersion","2.0").put("kind","instance-topology").put("sourceRef","fixture");
		directory.putArray("instances");
		directory.putArray("relations");
		directory.set("classificationDimensions", fixture.path("classificationDimensions"));
		write(post(API + "import"), directory, 200);
		inherit("Dim-B", true, 400, "shared");
		inherit("Dim-A", true, 200, "shared");
		inherit("Dim-D", true, 400, "shared");
		inherit("Dim-C", true, 200, "shared", "second");
		inherit("Dim-B", true, 200, "shared");
		String secondId = "";
		for (JsonNode instance : fixture.path("instances")) {
			var created = write(post(API+"instances"), instance, 200);
			if ("Dim-B".equals(instance.path("objectTypeRef").asString())) secondId = created.path("instanceId").asString();
		}
		verifyTypeMappings(fixture, secondId);
		String path = API + "instances/" + secondId;
		assertEquals(fixture.at("/instances/1/classifications"), call(get(path),200).path("classifications"));
		assertEquals(1, count("shared","top",false));
		assertEquals(3, count("shared","top",true));
		assertEquals(0, count("shared",":missing",true));
		assertEquals(1, count("second",":missing",true));
		assertEquals(2, count("second","",true));
		var assign = mapper.createObjectNode().put("op","assign").put("id","second");
		assign.putObject("changes").putArray(secondId).add("first");
		write(post(API+"classifications"), assign, 400);
		assign.withObject("changes").putArray(secondId);
		write(post(API+"classifications"), assign, 400);
		var patch = mapper.createObjectNode();
		patch.putObject("classifications").putArray("shared").add("top");
		write(patch(path), patch, 400);
		patch.withObject("classifications").putArray("shared").add("right");
		write(patch(path), patch, 200);
		assertEquals(1, count("shared","left",true));
		assertEquals("right",call(get(path),200).at("/classifications/shared/0").asString());
		inherit("Dim-D", true, 200, "shared");
		assertEquals(1, count("shared",":missing",true));
		var rename = mapper.createObjectNode().put("op","configure").put("id","shared");
		rename.set("dimension", fixture.at("/classificationDimensions/0").deepCopy());
		((ObjectNode)rename.at("/dimension/terms/2")).put("name","更名");
		write(post(API+"classifications"), rename, 200);
		var before = call(get(API+"export"),200);
		inherit("Dim-B", false, 400, "shared");
		write(post(API+"classifications"), mapper.readTree("""
			{"op":"link","linked":false,"ids":["shared"]}
			"""), 400);
		call(patch("/api/v1/object-types/Dim-B").header("If-Match",1).content("""
			{"parentTypeId":"Dim-Root"}
			"""),409);
		var model = call(get("/api/v1/object-model/export"), 200);
		var parent = model.path("objects").valueStream().filter(o -> o.path("id").asString().equals("Dim-B")).findFirst().orElseThrow();
		((ObjectNode)parent).remove("parentTypeRef");
		call(put("/api/v1/object-model/import").header("If-Match", model.at("/meta/modelVersion").asLong()).content(model.toString()), 409);
		var bad = (ObjectNode) before.deepCopy();
		((ObjectNode) bad.at("/classificationDimensions/0")).putArray("inheritedTypeRefs").add("Dim-D");
		write(put(API+"import"), bad, 400);
		assertEquals(before,call(get(API+"export"),200));
		facts.write(null, state -> {
			state.putArray("instances"); state.putArray("relationInstances"); state.putArray("classificationDimensions");
			return null;
		});
		write(post(API+"import"), before, 200);
		assertEquals(before.path("classificationDimensions"), call(get(API+"object-types"),200).path("classificationDimensions"));
		assertEquals(3, count("shared","top",true));
		write(post(API+"check"), mapper.createObjectNode(), 200);
		inherit("Dim-D", false, 200, "shared");
		inherit("Dim-B", false, 400, "shared");
		patch.withObject("classifications").putArray("shared");
		write(patch(path), patch, 200);
		inherit("Dim-B", false, 200, "shared");
		assertTrue(call(get(path),200).path("classifications").has("local"));
		verifyBranchRestrictionsAndImport(path, secondId);
	}

	private void verifyBranchRestrictionsAndImport(String path, String instanceId) throws Exception {
		write(put(API+"constraint-mode"), mapper.createObjectNode().put("mode", "RELAXED"), 200);
		inherit("Dim-B", true, 200, "shared");
		inherit("Dim-D", true, 200, "shared");
		var restrict = mapper.createObjectNode().put("op","restrict").put("id","shared").put("objectTypeRef","Dim-B");
		restrict.putArray("roots").add("left");
		write(post(API+"classifications"), restrict, 200);
		var patch = mapper.createObjectNode();
		patch.putObject("classifications").putArray("shared").add("left");
		write(patch(path), patch, 200);
		var snapshot = call(get(API+"export"),200);
		var revision = facts.snapshot().revision();
		patch.withObject("classifications").putArray("shared").add("right");
		write(patch(path), patch, 400);
		var assign = mapper.createObjectNode().put("op","assign").put("id","shared");
		assign.putObject("changes").putArray(instanceId).add("right");
		write(post(API+"classifications"), assign, 400);
		restrict.putArray("roots").add("right");
		write(post(API+"classifications"), restrict, 400);
		restrict.put("objectTypeRef","Dim-D");
		write(post(API+"classifications"), restrict, 400);
		restrict.put("objectTypeRef","Dim-Root");
		write(post(API+"classifications"), restrict, 400);
		var bad = (ObjectNode)snapshot.deepCopy();
		((ObjectNode)bad.at("/classificationDimensions/0/links")).putArray(instanceId).add("right");
		write(put(API+"import"), bad, 400);
		((ObjectNode)bad.at("/classificationDimensions/0")).remove("branchRootsByType");
		write(put(API+"import"), bad, 400);
		((ObjectNode)bad.at("/classificationDimensions/0")).putObject("branchRootsByType");
		write(put(API+"import"), bad, 400);
		assertEquals(revision, facts.snapshot().revision());
		assertEquals(snapshot, call(get(API+"export"),200));
		assertEquals(5, write(put(API+"import"), snapshot, 200).path("classificationLinkCount").asInt());
		assertEquals(3, count("shared","top",true));
		assertEquals("left", call(get(path),200).at("/classifications/shared/0").asString());
		var batch = (ObjectNode) snapshot.deepCopy();
		var row = (ObjectNode)batch.at("/instances/0").deepCopy();
		row.remove("instanceId");
		row.put("instanceKey","new").put("objectTypeRef","Dim-D").putObject("propertyValues").put("code","new");
		batch.putArray("instances").add(row);
		var dim = (ObjectNode)batch.at("/classificationDimensions/0");
		batch.putArray("classificationDimensions").add(dim);
		dim.remove("branchRootsByType");
		dim.putObject("links").putArray("new").add("right");
		write(post(API+"import"), batch, 400);
		dim.putObject("links").putArray("new").add("left");
		row.set("classifications",patch.path("classifications"));
		var result = write(post(API+"import"),batch,200);
		assertEquals(1,result.path("classificationLinkCount").asInt());
		assertEquals(1,result.path("ignoredClassificationCount").asInt());
		assertTrue(result.path("warnings").toString().contains("classificationDimensions[].links"));
		assertEquals(4,count("shared","top",true));
		verifyMultipleBindings(path, instanceId);
		verifyBindingRangeChanges(instanceId);
		batch.remove("classificationDimensions");
		result = write(put(API+"import"),batch,200);
		assertEquals(0,result.path("classificationLinkCount").asInt());
		assertEquals(1,result.path("ignoredClassificationCount").asInt());
		assertFalse(call(get(API+"export"),200).at("/instances/0").has("classifications"));
	}

	private void verifyMultipleBindings(String path, String instanceId) throws Exception {
		String endpoint = API + "classifications";
		var add = mapper.createObjectNode().put("op","link").put("objectTypeRef","Dim-C").put("linked",true);
		add.putArray("ids").add("local");
		write(post(endpoint), add, 200);
		var other = call(get(API+"instances").param("type","Dim-C"),200).at("/items/0/instanceId").asString();
		var assign = mapper.createObjectNode().put("op","assign").put("id","local");
		assign.putObject("changes").putArray(other).add("localOnly");
		write(post(endpoint), assign, 200);
		add.put("linked",false).remove("objectTypeRef");
		write(post(endpoint), add, 400);
		var update = mapper.createObjectNode().put("op","bindings").put("id","local");
		update.putArray("objectTypeRefs").add("Dim-C").add("Dim-C");
		write(post(endpoint), update, 400);
		update.putArray("objectTypeRefs").add("Dim-C").add("unknown");
		write(post(endpoint), update, 400);
		assertTrue(call(get(path),200).path("classifications").has("local"));
		update.putArray("objectTypeRefs").add("Dim-C");
		write(post(endpoint), update, 200);
		assertFalse(call(get(path),200).path("classifications").has("local"));
		assertEquals("localOnly", call(get(API+"instances/"+other),200).at("/classifications/local/0").asString());
		assign.withObject("changes").putArray(instanceId).add("localOnly");
		write(post(endpoint), assign, 400);
		var saved = call(get(API+"export"),200);
		write(put(API+"import"), saved, 200);
		update.putArray("objectTypeRefs").add("Dim-B").add("Dim-C");
		write(post(endpoint), update, 200);
		assertEquals("localOnly",call(get(path),200).at("/classifications/local/0").asString());
		write(post(endpoint), add.put("objectTypeRef","Dim-C"), 200);
		assertFalse(call(get(API+"instances/"+other),200).path("classifications").has("local"));
		assertTrue(call(get(path),200).path("classifications").has("local"));

		// Independent roots in one hierarchy must not block each other's removal.
		var create = mapper.createObjectNode().put("op","create").put("id","multi");
		var definition = create.putObject("dimension").put("id","multi").put("name","多类型")
				.put("linked",true).put("leaf",false).put("multi",false).put("filter",true).put("summary",true);
		definition.putArray("terms");
		definition.putArray("objectTypeRefs").add("Dim-A").add("Dim-B");
		write(post(endpoint), create, 200);
		inherit("Dim-C", true, 200, "multi");
		inherit("Dim-D", true, 200, "multi");
		update.put("id","multi").putArray("objectTypeRefs").add("Dim-B");
		write(post(endpoint), update, 400);
		inherit("Dim-C", false, 200, "multi");
		write(post(endpoint), update, 200);
		inherit("Dim-D", false, 200, "multi");
	}

	private void verifyTypeMappings(JsonNode fixture, String example) throws Exception {
		String endpoint = API + "classifications";
		var edit = mapper.createObjectNode().put("op", "configure").put("id", "shared");
		edit.set("dimension", fixture.at("/classificationDimensions/0").deepCopy());
		var parent = (ObjectNode) edit.at("/dimension/terms/0");
		parent.put("linkedTypeRef", "unknown");
		write(post(endpoint), edit, 400);
		parent.put("linkedTypeRef", "Dim-B");
		var saved = write(post(endpoint), edit, 200);
		assertEquals("Dim-B", findDimension(saved, "shared").at("/terms/0/linkedTypeRef").asString());
		var rows = saved.path("classificationNodeStats");
		assertEquals(3, rows.size());
		assertEquals(3, rows.get(0).path("total").asInt());
		assertEquals(1, rows.get(0).path("count").asInt());
		assertEquals(example, rows.get(0).at("/examples/0").asString());
		assertEquals(rows, call(get(API + "object-types"), 200).path("classificationNodeStats"));
		assertEquals("Dim-B",findDimension(call(get(API+"export"),200),"shared").at("/terms/0/linkedTypeRef").asString());
		var requirements = parent.putArray("requirements");
		var rule = requirements.addObject().put("kind", "relation").put("ref", "unknown");
		write(post(endpoint), edit, 400);
		var fields = fixture.at("/types/0/attributes");
		rule.put("kind", "attribute").put("ref", fields.get(0).path("id").asString());
		requirements.add(rule.deepCopy());
		write(post(endpoint), edit, 400);
		requirements.remove(1);
		requirements.addObject().put("kind", "attribute").put("ref", fields.get(1).path("id").asString());
		var checked = write(post(endpoint), edit, 200).path("classificationNodeStats");
		assertEquals(1, checked.get(0).path("missingRules").size());
		assertEquals("[0]", checked.get(0).path("missingRules").path(example).toString());
		assertEquals(checked, call(get(API + "object-types"), 200).path("classificationNodeStats"));
		assertEquals(requirements, findDimension(call(get(API+"export"),200),"shared").at("/terms/0/requirements"));
		// A parent, its child and another dimension can all ask for the same inherited field.
		var child = (ObjectNode) edit.at("/dimension/terms/1");
		child.put("linkedTypeRef", "Dim-B").putArray("requirements").add(rule.deepCopy());
		write(post(endpoint), edit, 200);
		var another = mapper.createObjectNode().put("op", "configure").put("id", "local");
		another.set("dimension", fixture.at("/classificationDimensions/2").deepCopy());
		var otherTerm = (ObjectNode) another.at("/dimension/terms/0");
		otherTerm.put("linkedTypeRef", "Dim-B").putArray("requirements").add(rule.deepCopy());
		var combined = write(post(endpoint), another, 200);
		assertEquals(combined.path("classificationNodeStats"),
				call(get(API+"object-types"),200).path("classificationNodeStats"));
		assertEquals(3L, combined.path("classificationNodeStats").valueStream()
				.filter(item -> item.path("missingRules").has(example)).count());
		otherTerm.remove("requirements");
		otherTerm.remove("linkedTypeRef");
		assertEquals(2L, write(post(endpoint), another, 200).path("classificationNodeStats").valueStream()
				.filter(item -> item.path("missingRules").has(example)).count());
		child.remove("linkedTypeRef");
		child.remove("requirements");
		parent.remove("linkedTypeRef");
		write(post(endpoint), edit, 400);
		parent.remove("requirements");
		var cleared = write(post(endpoint), edit, 200);
		assertTrue(cleared.path("classificationNodeStats").isEmpty());
		edit.put("id", "local").set("dimension", fixture.at("/classificationDimensions/2").deepCopy());
		((ObjectNode)edit.at("/dimension/terms/0")).put("linkedTypeRef","Dim-C");
		write(post(endpoint),edit,400);
		((ObjectNode)edit.at("/dimension/terms/0")).put("linkedTypeRef","Dim-B");
		write(post(endpoint),edit,200);
		var bind = edit.deepCopy().put("op","configure-and-bind");
		bind.putArray("objectTypeRefs").add("Dim-B").add("bad-ref");
		var before = facts.snapshot().revision();
		write(post(endpoint),bind,400);
		assertEquals(before,facts.snapshot().revision());
		bind.putArray("objectTypeRefs").add("Dim-B").add("Dim-C");
		// Expanding a directory preserves the owner. Reassigning a term affects only its graph node.
		assertEquals("Dim-B", write(post(endpoint), bind, 200).at("/classificationNodeStats/0/owner").asString());
		ObjectNode local = (ObjectNode) edit.at("/dimension/terms/0");
		local.put("linkedTypeRef","Dim-A");
		write(post(endpoint),edit,400);
		local.put("linkedTypeRef","Dim-C");
		assertEquals("Dim-C", write(post(endpoint), edit, 200).at("/classificationNodeStats/0/owner").asString());
		local.put("linkedTypeRef","Dim-D");
		assertEquals("Dim-D", write(post(endpoint), edit, 200).at("/classificationNodeStats/0/owner").asString());
		local.put("linkedTypeRef","Dim-B");
		assertEquals("Dim-B", write(post(endpoint), edit, 200).at("/classificationNodeStats/0/owner").asString());
		bind.put("op","bindings").putArray("objectTypeRefs").add("Dim-C");
		assertTrue(write(post(endpoint), bind, 200).path("classificationNodeStats").isEmpty());
		bind.put("op","bindings").putArray("objectTypeRefs");
		assertTrue(write(post(endpoint), bind, 200).path("classificationNodeStats").isEmpty());
		bind.putArray("objectTypeRefs").add("Dim-B");
		assertEquals(1,write(post(endpoint), bind, 200).path("classificationNodeStats").size());
		((ObjectNode)edit.at("/dimension/terms/0")).remove("linkedTypeRef");
		write(post(endpoint), edit, 200);
	}

	private void verifyBindingRangeChanges(String instanceId) throws Exception {
		String endpoint = API + "classifications";
		var create = (ObjectNode) mapper.readTree("""
			{"op":"create","id":"bindingRange","dimension":{"id":"bindingRange","name":"分支验证",
			 "objectTypeRefs":["Dim-B"],"linked":true,"multi":false,"leaf":true,"filter":true,"summary":true}}
			""");
		var original = call(get(API + "export"), 200).path("classificationDimensions").valueStream()
			.filter(dim -> dim.path("id").asString().equals("shared")).findFirst().orElseThrow();
		((ObjectNode) create.get("dimension")).set("terms", original.path("terms"));
		write(post(endpoint), create, 200);
		var assign = mapper.createObjectNode().put("op", "assign").put("id", "bindingRange");
		assign.putObject("changes").putArray(instanceId).add("left");
		write(post(endpoint), assign, 200);
		var update = (ObjectNode) mapper.readTree("""
			{"op":"bind-and-restrict","id":"bindingRange","objectTypeRefs":["Dim-B","Dim-D"],
			 "ranges":{"Dim-B":["right"],"Dim-D":["right"]}}
			""");
		var before = call(get(API + "export"), 200);
		long revision = facts.snapshot().revision();
		write(post(endpoint), update, 400);
		assertEquals(revision, facts.snapshot().revision());
		assertEquals(before, call(get(API + "export"), 200));

		// Use the right branch for a newly bound type, and then change only its range.
		var ranges = (ObjectNode) update.get("ranges");
		ranges.putArray("Dim-B").add("left");
		var result = write(post(endpoint), update, 200);
		JsonNode saved = findDimension(result, "bindingRange");
		assertEquals(update.path("objectTypeRefs"), saved.path("objectTypeRefs"));
		assertEquals("right", saved.at("/branchRootsByType/Dim-D/0").asString());
		assertEquals("left", saved.at("/branchRootsByType/Dim-B/0").asString());
		var batch = call(get(API + "batches").param("dimensionId", "bindingRange"), 200).path("items").get(0);
		assertEquals("bind-and-restrict", batch.path("action").asString());
		assertEquals(ranges, batch.path("ranges"));

		ranges.remove("Dim-B");
		ranges.putArray("Dim-D");
		call(post(endpoint).header("If-Match", revision).content(update.toString()), 409);
		result = write(post(endpoint), update, 200);
		saved = findDimension(result, "bindingRange");
		assertFalse(saved.path("branchRootsByType").has("Dim-D"));
		assertEquals("left", saved.at("/branchRootsByType/Dim-B/0").asString());

		update.putArray("objectTypeRefs").add("Dim-B");
		write(post(endpoint), update, 400);
	}

	private JsonNode findDimension(JsonNode result, String id) {
		return result.path("classificationDimensions").valueStream()
			.filter(dim -> dim.path("id").asString().equals(id)).findFirst().orElseThrow();
	}
}
