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
	@Override public void validateRelationChange(tools.jackson.databind.JsonNode previous, tools.jackson.databind.JsonNode proposed, tools.jackson.databind.JsonNode modelSnapshot) {
		storage.read(state -> {
			String ref = proposed.path("id").asString(); java.util.Set<String> affected = new java.util.HashSet<>();
			for (var record : state.path("relationInstances")) if (ref.equals(record.path("relationTypeRef").asString())) { affected.add(record.path("sourceInstanceId").asString()); affected.add(record.path("targetInstanceId").asString()); }
			if (affected.isEmpty()) return null;
			var errors = new com.xiyuan.ontology.objectfact.validate.FactValidator().relations(FactCommands.list(state.path("instances")), FactCommands.list(state.path("relationInstances")), new FactCatalog((tools.jackson.databind.node.ObjectNode) modelSnapshot), affected, false);
			java.util.Set<String> paths = new java.util.HashSet<>(); paths.add("relations." + ref);
			for (var record : state.path("relationInstances")) if (ref.equals(record.path("relationTypeRef").asString())) paths.add("relations." + record.path("relationId").asString());
			errors.removeIf(error -> paths.stream().noneMatch(path -> error.fieldPath().equals(path) || error.fieldPath().startsWith(path + ".")));
			if (!errors.isEmpty()) throw com.xiyuan.ontology.modeling.api.ApiException.conflict("RELATION_RECORD_MIGRATION_REQUIRED", "定义变更会使现有关系记录失效，请先迁移受影响记录", errors.stream().map(error -> new com.xiyuan.ontology.modeling.api.ErrorDetail(error.fieldPath(), error.message(), ref)).toList());
			return null;
		});
	}
}
