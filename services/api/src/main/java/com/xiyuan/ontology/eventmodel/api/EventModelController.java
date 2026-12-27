package com.xiyuan.ontology.eventmodel.api;

import java.util.Map;
import java.util.UUID;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import com.xiyuan.ontology.eventmodel.*;
import tools.jackson.databind.node.ObjectNode;

@RestController
@RequestMapping("/api/v1/event-model")
public class EventModelController {
	private final EventModelService service;
	private final EventSandboxService sandbox;
	private final EventIdentity identity;
	private final ActivityRuntime facts;
	public EventModelController(EventModelService service, EventSandboxService sandbox, EventIdentity identity,
			ActivityRuntime facts) { this.service = service; this.sandbox = sandbox; this.identity = identity; this.facts = facts; }
	private static Map<String, Object> envelope(Object value) { return Map.of("requestId", "req_" + UUID.randomUUID(), "data", value); }
	private static ResponseEntity<?> entity(ObjectNode value, int status) { return ResponseEntity.status(status).eTag(Long.toString(value.path("revision").asLong())).body(envelope(value)); }
	@GetMapping("/capabilities") Object capabilities() { var actor = identity.actor(); return envelope(Map.of("subject", actor.subject(), "canModel", actor.canModel(), "canReview", actor.canReview(), "localMode", actor.localMode(), "storageAvailable", service.problem() == null, "storageMessage", service.problem() == null ? "" : service.problem(), "liveRuntimeAvailable", service.problem() == null && facts.isAvailable(), "sandboxAvailable", true)); }
	@GetMapping("/catalog") Object catalog() { return envelope(service.catalog()); }
	@GetMapping("/resources") Object list(@RequestParam(defaultValue = "") String kind, @RequestParam(defaultValue = "") String q) { return envelope(service.list(kind, q)); }
	@GetMapping("/resources/{key}/check") Object check(@PathVariable String key, @RequestHeader(value = "If-Match", required = false) String etag) { return envelope(service.check(key, etag)); }
	@GetMapping("/resources/{key}") Object bundle(@PathVariable String key) { return entity(service.bundle(key), 200); }
	@PostMapping("/resources") Object create(@RequestHeader("Idempotency-Key") String key, @RequestBody ObjectNode body) { return entity(service.create(body, key, identity.require(false)), 201); }
	@PutMapping("/resources/{key}/draft") Object save(@PathVariable String key, @RequestHeader(value = "If-Match", required = false) String etag, @RequestBody ObjectNode body) { return entity(service.save(key, etag, body, identity.require(false)), 200); }
	@DeleteMapping("/resources/{key}") Object remove(@PathVariable String key, @RequestHeader(value = "If-Match", required = false) String etag) { return envelope(service.remove(key, etag, identity.require(false))); }
	@PostMapping("/resources/{key}/reviews") Object review(@PathVariable String key, @RequestHeader(value = "If-Match", required = false) String etag, @RequestBody ObjectNode body) { return entity(service.review(key, etag, body, identity.require(true)), 200); }
	@PostMapping("/resources/{key}/publications") Object publish(@PathVariable String key, @RequestHeader(value = "If-Match", required = false) String etag, @RequestHeader("Idempotency-Key") String operationKey) { return envelope(service.publish(key, etag, operationKey, identity.require(false))); }
	@GetMapping("/operations/{key}") Object operation(@PathVariable String key) { return envelope(service.operation(key, identity.actor())); }
	@PostMapping("/sandboxes") Object createSandbox(@RequestBody ObjectNode body) { return entity(sandbox.create(body.path("scenario").asText("ALERT"), identity.require(false)), 201); }
	@GetMapping("/sandboxes/{id}") Object sandbox(@PathVariable String id) { return entity(sandbox.read(id, identity.actor()), 200); }
	@PostMapping("/sandboxes/{id}/commands") Object command(@PathVariable String id, @RequestHeader(value = "If-Match", required = false) String etag, @RequestHeader("Idempotency-Key") String key, @RequestBody ObjectNode body) { return envelope(sandbox.command(id, etag, key, body, identity.require(false))); }
}
