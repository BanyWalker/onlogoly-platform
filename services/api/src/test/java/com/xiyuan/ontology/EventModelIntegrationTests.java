package com.xiyuan.ontology;

import static com.xiyuan.ontology.eventmodel.EventJson.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.http.MediaType.APPLICATION_JSON;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.time.Instant;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import com.xiyuan.ontology.eventmodel.storage.EventModelStore;
import com.xiyuan.ontology.objectfact.storage.FactStorage;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ObjectNode;

@SpringBootTest(properties = { "logging.level.root=OFF", "debug=false" })
@AutoConfigureMockMvc
class EventModelIntegrationTests {
	private static final Path WORKSPACE = Path.of("target/test-workspaces/events-" + UUID.randomUUID()).toAbsolutePath();
	private static final String ROOT = "/api/v1/event-model";
	@DynamicPropertySource static void workspace(DynamicPropertyRegistry r) { r.add("xiyuan.workspace.dir", WORKSPACE::toString); }
	@Autowired MockMvc http;
	@Autowired EventModelStore store;
	@Autowired FactStorage facts;

	@Test void independentFlowsReplayPublishPinAndAuditWithoutFactWrites() throws Exception {
		String original = facts.read(ObjectNode::toString);
		String base = ROOT + "/flows";
		var catalog = call(get(base), null, 200);
		var samples = catalog.path("examples");
		assertTrue(samples.size() >= 6, catalog.toString());
		long commit = store.read(root -> root.path("commitVersion").asLong());
		for (var model : samples) {
			var check = call(post(base+"/check"), model, 200);
			assertTrue(check.path("passed").asBoolean(), check.toString());
		}
		var model = (ObjectNode)JSON.readTree(java.nio.file.Files.readString(Path.of("../../ontology/model-packages/flow-examples/01-order.json")));
		var broken = model.deepCopy();
		broken.withArray("transitions").remove(0);
		assertFalse(call(post(base+"/check"), broken, 200).path("passed").asBoolean());
		broken = model.deepCopy();
		((ObjectNode)broken.path("cases").get(0).path("steps").get(0)).put("completed", 99);
		assertFalse(call(post(base+"/check"), broken, 200).path("passed").asBoolean());
		assertEquals(commit, (long)store.read(root -> root.path("commitVersion").asLong()));

		model.put("code", "T" + UUID.randomUUID());
		var flow = call(post(base), model, 200);
		var url = base+"/"+flow.path("id").asString();
		call(post(url+"/publications").header("If-Match",1), null, 422);
		call(post(url+"/reviews").header("If-Match",1), null, 200);
		call(put(url).header("If-Match",1), model, 412);
		call(post(url+"/publications").header("If-Match",2), null, 200);
		call(delete(url).header("If-Match",3), null, 409);
		var input = object().put("flowId",flow.path("id").asString()).put("version",1).put("id","a")
				.put("startedAt","2026-01-01T00:00:00Z").put("goal","验收").put("subject","同一参与方").put("target",100);
		call(post(base+"/runs"), input, 200);
		call(post(base+"/runs"), input.put("id","b"), 200);
		model.put("name","新版本");
		call(put(url).header("If-Match",3), model, 200);
		call(post(url+"/publications").header("If-Match",4), null, 422);
		call(post(url+"/reviews").header("If-Match",4), null, 200);
		call(post(url+"/publications").header("If-Match",5), null, 200);

		String entries = base+"/runs/a/entries";
		int revision = 1;
		for (var step : model.path("cases").get(2).path("steps")) {
			var body = (ObjectNode)step.deepCopy();
			body.remove(java.util.List.of("state","expected","completed"));
			body.put("source",model.path("triggers").get(0).path("source").asString());
			var result = call(post(entries).header("If-Match",revision),body,200);
			assertEquals(step.path("expected"),result.path("outcome"));
			assertEquals(step.path("completed").asInt(),result.path("run").path("completed").asInt());
			assertEquals(1,result.path("run").path("version").asInt());
			if (revision == 1) {
				commit = store.read(root -> root.path("commitVersion").asLong());
				var duplicate = call(post(entries).header("If-Match",1),body,200);
				assertEquals("DUPLICATE",duplicate.path("outcome").asString());
				assertEquals(commit,(long)store.read(root -> root.path("commitVersion").asLong()));
				var conflict = call(post(base+"/runs/b/entries").header("If-Match",1),body,200);
				assertEquals("CONFLICT",conflict.path("outcome").asString());
				assertEquals(0,conflict.path("run").path("completed").asInt());
				call(post(entries).header("If-Match",1),body.put("eventId","stale"),412);
			}
			revision++;
		}
		var updated = call(post(entries+"/3/resolution").header("If-Match",revision), object().put("note","已核原件"),200);
		assertTrue(updated.path("entries").get(2).has("resolution"));
		assertEquals(80,updated.path("completed").asInt());
		assertEquals(original, facts.read(ObjectNode::toString));
	}

