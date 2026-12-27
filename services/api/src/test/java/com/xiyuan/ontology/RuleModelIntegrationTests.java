package com.xiyuan.ontology;

import static com.xiyuan.ontology.rulemodel.RuleJson.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.http.MediaType.APPLICATION_JSON;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import java.nio.charset.StandardCharsets;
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
import tools.jackson.databind.node.ObjectNode;

@SpringBootTest(properties = { "logging.level.root=OFF", "debug=false" })
@AutoConfigureMockMvc
class RuleModelIntegrationTests {
	private static final Path WORKSPACE = Path.of("target/test-workspaces/rules-" + UUID.randomUUID()).toAbsolutePath();
	private static final String ROOT = "/api/v1/rule-model";
	@DynamicPropertySource static void workspace(DynamicPropertyRegistry r) { r.add("xiyuan.workspace.dir", WORKSPACE::toString); }
	@Autowired MockMvc http;

	@Test void lifecyclePinsThePublishedDecisionAndDistinguishesMissingInputs() throws Exception {
		String key=create(validDefinition());
		addEvidenceAndCases(key);
		assertEquals("PUBLISHED",publish(key).path("state").asText());
		String base="/api/v1/event-model/flows";
		var model=(ObjectNode)MAPPER.readTree(java.nio.file.Files.readString(Path.of("../../ontology/model-packages/flow-examples/v2/07-ticket.json")));
		model.put("code","F"+UUID.randomUUID());
		var rule=object().put("kind","RULE").put("ref",key+"@1").put("result","yes");
		rule.putObject("inputs").putObject("flag").put("kind","VAR").put("binding","event.eligible");
		((tools.jackson.databind.node.ArrayNode)model.path("transitions").path(0).path("when").path("args")).set(1,rule);
		var result=data(post(base+"/check"),model,200);
		assertTrue(result.path("passed").asBoolean(),result.toString());
		assertEquals("UNKNOWN",result.path("results").path(0).path("checks").path(0).path("outcome").asText());
		var flow=data(post(base),model,200);
		String url=base+"/"+flow.path("id").asText();
		data(post(url+"/reviews").header("If-Match",1),object(),200);
		var frozen=data(post(url+"/publications").header("If-Match",2),object(),200);
		assertTrue(frozen.path("publications").path(0).path("rules").has(key+"@1"));
		rule.put("ref",key+"@2");
		assertFalse(data(post(base+"/check"),model,200).path("passed").asBoolean());
		var current=bundle(key);
		ObjectNode next=(ObjectNode)current.path("payload").deepCopy();
		((ObjectNode)next.path("meta")).put("name","revised decision");
		data(put(path(key)+"/draft").header("If-Match",current.path("generation").asLong()),object().set("payload",next),200);
		assertEquals("PUBLISHED",publish(key).path("state").asText());
		assertTrue(data(post(base+"/check"),model,200).path("passed").asBoolean());
		var start=object().put("flowId",flow.path("id").asText()).put("id","pinned").put("version",1)
			.put("subject","test").put("goal","verify").put("startedAt","2026-01-01T00:00:00Z");
		start.set("values",model.path("cases").path(0).path("values"));
		data(post(base+"/runs"),start,200);
		var input=(ObjectNode)model.path("cases").path(0).path("steps").path(2).deepCopy();
		input.remove(java.util.List.of("expected","state","pathId"));
		input.set("source",model.path("triggers").path(0).path("source"));
		var preview=data(post(base+"/runs/pinned/preview").header("If-Match",1),input,200);
		assertEquals("APPLIED",preview.path("outcome").asText());
		assertTrue(preview.path("branches").toString().contains(key+"@1"));
	}

