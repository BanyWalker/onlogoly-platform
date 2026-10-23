package com.xiyuan.ontology.functionservice.api;

import static com.xiyuan.ontology.functionservice.FunctionJson.*;
import java.util.Map;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import com.xiyuan.ontology.functionservice.*;
import tools.jackson.databind.node.ObjectNode;

@RestController
@RequestMapping("/api/v1/workspaces/{workspaceId}/functions")
public class FunctionController {
	private final FunctionService functions;
	private final FunctionIdentity identity;
	public FunctionController(FunctionService functions,FunctionIdentity identity){this.functions=functions;this.identity=identity;}
	static Map<String,Object> envelope(Object data){return Map.of("requestId",id("req_"),"data",data);}
	private ResponseEntity<Map<String,Object>> entity(ObjectNode data,int status){return ResponseEntity.status(status).eTag(data.path("revision").asText("0")).body(envelope(data));}
	private FunctionIdentity.Actor actor(HttpServletRequest request,String workspace,String role){return identity.require(request,workspace,role);}
	@GetMapping public Object list(@PathVariable String workspaceId,@RequestParam Map<String,String> filters,HttpServletRequest request){var a=actor(request,workspaceId,"VIEWER");return envelope(functions.list(filters,a.can("DEVELOPER")));}
	@PostMapping public Object create(@PathVariable String workspaceId,@RequestBody(required=false) ObjectNode body,HttpServletRequest request){return entity(functions.create(body==null?object():body,actor(request,workspaceId,"DEVELOPER")),201);}
	@GetMapping("/{id}") public Object get(@PathVariable String workspaceId,@PathVariable String id,HttpServletRequest request){var a=actor(request,workspaceId,"VIEWER");return entity(functions.get(id,a.can("DEVELOPER")||a.can("PUBLISHER")),200);}
	@PutMapping("/{id}/draft") public Object save(@PathVariable String workspaceId,@PathVariable String id,@RequestHeader(value="If-Match",required=false) String etag,@RequestBody ObjectNode body,HttpServletRequest request){return entity(functions.save(id,etag,body,actor(request,workspaceId,"DEVELOPER")),200);}
	@PostMapping("/{id}/copies") public Object copy(@PathVariable String workspaceId,@PathVariable String id,@RequestHeader(value="If-Match",required=false) String etag,HttpServletRequest request){return entity(functions.copy(id,etag,actor(request,workspaceId,"DEVELOPER")),201);}
	@GetMapping("/{id}/revisions") public Object revisions(@PathVariable String workspaceId,@PathVariable String id,HttpServletRequest request){actor(request,workspaceId,"DEVELOPER");return envelope(functions.revisions(id));}
	@PostMapping("/{id}/candidates") public Object candidate(@PathVariable String workspaceId,@PathVariable String id,@RequestBody ObjectNode body,HttpServletRequest request){return entity(functions.candidate(id,body.path("draftRevision").asLong(),actor(request,workspaceId,"DEVELOPER")),201);}
	@PostMapping("/{id}/candidates/{candidateId}/checks") public Object check(@PathVariable String workspaceId,@PathVariable String id,@PathVariable String candidateId,HttpServletRequest request){return envelope(functions.check(id,candidateId,actor(request,workspaceId,"DEVELOPER")));}
	@GetMapping("/{id}/candidates/{candidateId}") public Object candidate(@PathVariable String workspaceId,@PathVariable String id,@PathVariable String candidateId,HttpServletRequest request){actor(request,workspaceId,"DEVELOPER");return envelope(functions.candidate(id,candidateId));}
	@GetMapping("/{id}/cases") public Object cases(@PathVariable String workspaceId,@PathVariable String id,HttpServletRequest request){actor(request,workspaceId,"DEVELOPER");return envelope(functions.cases(id));}
	@PostMapping("/{id}/cases") public Object createCase(@PathVariable String workspaceId,@PathVariable String id,@RequestBody ObjectNode body,HttpServletRequest request){return entity(functions.saveCase(id,null,null,body,actor(request,workspaceId,"DEVELOPER")),201);}
	@PutMapping("/{id}/cases/{caseId}") public Object saveCase(@PathVariable String workspaceId,@PathVariable String id,@PathVariable String caseId,@RequestHeader(value="If-Match",required=false) String etag,@RequestBody ObjectNode body,HttpServletRequest request){return entity(functions.saveCase(id,caseId,etag,body,actor(request,workspaceId,"DEVELOPER")),200);}
	@DeleteMapping("/{id}/cases/{caseId}") public Object deleteCase(@PathVariable String workspaceId,@PathVariable String id,@PathVariable String caseId,@RequestHeader(value="If-Match",required=false) String etag,HttpServletRequest request){return envelope(functions.deleteCase(id,caseId,etag,actor(request,workspaceId,"DEVELOPER")));}
	@GetMapping("/{id}/references") public Object references(@PathVariable String workspaceId,@PathVariable String id,HttpServletRequest request){actor(request,workspaceId,"DEVELOPER");return envelope(functions.references(id));}
	@PostMapping("/{id}/archive") public Object archive(@PathVariable String workspaceId,@PathVariable String id,@RequestHeader(value="If-Match",required=false) String etag,HttpServletRequest request){return entity(functions.archive(id,etag,actor(request,workspaceId,"DEVELOPER")),200);}
	@DeleteMapping("/{id}") public Object delete(@PathVariable String workspaceId,@PathVariable String id,@RequestHeader(value="If-Match",required=false) String etag,HttpServletRequest request){return envelope(functions.delete(id,etag,actor(request,workspaceId,"DEVELOPER")));}
	@PostMapping("/{id}/releases") public Object release(@PathVariable String workspaceId,@PathVariable String id,@RequestBody(required=false) ObjectNode body,HttpServletRequest request){actor(request,workspaceId,"PUBLISHER");return envelope(functions.release(id,body));}
	@GetMapping("/{id}/releases") public Object releases(@PathVariable String workspaceId,@PathVariable String id,HttpServletRequest request){actor(request,workspaceId,"VIEWER");functions.get(id,false);return envelope(array());}
	@GetMapping("/runs") public Object runs(@PathVariable String workspaceId,HttpServletRequest request){actor(request,workspaceId,"VIEWER");return envelope(object().put("implemented",false).put("total",0).set("items",array()));}
	@GetMapping("/capabilities") public Object capabilities(@PathVariable String workspaceId,HttpServletRequest request){actor(request,workspaceId,"VIEWER");return envelope(array());}
	@PostMapping({"/{id}/tests","/{id}/invocations","/{id}/invocation-previews","/{id}/test-previews"}) public Object execute(@PathVariable String workspaceId,@PathVariable String id,HttpServletRequest request){actor(request,workspaceId,"VIEWER");return envelope(functions.executionUnavailable(id));}
}