	@Test void genericFlowChecksCoverageAndConflictsThenPinsPreview() throws Exception {
		String base=ROOT+"/flows";
		var demo=(ObjectNode)call(get(base),null,200).path("examples").path(0).deepCopy();
		var report=call(post(base+"/check"),demo,200);
		assertTrue(report.path("passed").asBoolean(),report.toString());
		assertEquals(report.path("coverage").path("total"), report.path("coverage").path("hit"));
		var broken=demo.deepCopy();
		broken.withArray("cases").remove(0);
		assertFalse(call(post(base+"/check"),broken,200).path("passed").asBoolean());
		broken=demo.deepCopy();
		((ObjectNode)broken.path("transitions").path(0)).put("condition","unrecognized");
		assertFalse(call(post(base+"/check"),broken,200).path("passed").asBoolean());
		broken=demo.deepCopy();
		((ObjectNode)broken.path("transitions").path(0).path("when").path("args").path(1)).put("op","LE");
		assertFalse(call(post(base+"/check"),broken,200).path("passed").asBoolean());
		demo.put("code","X"+UUID.randomUUID());
		var f=call(post(base),demo,200);
		var id=f.path("id").asString();
		call(post(base+"/"+id+"/reviews").header("If-Match",1),null,200);
		call(post(base+"/"+id+"/publications").header("If-Match",2),null,200);
		var sample=demo.path("cases").path(1);
		var start=object().put("flowId",id).put("version",1).put("startedAt","2025-01-01T00:00:00Z")
				.put("goal","试运行").put("id","v2").put("subject","测试");
		start.set("values",sample.path("values"));
		call(post(base+"/runs"),start,200);
		String url=base+"/runs/v2";
		int rev=1;
		for(var s:sample.path("steps")) {
			var step=(ObjectNode)s.deepCopy();
			step.remove(java.util.List.of("expected","state","pathId","expectedValues"));
			for(var t:demo.path("triggers"))if(t.path("code").equals(step.path("trigger")))step.set("source",t.path("source"));
			if (rev == 1) {
				var intake = step.deepCopy().put("intakeOnly",true);
				var receipt = call(post(url+"/preview").header("If-Match",rev),intake,200);
				assertEquals("RECEIVED",receipt.path("outcome").asString());
				intake.set("previewToken",receipt.path("previewToken"));
				var received = call(post(url+"/entries").header("If-Match",rev),intake,200).path("run");
				assertEquals(received.path("startedAt"),received.path("lastAt"));
				assertEquals("OPEN",received.path("state").asString());
				rev++;
				assertEquals("DUPLICATE",call(post(url+"/preview").header("If-Match",rev),step,200).path("outcome").asString());
				step.put("receiptSeq",1);
				call(post(url+"/preview").header("If-Match",rev),step.deepCopy().put("evidence","edited"),422);
				call(post(url+"/entries/1/resolution").header("If-Match",rev),object().put("note","premature"),422);
			}
			long before=store.read(r->r.path("commitVersion").asLong());
			var preview=call(post(url+"/preview").header("If-Match",rev),step,200);
			assertEquals(s.path("expected"),preview.path("outcome"),preview.toString());
			assertEquals(s.path("pathId"),preview.path("pathId"));
			step.set("previewToken",preview.path("previewToken"));
			call(post(url+"/entries").header("If-Match",rev),step.deepCopy().put("eventId","changed"),step.has("receiptSeq") ? 422 : 412);
			assertEquals(before,(long)store.read(r->r.path("commitVersion").asLong()));
			var res=call(post(url+"/entries").header("If-Match",rev),step,200);
			if (step.has("receiptSeq")) assertEquals(1,res.path("run").path("entries").path(1).path("appliesTo").asInt());
			assertEquals(s.path("expected"),res.path("outcome"));
			assertEquals(s.path("state"),res.path("run").path("state"));
			for(String k:s.path("expectedValues").propertyNames()) assertEquals(s.path("expectedValues").path(k).asInt(),res.path("run").path("values").path(k).asInt());
			assertEquals("DUPLICATE",call(post(url+"/entries").header("If-Match",rev),step,200).path("outcome").asString());
			rev++;
		}
		// Test a cold read through the real pointer and commit, including the signed report and computed values.
		var snapshot = WORKSPACE.resolve("restart");
		var source = WORKSPACE.resolve(".event-model-store");
		var destination = snapshot.resolve(".event-model-store");
		java.nio.file.Files.createDirectories(destination.resolve("commits"));
		var pointer = java.nio.file.Files.copy(source.resolve("current.json"),destination.resolve("current.json"));
		String name = JSON.readTree(java.nio.file.Files.readString(pointer)).path("hash").asString()+".json";
		java.nio.file.Files.copy(source.resolve("commits").resolve(name),destination.resolve("commits").resolve(name));
		var restored = new EventModelStore(snapshot.toString());
		try {
			assertNull(restored.problem());
			String beforeRestart = store.read(root -> hash(root));
			assertEquals(beforeRestart, restored.read(root -> hash(root)));
		} finally {
			restored.close();
		}
	}

