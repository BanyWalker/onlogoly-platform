package com.xiyuan.ontology;

import static com.xiyuan.ontology.functionservice.FunctionJson.*;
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
class FunctionServiceIntegrationTests {
	private static final Path WORKSPACE=Path.of("target/test-workspaces/function-"+UUID.randomUUID()).toAbsolutePath();
	private static final String BASE="/api/v1/workspaces/ENV-OM-001/functions";
	@Autowired MockMvc mvc;
	@DynamicPropertySource static void properties(DynamicPropertyRegistry registry){registry.add("xiyuan.workspace.dir",()->WORKSPACE.toString());}
	private JsonNode send(MockHttpServletRequestBuilder request,int status)throws Exception{return JSON.readTree(mvc.perform(request.contentType("application/json")).andExpect(status().is(status)).andReturn().getResponse().getContentAsString(java.nio.charset.StandardCharsets.UTF_8));}
	private String create()throws Exception{return send(post(BASE).content("{}"),201).path("data").path("id").asText();}
	private ObjectNode validDraft(){ObjectNode d=object().put("name","Sum").put("definition","Sum numbers").put("domainId","DOMAIN-TEST").put("ownerId","owner").put("source","manual").put("language","JAVASCRIPT").put("effect","PURE").put("sourceText","export function main(input, context) { return {total: 1}; }").put("inputSchemaText","{\"type\":\"object\",\"properties\":{\"x\":{\"type\":\"integer\"}},\"required\":[\"x\"]}").put("outputSchemaText","{\"type\":\"object\"}");d.putArray("dependencies");d.putArray("capabilities");return d;}
	@Test void blankAndInvalidDraftsAreSavedWithoutFakeValidation()throws Exception{
		String id=create();ObjectNode d=object().put("sourceText","function main( {").put("inputSchemaText","{");
		send(put(BASE+"/"+id+"/draft").header("If-Match","1").content(d.toString()),200);
		JsonNode bundle=send(get(BASE+"/"+id),200).path("data");assertEquals("function main( {",bundle.path("draft").path("sourceText").asText());assertEquals(2,bundle.path("revision").asInt());
		JsonNode conflict=send(put(BASE+"/"+id+"/draft").header("If-Match","1").content("{}"),409);assertEquals("FS_REVISION_CONFLICT",conflict.path("code").asText());assertEquals(2,conflict.path("details").path("revision").asInt());
		assertEquals(2,send(get(BASE+"/"+id+"/revisions"),200).path("data").size());
		send(put(BASE+"/"+id+"/draft").content("{}"),428);
	}
	@Test void staticPassCannotPublishOrExecuteAndNoRunEvidenceIsInvented()throws Exception{
		String id=create();send(put(BASE+"/"+id+"/draft").header("If-Match","1").content(validDraft().toString()),200);
		String candidate=send(post(BASE+"/"+id+"/candidates").content("{\"draftRevision\":2}"),201).path("data").path("id").asText();
		JsonNode checked=send(post(BASE+"/"+id+"/candidates/"+candidate+"/checks"),200).path("data");assertEquals("PASS",checked.path("report").path("staticStatus").asText());assertEquals("NOT_IMPLEMENTED",checked.path("report").path("runtimeStatus").asText());assertEquals("BLOCKED",checked.path("status").asText());
		assertEquals("FS_RELEASE_GATES_BLOCKED",send(post(BASE+"/"+id+"/releases").content("{}"),409).path("code").asText());
		for(String endpoint:List.of("tests","invocations","invocation-previews","test-previews"))assertEquals("FS_SANDBOX_NOT_IMPLEMENTED",send(post(BASE+"/"+id+"/"+endpoint).content("{}"),501).path("code").asText());
		assertEquals(0,send(get(BASE+"/runs"),200).path("data").path("total").asInt());assertTrue(send(get(BASE+"/"+id+"/releases"),200).path("data").isEmpty());assertTrue(send(get(BASE+"/capabilities"),200).path("data").isEmpty());
		JsonNode session=send(get("/api/v1/function-service/session"),200).path("data");assertFalse(session.path("canExecute").asBoolean());assertFalse(session.path("runtime").path("implemented").asBoolean());
	}
	@Test void candidateFreezesSavedRevisionAndDetectsContractAndCapabilityProblems()throws Exception{
		String id=create();ObjectNode d=validDraft();d.put("inputSchemaText","{\"type\":\"object\",\"$ref\":\"https://example.com/schema\"}");d.put("effect","READ");send(put(BASE+"/"+id+"/draft").header("If-Match","1").content(d.toString()),200);
		String c=send(post(BASE+"/"+id+"/candidates").content("{\"draftRevision\":2}"),201).path("data").path("id").asText();
		send(put(BASE+"/"+id+"/draft").header("If-Match","2").content(validDraft().toString()),200);
		JsonNode report=send(post(BASE+"/"+id+"/candidates/"+c+"/checks"),200).path("data");assertEquals(2,report.path("draftRevision").asInt());assertEquals("FAIL",report.path("report").path("staticStatus").asText());assertTrue(report.path("report").path("diagnostics").toString().contains("$ref"));assertEquals("READ",report.path("snapshot").path("effect").asText());
		send(post(BASE+"/"+id+"/candidates").content("{\"draftRevision\":2}"),409);
	}
	@Test void casesSupportNegativeInputsAndOptimisticChanges()throws Exception{
		String id=create();ObjectNode body=object().put("name","invalid input").put("category","EXPECTED_ERROR").put("dataScope","ISOLATED");body.set("input",JSON.nullNode());body.set("expected",object().put("kind","ERROR").put("errorType","INPUT_SCHEMA"));
		JsonNode c=send(post(BASE+"/"+id+"/cases").content(body.toString()),201).path("data");String key=c.path("id").asText();assertTrue(c.path("input").isNull());
		send(put(BASE+"/"+id+"/cases/"+key).header("If-Match","1").content(body.put("name","renamed").toString()),200);
		send(delete(BASE+"/"+id+"/cases/"+key).header("If-Match","1"),409);send(delete(BASE+"/"+id+"/cases/"+key).header("If-Match","2"),200);assertTrue(send(get(BASE+"/"+id+"/cases"),200).path("data").isEmpty());
		String other=create();send(get(BASE+"/"+other+"/candidates/does-not-exist"),404);
	}
	@Test void copiesArchiveDeletionAndFiltersUseRealStorage()throws Exception{
		String id=create();send(put(BASE+"/"+id+"/draft").header("If-Match","1").content(validDraft().toString()),200);
		String copy=send(post(BASE+"/"+id+"/copies").header("If-Match","2"),201).path("data").path("id").asText();JsonNode bundle=send(get(BASE+"/"+copy),200).path("data");assertTrue(bundle.path("candidates").isEmpty());assertTrue(bundle.path("cases").isEmpty());assertEquals(1,bundle.path("revision").asInt());
		send(delete(BASE+"/"+copy).header("If-Match","1"),200);send(get(BASE+"/"+copy),404);
		send(post(BASE+"/"+id+"/candidates").content("{\"draftRevision\":2}"),201);send(delete(BASE+"/"+id).header("If-Match","2"),409);
		send(post(BASE+"/"+id+"/archive").header("If-Match","2"),200);send(put(BASE+"/"+id+"/draft").header("If-Match","3").content("{}"),409);
		assertEquals(1,send(get(BASE).param("q",id).param("lifecycle","ARCHIVED"),200).path("data").path("total").asInt());send(get(BASE).param("limit","101"),400);
	}
	@Test void forgedRolesDoNotAuthorizeAndViewerCannotReadSource()throws Exception{
		String id=create();send(put(BASE+"/"+id+"/draft").header("If-Match","1").content(validDraft().toString()),200);
		mvc.perform(post(BASE).contentType("application/json").content("{}").header("X-Xiyuan-Role","FUNCTION_ADMIN").with(request->{request.setRemoteAddr("192.0.2.1");return request;})).andExpect(status().isUnauthorized());
		var viewer=jwt().jwt(j->j.subject("viewer").claim("workspaces",List.of("ENV-OM-001"))).authorities(new SimpleGrantedAuthority("SCOPE_FUNCTION_VIEWER"));
		JsonNode result=send(get(BASE+"/"+id).with(viewer),200).path("data");assertFalse(result.path("draft").has("sourceText"));assertFalse(result.has("candidates"));
		send(put(BASE+"/"+id+"/draft").with(viewer).header("If-Match","2").content("{}"),403);send(get("/api/v1/workspaces/OTHER/functions"),404);
		var cross=jwt().jwt(j->j.claim("workspaces",List.of("OTHER"))).authorities(new SimpleGrantedAuthority("SCOPE_FUNCTION_ADMIN"));send(get(BASE).with(cross),404);
	}
}
