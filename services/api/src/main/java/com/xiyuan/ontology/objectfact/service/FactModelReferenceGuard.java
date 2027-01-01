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
	@Override public ArrayNode references(String kind, String id, String elementKey) {
		ArrayNode result = references(kind, id);
		if (!elementKey.isBlank()) storage.read(state -> {
			for (String collection : java.util.List.of("instances", "relationInstances", "records"))
				ModelReferenceUsages.scan(state.path(collection), id, elementKey, "fact-field-reference").forEach(result::add);
			return null;
		});
		return result;
	}
	@Override public ArrayNode fieldReferences(String kind, String id, String elementKey) {
		return storage.read(state -> {
			ArrayNode result = JsonNodeFactory.instance.arrayNode();
			for (String collection : java.util.List.of("instances", "relationInstances", "records"))
				ModelReferenceUsages.scan(state.path(collection), id, elementKey, "fact-field-reference").forEach(result::add);
			return result;
		});
	}
	@Override public ArrayNode references(String kind, String id) {
		return storage.read(state -> {
			ArrayNode result = JsonNodeFactory.instance.arrayNode();
			if ("object".equals(kind)) for (var dim : state.path(FactClassifications.KEY))
				if (FactClassifications.applies(dim, id) || id.equals(dim.path("objectTypeRef").asString())
						|| dim.path("terms").valueStream().anyMatch(term -> id.equals(term.path("linkedTypeRef").asString("")))
						|| dim.path("detachedTypeRefs").valueStream().anyMatch(ref -> id.equals(ref.asString())))
					result.addObject().put("kind", "classification").put("id", dim.path("id").asString()).put("name", dim.path("name").asString());
			if ("relation".equals(kind)) for (var dim : state.path(FactClassifications.KEY))
				for (var term : dim.path("terms"))
					if (term.path("requirements").valueStream().anyMatch(rule -> "relation".equals(rule.path("kind").asString())
							&& id.equals(rule.path("ref").asString())))
						result.addObject().put("kind", "classification").put("id", dim.path("id").asString())
							.put("name", dim.path("name").asString() + " / " + term.path("name").asString());
			for (var link : state.path("temporal").path("bindings"))
				if (kind.equals(link.path("target").asString()) && (id.equals(link.path("typeId").asString()) || TemporalCatalog.contains(link.path("scope"), id)))
					result.addObject().put("kind", "temporal").put("id", link.path("id").asString()).put("name", "时序方案关联");
			for (var link : state.path("metricCatalog").path("bindings"))
				if (id.equals(link.path("typeId").asString()))
					result.addObject().put("kind", "metric").put("id", link.path("metric").asString()).put("name", "指标类型关联");
			String field = "object".equals(kind) ? "instances" : "relationInstances";
			String ref = "object".equals(kind) ? "objectTypeRef" : "relationTypeRef";
			for (var fact : state.path(field)) if (id.equals(fact.path(ref).asString())) result.addObject().put("kind", "facts").put("id", fact.path("instanceId").asString(fact.path("relationId").asString())).put("name", "现有实例引用");
			ModelReferenceUsages.scan(state.path("records"), id, "", "fact-history").forEach(result::add);
			return result;
		});
	}
	@Override public void validateSchemaChange(tools.jackson.databind.node.ObjectNode snapshot) {
		var bindings = storage.snapshot().temporalConfig().path("temporal").path("bindings");
		var config = storage.snapshot().temporalConfig().path("temporal");
		if (bindings.isEmpty() && !config.has("seriesBindings")) return;
		var catalog = new FactCatalog(new com.xiyuan.ontology.modeling.TypeSchema(snapshot).factSnapshot());
		try {
			SeriesIntegrity.schema(config, catalog);
		} catch (com.xiyuan.ontology.objectfact.api.FactException invalid) {
			throw ModelReferenceGuard.typeChangeConflict(invalid.getMessage());
		}
		for (var link : bindings) {
			try {
				TemporalCatalog.validateLocation(catalog, link);
			} catch (com.xiyuan.ontology.objectfact.api.FactException invalid) {
				throw ModelReferenceGuard.typeChangeConflict("请先检查时序方案关联 " + link.path("typeId").asString() + " "
					+ link.path("attributeId").asString() + "，" + invalid.getMessage());
			}
		}
	}
	@Override public void validateModelReplacement(tools.jackson.databind.node.ObjectNode snapshot) {
		validateSchemaChange(snapshot);
		if (storage.snapshot().classifications().isEmpty()) return;
		var schema = new com.xiyuan.ontology.modeling.TypeSchema(snapshot);
		var effective = new FactCatalog(schema.factSnapshot());
		storage.read(state -> {
			try {
				FactClassifications.validate(state, effective);
			} catch (com.xiyuan.ontology.objectfact.api.FactException invalid) {
				throw ModelReferenceGuard.typeChangeConflict(invalid.getMessage());
			}
			return null;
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
			errors.removeIf(FactPolicy.of(state)::advisory);
			if (!errors.isEmpty()) throw ModelReferenceGuard.relationChangeConflict(errors.stream().map(error -> new ModelReferenceGuard.ConflictDetail(error.fieldPath(), error.message(), ref)).toList());
			return null;
		});
	}
}