	@Test void partialAndUnknownDraftsRoundTripWithOptimisticLocking() throws Exception {
		var draft = create("EVENT_TYPE", object().put("unknown", "preserve me")); String path = path(draft);
		var body = object(); body.set("payload", JSON.nullNode()); body.set("cases", array());
		call(put(path + "/draft"), body, 428);
		var saved = call(put(path + "/draft").header("If-Match", draft.path("revision").asLong()), body, 200);
		assertTrue(saved.path("payload").isNull());
		call(put(path + "/draft").header("If-Match", 1), body, 412);
		var result = publish(saved, UUID.randomUUID().toString());
		assertEquals("REJECTED", result.path("state").asText());
		assertTrue(call(get(path), null, 200).path("publications").isEmpty());
	}

	@Test void creationIdempotencyBindsTheExactRequest() throws Exception {
		String key = UUID.randomUUID().toString(); var body = object().put("kind", "EVENT_TYPE"); body.set("payload", object().put("name", "original"));
		var first = call(post(ROOT + "/resources").header("Idempotency-Key", key), body, 201);
		assertEquals(first.path("resourceKey"), call(post(ROOT + "/resources").header("Idempotency-Key", key), body, 201).path("resourceKey"));
		body.set("payload", object().put("name", "different")); call(post(ROOT + "/resources").header("Idempotency-Key", key), body, 409);
	}

	@Test void reviewedPublicationIsImmutableRecoverableAndProtectsItsCode() throws Exception {
		var draft = reviewed(create("EVENT_TYPE", eventDefinition())); String key = UUID.randomUUID().toString();
		var result = publish(draft, key); assertEquals("PUBLISHED", result.path("state").asText(), result.toString());
		assertEquals(result, publish(draft, key));
		assertEquals(result, call(get(ROOT + "/operations/" + key), null, 200));
		var bundle = call(get(path(draft)), null, 200); assertEquals(1, bundle.path("publications").size());
		assertFalse(bundle.path("publications").get(0).path("dependencies").get(0).path("elementKey").asText().isBlank());
		var body = object(); var changed = bundle.path("payload").deepCopy(); ((ObjectNode) changed).put("name", "Renamed"); body.set("payload", changed); body.set("cases", bundle.path("cases"));
		var saved = call(put(path(draft) + "/draft").header("If-Match", bundle.path("revision").asLong()), body, 200);
		assertNotEquals(saved.path("payload"), saved.path("publications").get(0).path("payload"));
		((ObjectNode) changed).put("code", "NEW_CODE"); body.set("payload", changed);
		call(put(path(draft) + "/draft").header("If-Match", saved.path("revision").asLong()), body, 409);
		call(delete(path(draft)).header("If-Match", saved.path("revision").asLong()), null, 409);
	}

