package com.xiyuan.ontology;

import static com.xiyuan.ontology.rulemodel.RuleJson.*;
import static org.junit.jupiter.api.Assertions.*;
import java.nio.file.Path;
import java.util.Set;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import com.xiyuan.ontology.modeling.ModelingReadFacade;
import com.xiyuan.ontology.rulemodel.RuleIdentity;
import com.xiyuan.ontology.rulemodel.RuleService;
import com.xiyuan.ontology.rulemodel.RuleValidator;
import com.xiyuan.ontology.rulemodel.demo.RuleDemoDataInitializer;
import com.xiyuan.ontology.rulemodel.storage.RuleStorage;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ObjectNode;

@SpringBootTest(properties = { "logging.level.root=OFF", "debug=false", "xiyuan.rules.seed-demo=true" })
class RuleDemoDataTests {
	private static final Path WORKSPACE = Path.of("target/test-workspaces/rule-demo-" + UUID.randomUUID()).toAbsolutePath();
	@DynamicPropertySource static void workspace(DynamicPropertyRegistry r) { r.add("xiyuan.workspace.dir", WORKSPACE::toString); }
	@Autowired RuleStorage storage;
	@Autowired RuleDemoDataInitializer seed;
	@Autowired RuleService rules;
	@Autowired ModelingReadFacade models;
	@Test void examplesContainFourCategoriesAndCasesWithoutInventingReviewsOrPublishedVersions() {
		ObjectNode state = storage.read(s -> s); assertEquals(5, state.path("resources").size()); int cases = 0, evidence = 0; Set<String> categories = new java.util.HashSet<>();
		for (JsonNode resource : state.path("resources")) {
			assertTrue(resource.path("publications").isEmpty()); assertTrue(resource.path("reviews").isEmpty()); assertTrue(resource.path("reports").isEmpty());
			if (resource.path("resourceKind").asText().equals("RULE")) categories.add(resource.path("payload").path("category").asText());
			for (JsonNode c : resource.path("cases")) { cases++; assertTrue(c.path("reviews").isEmpty()); assertEquals("", c.path("payload").path("reviewerKey").asText()); }
			evidence += resource.path("evidence").size();
		}
		assertEquals(Set.of("Constraint", "Decision", "Classification", "Eligibility"), categories); assertEquals(14, cases); assertEquals(4, evidence);
	}
	@Test void examplesUseRealModelReferencesAndAreStructurallyValidApartFromExplicitMissingDependencies() {
		ObjectNode state = storage.read(s -> s);
		for (JsonNode original : state.path("resources")) {
			if (!original.path("resourceKind").asText().equals("RULE")) continue;
			ObjectNode resource = (ObjectNode) original.deepCopy();
			for (JsonNode c : resource.path("cases")) {
				((ObjectNode) c.path("payload")).put("reviewerKey", "test-only-expert");
				((ObjectNode) c).withArray("reviews").addObject().put("subject", "test-only-expert").put("targetVersion", RuleService.reviewToken(resource, c)).put("verdict", "CONFIRMED");
			}
			ObjectNode report = new RuleValidator(resource, state, models.ruleCatalog()).validate();
			if (resource.path("payload").path("category").asText().equals("Eligibility")) {
				assertFalse(report.path("passed").asBoolean()); for (JsonNode issue : report.path("issues")) assertEquals("RULE_ACTIVITY_SOURCE_UNAVAILABLE", issue.path("code").asText(), report.toPrettyString());
			} else assertTrue(report.path("passed").asBoolean(), report.toPrettyString());
		}
	}
	@Test void rerunningTheImportDoesNotOverwriteUserEditsOrDuplicateCases() {
		ObjectNode state = storage.read(s -> s); long commit = state.path("commitVersion").asLong(); assertEquals(0, seed.seed()); long afterCommit = storage.read(s -> s.path("commitVersion").asLong()); assertEquals(commit, afterCommit);
		JsonNode resource = state.path("resources").get(0); ObjectNode payload = (ObjectNode) resource.path("payload").deepCopy(); ((ObjectNode) payload.path("meta")).put("id", "USER-RENAMED-DEMO").put("name", "用户已调整的规则");
		rules.save(resource.path("resourceKey").asText(), "1", payload, new RuleIdentity.Actor("test-modeler", Set.of("MODELER")));
		assertEquals(0, seed.seed()); JsonNode preserved = rules.bundle(resource.path("resourceKey").asText()); assertEquals("用户已调整的规则", preserved.path("payload").path("meta").path("name").asText()); assertEquals(resource.path("cases").size(), preserved.path("cases").size());
	}
}
