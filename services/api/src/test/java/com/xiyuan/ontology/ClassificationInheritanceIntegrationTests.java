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
	}
}
