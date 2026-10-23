package com.xiyuan.ontology.scenario.api;

import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;

import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import com.xiyuan.ontology.scenario.ScenarioStorage;

import tools.jackson.databind.node.ArrayNode;
import tools.jackson.databind.node.JsonNodeFactory;
import tools.jackson.databind.node.ObjectNode;

@RestController
@RequestMapping("/api/v1/scenarios")
public class ScenarioController {
	private final ScenarioStorage storage;

	public ScenarioController(ScenarioStorage storage) { this.storage = storage; }

	@GetMapping public Object list(@RequestParam(defaultValue = "") String q, @RequestParam(defaultValue = "") String status, @RequestParam(defaultValue = "") String launchType) { return envelope(storage.list(q, status, launchType)); }
	@GetMapping("/capabilities") public Object capabilities() { return envelope(JsonNodeFactory.instance.objectNode().put("canEdit", true).put("canPublish", true).put("canTrial", true).put("schedulerPreview", true)); }
	@PostMapping public ResponseEntity<Map<String, Object>> create(@RequestBody ObjectNode body) { ObjectNode value = storage.create(body); return entity(value, 201); }
	@GetMapping("/{id}/edit-bundle") public ResponseEntity<Map<String, Object>> bundle(@PathVariable String id) { return entity(storage.get(id), 200); }
	@PutMapping("/{id}/draft") public ResponseEntity<Map<String, Object>> save(@PathVariable String id, @RequestHeader(value = "If-Match", required = false) String etag, @RequestBody ObjectNode body) { return entity(storage.save(id, etag, body), 200); }
	@PostMapping("/{id}/validate") public Object validate(@PathVariable String id, @RequestHeader(value = "If-Match", required = false) String etag) { return envelope(storage.validate(id, etag)); }
	@PostMapping("/{id}/releases") public Object publish(@PathVariable String id, @RequestHeader(value = "If-Match", required = false) String etag, @RequestBody(required = false) ObjectNode body) { return envelope(storage.publish(id, etag, body == null ? "" : body.path("reportId").asText(""))); }
	@GetMapping("/{id}/runs") public Object runs(@PathVariable String id) { return envelope(storage.runs(id)); }
	@PostMapping("/{id}/trial-runs") public Object trial(@PathVariable String id, @RequestHeader(value = "If-Match", required = false) String etag, @RequestBody(required = false) ObjectNode body) { ObjectNode request = body == null ? JsonNodeFactory.instance.objectNode() : body; return envelope(storage.trial(id, etag, request.path("input").isObject() ? (ObjectNode) request.path("input") : JsonNodeFactory.instance.objectNode(), request.path("operationKey").asText(""))); }

	private static Map<String, Object> envelope(Object data) { Map<String, Object> body = new LinkedHashMap<>(); body.put("requestId", "req_" + UUID.randomUUID().toString().replace("-", "").substring(0, 12)); body.put("data", data); return body; }
	private static ResponseEntity<Map<String, Object>> entity(ObjectNode data, int status) { return ResponseEntity.status(status).eTag(Long.toString(data.path("generation").asLong(data.path("releaseRevision").asLong(0)))).body(envelope(data)); }
}
