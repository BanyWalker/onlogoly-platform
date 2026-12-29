package com.xiyuan.ontology;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.http.MediaType.APPLICATION_JSON;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import java.nio.file.Path;
import java.util.HashSet;
import java.util.Set;
import java.util.UUID;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.web.servlet.mvc.method.annotation.RequestMappingHandlerMapping;

import com.xiyuan.ontology.configuration.ApiDocumentation;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

@SpringBootTest(properties = {"logging.level.root=ERROR", "debug=false"})
@AutoConfigureMockMvc
class ApiDocumentationTests {
	private static final Path WORKSPACE = Path.of("target/test-workspaces/api-docs-" + UUID.randomUUID()).toAbsolutePath();
	private static final JsonMapper JSON = JsonMapper.builder().build();
	@DynamicPropertySource static void workspace(DynamicPropertyRegistry properties) { properties.add("xiyuan.workspace.dir", WORKSPACE::toString); }
	@Autowired MockMvc http;
	@Autowired ApiDocumentation documentation;
	@Autowired @Qualifier("requestMappingHandlerMapping") RequestMappingHandlerMapping mappings;

	@Test void everyLiveBusinessHandlerHasDocumentationAndResolvableSchemas() throws Exception {
		Set<String> live = new HashSet<>();
		mappings.getHandlerMethods().forEach((mapping, handler) -> {
			if (mapping.getPatternValues().stream().anyMatch(path -> path.startsWith("/api/v1/"))) live.add(ApiDocumentation.key(handler));
		});
		assertEquals(live, new HashSet<>(documentation.catalog().path("operations").propertyNames()));
		JsonNode spec = get("/v3/api-docs/00-all");
		assertEquals("硕元本体平台 API", spec.path("info").path("title").asText());
		Set<String> described = new HashSet<>();
		spec.path("paths").properties().forEach(path -> path.getValue().properties().forEach(method -> {
			var operation = method.getValue();
			assertFalse(operation.path("summary").asText().isBlank(), path.getKey());
			assertFalse(operation.path("description").asText().isBlank(), path.getKey());
			described.add(operation.path("x-handler").asText());
			assertFalse(operation.path("responses").isEmpty(), path.getKey());
		}));
		assertEquals(live, described);
		assertEquals("/", spec.path("servers").get(0).path("url").asText());
		verifyRefs(spec, spec);
	}

	@Test void groupsOnlyContainTheirOwnModulesAndSwaggerAssetsAreAccessible() throws Exception {
		var config = get("/v3/api-docs/swagger-config");
		assertEquals(9, config.path("urls").size());
		assertEquals("00 全部模块", config.path("urls").get(0).path("name").asText());
		assertEquals("00 全部模块", config.path("urls.primaryName").asText());
		String[] groups = {"01-modeling", "02-rules", "03-events", "04-terminology", "05-integrations", "06-functions", "07-facts", "08-scenarios"};
		String[] prefixes = {"/api/v1/object-model", "/api/v1/rule-model", "/api/v1/event-model", "/api/v1/terminology", "/api/v1/integrations", "/api/v1/function-service", "/api/v1/facts", "/api/v1/scenarios"};
		for (int i = 0; i < groups.length; i++) {
			var paths = get("/v3/api-docs/" + groups[i]).path("paths");
			String prefix = prefixes[i];
			assertTrue(paths.propertyNames().stream().anyMatch(p -> p.startsWith(prefix)));
			assertFalse(paths.isEmpty());
			if (!groups[i].equals("07-facts")) assertFalse(paths.has("/api/v1/facts/instances"));
		}
		http.perform(getRequest("/swagger-ui/index.html")).andExpect(status().isOk()).andExpect(header().string("X-Frame-Options", "SAMEORIGIN"));
		http.perform(getRequest("/swagger-ui/swagger-ui-bundle.js")).andExpect(status().isOk());
		http.perform(getRequest("/private-resource")).andExpect(status().isUnauthorized());
	}

