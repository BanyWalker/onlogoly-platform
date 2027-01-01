package com.xiyuan.ontology.objectfact.api;

import java.io.IOException;
import java.util.Map;
import com.xiyuan.ontology.objectfact.service.ProvenanceService;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.core.io.Resource;
import org.springframework.http.ResponseEntity;
import tools.jackson.databind.node.ObjectNode;

@RestController
@RequestMapping("/api/v1/facts/provenance")
public class ProvenanceController {
	private final ProvenanceService service;
	public ProvenanceController(ProvenanceService service) { this.service = service; }

	@GetMapping
	public Map<String,Object> read() { return FactResponses.ok(service.view()); }

	@GetMapping("/sources")
	public Map<String,Object> sources() { return FactResponses.ok(service.sources()); }

	@GetMapping("/trace")
	public Map<String,Object> trace(@RequestParam String target) { return FactResponses.ok(service.trace(target)); }

	@PostMapping
	public Map<String,Object> write(@RequestBody ObjectNode body,
			@RequestParam(defaultValue="false") boolean preview,
			@RequestHeader(value="X-Xiyuan-Actor",defaultValue="modeler-local") String actor,
			@RequestHeader(value="If-Match",required=false) Long revision) {
		return FactResponses.ok(service.submit(body,actor,revision,preview));
	}

	@PostMapping("/attachments")
	public Map<String,Object> upload(@RequestParam MultipartFile file, @RequestParam(defaultValue="") String title,
			@RequestParam(defaultValue="") String text,
			@RequestParam(required=false) java.util.List<String> sources,
			@RequestHeader(value="X-Xiyuan-Actor",defaultValue="modeler-local") String actor,
			@RequestHeader(value="If-Match",required=false) Long revision) throws IOException {
		return FactResponses.ok(service.upload(file,title,text,sources,actor,revision));
	}

	@GetMapping("/attachments/{lead}")
	public ResponseEntity<Resource> download(@PathVariable String lead) { return service.attachment(lead); }
}
