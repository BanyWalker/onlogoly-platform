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

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ObjectNode;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.http.MediaType.APPLICATION_JSON;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;

@SpringBootTest(properties = { "logging.level.root=WARN", "debug=false" })
@AutoConfigureMockMvc
class ModelBulkReplacementIntegrationTests {
	private static final Path WORKSPACE = Path.of("target/test-workspaces/model-replace-" + UUID.randomUUID()).toAbsolutePath();
	@DynamicPropertySource static void workspace(DynamicPropertyRegistry registry) { registry.add("xiyuan.workspace.dir", WORKSPACE::toString); }
	@Autowired MockMvc http;
	private final JsonMapper mapper = JsonMapper.builder().build();

	@Test void exportedModelCanBeCompletelyReplacedWithoutReferenceValidation() throws Exception {
		JsonNode beforeEnvelope = mapper.readTree(http.perform(get("/api/v1/object-model/export")).andReturn().getResponse().getContentAsString());
		ObjectNode model = (ObjectNode) beforeEnvelope.path("data").deepCopy();
		long modelVersion = model.path("meta").path("modelVersion").asLong();
		assertTrue(model.path("objects").size() > 0);
		assertTrue(model.path("relations").size() > 0);
		((ObjectNode) model.path("objects").get(0)).put("domainId", "DOMAIN-FUTURE-RENAME");
		model.putArray("relations");

		var missingVersion = http.perform(put("/api/v1/object-model/import").contentType(APPLICATION_JSON).content(model.toString()))
			.andReturn().getResponse();
		assertEquals(400, missingVersion.getStatus());
		var staleVersion = http.perform(put("/api/v1/object-model/import").header("If-Match", modelVersion - 1)
			.contentType(APPLICATION_JSON).content(model.toString())).andReturn().getResponse();
		assertEquals(409, staleVersion.getStatus());

		var response = http.perform(put("/api/v1/object-model/import").header("If-Match", modelVersion)
			.contentType(APPLICATION_JSON).content(model.toString()))
			.andReturn().getResponse();
		assertEquals(200, response.getStatus(), response.getContentAsString());
		JsonNode result = mapper.readTree(response.getContentAsString()).path("data");
		assertEquals(model.path("objects").size(), result.path("objectCount").asInt());
		assertEquals(0, result.path("relationCount").asInt());

		JsonNode after = mapper.readTree(http.perform(get("/api/v1/object-model/export")).andReturn().getResponse().getContentAsString()).path("data");
		assertEquals(0, after.path("relations").size());
		assertEquals("DOMAIN-FUTURE-RENAME", after.path("objects").get(0).path("domainId").asString());
	}
}
