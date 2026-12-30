package com.xiyuan.ontology.objectfact.api;

import java.util.Map;
import org.springframework.web.bind.annotation.*;
import com.xiyuan.ontology.objectfact.service.TemporalService;
import tools.jackson.databind.node.ObjectNode;

@RestController
@RequestMapping("/api/v1/facts/temporal")
public class TemporalController {
	private final TemporalService service;
	public TemporalController(TemporalService service) { this.service = service; }

	@GetMapping
	public Map<String, Object> read(@RequestParam(defaultValue = "") String ownerId,
			@RequestParam(defaultValue = "false") boolean audit,
			@RequestParam(defaultValue = "false") boolean series) {
		return FactResponses.ok(series ? service.series() : service.read(ownerId, audit));
	}

	@PostMapping
	public Map<String, Object> save(@RequestBody ObjectNode request,
			@RequestHeader(value = "X-Xiyuan-Actor", defaultValue = "modeler-local") String actor,
			@RequestHeader(value = "If-Match", required = false) Long revision) {
		return FactResponses.ok(service.change(request, actor, revision));
	}
}