	@Test void jsonBodyExamplesSupportAnActualModelAndFactWorkflow() throws Exception {
		var schemas = documentation.catalog().path("components").path("schemas");
		String terms = "/api/v1/workspaces/ENV-OM-001/terminology";
		long revision = get(terms).path("data").path("revision").asLong();
		var termCatalog = JSON.readTree(http.perform(post(terms + "/domains").header("If-Match", revision).contentType(APPLICATION_JSON).content(schemas.path("TerminologyDomain").path("example").toString()))
				.andExpect(status().isOk()).andReturn().getResponse().getContentAsString()).path("data");
		var domain = termCatalog.path("domains").get(termCatalog.path("domains").size() - 1);
		var body = (tools.jackson.databind.node.ObjectNode)schemas.path("ObjectCreate").path("example").deepCopy();
		body.put("domainId", domain.path("id").asText());
		http.perform(post("/api/v1/object-types").contentType(APPLICATION_JSON).content(body.toString())).andExpect(status().isOk());
		http.perform(post("/api/v1/facts/instances").header("X-Xiyuan-Role", "MODELER").contentType(APPLICATION_JSON).content(schemas.path("FactCreate").path("example").toString()))
				.andExpect(status().isOk()).andExpect(jsonPath("$.data.instanceId").isString());
		http.perform(post("/api/v1/event-model/resources").header("Idempotency-Key", UUID.randomUUID().toString()).contentType(APPLICATION_JSON).content(schemas.path("EventCreate").path("example").toString())).andExpect(status().isCreated());
		http.perform(post("/api/v1/workspaces/ENV-OM-001/functions").contentType(APPLICATION_JSON).content(schemas.path("FunctionCreate").path("example").toString())).andExpect(status().isCreated());
		http.perform(post("/api/v1/rule-model/resources").header("Idempotency-Key", UUID.randomUUID().toString()).contentType(APPLICATION_JSON).content(schemas.path("RuleCreate").path("example").toString())).andExpect(status().isCreated());
		http.perform(post("/api/v1/scenarios").contentType(APPLICATION_JSON).content(schemas.path("ScenarioDraft").path("example").toString())).andExpect(status().isCreated());
		var term = (tools.jackson.databind.node.ObjectNode)schemas.path("Term").path("example").deepCopy();
		term.putArray("domainIds").add(termCatalog.path("domains").get(0).path("id").asText());
		http.perform(post(terms + "/terms").header("If-Match", termCatalog.path("revision").asText()).contentType(APPLICATION_JSON).content(term.toString())).andExpect(status().isOk());
		for (String schema : new String[] {"ApiService", "McpServer"}) {
			var service = (tools.jackson.databind.node.ObjectNode)schemas.path(schema).path("example").deepCopy();
			service.put("domainId", domain.path("id").asText());
			String route = schema.equals("ApiService") ? "api-services" : "mcp-servers";
			http.perform(post("/api/v1/integrations/" + route).contentType(APPLICATION_JSON).content(service.toString())).andExpect(status().isOk());
		}
	}

	@Test void concurrencyAndUnimplementedExecutionAreDocumentedAccurately() throws Exception {
		var spec = get("/v3/api-docs/00-all");
		var parameters = spec.path("paths").path("/api/v1/event-model/resources/{key}/draft").path("put").path("parameters");
		boolean hasRequiredVersion = false;
		for (JsonNode p : parameters) if (p.path("name").asText().equals("If-Match") && p.path("required").asBoolean()) hasRequiredVersion = true;
		assertTrue(hasRequiredVersion);
		var responses = spec.path("paths").path("/api/v1/workspaces/{workspaceId}/functions/{id}/invocations").path("post").path("responses");
		assertTrue(responses.has("501")); assertFalse(responses.has("200"));
		assertTrue(spec.path("paths").path("/api/v1/rule-model/resources/{key}/publications").path("post").path("responses").has("202"));
	}

	private JsonNode get(String path) throws Exception {
		return JSON.readTree(http.perform(getRequest(path)).andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
	}
	private static org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder getRequest(String path) { return org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get(path); }
	private static void verifyRefs(JsonNode node, JsonNode root) {
		if (node.isObject()) {
			if (node.has("$ref")) assertFalse(root.at(node.path("$ref").asText().substring(1)).isMissingNode(), node.toString());
			node.properties().forEach(p -> verifyRefs(p.getValue(), root));
		} else if (node.isArray()) node.forEach(child -> verifyRefs(child, root));
	}
}