	@Test void semanticChangesInvalidateReviewAndCannotUseOldToken() throws Exception {
		var draft = reviewed(create("EVENT_TYPE", eventDefinition())); String token = draft.path("reviewToken").asText();
		var body = object(); var changed = (ObjectNode) draft.path("payload").deepCopy(); changed.put("source", "a changed source"); body.set("payload", changed); body.set("cases", draft.path("cases"));
		var saved = call(put(path(draft) + "/draft").header("If-Match", draft.path("revision").asLong()), body, 200);
		assertFalse(saved.path("reviewCurrent").asBoolean());
		call(post(path(draft) + "/reviews").header("If-Match", saved.path("revision").asLong()), object().put("token", token), 412);
		assertEquals("REJECTED", publish(saved, UUID.randomUUID().toString()).path("state").asText());
	}

	@Test void publicationIsIsolatedAndRuntimeCommitsProgressExactlyOnce() throws Exception {
		var fixture = JSON.readTree(getClass().getResourceAsStream("/fix-event-publication.json"));
		var type = (ObjectNode) fixture.path("type");
		type.put("domainId", call(get("/api/v1/domains"), null, 200).get(0).path("domainId").asText());
		call(post("/api/v1/object-types").header("X-Xiyuan-Role","MODELER"), type, 200);
		var revision = facts.snapshot().revision();
		var event = reviewed(create("EVENT_TYPE", fixture.path("event")));
		var published = publish(event, UUID.randomUUID().toString());
		assertEquals("PUBLISHED", published.path("state").asText(), published.toString());
		var machine = fixture.path("machine");
		for (var transition : machine.path("transitions")) {
			if (!"EVENT".equals(transition.path("triggerKind").asText())) continue;
			((ObjectNode)transition).put("eventResourceKey", event.path("resourceKey").asText())
				.put("eventRevision", published.at("/publication/revision").asInt());
		}
		var draft = create("STATE_MACHINE", machine);
		var body = object();
		body.set("payload", machine);
		body.set("cases", fixture.path("cases"));
		var saved = call(put(path(draft) + "/draft").header("If-Match", draft.path("revision").asLong()), body, 200);
		var signed = call(post(path(draft) + "/reviews").header("If-Match", saved.path("revision").asLong()),
				object().put("token", saved.path("reviewToken").asText()), 200);
		var report = publish(signed, UUID.randomUUID().toString());
		assertEquals("PUBLISHED", report.path("state").asText(), report.toString());
		assertEquals(fixture.path("cases"), report.at("/publication/cases"));
		assertEquals(machine.path("transitions"), report.at("/publication/payload/transitions"));
		assertTrue(call(get(ROOT + "/capabilities"), null, 200).path("liveRuntimeAvailable").asBoolean());
		assertEquals(revision, facts.snapshot().revision());
		String api = "/api/v1/facts/", activities = api + "activities";
		String subject = factWrite(api+"instances", fixture.path("subject"), 200).path("instanceId").asText();
		var start = (ObjectNode)fixture.path("start");
		start.put("instanceId",subject).put("machineKey",draft.path("resourceKey").asText()).put("machineRevision",1);
		start.putArray("participantIds").add(subject);
		call(post(activities).header("If-Match",facts.snapshot().revision()),start,403);
		assertEquals("SUBMITTED",factWrite(activities,start,200).path("state").asText());
		String path = activities+"/run-1/events";
		var before = facts.snapshot().revision();
		factWrite(path,fixture.path("cancel"),422);
		var invalid = (ObjectNode)fixture.path("first").deepCopy();
		factWrite(path,invalid.put("source","other"),422);
		invalid = (ObjectNode)fixture.path("first").deepCopy();
		invalid.withObject("payload").put("quantity","40");
		factWrite(path,invalid,422);
		call(delete(api+"instances/"+subject).header("X-Xiyuan-Role","MODELER").header("If-Match",before),null,409);
		var progress = factWrite(path,fixture.path("first"),200);
		assertEquals("PARTIAL",progress.path("state").asText());
		assertEquals(40,progress.path("completed").asInt());
		assertEquals("PARTIAL",call(get(api+"instances/"+subject),null,200).at("/propertyValues/阶段").asText());
		var retry = call(post(path).header("X-Xiyuan-Role","MODELER").header("If-Match",before),fixture.path("first"),200);
		assertTrue(retry.path("duplicate").asBoolean());
		assertEquals(40,retry.path("completed").asInt());
		factWrite(path,((ObjectNode)fixture.path("second").deepCopy()).put("occurredAt",start.path("occurredAt").asText()),422);
		var conflict = (ObjectNode)fixture.path("first").deepCopy();
		conflict.withObject("payload").put("quantity",61);
		factWrite(path,conflict,409);
		conflict.put("eventId","different");
		factWrite(path,conflict,422);
		conflict.withObject("payload").put("quantity",-1);
		factWrite(path,conflict,422);
		var manual = object();
		manual.putObject("propertyValues").put("阶段","COMPLETE");
		call(patch(api+"instances/"+subject).header("X-Xiyuan-Role","MODELER").header("If-Match",before+1),manual,409);
		assertEquals(before+1,facts.snapshot().revision());
		var complete = factWrite(path,fixture.path("second"),200);
		assertEquals(100,complete.path("completed").asInt());
		assertTrue(complete.path("terminal").asBoolean());
		assertEquals("COMPLETE",call(get(api+"instances/"+subject),null,200).at("/propertyValues/阶段").asText());
		assertTrue(factWrite(path,fixture.path("first"),200).path("duplicate").asBoolean());
		factWrite(path,fixture.path("cancel"),409);
		assertEquals(before+2,facts.snapshot().revision());
		var trace = call(get(activities+"/run-1"),null,200);
		assertEquals(2,trace.path("steps").size());
		assertEquals("SUBMITTED",trace.at("/steps/0/from").asText());
		assertEquals("PARTIAL",trace.at("/steps/1/from").asText());
		assertEquals(fixture.at("/second/occurredAt"),trace.at("/steps/1/occurredAt"));
		assertEquals(fixture.at("/first/eventId"),trace.at("/steps/0/eventId"));
		assertEquals(1,call(get(activities).param("instanceId",subject),null,200).path("items").size());
		var next = (ObjectNode)fixture.path("subject");
		next.put("displayName","第二次");
		next.withObject("propertyValues").put("code","two");
		start.put("activityId","run-2").put("instanceId",factWrite(api+"instances",next,200).path("instanceId").asText());
		factWrite(activities,start,200);
		path = activities+"/run-2/events";
		factWrite(path,fixture.path("first"),409);
		factWrite(path,((ObjectNode)fixture.path("first")).put("eventId","e-3"),200);
		assertEquals(80,factWrite(path,((ObjectNode)fixture.path("first")).put("eventId","e-4"),200).path("completed").asInt());
		var stopped = factWrite(path,fixture.path("cancel"),200);
		assertEquals("CANCELLED",stopped.path("state").asText());
		assertEquals(80,stopped.path("completed").asInt());
		next.withObject("propertyValues").put("code","three");
		start.put("activityId","run-3").put("instanceId",factWrite(api+"instances",next,200).path("instanceId").asText());
		factWrite(activities,start,200);
		var single = (ObjectNode)fixture.path("second").deepCopy();
		single.put("eventId","single").withObject("payload").put("quantity",100);
		var done = factWrite(activities+"/run-3/events",single,200);
		assertTrue(done.path("terminal").asBoolean());
		assertEquals(1,done.path("steps").size());
	}

