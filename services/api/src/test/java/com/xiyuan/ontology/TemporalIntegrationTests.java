package com.xiyuan.ontology;

import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import com.xiyuan.ontology.modeling.codec.ModelJsonCodec;
import com.xiyuan.ontology.modeling.model.ModelDefinition.Kind;
import com.xiyuan.ontology.modeling.storage.ModelStorage;
import com.xiyuan.ontology.objectfact.storage.FactStorage;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ObjectNode;
import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.http.MediaType.APPLICATION_JSON;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;

@SpringBootTest(properties = {"logging.level.root=WARN", "debug=false", "xiyuan.rules.seed-demo=false"})
@AutoConfigureMockMvc
class TemporalIntegrationTests {
	private static final Path WORKSPACE = Path.of("target/test-workspaces/temporal-" + UUID.randomUUID()).toAbsolutePath();
	@DynamicPropertySource static void workspace(DynamicPropertyRegistry registry) { registry.add("xiyuan.workspace.dir", WORKSPACE::toString); }
	@Autowired MockMvc http;
	@Autowired ModelStorage models;
	@Autowired FactStorage facts;
	private final JsonMapper json = JsonMapper.builder().build();
	private final ModelJsonCodec codec = new ModelJsonCodec();
	private ObjectNode fixture;
	private final List<String> instances = new ArrayList<>();

