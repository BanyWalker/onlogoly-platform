package com.xiyuan.ontology.scenario;

import org.springframework.stereotype.Component;
import com.xiyuan.ontology.modeling.ModelReferenceGuard;
import com.xiyuan.ontology.modeling.ModelReferenceUsages;
import tools.jackson.databind.node.ArrayNode;
import tools.jackson.databind.node.JsonNodeFactory;

@Component
public class ScenarioModelReferenceGuard implements ModelReferenceGuard {
	private final ScenarioStorage storage;
	public ScenarioModelReferenceGuard(ScenarioStorage storage) { this.storage = storage; }
	public ArrayNode references(String kind, String id) { return references(kind, id, ""); }
	public ArrayNode references(String kind, String id, String key) {
		ArrayNode resources = JsonNodeFactory.instance.arrayNode();
		for (var summary : storage.list(null, null, null).path("items")) resources.add(storage.get(summary.path("scenarioId").asString()));
		return ModelReferenceUsages.scan(resources, id, key, "scenario");
	}
}
