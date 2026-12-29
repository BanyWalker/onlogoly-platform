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
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ObjectNode;
import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.http.MediaType.APPLICATION_JSON;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;

@SpringBootTest(properties = {"logging.level.root=WARN", "debug=false", "xiyuan.workspace.empty=true"})
@AutoConfigureMockMvc
class GraphPackageIntegrationTests {
	private static final Path WORKSPACE = Path.of("target/test-workspaces/graph-package-" + UUID.randomUUID()).toAbsolutePath();
	private static final Path EXAMPLES = Path.of("../../ontology/model-packages/graph-examples");
	private static final String API = "/api/v1/object-model/";
	@DynamicPropertySource static void workspace(DynamicPropertyRegistry registry) { registry.add("xiyuan.workspace.dir", WORKSPACE::toString); }
	@Autowired MockMvc http;
	@Autowired com.xiyuan.ontology.objectfact.storage.FactStorage facts;
	private final JsonMapper mapper = JsonMapper.builder().build();

	private JsonNode call(MockHttpServletRequestBuilder request, int expected) throws Exception {
		var response = http.perform(request.contentType(APPLICATION_JSON)).andReturn().getResponse();
		assertEquals(expected, response.getStatus(), response.getContentAsString());
		return mapper.readTree(response.getContentAsByteArray()).path("data");
	}

	private JsonNode preview(JsonNode pack, int code) throws Exception {
		return call(post(API+"package/preview").content(pack.toString()),code);
	}

	private void publish(JsonNode pack, JsonNode preview, int code) throws Exception {
		call(put(API+"package").header("If-Match", preview.path("previewToken").asString()).content(pack.toString()),code);
	}

	private ObjectNode addInheritedBranch(ObjectNode emphasis, JsonNode model) {
		JsonNode child = model.path("objectTypes").valueStream().filter(o -> o.hasNonNull("parentId")).findFirst().orElseThrow();
		JsonNode relation = model.path("relationTypes").valueStream().filter(r ->
				r.path("targetIds").valueStream().anyMatch(child.path("parentId")::equals)).findFirst().orElseThrow();
		emphasis.putArray("objectIds").add(relation.path("sourceId")).add(child.path("id"));
		emphasis.putArray("branches");
		ObjectNode branch = emphasis.putArray("inheritedBranches").addObject();
		branch.set("sourceId", relation.path("sourceId"));
		branch.set("relationId", relation.path("id"));
		branch.set("targetId", child.path("id"));
		return branch;
	}

	@Test void previewIsReadOnlyAndChecksReferences() throws Exception {
		JsonNode graph = call(get(API+"graph"),200);
		ObjectNode pack = (ObjectNode) mapper.readTree(EXAMPLES.resolve("with-views.json").toFile());
		ObjectNode projection = pack.deepCopy();
		ObjectNode projected = addInheritedBranch((ObjectNode) projection.at("/views/0/emphasis"), projection.path("model"));
		preview(projection,200);
		JsonNode from = projected.path("sourceId"), to = projected.path("targetId");
		projected.set("sourceId", to);
		projected.set("targetId", from);
		preview(projection,400);
		ObjectNode invalid = pack.deepCopy();
		((ObjectNode)invalid.at("/views/0/paths/0/steps/1")).put("targetId",UUID.randomUUID().toString());
		preview(invalid,400);
		for (String endpoint : new String[]{"sourceId", "targetId"}) {
			invalid = pack.deepCopy();
			ObjectNode branch = (ObjectNode) invalid.at("/views/0/emphasis/branches/0");
			branch.put(endpoint, branch.path("sourceId".equals(endpoint) ? "targetId" : "sourceId").asString());
			preview(invalid,400);
		}
		invalid = pack.deepCopy();
		((ObjectNode)invalid.at("/views/0/emphasis")).withArray("branches").add(pack.at("/views/0/emphasis/branches/0"));
		preview(invalid,400);
		invalid = pack.deepCopy();
		((ObjectNode)invalid.at("/views/0/emphasis")).withArray("objectIds").remove(0);
		preview(invalid,400);
		invalid = pack.deepCopy();
		ObjectNode category = (ObjectNode) invalid.at("/model/categories/0");
		category.put("parentId",category.path("id").asString());
		preview(invalid,400);
		invalid = pack.deepCopy();
		((ObjectNode)invalid.at("/model/objectTypes/0")).put("domainId",UUID.randomUUID().toString());
		preview(invalid,400);
		invalid = pack.deepCopy();
		((ObjectNode)invalid.at("/model/relationTypes/0")).put("domainId", UUID.randomUUID().toString());
		assertTrue(preview(invalid,200).path("warnings").toString().contains("domainId"));
		((ObjectNode)invalid.at("/model/relationTypes/0")).putArray("targetIds");
		preview(invalid,400);
		invalid = pack.deepCopy();
		((ObjectNode)invalid.at("/model/objectTypes/0/attributes/0")).put("dataType", UUID.randomUUID().toString());
		preview(invalid,400);
		assertEquals(graph,call(get(API+"graph"),200));
	}

