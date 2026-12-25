package com.xiyuan.ontology.modeling.api;

import java.util.Map;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import com.xiyuan.ontology.modeling.service.ModelingService;
import com.xiyuan.ontology.modeling.ModelingReadFacade;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ObjectNode;

/**
 * 画布加载 / 布局保存 / 完整 JSON 导出（TDD-OM-002 §9.2）。
 */
@RestController
@RequestMapping("/api/v1/object-model")
public class ObjectModelController {

	private final ModelingService modelingService;
	private final ModelingReadFacade models;

	public ObjectModelController(ModelingService modelingService, ModelingReadFacade models) {
		this.modelingService = modelingService;
		this.models = models;
	}

	@GetMapping("/field-catalog")
	public Map<String, Object> fieldCatalog() { return ApiResponses.ok(models.ruleCatalog()); }

	@GetMapping("/graph")
	public Map<String, Object> graph(@RequestParam(required = false) String domainId) {
		return ApiResponses.ok(this.modelingService.graph(domainId));
	}

	@PutMapping("/presentation")
	public Map<String, Object> presentation(@RequestHeader(value = "If-Match", required = false) Long version,
			@RequestBody ObjectNode body) {
		return ApiResponses.ok(modelingService.savePresentation(body, version));
	}

	@GetMapping("/package")
	public Map<String, Object> exportPackage(@RequestParam(defaultValue = "") String id) {
		return ApiResponses.ok(modelingService.exportPackage(id));
	}

	@PostMapping("/package/preview")
	public Map<String, Object> previewPackage(@RequestBody ObjectNode body) {
		return ApiResponses.ok(modelingService.previewPackage(body));
	}

	@PutMapping("/package")
	public Map<String, Object> publishPackage(@RequestHeader(value = "If-Match", required = false) String expected,
			@RequestHeader(value = "X-Confirm-Removals", defaultValue = "false") boolean confirmRemovals,
			@RequestBody ObjectNode body) {
		return ApiResponses.ok(modelingService.publishPackage(body, expected, confirmRemovals));
	}

	@GetMapping("/export")
	public Map<String, Object> exportModel() {
		return ApiResponses.ok(this.modelingService.exportModel());
	}

	@PutMapping("/import")
	public Map<String, Object> replaceModel(@RequestHeader(value = "If-Match", required = false) Long ifMatch,
			@RequestBody ObjectNode body) {
		return ApiResponses.ok(this.modelingService.replaceModel(body, ifMatch));
	}

	@PutMapping("/layout")
	public Map<String, Object> saveLayout(@RequestHeader(value = "If-Match", required = false) Integer ifMatch,
			@RequestBody ObjectNode body) {
		JsonNode positions = body.has("positions") ? body.path("positions") : body;
		return ApiResponses.ok(this.modelingService.saveLayout(ifMatch, positions));
	}

}
