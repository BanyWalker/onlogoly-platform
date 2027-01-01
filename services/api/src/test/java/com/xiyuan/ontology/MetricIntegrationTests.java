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
class MetricIntegrationTests {
	private static final Path WORKSPACE = Path.of("target/test-workspaces/metrics-" + UUID.randomUUID()).toAbsolutePath();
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
		facts.write(null, state -> { state.putArray("instances"); state.putArray("relationInstances"); state.putArray("records"); state.remove(java.util.List.of("temporal","temporalEntries","provenance","metricCatalog","metricValues")); state.withObject("meta").remove("constraintMode"); return null; });
		instances.clear();
		for (JsonNode input : fixture.path("instances")) instances.add(data(post("/api/v1/facts/instances"), input, 200).path("instanceId").asString());
	}
	private static final String API = "/api/v1/facts/metrics";

	private ObjectNode request() throws Exception {
		var snapshot = data(get(API), null, 200);
		ObjectNode request = json.createObjectNode().put("modelVersion", snapshot.path("modelVersion").asLong());
		ObjectNode catalog = (ObjectNode) json.readTree(getClass().getResourceAsStream("/metrics/catalog.json"));
		catalog.withArray("bindings").addObject().put("typeId", type()).put("metric", "m-direct").put("version", 1);
		request.set("catalog", catalog);
		return request;
	}

	private String type() {
		return fixture.path("instances").get(0).path("objectTypeRef").asString();
	}

	private ObjectNode entry() {
		var row = json.createObjectNode().put("typeId", type()).put("metric", "m-direct").put("version", 1)
			.put("ownerId", instances.getFirst()).put("value", 10).put("previousRevision", 0);
		row.putArray("keys");
		return row;
	}

	@Test void optimisticLockAndVersionHistory() throws Exception {
		var input = request();
		long original = revision();
		data(put(API), input, 200);
		data(put(API).header("If-Match", original), input, 409);
		var catalog = (ObjectNode) input.get("catalog");
		var definition = (ObjectNode) catalog.path("definitions").get(0);
		definition.put("name", "更名");
		data(put(API), input, 422);
		assertEquals(original + 1, revision());
		var copy = definition.deepCopy().put("v", 2);
		definition.put("name", "数值记录");
		catalog.withArray("definitions").add(copy);
		data(put(API), input, 200);
		var result = data(get(API), null, 200).path("catalog");
		assertEquals(2, result.path("definitions").size());
		assertEquals(1, result.path("bindings").get(0).path("version").asInt());
	}

	@Test void correctOnlyLatestValueForSameOwner() throws Exception {
		data(put(API), request(), 200);
		data(post(API + "/values"), entry().put("ownerId", "unknown"), 422);
		data(post(API + "/values"), entry().put("value", false), 422);
		data(post(API + "/values"), entry().put("version", 2), 422);
		data(post(API + "/values"), entry(), 200);
		data(post(API + "/values"), entry(), 422);
		data(post(API + "/values"), entry().put("previousRevision", 1).put("value", 15), 200);
		var rows = data(get(API), null, 200).path("values");
		assertEquals(2, rows.size());
		assertEquals(10, rows.get(0).path("value").asInt());
		assertEquals(2, rows.get(1).path("revision").asInt());
		assertEquals(15, rows.get(1).path("value").asInt());
	}

	@Test void unboundAndPendingMetricsCannotBeFilled() throws Exception {
		var input = request();
		var catalog = (ObjectNode) input.get("catalog");
		var link = (ObjectNode) catalog.path("bindings").get(0);
		link.put("typeId", "unknown");
		data(put(API), input, 422);
		link.put("typeId", type()).put("pending", true);
		data(put(API), input, 200);
		data(post(API + "/values"), entry(), 422);
		catalog.putArray("bindings");
		data(put(API), input, 200);
		data(post(API + "/values"), entry(), 422);
	}

	@Test void writeRequiresModelerRole() throws Exception {
		var response = http.perform(put(API).header("If-Match",revision()).contentType(APPLICATION_JSON)
			.content(request().toString())).andReturn().getResponse();
		assertEquals(403, response.getStatus());
	}

	private long revision() { return facts.read(state -> state.path("revision").asLong()); }
	private JsonNode data(MockHttpServletRequestBuilder request, JsonNode body, int status) throws Exception {
		request.header("X-Xiyuan-Role", "MODELER");
		if (!"GET".equals(request.buildRequest(new org.springframework.mock.web.MockServletContext()).getMethod()) && request.buildRequest(new org.springframework.mock.web.MockServletContext()).getHeader("If-Match") == null) request.header("If-Match", revision());
		if (body != null) request.contentType(APPLICATION_JSON).content(body.toString());
		var response = http.perform(request).andReturn().getResponse(); assertEquals(status, response.getStatus(), response.getContentAsString(java.nio.charset.StandardCharsets.UTF_8));
		return json.readTree(response.getContentAsString(java.nio.charset.StandardCharsets.UTF_8)).path("data");
	}
}
