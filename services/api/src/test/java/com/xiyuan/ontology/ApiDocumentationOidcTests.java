package com.xiyuan.ontology;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import java.nio.file.Path;
import java.util.UUID;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

@SpringBootTest(properties = {"logging.level.root=ERROR", "debug=false", "OIDC_ISSUER_URI=https://identity.example.invalid", "OIDC_AUDIENCE=ontology-test"})
@AutoConfigureMockMvc
@ActiveProfiles("oidc")
class ApiDocumentationOidcTests {
	private static final Path WORKSPACE = Path.of("target/test-workspaces/api-docs-oidc-" + UUID.randomUUID()).toAbsolutePath();
	@DynamicPropertySource static void workspace(DynamicPropertyRegistry properties) { properties.add("xiyuan.workspace.dir", WORKSPACE::toString); }
	@MockitoBean JwtDecoder jwtDecoder;
	@Autowired MockMvc http;

	@Test void documentationIsReadableAndApiCallsStillRequireAuthentication() throws Exception {
		http.perform(get("/swagger-ui/index.html")).andExpect(status().isOk());
		http.perform(get("/v3/api-docs/00-all")).andExpect(status().isOk())
				.andExpect(jsonPath("$.security[0].bearerAuth").isArray())
				.andExpect(jsonPath("$.components.securitySchemes.bearerAuth.scheme").value("bearer"));
		http.perform(get("/api/v1/object-model/export")).andExpect(status().isUnauthorized());
	}
}
