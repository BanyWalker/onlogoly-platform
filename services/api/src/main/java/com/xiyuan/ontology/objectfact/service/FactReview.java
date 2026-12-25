package com.xiyuan.ontology.objectfact.service;

import java.time.Instant;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

import com.xiyuan.ontology.objectfact.validate.FactValidator;
import com.xiyuan.ontology.objectfact.validate.FactValidator.Violation;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ArrayNode;
import tools.jackson.databind.node.JsonNodeFactory;
import tools.jackson.databind.node.ObjectNode;

/** Rebuild marks in the same commit as a write, or for the whole workspace on explicit check. */
final class FactReview {
	private FactReview() {}

	static ObjectNode refresh(ObjectNode state, FactCatalog catalog, Set<String> ids) {
		FactValidator validator = new FactValidator();
		List<JsonNode> instances = FactCommands.list(state.path("instances")), edges = FactCommands.list(state.path("relationInstances"));
		List<Violation> validation = new ArrayList<>(validator.unique(instances, catalog, ids));
		validation.addAll(validator.relations(instances, edges, catalog, ids, true));
		Map<String, JsonNode> byId = new HashMap<>();
		Map<String, List<JsonNode>> adjacency = new HashMap<>();
		Map<String, List<Violation>> validationById = new HashMap<>();
		instances.forEach(value -> byId.put(value.path("instanceId").asString(), value));
		for (JsonNode edge : edges) {
			adjacency.computeIfAbsent(edge.path("sourceInstanceId").asString(), ignored -> new ArrayList<>()).add(edge);
			if (!edge.path("sourceInstanceId").equals(edge.path("targetInstanceId"))) adjacency.computeIfAbsent(edge.path("targetInstanceId").asString(), ignored -> new ArrayList<>()).add(edge);
		}
		Map<String, JsonNode> byPath = new HashMap<>();
		for (JsonNode edge : edges) byPath.put("relations." + edge.path("relationId").asString(), edge);
		for (Violation error : validation) {
			String path = error.fieldPath();
			int end = path.indexOf('.', "relations.".length());
			JsonNode edge = byPath.get(end < 0 ? path : path.substring(0, end));
			if (edge == null) validationById.computeIfAbsent(error.instanceKey(), ignored -> new ArrayList<>()).add(error);
			else {
				String source = edge.path("sourceInstanceId").asString(), target = edge.path("targetInstanceId").asString();
				validationById.computeIfAbsent(source, ignored -> new ArrayList<>()).add(error);
				if (!source.equals(target)) validationById.computeIfAbsent(target, ignored -> new ArrayList<>()).add(error);
			}
		}
		ObjectNode result = JsonNodeFactory.instance.objectNode();
		ArrayNode pending = result.putArray("pendingReview"), invalid = result.putArray("invalidRef");
		for (JsonNode node : instances) {
			if (!ids.contains(node.path("instanceId").asString())) continue;
			ObjectNode instance = (ObjectNode) node;
			JsonNode previousMarks = instance.path("marks").deepCopy();
			ArrayNode marks = instance.putArray("marks");
			String id = instance.path("instanceId").asString(), typeRef = instance.path("objectTypeRef").asString();
			JsonNode type = catalog.objects.get(typeRef);
			if (!FactCatalog.active(type)) mark(marks, "invalidRef", typeRef, "对象类型已删除或废弃");
			else {
				JsonNode binding = instance.path("binding");
				if (!binding.path("identity").asString().equals(FactCatalog.digest(type.path("identitySpec")))) mark(marks, "pendingReview", typeRef, "业务标识定义发生变更");
				for (String name : binding.path("attributes").propertyNames()) {
					JsonNode attribute = FactCatalog.attribute(type, name);
					if (attribute == null || !binding.path("attributes").path(name).asString().equals(FactCatalog.attributeSignature(attribute)))
						mark(marks, "pendingReview", typeRef + "/" + name, "属性已删除或定义发生变更：" + name);
				}
				for (Violation error : validator.properties(instance, catalog)) {
					validation.add(error);
					mark(marks, "pendingReview", error.fieldPath(), error.message());
				}
			}
			for (JsonNode edge : adjacency.getOrDefault(id, List.of())) {
				String ref = edge.path("relationTypeRef").asString(); JsonNode definition = catalog.relations.get(ref);
				if (!FactPolicy.custom(edge)) {
					if (!FactCatalog.active(definition)) mark(marks, "invalidRef", ref, "关系类型已删除或废弃");
					else if (!edge.path("binding").asString().equals(FactCatalog.relationSignature(definition))) mark(marks, "pendingReview", ref, "关系定义发生变更：" + definition.path("name").asString(ref));
				}
				String other = id.equals(edge.path("sourceInstanceId").asString()) ? edge.path("targetInstanceId").asString() : edge.path("sourceInstanceId").asString();
				JsonNode opposite = byId.get(other);
				if (opposite == null || !FactCatalog.active(catalog.objects.get(opposite.path("objectTypeRef").asString()))) mark(marks, "invalidRef", ref, "关联实例的对象类型已删除或废弃");
			}
			for (Violation error : validationById.getOrDefault(id, List.of())) mark(marks, "pendingReview", error.fieldPath(), error.message());
			for (JsonNode flag : marks) for (JsonNode previous : previousMarks) {
				if (flag.path("markKind").equals(previous.path("markKind")) && flag.path("modelElementRef").equals(previous.path("modelElementRef")) && flag.path("reason").equals(previous.path("reason")))
					((ObjectNode) flag).set("markedAt", previous.path("markedAt"));
			}
			boolean hasInvalid = false, hasPending = false;
			for (JsonNode flag : marks) { if ("invalidRef".equals(flag.path("markKind").asString())) hasInvalid = true; else hasPending = true; }
			if (hasInvalid) invalid.add(id); if (hasPending) pending.add(id);
		}
		result.put("checkedCount", ids.size());
		result.set("warnings", FactCommands.violations(validation.stream().filter(FactPolicy.of(state)::advisory).toList()));
		return result;
	}

	private static void mark(ArrayNode marks, String kind, String ref, String reason) {
		for (JsonNode existing : marks) if (kind.equals(existing.path("markKind").asString()) && ref.equals(existing.path("modelElementRef").asString()) && reason.equals(existing.path("reason").asString())) return;
		marks.addObject().put("markKind", kind).put("modelElementRef", ref).put("reason", reason).put("markedAt", Instant.now().toString());
	}
}