	@Test void arbitraryDraftsAreLosslessAndStaleWritesDoNotOverwrite() throws Exception {
		String requestKey = UUID.randomUUID().toString();
		ObjectNode body = object().put("resourceKind", "RULE"); body.set("payload", MAPPER.nullNode());
		JsonNode resource = data(post(ROOT + "/resources").header("Idempotency-Key", requestKey), body, 201);
		String key = resource.path("resourceKey").asText();
		assertTrue(resource.path("payload").isNull());
		assertEquals(key, data(post(ROOT + "/resources").header("Idempotency-Key", requestKey), body, 201).path("resourceKey").asText());
		body.put("payload", "a half-finished JSON definition");
		data(put(path(key) + "/draft"), body, 428);
		JsonNode saved = data(put(path(key) + "/draft").header("If-Match", 1), body, 200);
		assertEquals("a half-finished JSON definition", saved.path("payload").asText());
		data(put(path(key) + "/draft").header("If-Match", 1), object().put("payload", "overwritten"), 412);
		assertEquals(saved.path("payload"), bundle(key).path("payload"));
		assertEquals(0, bundle(key).path("reports").size());
		JsonNode operation = publish(key); assertEquals("REJECTED", operation.path("state").asText());
		assertEquals(0, bundle(key).path("publications").size());
	}

	@Test void malformedNestedFieldsStayReadableAndReturnAStaticReport() throws Exception {
		ObjectNode malformed = (ObjectNode) MAPPER.readTree("{\"meta\":{\"id\":{},\"name\":[],\"domainId\":null},\"category\":\"Decision\",\"common\":{\"inputs\":null,\"parameters\":[null]},\"categoryConfig\":{\"steps\":[null],\"conclusions\":[null]}}");
		String key = create(malformed); data(get(ROOT + "/resources"), null, 200); assertEquals(malformed, bundle(key).path("payload"));
		assertEquals("REJECTED", publish(key).path("state").asText()); assertFalse(bundle(key).path("reports").isEmpty());
	}

	@Test void objectConstraintUsesRealFixedModelFieldsAndPinsEnumEvidence() throws Exception {
		JsonNode object = null; for (JsonNode entry : data(get(ROOT + "/catalog"), null, 200).path("objects")) if (entry.path("id").asText().equals("OBJ-APPLICATION") && !entry.path("historical").asBoolean()) object = entry;
		assertNotNull(object); ObjectNode ref = object().put("ownerKey", object.path("elementKey").asText()).put("ownerRevision", object.path("revision").asInt());
		ObjectNode attribute = ref.deepCopy().put("memberId", "ATTR-APP-CRITICALITY");
		ObjectNode definition = validDefinition(); definition.put("category", "Constraint");
		((tools.jackson.databind.node.ArrayNode) definition.path("common").path("inputs")).add(object().put("inputKey", "app").put("name", "Application").put("alias", "app").put("kind", "OBJECT").put("mode", "ONE").put("min", 1).put("max", 1).set("typeRef", ref));
		ObjectNode assertion = object().put("nodeId", "assertion").put("kind", "COMPARE").put("op", "EQ");
		assertion.set("left", object().put("nodeId", "criticality").put("kind", "FIELD").set("receiver", object().put("nodeId", "app-var").put("kind", "VAR").put("binding", "app")));
		((ObjectNode) assertion.path("left")).set("attributeRef", attribute);
		assertion.set("right", object().put("nodeId", "p0").put("kind", "LITERAL").put("dataType", "Enumeration").put("value", "P0").set("enumRef", attribute));
		definition.set("categoryConfig", object().put("location", "OBJECT").put("targetInputKey", "app").put("violationDescription", "Application is not P0").set("assertion", assertion));
		String key = create(definition); addEvidenceAndCases(key);
		for (JsonNode c : bundle(key).path("cases")) {
			ObjectNode p = (ObjectNode) c.path("payload").deepCopy(); boolean negative = p.path("type").asText().equals("NEGATIVE");
			((ObjectNode) p.path("observations").path("inputKnowledge")).put("app", "KNOWN");
			ObjectNode observation = object().set("objectTypeRef", ref); ObjectNode properties = observation.putObject("properties");
			for (JsonNode field : object.path("attributes")) if (field.path("required").asBoolean()) { JsonNode choice = field.path("allowedValues").get(0); properties.put(field.path("id").asText(), field.path("dataType").asText().equals("Enumeration") ? (choice.isString() ? choice.asText() : choice.path("code").asText()) : "example"); }
			properties.put("ATTR-APP-CRITICALITY", negative ? "P1" : "P0"); ((ObjectNode) p.path("observations").path("inputBindings")).set("app", observation);
			((ObjectNode) p.path("expected")).put("outcome", negative ? "VIOLATED" : "SATISFIED"); p.putArray("coverageTargets").addObject().put("kind", "ASSERTION").put("targetKey", "assertion");
			data(put(path(key) + "/cases/" + c.path("caseKey").asText()).header("If-Match", c.path("revision").asInt()), object().set("payload", p), 200); confirmCase(key, c.path("caseKey").asText());
		}
		assertEquals("PUBLISHED", publish(key).path("state").asText(), bundle(key).path("reports").toPrettyString());
		assertEquals(ref.path("ownerRevision"), bundle(key).path("publications").get(0).path("manifest").path("dependencies").get(0).path("ownerRevision"));
	}