	@BeforeEach void reset() throws Exception {
		fixture = (ObjectNode) json.readTree(getClass().getResourceAsStream("/fix-relation-records/model.json"));
		((ObjectNode) fixture.path("objects").get(0)).withArray("attributes")
			.add(json.readTree(getClass().getResourceAsStream("/fix-relation-records/temporal-attribute.json")));
		String domainId = data(get("/api/v1/domains"), null, 200).get(0).path("domainId").asString();
		((ObjectNode) fixture.path("domains").get(0)).put("domainId", domainId);
		for (JsonNode type : fixture.path("objects")) ((ObjectNode) type).put("domainId", domainId);
		for (JsonNode type : fixture.path("relations")) ((ObjectNode) type).put("domainId", domainId);
		models.write("ENV-OM-001", session -> {
			session.relations().findAll().forEach(value -> session.relations().delete(value.elementKey()));
			session.objects().findAll().forEach(value -> session.objects().delete(value.elementKey()));
			session.domains().findAll().forEach(value -> session.domains().delete(value.elementKey()));
			session.layout().save(new com.xiyuan.ontology.modeling.model.LayoutState(session.layout().get().revision() + 1, Map.of(), Map.of()), session.layout().get().revision());
			fixture.path("domains").forEach(value -> session.domains().save(codec.definition(UUID.randomUUID(), Kind.DOMAIN, (ObjectNode) value)));
			fixture.path("objects").forEach(value -> session.objects().save(codec.definition(UUID.randomUUID(), Kind.OBJECT, (ObjectNode) value)));
			fixture.path("relations").forEach(value -> session.relations().save(codec.definition(UUID.randomUUID(), Kind.RELATION, (ObjectNode) value)));
			return null;
		});
		facts.write(null, state -> { state.putArray("instances"); state.putArray("relationInstances"); state.putArray("records"); state.remove(java.util.List.of("temporal","temporalEntries","provenance","evidence")); state.withObject("meta").remove("constraintMode"); return null; });
		instances.clear();
		for (JsonNode input : fixture.path("instances")) instances.add(data(post("/api/v1/facts/instances"), input, 200).path("instanceId").asString());
	}
	private static final String API = "/api/v1/facts/temporal";
	private JsonNode state(String owner) throws Exception {
		return data(get(API).param("ownerId", owner), null, 200);
	}
	private ObjectNode bind(boolean relation, String attr, String plan) throws Exception {
		var request = json.createObjectNode().put("kind","bindings").put("action","save")
			.put("target",relation ? "relation" : "object")
			.put("typeId", fixture.path(relation ? "relations" : "objects").get(0).path("id").asString())
			.put("attributeId",attr).put("planId",plan);
		String id = data(post(API),request,200).path("id").asString();
		return json.createObjectNode().put("bindingId",id).put("planId",plan).put("action","capture");
	}
	private ObjectNode request(ObjectNode change) {
		ObjectNode input = json.createObjectNode();
		input.putArray("temporalChanges").add(change);
		return input;
	}
	@Test void manualSelectionAndHistoricalCorrection() throws Exception {
		String owner = instances.getFirst(), url = "/api/v1/facts/instances/" + owner;
		var before = facts.snapshot().instance(owner);
		var attr = fixture.path("objects").get(0).path("attributes").get(2);
		String name = attr.path("name").asString();
		var edit = bind(false, attr.path("id").asString(), "announced");
		assertEquals(before, facts.snapshot().instance(owner));
		assertTrue(state(owner).path("entries").isEmpty());
		var first = json.createObjectNode();
		first.putObject("propertyValues").put(name,"current");
		data(patch(url), first, 200);
		var entry = state(owner).path("entries").get(0);
		assertTrue(entry.path("current").asBoolean());
		assertTrue(entry.path("times").isEmpty());
		edit.put("action","times").put("entryId",entry.path("id").asString());
		edit.putObject("times").put("changed","2024-01-01").put("published","2024-01-03T10:20");
		data(patch(url),request(edit),200);
		edit.remove("entryId");
		edit.put("action","append").put("value","old");
		edit.putObject("times").put("changed","2023-01-01");
		data(patch(url),request(edit),200);
		assertEquals("current",state(owner).path("values").path(name).asString());
		var rows = state(owner).path("entries");
		assertEquals(2,rows.size());
		assertEquals("2024-01-01",rows.get(0).path("times").path("changed").asString());
		edit.put("action","select").put("entryId",rows.get(1).path("id").asString());
		data(patch(url),request(edit),200);
		assertEquals("old",state(owner).path("values").path(name).asString());
		assertFalse(state(owner).path("entries").get(0).path("current").asBoolean());
		data(post(API),json.createObjectNode().put("action","delete").put("kind","bindings").put("id",edit.path("bindingId").asString()),422);
	}
	@Test void drawerSavesHistoryAndCurrentTogetherOrRollsBack() throws Exception {
		String owner = instances.getFirst(), url = "/api/v1/facts/instances/" + owner;
		var attr = fixture.path("objects").get(0).path("attributes").get(2);
		String name = attr.path("name").asString();
		var original = json.createObjectNode();
		original.putObject("propertyValues").put(name, "original");
		data(patch(url), original, 200);
		var capture = bind(false, attr.path("id").asString(), "announced");
		capture.putObject("times").put("changed", "2024-01-01");
		var history = capture.deepCopy().put("action", "append").put("value", "past");
		history.putObject("times").put("changed", "2022-01-01");
		var next = history.deepCopy().put("value", "next").put("makeCurrent", true);
		next.putObject("times").put("changed", "2025-02-29");
		var batch = request(capture);
		batch.withArray("temporalChanges").add(history).add(next);
		long revision = revision();
		data(patch(url), batch, 422);
		assertEquals(revision, revision());
		assertTrue(state(owner).path("entries").isEmpty());
		assertEquals("original", state(owner).path("values").path(name).asString());
		next.putObject("times").put("changed", "2025-02-28");
		data(patch(url), batch, 200);
		var rows = state(owner).path("entries");
		assertEquals(3, rows.size());
		assertEquals("2024-01-01", rows.get(0).path("times").path("changed").asString());
		assertEquals("next", state(owner).path("values").path(name).asString());
		assertFalse(rows.get(0).path("current").asBoolean());
		assertFalse(rows.get(1).path("current").asBoolean());
		assertTrue(rows.get(2).path("current").asBoolean());

		var correct = history.deepCopy().put("action", "times").put("entryId", rows.get(1).path("id").asString());
		correct.putObject("times").put("changed", "2022-02-02");
		var second = request(correct);
		second.withArray("temporalChanges").add(correct.deepCopy().put("action", "select"));
		data(patch(url), second, 200);
		rows = state(owner).path("entries");
		assertEquals(3, rows.size());
		assertEquals("2022-02-02", rows.get(1).path("times").path("changed").asString());
		assertEquals("past", state(owner).path("values").path(name).asString());
		assertFalse(rows.get(2).path("current").asBoolean());
	}

