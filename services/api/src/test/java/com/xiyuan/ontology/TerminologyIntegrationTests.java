package com.xiyuan.ontology;

import static com.xiyuan.ontology.terminology.TerminologyRules.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import java.nio.file.Path;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ObjectNode;

@SpringBootTest
@AutoConfigureMockMvc
class TerminologyIntegrationTests {
	private static final Path WORKSPACE = Path.of("target/test-workspaces/terminology-" + UUID.randomUUID()).toAbsolutePath();
	private static final String BASE = "/api/v1/workspaces/ENV-OM-001/terminology";
	@Autowired MockMvc mvc;
	@Autowired com.xiyuan.ontology.modeling.storage.ModelStorage modelStorage;
	@Autowired com.xiyuan.ontology.modeling.ModelDomainDirectory modelDirectory;
	@DynamicPropertySource static void properties(DynamicPropertyRegistry registry) { registry.add("xiyuan.workspace.dir", () -> WORKSPACE.toString()); }
	private JsonNode send(MockHttpServletRequestBuilder request, int status) throws Exception {
		return JSON.readTree(mvc.perform(request.contentType("application/json")).andExpect(status().is(status)).andReturn().getResponse().getContentAsString(java.nio.charset.StandardCharsets.UTF_8));
	}
	private JsonNode catalog() throws Exception { return send(get(BASE), 200).path("data"); }
	private JsonNode write(String kind, String id, ObjectNode body) throws Exception {
		long revision = catalog().path("revision").asLong();
		return send((id == null ? post(BASE + "/" + kind) : put(BASE + "/" + kind + "/" + id)).header("If-Match", "\"" + revision + "\"").content(body.toString()), 200).path("data");
	}
	private ObjectNode group(String name) { return object().put("name", name).put("description", ""); }
	private ObjectNode term(String domain, String... groups) {
		ObjectNode body = object().put("name", "服务").put("definition", "可独立部署的软件单元");
		body.putArray("aliases").add("ＳＥＲＶＩＣＥ").add("service").add(" 服务 ");
		body.putArray("domainIds").add(domain).add(domain);
		for (String group : groups) body.withArray("vocabularyIds").add(group);
		body.withArray("vocabularyIds"); return body;
	}
	private String last(JsonNode value, String kind) { return value.path(kind).get(value.path(kind).size() - 1).path("id").asText(); }
	@Test void sharedDomainDirectoryCanBeSelectedByObjectAndRuleConsumers() throws Exception {
		String suffix = UUID.randomUUID().toString().substring(0,8).toUpperCase();
		String id = last(write("domains", null, group("共享领域" + suffix).put("code", "CAT_" + suffix)), "domains");
		JsonNode directory = send(get("/api/v1/terminology/domains"), 200).path("data").path("items");
		assertTrue(directory.valueStream().anyMatch(d -> d.path("id").asText().equals(id)));
		JsonNode ruleCatalog = send(get("/api/v1/rule-model/catalog"), 200).path("data");
		assertTrue(ruleCatalog.path("domains").valueStream().anyMatch(d -> d.path("domainId").asText().equals(id)));
		ObjectNode object = object().put("id", "OBJ-CATALOG-" + suffix).put("name", "共享领域对象").put("definition", "验证领域目录选择可保存").put("domainId", id);
		JsonNode created = send(post("/api/v1/object-types").content(object.toString()), 200).path("data");
		assertEquals(id, created.path("domainId").asText());
		JsonNode modelDomains = send(get("/api/v1/domains"), 200).path("data");
		assertTrue(modelDomains.valueStream().anyMatch(d -> d.path("domainId").asText().equals(id) && d.path("terminologyDomainId").asText().equals(id)));
		assertEquals(id, send(get("/api/v1/object-types/" + object.path("id").asText()), 200).path("data").path("domainId").asText());
		var viewer = jwt().jwt(j -> j.claim("workspaces", List.of("ENV-OM-001"))).authorities(new SimpleGrantedAuthority("SCOPE_VIEWER"));
		send(get("/api/v1/terminology/domains").with(viewer), 200);
	}
	@Test void membershipIdentityDeletionAndConcurrencyAreConsistent() throws Exception {
		String suffix = UUID.randomUUID().toString();
		String domain = last(write("domains", null, group("运维" + suffix).put("code", "OPS_" + suffix.substring(0, 8).toUpperCase())), "domains");
		String groupA = last(write("vocabularies", null, group("组A" + suffix)), "vocabularies");
		String groupB = last(write("vocabularies", null, group("组B" + suffix)), "vocabularies");
		JsonNode state = write("terms", null, term(domain, groupA, groupB)); String termId = last(state, "terms");
		assertEquals(1, state.path("terms").get(state.path("terms").size()-1).path("aliases").size());
		assertEquals(1, state.path("terms").get(state.path("terms").size()-1).path("domainIds").size());
		long stale = state.path("revision").asLong();
		write("terms", null, term(domain).put("definition", "面向客户履约的活动"));
		send(put(BASE + "/terms/" + termId).header("If-Match", stale).content(term(domain).toString()), 409);
		JsonNode rejected = send(delete(BASE + "/domains/" + domain).header("If-Match", catalog().path("revision").asLong()), 409);
		assertEquals("TM_DOMAIN_IN_USE", rejected.path("code").asText());
		write("domains", domain, group("新领域" + suffix).put("code", "NEW_" + suffix.substring(0,8).toUpperCase()));
		assertEquals(2, catalog().path("terms").valueStream().filter(t -> t.path("name").asText().equals("服务")).count());
		JsonNode before = catalog();
		JsonNode after = send(delete(BASE + "/vocabularies/" + groupA).header("If-Match", before.path("revision").asLong()), 200).path("data");
		assertEquals(before.path("terms").size(), after.path("terms").size());
		JsonNode savedTerm = after.path("terms").valueStream().filter(t -> t.path("id").asText().equals(termId)).findFirst().orElseThrow();
		assertEquals(List.of(groupB), savedTerm.path("vocabularyIds").valueStream().map(JsonNode::asText).toList());
		assertEquals(domain, savedTerm.path("domainIds").get(0).asText());
		after = send(delete(BASE + "/terms/" + termId).header("If-Match", after.path("revision").asLong()), 200).path("data");
		assertEquals(0, after.path("vocabularies").valueStream().filter(v -> v.path("id").asText().equals(groupB)).findFirst().orElseThrow().path("termCount").asInt());
	}
	@Test void domainRenameFlowsToGraphExportAndFactsWithoutUpdatingModelCopies() throws Exception {
		String suffix = UUID.randomUUID().toString().substring(0,8).toUpperCase();
		String id = last(write("domains", null, group("原领域" + suffix).put("code", "BEFORE_" + suffix)), "domains");
		String objectId = "OBJ-UNIFIED-" + suffix;
		send(post("/api/v1/object-types").content(object().put("id", objectId).put("name", "统一目录对象").put("definition", "目录同步验证").put("domainId", id).toString()), 200);
		JsonNode before = send(get("/api/v1/object-types/" + objectId), 200).path("data");
		write("domains", id, group("新领域" + suffix).put("code", "AFTER_" + suffix).put("description", "最新说明"));
		for (String path : List.of("/api/v1/domains", "/api/v1/object-model/graph", "/api/v1/object-model/export", "/api/v1/facts/object-types")) {
			JsonNode data = send(get(path), 200).path("data");
			JsonNode domains = data.isArray() ? data : data.path("domains");
			JsonNode domain = domains.valueStream().filter(d -> d.path("domainId").asText().equals(id)).findFirst().orElseThrow();
			assertEquals("新领域" + suffix, domain.path("name").asText());
			assertEquals("AFTER_" + suffix, domain.path("code").asText());
			assertEquals("最新说明", domain.path("description").asText());
		}
		assertEquals(before, send(get("/api/v1/object-types/" + objectId), 200).path("data"));
		modelStorage.read("ENV-OM-001", s -> {
			var binding = s.domains().findById(id).orElseThrow();
			assertEquals(java.util.Map.of("terminologyDomainId", id), binding.properties());
			return null;
		});
		JsonNode rejected = send(delete(BASE + "/domains/" + id).header("If-Match", catalog().path("revision").asLong()), 409);
		assertEquals("TM_DOMAIN_IN_USE", rejected.path("code").asText());
	}