	@Test void openAccessAllowsModelingAndReviewWhileTheServerOwnsAuditIdentity() throws Exception {
		var result = http.perform(post(ROOT + "/resources").header("Idempotency-Key", UUID.randomUUID()).header("X-Xiyuan-Role", "MODELER").header("X-Xiyuan-Actor", "forged").contentType(APPLICATION_JSON).content("{\"resourceKind\":\"RULE\"}")).andReturn().getResponse();
		assertEquals(201, result.getStatus());
		JsonNode caps = MAPPER.readTree(http.perform(get(ROOT + "/capabilities")).andReturn().getResponse().getContentAsString()).path("data");
		assertTrue(caps.path("canModel").asBoolean());
		assertTrue(caps.path("canReview").asBoolean());
		assertEquals("modeler-local", caps.path("subject").asText());
		String key = create(validDefinition());
		data(post(path(key) + "/reviews"), object().put("targetVersion", bundle(key).path("reviewToken").asText()).put("verdict", "CONFIRMED").put("subject", "forged"), 200);
		assertEquals("modeler-local", bundle(key).path("reviews").get(0).path("subject").asText());
	}

	@Test void decisionCanPublishFromEmptyEvidenceAndSnapshotsRemainImmutable() throws Exception {
		String key = create(validDefinition());
		assertEquals("REJECTED", publish(key).path("state").asText());
		addEvidenceAndCases(key);
		JsonNode ready = bundle(key); String requestKey = UUID.randomUUID().toString();
		ObjectNode body = object().put("candidateToken", ready.path("candidateToken").asText());
		data(post(path(key) + "/publications").header("If-Match", ready.path("generation").asLong()).header("Idempotency-Key", requestKey), body, 202);
		JsonNode operation = waitOperation(requestKey); assertEquals("PUBLISHED", operation.path("state").asText(), bundle(key).path("reports").toPrettyString());
		data(post(path(key) + "/publications").header("If-Match", ready.path("generation").asLong()).header("Idempotency-Key", requestKey), body, 202);
		JsonNode published = bundle(key); assertEquals(1, published.path("publications").size()); assertFalse(published.path("hasUnpublishedChanges").asBoolean());
		JsonNode snapshot = published.path("publications").get(0).deepCopy();
		ObjectNode next = (ObjectNode) published.path("payload").deepCopy(); ((ObjectNode) next.path("meta")).put("name", "A display rename");
		JsonNode renamed = data(put(path(key) + "/draft").header("If-Match", published.path("generation").asLong()), object().set("payload", next), 200);
		assertEquals(published.path("semanticRevision"), renamed.path("semanticRevision"));
		JsonNode renamedBundle = bundle(key);
		assertEquals(published.path("cases").get(0).path("reviewToken"), renamedBundle.path("cases").get(0).path("reviewToken"));
		assertTrue(renamedBundle.path("reports").get(renamedBundle.path("reports").size() - 1).path("stale").asBoolean());
		assertEquals(snapshot, renamedBundle.path("publications").get(0));
		assertEquals("PUBLISHED", publish(key).path("state").asText());
		JsonNode after = bundle(key); assertEquals(2, after.path("publications").size());
		data(delete(path(key)).header("If-Match", after.path("generation").asLong()), null, 409);
		((ObjectNode) next.path("categoryConfig").path("steps").get(0).path("when").path("right")).put("value", false);
		data(put(path(key) + "/draft").header("If-Match", after.path("generation").asLong()), object().set("payload", next), 200);
		assertEquals("REJECTED", publish(key).path("state").asText());
		assertEquals(snapshot, bundle(key).path("publications").get(0));
	}