	@Test void createWithMultipleEntriesAndNoPreviousValue() throws Exception {
		var attributes = fixture.path("objects").get(0).path("attributes");
		var edit = bind(false, attributes.get(2).path("id").asString(), "announced");
		var input = (ObjectNode) fixture.path("instances").get(0).deepCopy();
		input.withObject("propertyValues").put(attributes.get(0).path("name").asString(), "new");
		var append = edit.put("action", "append").put("value", "one").put("makeCurrent", true);
		input.putArray("temporalChanges").add(append).add(append.deepCopy().put("value", "two").put("makeCurrent", false));
		var owner = data(post("/api/v1/facts/instances"), input, 200).path("instanceId").asString();
		var result = state(owner);
		assertEquals("one", result.path("values").path(attributes.get(2).path("name").asString()).asString());
		assertEquals(2, result.path("entries").size());
		assertTrue(result.path("entries").get(0).path("current").asBoolean());
		assertFalse(result.path("entries").get(1).path("current").asBoolean());
	}

	@Test void partialTimeEntryAndProtectedSchema() throws Exception {
		var type = fixture.path("objects").get(0);
		var attr = type.path("attributes").get(2);
		String owner = instances.getFirst(), url = "/api/v1/facts/instances/" + owner;
		var edit = bind(false, attr.path("id").asString(), "announced");
		var first = request(edit);
		first.putObject("propertyValues").put(attr.path("name").asString(), "A1");
		edit.putObject("times").put("changed","2025-01-31");
		data(patch(url), first, 200);
		edit.putObject("times").put("published","2025-02-01T08:51:22");
		data(patch(url), request(edit), 200);
		var rows = state(owner).path("entries");
		assertEquals(1, rows.size());
		assertEquals("2025-01-31", rows.get(0).path("times").path("changed").asString());
		assertEquals("2025-02-01T08:51:22",rows.get(0).path("times").path("published").asString());
		edit.putObject("times").put("published","");
		data(patch(url), request(edit), 200);
		rows = state(owner).path("entries");
		assertEquals(1, rows.get(0).path("times").size());
		assertEquals("2025-01-31",rows.get(0).path("times").path("changed").asString());
		edit.putObject("times").put("published","2025-02-29");
		data(patch(url), request(edit), 422);
		assertEquals(rows, state(owner).path("entries"));
		data(delete("/api/v1/object-types/" + type.path("id").asString() + "/attributes/" + attr.path("id").asString()), null, 409);
		assertEquals(rows, state(owner).path("entries"));
	}

	@Test void oldRecordKeepsItsOriginalTimeFieldsAfterRebinding() throws Exception {
		var type = fixture.path("objects").get(0);
		var attr = type.path("attributes").get(2);
		String owner = instances.getFirst(), url = "/api/v1/facts/instances/" + owner;
		var edit = bind(false, attr.path("id").asString(), "single");
		edit.put("action","append").put("value","old").put("makeCurrent",true);
		edit.putObject("times").put("changed","2025-06-10");
		data(patch(url), request(edit), 200);
		var binding = (ObjectNode) state(owner).path("bindings").get(0);
		binding.put("kind","bindings").put("action","save").put("planId","span");
		data(post(API), binding, 200);
		data(patch(url), request(edit), 422);
		edit.put("planId","span").put("value","new");
		edit.putObject("times").put("first","2025-06-10");
		data(patch(url), request(edit), 200);
		var rows = state(owner).path("entries");
		assertEquals(2, rows.size());
		assertEquals("single",rows.get(0).path("planId").asString());
		assertEquals("span",rows.get(1).path("planId").asString());
		assertFalse(rows.get(0).path("current").asBoolean());
		var dates = json.createObjectNode().put("entryId",rows.get(0).path("id").asString())
			.put("bindingId",binding.path("id").asString()).put("action","times").put("planId","single");
		dates.putObject("times").put("changed","2025-06-10T07:45");
		data(patch(url), request(dates), 200);
		assertEquals("2025-06-10T07:45", state(owner).path("entries").get(0).path("times").path("changed").asString());
		assertEquals("new", state(owner).path("values").path(attr.path("name").asString()).asString());
		data(post(API),json.createObjectNode().put("kind","plans").put("action","delete").put("id","single"),422);
	}