	private JsonNode factWrite(String path, JsonNode input, int status) throws Exception {
		return call(post(path).header("X-Xiyuan-Role","MODELER").header("If-Match",facts.snapshot().revision()), input, status);
	}

	@Test void stateMachineReusesModelEnumAndPublishesOnlyLegalPaths() throws Exception {
		var draft = reviewed(create("STATE_MACHINE", machineDefinition()));
		assertEquals("PUBLISHED", publish(draft, UUID.randomUUID().toString()).path("state").asText());
		var invalid = machineDefinition(); ((ObjectNode) invalid.path("states").get(1)).put("initial", true); ((ObjectNode) invalid.path("transitions").get(0)).put("from", "STOPPED");
		var bad = reviewed(create("STATE_MACHINE", invalid)); var report = publish(bad, UUID.randomUUID().toString());
		assertEquals("REJECTED", report.path("state").asText());
		assertTrue(report.path("report").path("issues").toString().contains("INITIAL_REQUIRED"));
		assertTrue(report.path("report").path("issues").toString().contains("PATH_INVALID"));
	}

	@Test void eventTriggerMustResolveAnActualFixedPublication() throws Exception {
		var event = reviewed(create("EVENT_TYPE", eventDefinition())); publish(event, UUID.randomUUID().toString());
		var machine = machineDefinition(); var transition = (ObjectNode) machine.path("transitions").get(0);
		transition.put("triggerKind", "EVENT").put("triggerCode", event.path("payload").path("code").asText()).put("eventResourceKey", event.path("resourceKey").asText()).put("eventRevision", 1);
		var draft = reviewed(create("STATE_MACHINE", machine)); assertEquals("PUBLISHED", publish(draft, UUID.randomUUID().toString()).path("state").asText());
		transition.put("eventRevision", 999); var invalid = reviewed(create("STATE_MACHINE", machine));
		assertTrue(publish(invalid, UUID.randomUUID().toString()).path("report").path("issues").toString().contains("EVENT_PUBLICATION_REQUIRED"));
	}