	@Test void isolatedPublishRoundTripAndOptimisticLock() throws Exception {
		int count = call(get(API+"graph"),200).path("objects").size();
		assertEquals(0, count);
		for (String file : new String[]{"with-views.json","minimal.json"}) {
			ObjectNode pack = (ObjectNode) mapper.readTree(EXAMPLES.resolve(file).toFile());
			JsonNode model = pack.path("model");
			if ("minimal.json".equals(file)) {
				// Keep a declared domain after its types have moved, even in a package with legacy relation fields.
				String emptyId = model.path("domains").get(model.path("domains").size() - 1).path("id").asString();
				for (JsonNode object : model.path("objectTypes")) {
					if (emptyId.equals(object.path("domainId").asString()))
						((ObjectNode)object).put("domainId",model.at("/domains/0/id").asString());
				}
				((ObjectNode)model.at("/relationTypes/0")).put("domainId", emptyId);
				// A retained operation for the old model does not make a newly declared type an edit.
				JsonNode owner = model.path("objectTypes").valueStream().filter(o -> o.path("attributes").valueStream()
						.anyMatch(a -> "DateTime".equals(a.path("dataType").asString()))).findFirst().orElseThrow();
				ObjectNode date = (ObjectNode)owner.path("attributes").get(0);
				date.put("dataType", "Date").put("required", true);
				facts.write(null, state -> { state.withArray("records").addObject().put("objectTypeRef", owner.path("id").asString()); return null; });
			}
			JsonNode before = call(get(API+"graph"),200);
			JsonNode report = preview(pack,200);
			assertEquals(before,call(get(API+"graph"),200));
			assertEquals(model.path("objectTypes").size()+model.path("relationTypes").size(),report.path("added").size());
			assertTrue(report.path("branchCount").asInt() > report.path("relationCount").asInt());
			ObjectNode modified = pack.deepCopy();
			((ObjectNode)modified.path("model")).put("version", UUID.randomUUID().toString());
			publish(modified, report, 409);
			assertEquals(before,call(get(API+"graph"),200));
			publish(pack,report,200);
			publish(pack,report,409);
			count += model.path("objectTypes").size();
			JsonNode graph = call(get(API+"graph"),200);
			assertEquals(count,graph.path("objects").size());
			assertEquals(0,preview(pack,200).path("changed").size());
			JsonNode exported = call(get(API+"package").param("id",model.path("id").asString()),200);
			assertEquals(pack.path("views"),exported.path("views"));
			assertEquals(pack.path("appearance"),exported.path("appearance"));
			assertEquals(0,preview(exported,200).path("changed").size());
			if ("minimal.json".equals(file)) {
				var empty = graph.path("domains").valueStream().filter(d -> d.path("objectCount").asInt(-1) == 0).findFirst().orElseThrow();
				JsonNode scoped = call(get(API+"graph").param("domainId",empty.path("domainId").asString()),200);
				assertTrue(scoped.path("objects").isEmpty());
				assertTrue(scoped.path("relations").isEmpty());
				assertTrue(exported.at("/model/domains").valueStream().anyMatch(d -> d.path("name").equals(empty.path("name"))));
				verifyBranchDomains(graph, model);
				ObjectNode revised = (ObjectNode)exported.deepCopy();
				JsonNode owner = revised.at("/model/objectTypes").valueStream().filter(o -> "DATE_ONLY".equals(o.at("/attributes/0/timeZonePolicy").asString())).findFirst().orElseThrow();
				assertEquals("DateTime",owner.at("/attributes/0/dataType").asString());
				((ObjectNode)owner.at("/attributes/0")).put("timeZonePolicy", "OFFSET_REQUIRED");
				preview(revised,409);
			}
			assertTrue(report.path("removals").isEmpty());
			for (JsonNode relation : exported.at("/model/relationTypes")) {
				assertFalse(relation.has("domainId"));
				assertFalse(relation.has("crossDomainDeclared"));
				assertEquals("N", relation.at("/sourceCardinality/max").asString());
				assertEquals(1, relation.at("/targetCardinality/max").asInt());
			}
			if (pack.has("appearance")) {
				verifyPresentationRemovals((ObjectNode) exported);
				((ObjectNode)pack.at("/appearance/domainDefaults/0")).put("iconKey", UUID.randomUUID().toString());
				JsonNode styles = preview(pack,200);
				assertEquals(1,styles.path("warnings").size());
				assertTrue(styles.path("changed").isEmpty());
				publish(pack,styles,200);
				JsonNode refreshed = call(get(API+"graph"),200);
				assertEquals(graph.path("objects"),refreshed.path("objects"));
				ObjectNode presentation = mapper.createObjectNode().put("packageId", model.path("id").asString());
				presentation.set("objectOverrides",pack.at("/appearance/objectOverrides"));
				long version = refreshed.path("modelVersion").asLong();
				presentation.set("views", pack.path("views").deepCopy());
				ObjectNode emphasis = (ObjectNode)presentation.at("/views/0/emphasis");
				emphasis.withArray("branches").add(emphasis.at("/branches/0"));
				call(put(API+"presentation").header("If-Match",version).content(presentation.toString()),400);
				emphasis.putArray("branches");
				call(put(API+"presentation").header("If-Match",version).content(presentation.toString()),200);
				assertEquals(presentation.path("views"),call(get(API+"package").param("id",model.path("id").asString()),200).path("views"));
				version = call(get(API+"graph"),200).path("modelVersion").asLong();
				ObjectNode projected = addInheritedBranch(emphasis, model);
				emphasis.withArray("inheritedBranches").add(projected.deepCopy());
				call(put(API+"presentation").header("If-Match",version).content(presentation.toString()),400);
				emphasis.withArray("inheritedBranches").remove(1);
				call(put(API+"presentation").header("If-Match",version).content(presentation.toString()),200);
				JsonNode cleared = call(get(API+"package").param("id",model.path("id").asString()),200);
				assertEquals(presentation.path("views"),cleared.path("views"));
				presentation.putArray("views");
				version = call(get(API+"graph"),200).path("modelVersion").asLong();
				call(put(API+"presentation").header("If-Match",version).content(presentation.toString()),200);
				call(put(API+"presentation").header("If-Match",version).content(presentation.toString()),409);
				JsonNode reread = call(get(API+"package").param("id",model.path("id").asString()),200);
				assertTrue(reread.path("views").isEmpty());
				assertEquals(graph.path("objects"),call(get(API+"graph"),200).path("objects"));
				JsonNode type = graph.path("objects").get(0);
				String url = "/api/v1/object-types/" + type.path("id").asString();
				ObjectNode update = mapper.createObjectNode();
				update.putArray("categoryIds").add(UUID.randomUUID().toString());
				call(patch(url).header("If-Match",type.path("revision").asInt()).content(update.toString()),400);
				update.putArray("categoryIds").add(model.at("/categories/0/id").asString());
				JsonNode saved = call(patch(url).header("If-Match",type.path("revision").asInt()).content(update.toString()),200);
				assertEquals(update.path("categoryIds"),saved.path("categoryIds"));
				JsonNode edited = call(get(API+"package").param("id",model.path("id").asString()),200);
				assertTrue(preview(edited,200).path("changed").isEmpty());
				verifyRemovals((ObjectNode)edited);
			}
		}
	}