	@Test void legacyDefinitionsBecomeReferencesAndStayBoundAfterCodeChanges() throws Exception {
		String suffix = UUID.randomUUID().toString().substring(0,8).toUpperCase();
		String code = "LEG_" + suffix;
		String id = last(write("domains", null, group("历史领域" + suffix).put("code", code)), "domains");
		String oldId = "DOMAIN-" + code;
		modelStorage.write("ENV-OM-001", s -> {
			s.domains().save(new com.xiyuan.ontology.modeling.model.ModelDefinition(UUID.randomUUID(), com.xiyuan.ontology.modeling.model.ModelDefinition.Kind.DOMAIN,
				oldId, 1, java.util.Map.of("name", "历史领域" + suffix, "description", "过期副本")));
			return null;
		});
		modelDirectory.migrateLegacyDefinitions();
		write("domains", id, group("更名领域" + suffix).put("code", "RENAMED_" + suffix));
		JsonNode domain = send(get("/api/v1/domains"), 200).path("data").valueStream()
			.filter(d -> d.path("domainId").asText().equals(id)).findFirst().orElseThrow();
		assertEquals(id, domain.path("terminologyDomainId").asText());
		assertEquals("更名领域" + suffix, domain.path("name").asText());
		boolean removed = modelStorage.read("ENV-OM-001", s -> s.domains().findById(oldId).isEmpty());
		assertTrue(removed);
		long commit = modelStorage.read("ENV-OM-001", s -> s.metadata().commitVersion());
		modelDirectory.migrateLegacyDefinitions();
		long afterCommit = modelStorage.read("ENV-OM-001", s -> s.metadata().commitVersion());
		assertEquals(commit, afterCommit);
	}

