package com.xiyuan.ontology;

import static org.junit.jupiter.api.Assertions.*;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.file.Path;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import com.xiyuan.ontology.rulemodel.RuleJson;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = {
	"logging.level.root=OFF", "debug=false"
})
class RuleLocalAccessTests {
	private static final Path WORKSPACE = Path.of("target/test-workspaces/local-rules-" + UUID.randomUUID()).toAbsolutePath();
	@DynamicPropertySource static void workspace(DynamicPropertyRegistry r) { r.add("xiyuan.workspace.dir", WORKSPACE::toString); }
	@LocalServerPort int port;
	private final HttpClient client = HttpClient.newHttpClient();
	@Test void actualHttpNeedsNoCredentialsForModelingOrReviewAcrossRequests() throws Exception {
		var anonymous = send("GET", "/capabilities", null); assertEquals(200, anonymous.statusCode());
		var capabilities = RuleJson.MAPPER.readTree(anonymous.body()).path("data");
		assertTrue(capabilities.path("canModel").asBoolean());
		assertTrue(capabilities.path("canReview").asBoolean());
		assertEquals("modeler-local", capabilities.path("subject").asText());
		assertFalse(capabilities.has("localLogin"));
		var created = send("POST", "/resources", "{\"resourceKind\":\"RULE\",\"payload\":null}"); assertEquals(201, created.statusCode(), created.body());
		String key = RuleJson.MAPPER.readTree(created.body()).path("data").path("resourceKey").asText();
		var saved = send("PUT", "/resources/" + key + "/draft", "{\"payload\":{\"name\":\"Anonymous draft\"}}");
		assertEquals(200, saved.statusCode(), saved.body());
		var bundle = send("GET", "/resources/" + key + "/edit-bundle", null);
		assertEquals(200, bundle.statusCode());
		var data = RuleJson.MAPPER.readTree(bundle.body()).path("data");
		assertEquals("Anonymous draft", data.path("payload").path("name").asText());
		var reviewed = send("POST", "/resources/" + key + "/reviews", RuleJson.object().put("targetVersion", data.path("reviewToken").asText()).put("verdict", "CONFIRMED").toString());
		assertEquals(200, reviewed.statusCode(), reviewed.body());
		assertTrue(RuleJson.MAPPER.readTree(send("GET", "/capabilities", null).body()).path("data").path("canModel").asBoolean());
	}
	private HttpResponse<String> send(String method, String path, String body) throws Exception {
		var builder = HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + "/api/v1/rule-model" + path));
		if (method.equals("PUT")) builder.header("If-Match", "1");
		if (body != null) builder.header("Content-Type", "application/json").header("Idempotency-Key", UUID.randomUUID().toString());
		return client.send(builder.method(method, body == null ? HttpRequest.BodyPublishers.noBody() : HttpRequest.BodyPublishers.ofString(body)).build(), HttpResponse.BodyHandlers.ofString());
	}
}
