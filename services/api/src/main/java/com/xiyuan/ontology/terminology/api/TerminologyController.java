package com.xiyuan.ontology.terminology.api;

import java.util.Map;
import java.util.UUID;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import com.xiyuan.ontology.terminology.*;
import tools.jackson.databind.node.ObjectNode;

@RestController
public class TerminologyController {
	private static final String BASE = "/api/v1/workspaces/{workspaceId}/terminology";
	private final TerminologyStore store;
	private final TerminologyIdentity identity;
	public TerminologyController(TerminologyStore store, TerminologyIdentity identity) { this.store = store; this.identity = identity; }
	private Map<String, Object> envelope(Object data) { return Map.of("requestId", UUID.randomUUID().toString(), "data", data); }
	private ResponseEntity<?> catalog(ObjectNode data) { return ResponseEntity.ok().eTag(data.path("revision").asText()).body(envelope(data)); }
	@GetMapping("/api/v1/terminology/session") public Object session() {
		var actor = identity.actor();
		return envelope(TerminologyRules.object().put("workspaceId", identity.workspace()).put("canView", actor.canView()).put("canEdit", actor.canEdit()).put("storageAvailable", store.problem() == null).put("storageMessage", store.problem()));
	}
	@GetMapping(BASE) public Object get(@PathVariable String workspaceId) { identity.require(workspaceId, false); return catalog(store.read()); }
	@GetMapping("/api/v1/terminology/domains") public Object domains() {
		identity.require(identity.workspace(), false);
		return envelope(Map.of("items", store.read().path("domains")));
	}
	@PostMapping(BASE + "/{kind:terms|vocabularies|domains}") public Object create(@PathVariable String workspaceId, @PathVariable String kind, @RequestHeader(value="If-Match", required=false) String revision, @RequestBody ObjectNode body) {
		identity.require(workspaceId, true); return catalog(store.write(kind, null, revision, body, false));
	}
	@PutMapping(BASE + "/{kind:terms|vocabularies|domains}/{id}") public Object update(@PathVariable String workspaceId, @PathVariable String kind, @PathVariable String id, @RequestHeader(value="If-Match", required=false) String revision, @RequestBody ObjectNode body) {
		identity.require(workspaceId, true); return catalog(store.write(kind, id, revision, body, false));
	}
	@DeleteMapping(BASE + "/{kind:terms|vocabularies|domains}/{id}") public Object delete(@PathVariable String workspaceId, @PathVariable String kind, @PathVariable String id, @RequestHeader(value="If-Match", required=false) String revision) {
		identity.require(workspaceId, true); return catalog(store.write(kind, id, revision, null, true));
	}
}
