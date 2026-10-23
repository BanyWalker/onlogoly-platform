package com.xiyuan.ontology;

import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;

import com.sun.net.httpserver.HttpServer;
import com.xiyuan.ontology.integration.storage.ApiServiceStorage;
import com.xiyuan.ontology.integration.storage.IntegrationStorageException;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ObjectNode;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class ApiDebugDraftTests {
	@TempDir Path workspace;
	private final JsonMapper mapper = JsonMapper.builder().build();
	private ApiServiceStorage storage;
	private HttpServer target;

	@BeforeEach
	void startTarget() throws Exception {
		target = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
		target.createContext("/", exchange -> {
			ObjectNode echo = mapper.createObjectNode();
			echo.put("method", exchange.getRequestMethod());
			echo.put("uri", exchange.getRequestURI().toString());
			echo.put("body", new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8));
			echo.put("auth", exchange.getRequestHeaders().getFirst("Authorization"));
			echo.put("header", exchange.getRequestHeaders().getFirst("X-Draft"));
			byte[] response = echo.toString().getBytes(StandardCharsets.UTF_8);
			exchange.getResponseHeaders().set("Content-Type", "application/json");
			exchange.sendResponseHeaders(200, response.length);
			try (var output = exchange.getResponseBody()) { output.write(response); }
			exchange.close();
		});
		target.start();
		storage = new ApiServiceStorage(workspace.toString());
		ObjectNode service = object("{\"id\":\"API-DRAFT-TEST\",\"timeoutMs\":3000}");
		service.put("baseUrl", "http://127.0.0.1:" + target.getAddress().getPort());
		storage.create(service);
	}

	@AfterEach
	void stopTarget() { if (target != null) target.stop(0); }

	@Test
	void debugUsesUnsavedMethodPathHeadersAndBodyWithoutUpdatingTheDefinition() {
		storage.createEndpoint("API-DRAFT-TEST", object("{\"id\":\"EP-SAVED\",\"name\":\"Saved API\",\"method\":\"GET\",\"path\":\"/saved\"}"));
		ObjectNode before = storage.get("API-DRAFT-TEST");
		ObjectNode request = object("""
			{
			  "draft": {
			    "id": "EP-SAVED", "name": "Unsaved API", "method": "POST", "path": "/draft/{id}", "timeoutMs": 2500,
			    "contract": {
			      "parameters": [{ "name": "X-Draft", "in": "header", "x-fixed-value": "temporary" }],
			      "requestBody": { "content": { "application/json": { "example": { "temporary": true } } } }
			    }
			  },
			  "path": { "id": "host-01" }, "query": { "status": "active" },
			  "auth": { "authType": "BEARER", "token": "test-only-token" }
			}
			""");
		ObjectNode result = storage.testEndpoint("API-DRAFT-TEST", "EP-SAVED", request);
		assertEquals("SUCCESS", result.path("outcome").asText(), result.toString());
		var echo = mapper.readTree(result.path("response").path("body").asText());
		assertEquals("POST", echo.path("method").asText());
		assertEquals("/draft/host-01?status=active", echo.path("uri").asText());
		assertTrue(mapper.readTree(echo.path("body").asText()).path("temporary").asBoolean());
		assertEquals("temporary", echo.path("header").asText());
		assertEquals("Bearer test-only-token", echo.path("auth").asText());
		assertEquals(before, storage.get("API-DRAFT-TEST"));
		assertEquals(before, new ApiServiceStorage(workspace.toString()).get("API-DRAFT-TEST"));
		assertEquals(1, storage.callLogs("API-DRAFT-TEST").size());
	}

	@Test
	void aNewDraftCanBeDebuggedWithoutCreatingAnApi() {
		ObjectNode before = storage.get("API-DRAFT-TEST");
		ObjectNode request = object("{\"draft\":{\"method\":\"PUT\",\"path\":\"/new-api\"}}");
		ObjectNode result = storage.testEndpoint("API-DRAFT-TEST", "EP-UNSAVED", request);
		assertEquals("SUCCESS", result.path("outcome").asText(), result.toString());
		assertEquals("PUT", result.path("request").path("method").asText());
		assertTrue(result.path("request").path("url").asText().endsWith("/new-api"));
		assertEquals(before, new ApiServiceStorage(workspace.toString()).get("API-DRAFT-TEST"));
		assertTrue(storage.endpoints("API-DRAFT-TEST").isEmpty());
	}

	@Test
	void savedApiConnectivityTestsStillRecordTheSavedConfigurationResult() {
		storage.createEndpoint("API-DRAFT-TEST", object("{\"id\":\"EP-SAVED\",\"method\":\"GET\",\"path\":\"/saved\"}"));
		ObjectNode result = storage.testEndpoint("API-DRAFT-TEST", "EP-SAVED", mapper.createObjectNode());
		assertEquals("SUCCESS", result.path("outcome").asText());
		assertEquals("GET", result.path("request").path("method").asText());
		assertTrue(result.path("request").path("url").asText().endsWith("/saved"));
		assertEquals(result, storage.endpoints("API-DRAFT-TEST").getFirst().path("lastTest"));
	}

	@Test
	void invalidDraftsAreRejectedWithoutChangingSavedApisOrRecordingACall() {
		ObjectNode before = storage.get("API-DRAFT-TEST");
		var exception = assertThrows(IntegrationStorageException.class,
				() -> storage.testEndpoint("API-DRAFT-TEST", "EP-UNSAVED", object("{\"draft\":{\"method\":\"GET\",\"path\":\"invalid\"}}")));
		assertEquals("SI_INVALID_PATH", exception.code());
		assertEquals(before, storage.get("API-DRAFT-TEST"));
		assertTrue(storage.callLogs("API-DRAFT-TEST").isEmpty());
	}

	private ObjectNode object(String json) { return (ObjectNode) mapper.readTree(json); }
}