	@Test void unusedDomainRemovalDoesNotResurrectFromAStoredBinding() throws Exception {
		String suffix = UUID.randomUUID().toString().substring(0,8).toUpperCase();
		String id = last(write("domains", null, group("可删除领域" + suffix).put("code", "DEL_" + suffix)), "domains");
		String objectId = "OBJ-MOVE-" + suffix;
		JsonNode created = send(post("/api/v1/object-types").content(object().put("id", objectId).put("name", "迁移领域对象").put("definition", "切换归属").put("domainId", id).toString()), 200).path("data");
		String other = last(write("domains", null, group("保留领域" + suffix).put("code", "KEEP_" + suffix)), "domains");
		send(patch("/api/v1/object-types/" + objectId).header("If-Match", created.path("revision").asInt()).content(object().put("domainId", other).toString()), 200);
		send(delete(BASE + "/domains/" + id).header("If-Match", catalog().path("revision").asLong()), 200);
		assertFalse(send(get("/api/v1/domains"), 200).path("data").valueStream().anyMatch(d -> d.path("domainId").asText().equals(id)));
		send(patch("/api/v1/object-types/" + objectId).header("If-Match", created.path("revision").asInt() + 1).content(object().put("domainId", id).toString()), 400);
		send(patch("/api/v1/domains/" + other).content(group("独立修改").toString()), 409);
		send(delete("/api/v1/domains/" + other), 409);
	}
	@Test void invalidRequestsNeverAdvanceRevisionAndAccessIsEnforced() throws Exception {
		JsonNode before = catalog();
		send(post(BASE + "/vocabularies").content(group("无版本").toString()), 428);
		send(post(BASE + "/vocabularies").header("If-Match", "\"1").content(group("坏版本").toString()), 400);
		send(post(BASE + "/terms").header("If-Match", before.path("revision").asLong()).content("[]"), 400);
		send(post(BASE + "/terms").header("If-Match", before.path("revision").asLong()).content(term("missing").toString()), 422);
		assertEquals(before, catalog());
		var viewer = jwt().jwt(j -> j.claim("workspaces", List.of("ENV-OM-001"))).authorities(new SimpleGrantedAuthority("SCOPE_VIEWER"));
		send(get(BASE).with(viewer), 200);
		send(post(BASE + "/vocabularies").with(viewer).header("If-Match", before.path("revision").asLong()).content(group("禁止").toString()), 403);
		var other = jwt().jwt(j -> j.claim("workspaces", List.of("OTHER"))).authorities(new SimpleGrantedAuthority("ROLE_MODELER"));
		send(get(BASE).with(other), 404);
		send(get("/api/v1/workspaces/OTHER/terminology"), 404);
	}
}
