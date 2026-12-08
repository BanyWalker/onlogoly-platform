package com.xiyuan.ontology.integration;

import org.springframework.stereotype.Component;
import com.xiyuan.ontology.modeling.ModelReferenceGuard;
import com.xiyuan.ontology.integration.storage.ApiServiceStorage;
import tools.jackson.databind.node.ArrayNode;
import tools.jackson.databind.node.JsonNodeFactory;

@Component
public class IntegrationModelReferenceGuard implements ModelReferenceGuard {
	private final ApiServiceStorage storage;
	public IntegrationModelReferenceGuard(ApiServiceStorage storage) { this.storage = storage; }
	public ArrayNode references(String kind, String id) {
		ArrayNode result = JsonNodeFactory.instance.arrayNode();
		for (var mapping : storage.mappings(null, id)) result.addObject().put("kind", "integration").put("id", mapping.path("id").asString()).put("name", "API 映射");
		return result;
	}
}