	@Test void deletingOnlyUnreferencedDefinitions() throws Exception {
		var onlyYear = json.createObjectNode().put("action","save").put("kind","fields")
			.put("format","year").put("name","登记年").put("description","记载的年份");
		String fid = data(post(API), onlyYear, 200).path("id").asString();
		var plan = json.createObjectNode().put("kind","plans").put("action","save").put("name","年份");
		plan.putArray("fields").add(fid);
		String pid = data(post(API), plan, 200).path("id").asString();
		var binding = json.createObjectNode().put("kind","bindings").put("action","save").put("target","relation")
			.put("typeId",fixture.path("relations").get(0).path("id").asString()).put("planId",pid);
		data(post(API),binding,422);
		onlyYear.put("action","delete").put("id",fid);
		data(post(API),onlyYear,422);
		data(post(API),plan.put("action","delete").put("id",pid),200);
		data(post(API),onlyYear,200);
		assertTrue(state("").path("fields").valueStream().noneMatch(f -> fid.equals(f.path("id").asString())));
	}

	@Test void separateRelationAndFieldOnSpecificRecord() throws Exception {
		var detail = bind(true,"","span");
		String attr = fixture.path("relations").get(0).path("recordSchema").path("attributes").get(3).path("id").asString();
		var field = bind(true,attr,"single");
		detail.putObject("times").put("first","2025-03-01").put("last","2025-02-01");
		var next = body(0,0,1);
		next.putArray("temporalChanges").add(detail);
		long prior = revision();
		data(post("/api/v1/facts/relation-records"),next,422);
		assertEquals(prior,revision());
		detail.putObject("times").put("first","2025-03-01").put("last","2025-03-01");
		String owner = data(post("/api/v1/facts/relation-records"),next,200).path("recordId").asString();
		String second = create(1,0,1).path("recordId").asString();
		var other = state(second);
		field.put("action","append").put("value",58).put("makeCurrent",true);
		field.putObject("times").put("changed","2025-03-01");
		String url = "/api/v1/facts/relation-records/" + owner;
		data(patch(url),request(field),200);
		assertEquals(58,state(owner).path("values").path(attr).asInt());
		assertEquals(other.path("entries"),state(second).path("entries"));
		assertEquals(1,state(owner).path("entries").valueStream().filter(e -> e.path("planId").asString().equals("span")).count());
		field.put("value","not a number");
		data(patch(url),request(field),422);
		assertEquals(58,state(owner).path("values").path(attr).asInt());
	}
	@Test void configVersionsRolesAndValidation() throws Exception {
		var initial = state(instances.getFirst());
		assertFalse(facts.read(st -> Boolean.valueOf(st.has("temporal"))).booleanValue());
		var field = json.createObjectNode().put("action","save").put("kind","fields").put("format","year").put("name","年度").put("description","使用年度");
		String id = data(post(API),field,200).path("id").asString();
		data(post(API).header("If-Match",initial.path("revision").asLong()),field,409);
		var plan = json.createObjectNode().put("kind","plans").put("action","save").put("name","年度与月份");
		plan.putArray("fields").add(id);
		String pid = data(post(API),plan,200).path("id").asString();
		field.put("id",id).put("format","month");
		data(post(API),field,200);
		data(post(API),field.put("action","delete"),422);
		String owner = instances.getFirst();
		var input = bind(false,fixture.path("objects").get(0).path("attributes").get(2).path("id").asString(),pid);
		input.put("action","append").put("value","x").putObject("times").put(id,"2025-03");
		data(patch("/api/v1/facts/instances/"+owner),request(input),422);
		input.putObject("times").put(id,"2025");
		data(patch("/api/v1/facts/instances/"+owner),request(input),200);
		assertEquals(1,state(owner).path("entries").size());
		assertEquals(403,http.perform(post(API).contentType(APPLICATION_JSON).content(field.toString())).andReturn().getResponse().getStatus());
	}