	@Test void malformedNestedDraftProducesReportInsteadOfServerError() throws Exception {
		var p = object().put("name", "unfinished"); p.set("transitions", array().add(JSON.nullNode()).add("bad")); p.set("states", object().put("wrong", true));
		var draft = create("STATE_MACHINE", p); assertEquals("REJECTED", publish(draft, UUID.randomUUID().toString()).path("state").asText());
		assertEquals(p, call(get(path(draft)), null, 200).path("payload"));
	}

	@Test void alertFlowSeparatesRegisteredFactsObservationAndCollaboration() throws Exception {
		String originalFacts = facts.read(ObjectNode::toString); var s = sandbox("ALERT");
		var denied = command(s, "CLOSE", object()); assertEquals("REJECTED", denied.path("outcome").asText());
		s = command(denied.path("session"), "ACK", object()).path("session"); assertEquals("firing", s.path("observation").asText());
		s = command(s, "REGISTER_RECOVERY", object().put("eventId", "E-1")).path("session"); assertEquals("firing", s.path("observation").asText());
		s = command(s, "APPLY_EVENT", object().put("eventId", "E-1")).path("session"); assertEquals("resolved", s.path("observation").asText()); assertEquals("acknowledged", s.path("state").asText());
		s = command(s, "CLOSE", object()).path("session"); assertEquals("closed", s.path("state").asText());
		assertEquals(originalFacts, facts.read(ObjectNode::toString), "sandbox must never change real facts");
	}

	@Test void previewDoesNotWriteEvenTheStoreCommitOrTimeline() throws Exception {
		var s = sandbox("ALERT"); long commit = store.read(root -> root.path("commitVersion").asLong());
		var result = command(s, "CLOSE", object().put("preview", true)); assertEquals("REJECTED", result.path("outcome").asText());
		assertEquals(commit, (long) store.read(root -> root.path("commitVersion").asLong()));
		assertEquals(s.path("timeline"), result.path("session").path("timeline"));
	}

