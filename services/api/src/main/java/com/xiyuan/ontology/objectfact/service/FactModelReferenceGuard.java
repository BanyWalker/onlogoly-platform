package com.xiyuan.ontology.objectfact.service;

import org.springframework.stereotype.Component;
import com.xiyuan.ontology.modeling.ModelReferenceGuard;
import com.xiyuan.ontology.modeling.ModelReferenceUsages;
import com.xiyuan.ontology.objectfact.storage.FactStorage;
import tools.jackson.databind.node.ArrayNode;
import tools.jackson.databind.node.JsonNodeFactory;

@Component
public class FactModelReferenceGuard implements ModelReferenceGuard {
	private final FactStorage storage;
	public FactModelReferenceGuard(FactStorage storage) { this.storage = storage; }
	@Override public ArrayNode references(String kind, String id) {
		return storage.read(state -> {
			ArrayNode result = JsonNodeFactory.instance.arrayNode();
			String field = "object".equals(kind) ? "instances" : "relationInstances";
			String ref = "object".equals(kind) ? "objectTypeRef" : "relationTypeRef";
			for (var fact : state.path(field)) if (id.equals(fact.path(ref).asString())) result.addObject().put("kind", "facts").put("id", fact.path("instanceId").asString(fact.path("relationId").asString())).put("name", "现有实例引用");
			ModelReferenceUsages.scan(state.path("records"), id, "", "fact-history").forEach(result::add);
			return result;
		});
	}
}
