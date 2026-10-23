package com.xiyuan.ontology.rulemodel.api;

import java.util.Map;
import java.util.UUID;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import com.xiyuan.ontology.rulemodel.*;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ObjectNode;

@RestController
@RequestMapping("/api/v1/rule-model")
public class RuleController {
	private final RuleService rules;
	private final RuleIdentity identity;
	public RuleController(RuleService rules, RuleIdentity identity) { this.rules = rules; this.identity = identity; }
	static Map<String, Object> envelope(Object value) { return Map.of("requestId", "req_" + UUID.randomUUID(), "data", value); }
	private ResponseEntity<Map<String, Object>> entity(ObjectNode value, int status) { long revision = value.has("generation") ? value.path("generation").asLong(0) : value.path("revision").asLong(0); return ResponseEntity.status(status).eTag(Long.toString(revision)).body(envelope(value)); }
	@GetMapping("/capabilities") Object capabilities() {
		var actor = identity.actor(); var value = RuleJson.object().put("checkerVersion", RuleValidator.VERSION).put("subject", actor.subject()).put("canModel", actor.modeler()).put("canReview", actor.expert()).put("storageAvailable", rules.storageProblem() == null).put("storageMessage", rules.storageProblem()).put("terminologyAvailable", false);
		value.set("roles", RuleJson.MAPPER.valueToTree(actor.roles())); return envelope(value);
	}
	@GetMapping("/catalog") Object catalog() { return envelope(rules.catalog()); }
	@GetMapping("/resources") Object list(@RequestParam(defaultValue = "") String kind, @RequestParam(defaultValue = "") String q, @RequestParam(defaultValue = "") String category, @RequestParam(defaultValue = "") String domainId, @RequestParam(defaultValue = "") String state, @RequestParam(defaultValue = "0") int offset, @RequestParam(defaultValue = "100") int limit) { return envelope(rules.list(kind, q, category, domainId, state, offset, limit)); }
	@PostMapping("/resources") Object create(@RequestHeader("Idempotency-Key") String key, @RequestBody ObjectNode body) { return entity(rules.create(body.path("resourceKind").asText(""), body.has("payload") ? body.path("payload") : RuleJson.MAPPER.nullNode(), requestKey(key), identity.require(false)), 201); }
	@GetMapping("/resources/{key}/edit-bundle") Object bundle(@PathVariable String key) { return entity(rules.bundle(key), 200); }
	@GetMapping("/resources/{key}/draft") Object draft(@PathVariable String key) { return entity(rules.bundle(key), 200); }
	@PutMapping("/resources/{key}/draft") Object save(@PathVariable String key, @RequestHeader(value = "If-Match", required = false) String etag, @RequestBody ObjectNode body) { if (!body.has("payload")) throw new RuleFailure(400, "RULE_PAYLOAD_REQUIRED", "请求需包含payload；值可为null"); return entity(rules.save(key, etag, body.path("payload"), identity.require(false)), 200); }
	@DeleteMapping("/resources/{key}/draft") Object discard(@PathVariable String key, @RequestHeader(value = "If-Match", required = false) String etag) { return entity(rules.discard(key, etag, identity.require(false)), 200); }
	@DeleteMapping("/resources/{key}") Object remove(@PathVariable String key, @RequestHeader(value = "If-Match", required = false) String etag) { return envelope(rules.remove(key, etag, identity.require(false))); }
	@GetMapping("/resources/{key}/cases") Object cases(@PathVariable String key) { return envelope(rules.bundle(key).path("cases")); }
	@GetMapping("/resources/{key}/evidence") Object evidence(@PathVariable String key) { return envelope(rules.bundle(key).path("evidence")); }
	@PostMapping("/resources/{key}/{collection:cases|evidence}") Object createEntity(@PathVariable String key, @PathVariable String collection, @RequestBody ObjectNode body) { return entity(rules.evidenceOrCase(key, collection, null, null, body, editor()), 201); }
	@PutMapping("/resources/{key}/{collection:cases|evidence}/{entityKey}") Object saveEntity(@PathVariable String key, @PathVariable String collection, @PathVariable String entityKey, @RequestHeader(value = "If-Match", required = false) String etag, @RequestBody ObjectNode body) { return entity(rules.evidenceOrCase(key, collection, entityKey, etag, body, editor()), 200); }
	@PutMapping("/resources/{key}/cases/{caseKey}/selection") Object select(@PathVariable String key, @PathVariable String caseKey, @RequestHeader(value = "If-Match", required = false) String etag, @RequestBody ObjectNode body) { return envelope(rules.selectCase(key, caseKey, etag, body, editor())); }
	@PostMapping("/resources/{key}/reviews") Object review(@PathVariable String key, @RequestBody ObjectNode body) { return envelope(rules.review(key, null, body, identity.require(true))); }
	@PostMapping("/resources/{key}/cases/{caseKey}/reviews") Object reviewCase(@PathVariable String key, @PathVariable String caseKey, @RequestBody ObjectNode body) { return envelope(rules.review(key, caseKey, body, identity.require(true))); }
	@PostMapping("/resources/{key}/publications") Object publish(@PathVariable String key, @RequestHeader(value = "If-Match", required = false) String etag, @RequestHeader("Idempotency-Key") String requestKey, @RequestBody ObjectNode body) { var op = rules.publish(key, etag, body, requestKey(requestKey), identity.require(false)); return ResponseEntity.accepted().header("Location", "/api/v1/rule-model/publication-requests/" + requestKey).body(envelope(op)); }
	@GetMapping({"/publication-requests/{requestKey}", "/creation-requests/{requestKey}"}) Object request(@PathVariable String requestKey) { return envelope(rules.request(identity.actor().subject(), requestKey)); }
	@GetMapping("/resources/{key}/reports") Object reports(@PathVariable String key) { return envelope(rules.bundle(key).path("reports")); }
	@GetMapping("/resources/{key}/references") Object references(@PathVariable String key) { return envelope(rules.references(key)); }
	@GetMapping("/resources/{key}/publication") Object publication(@PathVariable String key) { JsonNode values = rules.bundle(key).path("publications"); ObjectNode result = RuleJson.object().put("state", values.isEmpty() ? "UNPUBLISHED" : "PUBLISHED"); result.set("publication", values.isEmpty() ? RuleJson.MAPPER.nullNode() : values.get(values.size() - 1)); return envelope(result); }
	@GetMapping("/resources/{key}/publications/{revision}") Object publication(@PathVariable String key, @PathVariable int revision) { for (JsonNode p : rules.bundle(key).path("publications")) if (p.path("releaseRevision").asInt(0) == revision) return envelope(p); throw new RuleFailure(404, "RULE_PUBLICATION_NOT_FOUND", "发布版本不存在"); }
	@GetMapping("/resources/{key}/revisions") Object revisions(@PathVariable String key, @RequestParam(defaultValue = "DRAFT") String kind) { return envelope(rules.bundle(key).path(kind.equals("PUBLICATION") ? "publications" : "draftHistory")); }
	private RuleIdentity.Actor editor() { return identity.actor().expert() ? identity.require(true) : identity.require(false); }
	private String requestKey(String value) { if (!value.matches("[A-Za-z0-9_-]{8,100}")) throw new RuleFailure(400, "RULE_REQUEST_KEY_INVALID", "请求键需为8至100位字母、数字、下划线或连字符"); return value; }
}