	@Test void repeatedCommandReturnsOriginalReceiptAndStaleRequestCannotOverwrite() throws Exception {
		var s = sandbox("ALERT"); String key = UUID.randomUUID().toString(); var body = object().put("command", "ACK");
		var request = post(ROOT + "/sandboxes/" + s.path("id").asText() + "/commands").header("If-Match", s.path("revision").asLong()).header("Idempotency-Key", key);
		var first = call(request, body, 200); assertEquals(first, call(request, body, 200));
		body.put("command", "CLOSE"); call(request, body, 409);
		call(post(ROOT + "/sandboxes/" + s.path("id").asText() + "/commands").header("If-Match", 1).header("Idempotency-Key", UUID.randomUUID()), body, 412);
		var latest = call(get(ROOT + "/sandboxes/" + s.path("id").asText()), null, 200); assertEquals(2, latest.path("timeline").size());
	}

	@Test void pausedSourceLeavesEventWaitingAndClosingItDoesNotCreateEvidence() throws Exception {
		var s = sandbox("ALERT"); s = command(s, "REGISTER_RECOVERY", object().put("eventId", "E-2")).path("session"); s = command(s, "TOGGLE_SOURCE", object()).path("session");
		var result = command(s, "APPLY_EVENT", object().put("eventId", "E-2")); assertEquals("REJECTED", result.path("outcome").asText());
		s = command(result.path("session"), "CLOSE_UNAPPLIED", object().put("eventId", "E-2")).path("session");
		assertEquals("firing", s.path("observation").asText()); assertFalse(s.has("confirmedAt")); assertEquals("CLOSED_UNAPPLIED", s.path("events").get(0).path("status").asText());
	}

	@Test void staleRecoveryEvidenceBlocksCloseWithoutChangingTheConfirmedValue() throws Exception {
		var s = sandbox("ALERT"); s = command(s, "ACK", object()).path("session"); s = command(s, "REGISTER_RECOVERY", object().put("eventId", "E-3")).path("session"); s = command(s, "APPLY_EVENT", object().put("eventId", "E-3")).path("session");
		String id = s.path("id").asText(); store.write(root -> { for (var value : root.path("sandboxes")) if (value.path("id").asText().equals(id)) ((ObjectNode) value).put("confirmedAt", Instant.now().minusSeconds(301).toString()); return null; });
		var result = command(s, "CLOSE", object()); assertEquals("REJECTED", result.path("outcome").asText()); assertEquals("resolved", result.path("session").path("observation").asText()); assertEquals("acknowledged", result.path("session").path("state").asText());
	}

	@Test void ticketRequiresReasonAndAcceptanceAndStoppedBindingCannotResume() throws Exception {
		var s = sandbox("TICKET"); s = command(s, "START", object()).path("session"); var denied = command(s, "SUSPEND", object()); assertEquals("REJECTED", denied.path("outcome").asText());
		s = command(denied.path("session"), "SUSPEND", object().put("reason", "等待供应商")).path("session"); assertEquals("ticketPending", s.path("state").asText());
		s = command(s, "RESUME", object()).path("session"); s = command(s, "RESOLVE", object()).path("session"); denied = command(s, "CLOSE", object()); assertEquals("REJECTED", denied.path("outcome").asText());
		s = command(denied.path("session"), "ACCEPT", object()).path("session"); s = command(s, "CLOSE", object()).path("session"); assertEquals("closed", s.path("state").asText());
		s = command(s, "STOP_BINDING", object()).path("session"); assertEquals("REJECTED", command(s, "RESUME_BINDING", object()).path("outcome").asText());
	}

	@Test void serverIdentityCannotBeForgedByBodyOrHeaders() throws Exception {
		var draft = create("EVENT_TYPE", eventDefinition()); var body = object().put("token", draft.path("reviewToken").asText()).put("subject", "forged");
		draft = withCases(draft); body.put("token", draft.path("reviewToken").asText());
		var result = call(post(path(draft) + "/reviews").header("If-Match", draft.path("revision").asLong()).header("X-Xiyuan-Actor", "forged"), body, 200);
		assertEquals("modeler-local", result.path("review").path("subject").asText());
		assertTrue(call(get(ROOT + "/capabilities"), null, 200).path("liveRuntimeAvailable").asBoolean());
	}

