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

	@Test void exportedModelCanBeCompletelyReplacedWithFieldReferenceAttributes() throws Exception {
		JsonNode beforeEnvelope = mapper.readTree(http.perform(get("/api/v1/object-model/export")).andReturn().getResponse().getContentAsString());
		ObjectNode model = (ObjectNode) beforeEnvelope.path("data").deepCopy();
		long modelVersion = model.path("meta").path("modelVersion").asLong();
		assertTrue(model.path("objects").size() > 0);
		assertTrue(model.path("relations").size() > 0);
		ObjectNode object = (ObjectNode) model.path("objects").get(0);
		object.put("domainId", "DOMAIN-FUTURE-RENAME");
		object.withArray("attributes").addObject().put("id", "ATTR-IMPORT-FIELD-REFERENCE").put("name", "导入字段引用").put("dataType", "FieldReference").put("required", false).put("nullable", true)
				.putObject("cardinality").put("min", 0).put("max", 1);
		((ObjectNode) object.path("attributes").get(object.path("attributes").size() - 1)).putObject("fieldReference").put("scope", "ANY").putArray("dataTypes").add("Decimal").add("Date").add("DateTime");
		object.withArray("attributes").addObject().put("id", "ATTR-IMPORT-DATE").put("name", "日期").put("dataType", "Date").put("defaultValue", "2024-02-29");
		ObjectNode enumeration = object.withArray("attributes").addObject().put("id", "ATTR-IMPORT-STRING-ENUM").put("name", "导入字符串枚举").put("dataType", "Enumeration").put("required", false).put("nullable", true);
		enumeration.putObject("cardinality").put("min", 0).put("max", 1);
		enumeration.putArray("allowedValues").add("OPEN").addObject().put("code", "CLOSED").put("label", "关闭");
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
		JsonNode fields = after.path("objects").get(0).path("attributes");
		JsonNode field = fields.valueStream().filter(a -> "ATTR-IMPORT-FIELD-REFERENCE".equals(a.path("id").asString())).findFirst().orElseThrow();
		assertEquals("Reference", field.path("dataType").asString());
		assertEquals(mapper.readTree("[\"Decimal\",\"DateTime\"]"), field.at("/fieldReference/dataTypes"));
		JsonNode date = fields.valueStream().filter(a -> "ATTR-IMPORT-DATE".equals(a.path("id").asString())).findFirst().orElseThrow();
		assertEquals("DateTime", date.path("dataType").asString());
		assertEquals("DATE_ONLY", date.path("timeZonePolicy").asString());
		assertEquals("2024-02-29", date.path("defaultValue").asString());
		JsonNode importedEnumeration = null;
		for (JsonNode attribute : after.path("objects").get(0).path("attributes")) if ("ATTR-IMPORT-STRING-ENUM".equals(attribute.path("id").asString())) importedEnumeration = attribute;
		assertNotNull(importedEnumeration);
		assertEquals("OPEN", importedEnumeration.path("allowedValues").get(0).asString());

		ObjectNode invalid = (ObjectNode) after.deepCopy();
		long afterVersion = invalid.path("meta").path("modelVersion").asLong();
		for (JsonNode attribute : invalid.path("objects").get(0).path("attributes")) if ("ATTR-IMPORT-FIELD-REFERENCE".equals(attribute.path("id").asString())) ((ObjectNode) attribute).withObject("fieldReference").put("scope", "TARGET");
		var invalidResponse = http.perform(put("/api/v1/object-model/import").header("If-Match", afterVersion)
				.contentType(APPLICATION_JSON).content(invalid.toString())).andReturn().getResponse();
		assertEquals(400, invalidResponse.getStatus());
	}

	@Test void exportedModelCanBeReplacedWithRelationFieldReference() throws Exception {
		ObjectNode model = (ObjectNode) mapper.readTree(http.perform(get("/api/v1/object-model/export")).andReturn().getResponse().getContentAsString()).path("data").deepCopy();
		long version = model.path("meta").path("modelVersion").asLong();
		ObjectNode relation;
		if (model.path("relations").isEmpty()) {
			relation = model.withArray("relations").addObject();
			relation.put("id", "REL-IMPORT-FIELD-REFERENCE").put("name", "导入字段引用关系")
				.put("sourceType", model.path("objects").get(0).path("id").asString()).put("targetType", model.path("objects").get(0).path("id").asString());
			relation.putObject("sourceCardinality").put("min", 0).put("max", "N");
			relation.putObject("targetCardinality").put("min", 0).put("max", "N");
			relation.putObject("recordPolicy").put("maxRecordsPerPair", "N");
		} else relation = (ObjectNode) model.path("relations").get(0);
		ObjectNode schema = relation.putObject("recordSchema");
		schema.putArray("attributes").addObject().put("id", "ATTR-REL-IMPORT-FIELD").put("name", "关系字段引用").put("dataType", "FieldReference").put("required", false).put("nullable", true)
				.putObject("cardinality").put("min", 0).put("max", 1);
		((ObjectNode) schema.path("attributes").get(0)).putObject("fieldReference").put("scope", "SOURCE").putArray("dataTypes").add("Decimal");
		schema.putObject("identitySpec").putArray("attributes");
		var response = http.perform(put("/api/v1/object-model/import").header("If-Match", version)
				.contentType(APPLICATION_JSON).content(model.toString())).andReturn().getResponse();
		assertEquals(200, response.getStatus(), response.getContentAsString());
		JsonNode after = mapper.readTree(http.perform(get("/api/v1/object-model/export")).andReturn().getResponse().getContentAsString()).path("data");
		assertEquals("Reference", after.path("relations").get(0).path("recordSchema").path("attributes").get(0).path("dataType").asString());
	}
}