	@Test void staleCaseReviewAndEvidenceVersionsCannotBeSilentlyAdopted() throws Exception {
		String key = create(validDefinition()); addEvidenceAndCases(key);
		JsonNode before = bundle(key), c = before.path("cases").get(0); String oldToken = c.path("reviewToken").asText();
		ObjectNode payload = (ObjectNode) c.path("payload").deepCopy(); payload.put("title", "Changed case text");
		data(put(path(key) + "/cases/" + c.path("caseKey").asText()).header("If-Match", c.path("revision").asInt()), object().set("payload", payload), 200);
		data(post(path(key) + "/cases/" + c.path("caseKey").asText() + "/reviews"), object().put("targetVersion", oldToken).put("verdict", "CONFIRMED"), 409);
		assertEquals("REJECTED", publish(key).path("state").asText());
		JsonNode current = bundle(key).path("cases").get(0);
		data(post(path(key) + "/cases/" + current.path("caseKey").asText() + "/reviews"), object().put("targetVersion", current.path("reviewToken").asText()).put("verdict", "CONFIRMED"), 200);
		assertEquals("PUBLISHED", publish(key).path("state").asText());
		JsonNode e = bundle(key).path("evidence").get(0);
		data(put(path(key) + "/evidence/" + e.path("evidenceKey").asText()).header("If-Match", e.path("revision").asInt()), object().set("payload", object().put("title", "new evidence").put("source", "new source").put("content", "new content")), 200);
		assertEquals(current.path("reviewToken"), bundle(key).path("cases").get(0).path("reviewToken"));
	}

	@Test void ruleSetPinsMembersAndRejectsCyclesAndUnpublishedMembers() throws Exception {
		String member = create(validDefinition()); addEvidenceAndCases(member); assertEquals("PUBLISHED", publish(member).path("state").asText());
		ObjectNode payload = object(); payload.set("meta", validDefinition().path("meta").deepCopy()); ((ObjectNode) payload.path("meta")).put("id", "SET-" + UUID.randomUUID()); payload.put("compositionType", "ORDERED"); payload.putArray("members").addObject().put("resourceKey", member).put("releaseRevision", 1); payload.putArray("orderEdges");
		String key = data(post(ROOT + "/resources").header("Idempotency-Key", UUID.randomUUID()), object().put("resourceKind", "RULESET").set("payload", payload), 201).path("resourceKey").asText();
		assertEquals("PUBLISHED", publish(key).path("state").asText());
		payload.withArray("orderEdges").addObject().put("from", member).put("to", member);
		data(put(path(key) + "/draft").header("If-Match", bundle(key).path("generation").asLong()), object().set("payload", payload), 200);
		assertEquals("REJECTED", publish(key).path("state").asText());
		assertTrue(bundle(key).path("reports").toString().contains("RULESET_ORDER_CYCLE"));
	}

	@Test void missingTerminologyIsVisibleAndDoesNotInventAnEligibilityPublication() throws Exception {
		ObjectNode definition = validDefinition(); definition.put("category", "Eligibility"); definition.set("categoryConfig", object().put("activityRef", "fake-term"));
		String key = create(definition); assertEquals("REJECTED", publish(key).path("state").asText());
		assertTrue(bundle(key).path("reports").toString().contains("RULE_ACTIVITY_SOURCE_UNAVAILABLE"));
	}