	@Test void reopenedTicketRequiresNewAcceptance() throws Exception {
		var s = sandbox("TICKET"); s = command(s, "START", object()).path("session"); s = command(s, "RESOLVE", object()).path("session"); s = command(s, "ACCEPT", object()).path("session");
		s = command(s, "REOPEN", object()).path("session"); assertFalse(s.path("accepted").asBoolean());
		s = command(s, "RESOLVE", object()).path("session"); assertEquals("REJECTED", command(s, "CLOSE", object()).path("outcome").asText());
	}

	private JsonNode call(MockHttpServletRequestBuilder request, JsonNode body, int expected) throws Exception {
		if (body != null) request.contentType(APPLICATION_JSON).content(body.toString());
		var response = http.perform(request).andReturn().getResponse(); String content = response.getContentAsString(StandardCharsets.UTF_8);
		assertEquals(expected, response.getStatus(), content); var value = JSON.readTree(content); return value.has("data") ? value.path("data") : value;
	}
	private JsonNode create(String kind, JsonNode payload) throws Exception { var body = object().put("kind", kind); body.set("payload", payload); return call(post(ROOT + "/resources").header("Idempotency-Key", UUID.randomUUID()), body, 201); }
	private String path(JsonNode draft) { return ROOT + "/resources/" + draft.path("resourceKey").asText(); }
	private JsonNode withCases(JsonNode draft) throws Exception { var body = object(); body.set("payload", draft.path("payload")); body.set("cases", array().add(object().put("kind", "NORMAL").put("input", "合法输入").put("expected", "允许")).add(object().put("kind", "REJECTED").put("input", "不满足条件").put("expected", "拒绝"))); return call(put(path(draft) + "/draft").header("If-Match", draft.path("revision").asLong()), body, 200); }
	private JsonNode reviewed(JsonNode draft) throws Exception { draft = withCases(draft); return call(post(path(draft) + "/reviews").header("If-Match", draft.path("revision").asLong()), object().put("token", draft.path("reviewToken").asText()), 200); }
	private JsonNode publish(JsonNode draft, String key) throws Exception { return call(post(path(draft) + "/publications").header("If-Match", draft.path("revision").asLong()).header("Idempotency-Key", key), object(), 200); }
	private ObjectNode eventDefinition() { var p = object().put("name", "运行恢复").put("code", "EVT_" + UUID.randomUUID()).put("description", "实例已恢复").put("owner", "运维团队").put("objectTypeRef", "OBJ-SERVICE-INSTANCE").put("source", "监控系统"); p.putArray("fields").add(object().put("name", "observedAt").put("type", "DateTime").put("required", true)); return p; }
	private ObjectNode machineDefinition() { var p = object().put("name", "运行状态").put("code", "SM_" + UUID.randomUUID()).put("description", "运行状态的受控变化").put("owner", "运维团队").put("objectTypeRef", "OBJ-SERVICE-INSTANCE").put("attributeId", "ATTR-INSTANCE-STATUS").put("dimensionCode", "RUNTIME").put("mode", "MANAGED"); p.putArray("states").add(object().put("code", "HEALTHY").put("initial", true)).add(object().put("code", "DEGRADED")).add(object().put("code", "STOPPED").put("final", true)); p.putArray("transitions").add(object().put("id", "degrade").put("name", "降级").put("from", "HEALTHY").put("to", "DEGRADED").put("triggerKind", "REQUEST").put("triggerCode", "DEGRADE").put("guard", "NONE")); return p; }
	private JsonNode sandbox(String scenario) throws Exception { return call(post(ROOT + "/sandboxes"), object().put("scenario", scenario), 201); }
	private JsonNode command(JsonNode session, String command, ObjectNode body) throws Exception { body.put("command", command); return call(post(ROOT + "/sandboxes/" + session.path("id").asText() + "/commands").header("If-Match", session.path("revision").asLong()).header("Idempotency-Key", UUID.randomUUID()), body, 200); }
}