	@Test void externalSourcesAreLinkedOnlyAfterCommitAndNeverBecomeBusinessObjects() throws Exception {
		String api="/api/v1/facts/provenance";
		var before=data(get(api),null,200);
		var feed=json.createObjectNode().put("action","receive").put("externalId","new-source").put("title","核实");
		var docs=feed.putArray("documents");
		docs.addObject().put("name","报告").put("url","https://example.org/report");
		docs.addObject().put("name","公告").put("url","file:///invalid");
		long prior=revision();
		data(post(api),feed,422);
		assertEquals(prior,revision());
		((ObjectNode)docs.get(1)).put("url","https://example.org/news");
		String lead=data(post(api),feed,200).path("lead").asString();
		var now=data(get(api),null,200);
		assertEquals(before.path("instances"),now.path("instances"));
		assertEquals(2,now.path("documents").size());
		var sources=now.path("provenance").path("tasks").path(lead).path("sources");
		String target="obj:"+instances.get(0);
		var cmd=json.createObjectNode().put("id",lead).put("action","draft");
		cmd.putArray("names").add(instances.get(0));
		cmd.putArray("news");
		cmd.putArray("items").addObject().put("kind","link").put("record",target).put("subject",instances.get(0))
			.put("id","one").put("text","核实主体").put("loc","第一段").set("sources",sources);
		data(post(api),cmd,200);
		cmd.put("action","commit");
		data(post(api+"?preview=true"),cmd,200);
		assertTrue(data(get(api+"/trace").param("target",target),null,200).path("links").isEmpty());
		data(post(api),cmd,200);
		var trace=data(get(api+"/trace").param("target",target),null,200);
		assertEquals(sources,trace.at("/links/0/sources"));
		assertEquals(lead,trace.at("/links/0/lead").asString());
		assertEquals(2,trace.path("documents").size());
		for (String route:List.of("/instances","/graph/index","/temporal","/metrics")) {
			var business=data(get("/api/v1/facts"+route),null,200).toString();
			assertFalse(business.contains("https://example.org/report") || business.contains(sources.get(0).asString()));
		}
	}

	@Test void incomingEvidenceIsIdempotentAndAttachmentsSurviveReload() throws Exception {
		String api="/api/v1/facts/provenance";
		var raw=json.createObjectNode().put("action","receive").put("externalId","test-01").put("title","资料").put("text","记录");
		String lead=data(post(api),raw,200).path("lead").asString();
		long rev=revision();
		data(post(api),raw,422);
		assertEquals(rev,revision());
		assertEquals("自动接收",data(get(api),null,200).path("provenance").path("tasks").path(lead).path("origin").asString());
		byte[] bytes="%PDF-1.7\n".getBytes(java.nio.charset.StandardCharsets.US_ASCII);
		var file = new org.springframework.mock.web.MockMultipartFile("file","evidence.pdf","application/pdf",bytes);
		var uploaded=http.perform(multipart(api+"/attachments").file(file).param("title","原文")
			.header("X-Xiyuan-Role","MODELER").header("If-Match",revision())).andReturn().getResponse();
		assertEquals(200,uploaded.getStatus());
		String id=json.readTree(uploaded.getContentAsByteArray()).path("data").path("lead").asString();
		var response=http.perform(get(api+"/attachments/"+id)).andReturn().getResponse();
		assertEquals(200,response.getStatus());
		assertEquals("application/pdf",response.getContentType());
		assertArrayEquals(bytes,response.getContentAsByteArray());
		data(post(api),json.createObjectNode().put("action","manual").put("title","空白"),422);
	}

