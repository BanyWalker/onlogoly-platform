package com.xiyuan.ontology.eventmodel.api;

import java.util.Map;
import java.util.UUID;

import org.springframework.web.bind.annotation.*;
import com.xiyuan.ontology.eventmodel.EventIdentity;
import com.xiyuan.ontology.eventmodel.FlowService;
import tools.jackson.databind.node.ObjectNode;

@RestController
@RequestMapping("/api/v1/event-model/flows")
class FlowController {
	private final FlowService service;
	private final EventIdentity identity;

	FlowController(FlowService service, EventIdentity identity) {
		this.service = service;
		this.identity = identity;
	}

	private static Map<String,Object> result(ObjectNode value) {
		return Map.of("requestId", "req_" + UUID.randomUUID(), "data", value);
	}

	@GetMapping Object catalog() { return result(service.catalog()); }

	@PostMapping("/check") Object check(@RequestBody ObjectNode draft) { return result(service.check(draft)); }

	@PostMapping("/simulate") Object simulate(@RequestBody ObjectNode input) { return result(service.simulate(input)); }

	@PostMapping("/runs/{id}/preview") Object preview(@PathVariable String id, @RequestHeader(value="If-Match", required=false) String etag,
			@RequestBody ObjectNode input) {
		return result(service.register(id,etag,input,identity.require(false).subject(),true));
	}

	@PostMapping Object create(@RequestBody ObjectNode draft) {
		return result(service.save(null, null, draft, identity.require(false).subject()));
	}

	@PutMapping("/{id}") Object save(@PathVariable String id, @RequestHeader(value="If-Match", required=false) String etag,
			@RequestBody ObjectNode draft) {
		return result(service.save(id, etag, draft, identity.require(false).subject()));
	}

	@DeleteMapping("/{id}") Object remove(@PathVariable String id, @RequestHeader(value="If-Match", required=false) String etag) {
		identity.require(false);
		return result(service.remove(id, etag));
	}

	@PostMapping("/{id}/reviews") Object review(@PathVariable String id, @RequestHeader(value="If-Match", required=false) String etag) {
		return result(service.approve(id, etag, false, identity.require(true).subject()));
	}

	@PostMapping("/{id}/publications") Object publish(@PathVariable String id, @RequestHeader(value="If-Match", required=false) String etag) {
		return result(service.approve(id, etag, true, identity.require(false).subject()));
	}

	@PostMapping("/runs") Object start(@RequestBody ObjectNode input) {
		return result(service.start(input, identity.require(false).subject()));
	}

	@PostMapping("/runs/{id}/entries") Object register(@PathVariable String id, @RequestHeader(value="If-Match", required=false) String etag,
			@RequestBody ObjectNode input) {
		return result(service.register(id, etag, input, identity.require(false).subject(),false));
	}

	@PostMapping("/runs/{id}/entries/{seq}/resolution") Object resolve(@PathVariable String id, @PathVariable int seq,
			@RequestHeader(value="If-Match", required=false) String etag, @RequestBody ObjectNode input) {
		return result(service.resolve(id, etag, seq, input, identity.require(true).subject()));
	}
}
