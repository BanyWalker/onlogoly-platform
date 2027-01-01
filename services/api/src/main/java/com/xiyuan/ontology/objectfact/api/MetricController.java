package com.xiyuan.ontology.objectfact.api;

import java.util.Map;
import org.springframework.web.bind.annotation.*;
import com.xiyuan.ontology.objectfact.service.MetricService;
import tools.jackson.databind.node.ObjectNode;

@RestController
@RequestMapping("/api/v1/facts/metrics")
public class MetricController {
	private final MetricService service;

	public MetricController(MetricService service) { this.service = service; }

	@GetMapping
	public Map<String, Object> read() {
		return FactResponses.ok(service.read());
	}

	@PutMapping
	public Map<String, Object> save(@RequestBody ObjectNode request,
			@RequestHeader(value = "If-Match", required = false) Long revision) {
		return FactResponses.ok(service.save(request, revision));
	}

	@PostMapping("/values")
	public Map<String, Object> record(@RequestBody ObjectNode request,
			@RequestHeader(value = "If-Match", required = false) Long revision,
			@RequestHeader(value = "X-Xiyuan-Actor", defaultValue = "modeler-local") String actor) {
		return FactResponses.ok(service.record(request, revision, actor));
	}
}