	@Test void provenanceBatchIsAtomicAndKeepsUnmatchedItems() throws Exception {
		String api="/api/v1/facts/provenance";
		var raw = json.createObjectNode().put("action","manual").put("title","核实").put("text","原文");
		assertEquals(403,http.perform(post(api).contentType(APPLICATION_JSON).content(raw.toString())).andReturn().getResponse().getStatus());
		String id=data(post(api),raw,200).path("lead").asString();
		var cmd=json.createObjectNode().put("action","draft").put("id",id);
		cmd.putArray("names").add(instances.get(0)).add(instances.get(1));
		cmd.putArray("news");
		var items=cmd.putArray("items");
		var source=body(1,0,1);
		var first=items.addObject().put("kind","relation").put("id","1").put("text","原文")
			.put("rel",source.path("relationTypeRef").asString()).put("subject",instances.get(0)).put("other",instances.get(1));
		first.set("values",source.path("propertyValues"));
		if(source.has("referenceLinks")) first.set("refs",source.path("referenceLinks"));
		first.putArray("sources");
		items.addObject().put("kind","unmatched").put("id","2").put("text","待匹配").putArray("sources");
		data(post(api),cmd,200);
		long rev=revision();
		cmd.put("action","commit");
		var preview=data(post(api+"?preview=true"),cmd,200);
		assertEquals(1,preview.path("changes").size());
		assertEquals(rev,revision());
		items.add(first.deepCopy().put("id","3"));
		data(post(api),cmd,422);
		assertEquals(rev,revision());
		assertEquals(0,data(get(api),null,200).path("relations").size());
		items.remove(2);
		data(post(api),cmd,200);
		data(post(api).header("If-Match",rev),cmd,409);
		var now=data(get(api),null,200);
		assertEquals(1,now.path("relations").size());
		var lead=now.path("provenance").path("tasks").path(id);
		assertFalse(lead.path("closed").asBoolean());
		assertFalse(lead.path("items").path(1).has("done"));
		var check=json.createObjectNode().put("action","check").put("outcome","确认无误").put("note","核验原文")
			.put("record",lead.path("items").path(0).path("target").asString());
		check.putArray("sources");
		data(post(api),check,200);
		assertEquals(1,data(get(api),null,200).path("provenance").path("checks").size());
	}

	private ObjectNode body(int record, int source, int target) { ObjectNode input = (ObjectNode) fixture.path("records").get(record).deepCopy(); input.put("sourceInstanceId", instances.get(source)); input.put("targetInstanceId", instances.get(target)); return input; }
	private JsonNode create(int record, int source, int target) throws Exception { return data(post("/api/v1/facts/relation-records"), body(record, source, target), 200); }
	private long revision() { return facts.read(state -> state.path("revision").asLong()); }
	private JsonNode data(MockHttpServletRequestBuilder request, JsonNode body, int status) throws Exception {
		request.header("X-Xiyuan-Role", "MODELER");
		if (!"GET".equals(request.buildRequest(new org.springframework.mock.web.MockServletContext()).getMethod()) && request.buildRequest(new org.springframework.mock.web.MockServletContext()).getHeader("If-Match") == null) request.header("If-Match", revision());
		if (body != null) request.contentType(APPLICATION_JSON).content(body.toString());
		var response = http.perform(request).andReturn().getResponse(); assertEquals(status, response.getStatus(), response.getContentAsString(java.nio.charset.StandardCharsets.UTF_8));
		return json.readTree(response.getContentAsString(java.nio.charset.StandardCharsets.UTF_8)).path("data");
	}
}
