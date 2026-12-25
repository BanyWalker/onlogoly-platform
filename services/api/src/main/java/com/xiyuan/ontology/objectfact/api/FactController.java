package com.xiyuan.ontology.objectfact.api;

import java.util.Map;
import org.springframework.web.bind.annotation.*;
import com.xiyuan.ontology.objectfact.service.FactCommands;
import com.xiyuan.ontology.objectfact.service.FactQueries;
import com.xiyuan.ontology.objectfact.service.RelationRecordService;
import tools.jackson.databind.node.ObjectNode;

@RestController
@RequestMapping("/api/v1/facts")
public class FactController {
	private final FactCommands commands;
	private final FactQueries queries;
	private final RelationRecordService relationRecords;
	public FactController(FactCommands commands, FactQueries queries, RelationRecordService relationRecords) { this.commands = commands; this.queries = queries; this.relationRecords = relationRecords; }
	@GetMapping("/relation-records/{id}") public Map<String, Object> relationRecord(@PathVariable String id) { return FactResponses.ok(relationRecords.detail(id)); }
	@GetMapping("/relation-records/{id}/history") public Map<String, Object> relationRecordHistory(@PathVariable String id) { return FactResponses.ok(relationRecords.history(id)); }
	@GetMapping("/relation-groups/{id}/records") public Map<String, Object> relationGroup(@PathVariable String id, @RequestParam(defaultValue = "1") int page, @RequestParam(defaultValue = "50") int pageSize) { return FactResponses.ok(relationRecords.group(id, page, pageSize)); }
	@PostMapping("/relation-records") public Map<String, Object> createRelationRecord(@RequestBody ObjectNode body,
		@RequestHeader(value = "X-Xiyuan-Actor", defaultValue = "modeler-local") String actor, @RequestHeader(value = "If-Match", required = false) Long revision,
		@RequestHeader(value = "Idempotency-Key", required = false) String idempotencyKey) { return FactResponses.ok(relationRecords.create(body, actor, revision, idempotencyKey)); }
	@PatchMapping("/relation-records/{id}") public Map<String, Object> updateRelationRecord(@PathVariable String id, @RequestBody ObjectNode body,
		@RequestHeader(value = "X-Xiyuan-Actor", defaultValue = "modeler-local") String actor, @RequestHeader(value = "If-Match", required = false) Long revision) { return FactResponses.ok(relationRecords.update(id, body, actor, revision)); }
	@DeleteMapping("/relation-records/{id}") public Map<String, Object> deleteRelationRecord(@PathVariable String id,
		@RequestHeader(value = "X-Xiyuan-Actor", defaultValue = "modeler-local") String actor, @RequestHeader(value = "If-Match", required = false) Long revision) { return FactResponses.ok(relationRecords.delete(id, actor, revision)); }
	@PutMapping("/constraint-mode") public Map<String, Object> constraintMode(@RequestBody ObjectNode body,
			@RequestHeader(value = "X-Xiyuan-Actor", defaultValue = "modeler-local") String actor, @RequestHeader(value = "If-Match", required = false) Long revision) {
		return FactResponses.ok(commands.constraintMode(body, actor, revision));
	}
	@PostMapping("/relation-records/{id}/promote") public Map<String, Object> promote(@PathVariable String id, @RequestBody ObjectNode body,
			@RequestHeader(value = "X-Xiyuan-Actor", defaultValue = "modeler-local") String actor, @RequestHeader(value = "If-Match", required = false) Long revision) {
		return FactResponses.ok(relationRecords.promote(id, body, actor, revision));
	}
	@GetMapping("/object-types") public Map<String, Object> catalog() { return FactResponses.ok(queries.catalog()); }
	@GetMapping("/graph/index") public Map<String, Object> graphIndex() { return FactResponses.ok(queries.graphIndex()); }
	@PostMapping("/classifications") public Map<String, Object> classify(@RequestBody ObjectNode body,
		@RequestHeader(value = "X-Xiyuan-Actor", defaultValue = "modeler-local") String actor,
		@RequestHeader(value = "If-Match", required = false) Long revision) { return FactResponses.ok(commands.classify(body, actor, revision)); }
	@GetMapping("/export") public Map<String, Object> exportTopology() { return FactResponses.ok(queries.exportTopology()); }
	@GetMapping("/instances") public Map<String, Object> instances(@RequestParam(required = false) String type, @RequestParam(required = false) String domain,
			@RequestParam(required = false) String q, @RequestParam(required = false) String mark, @RequestParam(defaultValue = "1") int page, @RequestParam(defaultValue = "50") int pageSize, @RequestParam(defaultValue = "false") boolean includeSubtypes,
			@RequestParam(defaultValue = "") String dimensionId, @RequestParam(defaultValue = "") String termId) {
		return FactResponses.ok(queries.instances(type, domain, q, mark, page, pageSize, includeSubtypes, dimensionId, termId));
	}
	@GetMapping("/instances/{id}") public Map<String, Object> detail(@PathVariable String id) { return FactResponses.ok(queries.detail(id)); }
	@GetMapping("/instances/{id}/references") public Map<String, Object> references(@PathVariable String id) { return FactResponses.ok(queries.references(id)); }
	@GetMapping("/graph") public Map<String, Object> graph(@RequestParam(required = false) String types, @RequestParam(required = false) String domains,
			@RequestParam(required = false) String q, @RequestParam(required = false) String mark,
			@RequestParam(required = false) String focus, @RequestParam(defaultValue = "1") int hops, @RequestParam(defaultValue = "300") int limit, @RequestParam(defaultValue = "false") boolean includeSubtypes) {
		return FactResponses.ok(queries.graph(types, domains, q, mark, focus, hops, limit, includeSubtypes));
	}
	@GetMapping("/batches") public Map<String, Object> batches(@RequestParam(defaultValue = "1") int page, @RequestParam(defaultValue = "30") int pageSize,
		@RequestParam(defaultValue = "") String dimensionId) { return FactResponses.ok(queries.batches(page, pageSize, dimensionId)); }
	@PostMapping("/graph/query") public Map<String, Object> queryGraph(@RequestBody ObjectNode body) {
		return FactResponses.ok(queries.queryGraph(GraphQueryPayload.parse(body)));
	}
	@PostMapping("/import") public Map<String, Object> importTopology(@RequestBody ObjectNode body,
			@RequestHeader(value = "X-Xiyuan-Actor", defaultValue = "modeler-local") String actor, @RequestHeader(value = "If-Match", required = false) Long revision) {
		return FactResponses.ok(commands.importTopology(body, actor, revision));
	}
	@PutMapping("/import") public Map<String, Object> replaceTopology(@RequestBody ObjectNode body,
			@RequestHeader(value = "X-Xiyuan-Actor", defaultValue = "modeler-local") String actor, @RequestHeader(value = "If-Match", required = false) Long revision) {
		return FactResponses.ok(commands.replaceTopology(body, actor, revision));
	}
	@PostMapping("/instances") public Map<String, Object> create(@RequestBody ObjectNode body,
			@RequestHeader(value = "X-Xiyuan-Actor", defaultValue = "modeler-local") String actor, @RequestHeader(value = "If-Match", required = false) Long revision) {
		return FactResponses.ok(commands.create(body, actor, revision));
	}
	@PatchMapping("/instances/{id}") public Map<String, Object> edit(@PathVariable String id, @RequestBody ObjectNode body,
			@RequestHeader(value = "X-Xiyuan-Actor", defaultValue = "modeler-local") String actor, @RequestHeader(value = "If-Match", required = false) Long revision) {
		return FactResponses.ok(commands.edit(id, body, actor, revision));
	}
	@DeleteMapping("/instances/{id}") public Map<String, Object> delete(@PathVariable String id,
			@RequestHeader(value = "X-Xiyuan-Actor", defaultValue = "modeler-local") String actor, @RequestHeader(value = "If-Match", required = false) Long revision) {
		return FactResponses.ok(commands.delete(id, actor, revision));
	}
	@DeleteMapping("/data") public Map<String, Object> purge(@RequestBody ObjectNode body,
			@RequestHeader(value = "X-Xiyuan-Actor", defaultValue = "modeler-local") String actor, @RequestHeader(value = "If-Match", required = false) Long revision) {
		return FactResponses.ok(commands.purge(body.path("confirm").asBoolean(false), actor, revision));
	}
	@PostMapping("/check") public Map<String, Object> check(@RequestHeader(value = "X-Xiyuan-Actor", defaultValue = "modeler-local") String actor,
			@RequestHeader(value = "If-Match", required = false) Long revision) { return FactResponses.ok(commands.check(actor, revision)); }
}