	@Test void inputValidationCasesAreCheckedAgainstActualStaticInputIssues() throws Exception {
		String key = create(validDefinition()); addEvidenceAndCases(key);
		JsonNode b = bundle(key); ObjectNode p = (ObjectNode) b.path("cases").get(0).path("payload").deepCopy();
		p.put("kind", "INPUT_VALIDATION").put("title", "Missing required flag");
		((ObjectNode) p.path("observations").path("inputKnowledge")).put("flag", "NOT_PROVIDED");
		p.set("expected", object().put("inputStatus", "INCOMPLETE")); p.putArray("expectedIssues").add("RULE_INPUT_MISSING");
		JsonNode c = data(post(path(key) + "/cases"), object().set("payload", p), 201); confirmCase(key, c.path("caseKey").asText());
		assertEquals("PUBLISHED", publish(key).path("state").asText());
		((ObjectNode) p.path("observations").path("inputKnowledge")).put("flag", "KNOWN");
		data(put(path(key) + "/cases/" + c.path("caseKey").asText()).header("If-Match", 1), object().set("payload", p), 200); confirmCase(key, c.path("caseKey").asText());
		assertEquals("REJECTED", publish(key).path("state").asText());
		assertTrue(bundle(key).path("reports").toString().contains("RULE_CASE_EXPECTED_INCOMPATIBLE"));
	}

	@Test void classificationSupportsMultipleStableCategoryOutcomesWithoutPartialOrDuplicateResults() throws Exception {
		ObjectNode p = validDefinition(); p.put("category", "Classification"); ObjectNode config = (ObjectNode) p.path("categoryConfig");
		config.set("categorySource", object().put("kind", "CUSTOM")); config.put("policy", "MULTI").put("unmatchedOutcome", "UNCLASSIFIED");
		config.putArray("customCategories").addObject().put("categoryKey", "yes").put("name", "Yes").put("code", "YES").put("meaning", "Selected category");
		config.remove(java.util.List.of("conclusions", "defaultRef")); String key = create(p); addEvidenceAndCases(key);
		for (JsonNode c : bundle(key).path("cases")) {
			ObjectNode payload = (ObjectNode) c.path("payload").deepCopy(); ObjectNode expected = (ObjectNode) payload.path("expected");
			if (payload.path("type").asText().equals("NEGATIVE")) expected.put("outcome", "UNCLASSIFIED"); else expected.putArray("outcome").add("yes");
			data(put(path(key) + "/cases/" + c.path("caseKey").asText()).header("If-Match", c.path("revision").asInt()), object().set("payload", payload), 200); confirmCase(key, c.path("caseKey").asText());
		}
		assertEquals("PUBLISHED", publish(key).path("state").asText(), bundle(key).path("reports").toPrettyString());
		JsonNode c = bundle(key).path("cases").get(0); ObjectNode payload = (ObjectNode) c.path("payload").deepCopy(); ((ObjectNode) payload.path("expected")).putArray("outcome").add("yes").add("yes");
		data(put(path(key) + "/cases/" + c.path("caseKey").asText()).header("If-Match", c.path("revision").asInt()), object().set("payload", payload), 200); confirmCase(key, c.path("caseKey").asText());
		assertEquals("REJECTED", publish(key).path("state").asText());
	}
	private void confirmCase(String key, String caseKey) throws Exception { for (JsonNode c : bundle(key).path("cases")) if (caseKey.equals(c.path("caseKey").asText())) data(post(path(key) + "/cases/" + caseKey + "/reviews"), object().put("targetVersion", c.path("reviewToken").asText()).put("verdict", "CONFIRMED"), 200); }