	private void verifyPresentationRemovals(ObjectNode original) throws Exception {
		ObjectNode updated = original.deepCopy();
		updated.remove("views");
		updated.remove("appearance");
		JsonNode retained = preview(updated,200);
		assertTrue(retained.path("removals").isEmpty());
		assertEquals(original.path("views").size(),retained.path("viewCount").asInt());
		assertTrue(retained.path("styleCount").asInt() > 0);

		ObjectNode removedBranch = original.deepCopy();
		((ObjectNode)removedBranch.at("/views/0/emphasis")).withArray("branches").remove(0);
		JsonNode report = preview(removedBranch,200);
		assertEquals(1, report.path("removals").size());
		assertEquals("branches", report.at("/removals/0/kind").asString());
		assertConfirmationRequired(removedBranch, report);

		updated.putArray("views");
		updated.putObject("appearance");
		JsonNode cleared = preview(updated,200);
		assertTrue(cleared.path("changed").isEmpty());
		for (String kind : new String[]{"view","domainDefaults","objectOverrides"})
			assertTrue(cleared.path("removals").valueStream().anyMatch(r -> kind.equals(r.path("kind").asString())),kind);
		assertConfirmationRequired(updated,cleared);
		assertEquals(original,call(get(API+"package").param("id",original.at("/model/id").asString()),200));
	}

	private void assertConfirmationRequired(ObjectNode content, JsonNode report) throws Exception {
		var response = http.perform(put(API+"package").contentType(APPLICATION_JSON)
				.header("If-Match",report.path("previewToken").asString()).content(content.toString()))
				.andReturn().getResponse();
		assertEquals(409,response.getStatus());
		assertEquals("PACKAGE_REMOVAL_CONFIRMATION_REQUIRED",mapper.readTree(response.getContentAsByteArray()).path("code").asString());
	}

	private void verifyBranchDomains(JsonNode graph, JsonNode model) throws Exception {
		JsonNode example = model.path("relationTypes").valueStream().filter(r -> r.path("targetIds").size() > 1).findFirst().orElseThrow();
		String relationUrl = "/api/v1/relationships/" + example.path("id").asString();
		JsonNode before = call(get(relationUrl), 200);
		assertFalse(before.has("domainId"));
		JsonNode source = graph.path("objects").valueStream().filter(o -> o.path("id").equals(example.path("sourceId"))).findFirst().orElseThrow();
		JsonNode target = graph.path("objects").valueStream().filter(o -> o.path("id").equals(example.at("/targetIds/0"))).findFirst().orElseThrow();
		String url = "/api/v1/object-types/" + target.path("id").asString();
		var move = mapper.createObjectNode().put("domainId",source.path("domainId").asString());
		JsonNode moved = call(patch(url).header("If-Match",target.path("revision").asInt()).content(move.toString()),200);
		JsonNode after = call(get(API+"graph"),200).path("relations").valueStream()
				.filter(r -> r.path("id").equals(example.path("id"))).findFirst().orElseThrow();
		assertEquals(false, after.at("/branches/0/crossDomain").booleanValue());
		assertEquals(true, after.at("/branches/1/crossDomain").booleanValue());
		JsonNode filtered = call(get(API+"graph").param("domainId",target.path("domainId").asString()),200)
				.path("relations").valueStream().filter(r -> r.path("id").equals(example.path("id"))).findFirst().orElseThrow();
		assertEquals(1, filtered.path("branches").size());
		assertEquals(after.at("/branches/1"), filtered.at("/branches/0"));
		assertEquals(example.at("/targetIds/1"), filtered.at("/targetType/0"));
		assertEquals(before,call(get(relationUrl),200));
		move.put("domainId",target.path("domainId").asString());
		call(patch(url).header("If-Match",moved.path("revision").asInt()).content(move.toString()),200);
	}

	private void verifyRemovals(ObjectNode original) throws Exception {
		JsonNode before = call(get(API+"graph"),200);
		ObjectNode incomplete = original.deepCopy();
		incomplete.withObject("model").putArray("relationTypes");
		preview(incomplete,400);
		ObjectNode changed = original.deepCopy();
		ObjectNode model = (ObjectNode)changed.path("model");
		ObjectNode owner = (ObjectNode)model.path("objectTypes").get(0);
		String attributeId = owner.at("/attributes/0/id").asString();
		owner.remove("attributes");
		for (JsonNode item : model.path("objectTypes")) ((ObjectNode)item).remove("categoryIds");
		model.remove("categories");
		for (JsonNode item : model.path("relationTypes")) ((ObjectNode)item).remove("attributes");
		JsonNode report = preview(changed,200);
		var removed = report.path("removals");
		assertTrue(removed.valueStream().anyMatch(r -> "objectAttribute".equals(r.path("kind").asString())
				&& owner.path("id").equals(r.path("ownerId")) && attributeId.equals(r.path("id").asString())));
		for (String kind : new String[]{"relationAttribute","recordSchema","category","categoryMembership"})
			assertTrue(removed.valueStream().anyMatch(r -> kind.equals(r.path("kind").asString())),kind);
		assertConfirmationRequired(changed,report);
		assertEquals(before,call(get(API+"graph"),200));
		call(put(API+"package").header("If-Match",report.path("previewToken").asString())
				.header("X-Confirm-Removals","true").content(changed.toString()),200);
		JsonNode reread = call(get(API+"package").param("id",model.path("id").asString()),200);
		assertTrue(reread.at("/model/categories").isEmpty());
		assertTrue(preview(reread,200).path("removals").isEmpty());
	}
}