	private String create(ObjectNode definition) throws Exception { return data(post(ROOT + "/resources").header("Idempotency-Key", UUID.randomUUID()), object().put("resourceKind", "RULE").set("payload", definition), 201).path("resourceKey").asText(); }
	private ObjectNode validDefinition() throws Exception {
		String domain = data(get(ROOT + "/catalog"), null, 200).path("domains").get(0).path("domainId").asText();
		ObjectNode p = (ObjectNode) MAPPER.readTree("""
		{"meta":{"id":"placeholder","name":"Flag decision","description":"Choose a fixed conclusion","domainId":""},"category":"Decision","common":{"inputs":[{"inputKey":"flag","name":"Flag","alias":"flag","kind":"VALUE","dataType":"Boolean","mode":"ONE","min":1,"max":1}],"parameters":[],"unknownPolicy":"TRI_STATE_V1"},"categoryConfig":{"steps":[{"stepId":"step","kind":"normal","when":{"nodeId":"compare","kind":"COMPARE","op":"EQ","left":{"nodeId":"flag-var","kind":"VAR","binding":"flag"},"right":{"nodeId":"true","kind":"LITERAL","dataType":"Boolean","value":true}},"resultRef":"yes"}],"conclusions":[{"conclusionKey":"yes","name":"Yes","code":"YES","meaning":"Flag is true"},{"conclusionKey":"no","name":"No","code":"NO","meaning":"Flag is false"}],"defaultRef":"no"}}
		""");
		((ObjectNode) p.path("meta")).put("domainId", domain).put("id", "RULE-" + UUID.randomUUID()); return p;
	}
	private void addEvidenceAndCases(String key) throws Exception {
		JsonNode evidence = data(post(path(key) + "/evidence"), object().set("payload", object().put("title", "Business policy").put("source", "Policy 1 §2").put("content", "When flag is true choose YES, otherwise NO.")), 201);
		for (String type : new String[] { "POSITIVE", "NEGATIVE", "BOUNDARY" }) {
			boolean negative = type.equals("NEGATIVE"); ObjectNode c = object().put("title", type).put("kind", "BUSINESS").put("type", type).put("reviewerKey", "modeler-local");
			c.putArray("evidenceRefs").addObject().put("evidenceKey", evidence.path("evidenceKey").asText()).put("evidenceRevision", 1);
			if (!negative) c.putArray("coverageTargets").addObject().put("kind", "STEP").put("targetKey", "step"); else c.putArray("coverageTargets");
			ObjectNode observations = c.putObject("observations"); observations.putObject("inputKnowledge").put("flag", "KNOWN"); observations.putObject("inputBindings").put("flag", !negative); observations.putObject("inputCompleteness");
			c.putObject("expected").put("inputStatus", "VALID").put("applicability", "APPLICABLE").put("judgmentStatus", "DETERMINED").put("outcome", negative ? "no" : "yes");
			JsonNode created = data(post(path(key) + "/cases"), object().set("payload", c), 201);
			JsonNode current = null; for (JsonNode item : bundle(key).path("cases")) if (created.path("caseKey").equals(item.path("caseKey"))) current = item;
			assertNotNull(current); data(post(path(key) + "/cases/" + current.path("caseKey").asText() + "/reviews"), object().put("targetVersion", current.path("reviewToken").asText()).put("verdict", "CONFIRMED"), 200);
		}
	}
	private JsonNode bundle(String key) throws Exception { return data(get(path(key) + "/edit-bundle"), null, 200); }
	private JsonNode publish(String key) throws Exception { JsonNode b = bundle(key); String requestKey = UUID.randomUUID().toString(); data(post(path(key) + "/publications").header("If-Match", b.path("generation").asLong()).header("Idempotency-Key", requestKey), object().put("candidateToken", b.path("candidateToken").asText()), 202); return waitOperation(requestKey); }
	private JsonNode waitOperation(String requestKey) throws Exception { for (int i = 0; i < 100; i++) { JsonNode op = data(get(ROOT + "/publication-requests/" + requestKey), null, 200); if (!op.path("state").asText().equals("PENDING")) return op; Thread.sleep(20); } fail("Publication did not complete"); return null; }
	private String path(String key) { return ROOT + "/resources/" + key; }
	private JsonNode data(MockHttpServletRequestBuilder request, JsonNode body, int expected) throws Exception {
		if (body != null) request.contentType(APPLICATION_JSON).content(body.toString());
		var response = http.perform(request).andReturn().getResponse(); String text = response.getContentAsString(StandardCharsets.UTF_8); assertEquals(expected, response.getStatus(), text); JsonNode envelope = MAPPER.readTree(text); return expected < 300 ? envelope.path("data") : envelope;
	}
}
