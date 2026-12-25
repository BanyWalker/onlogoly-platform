package com.xiyuan.ontology.objectfact.storage;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import com.xiyuan.ontology.objectfact.graph.GraphSnapshot;
import com.xiyuan.ontology.objectfact.service.RelationRecords;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ObjectNode;

/** One committed revision. Mutable JSON is private; accessors detach only requested values. */
public final class FactReadSnapshot {
	private final ObjectNode state;
	private final Map<String, JsonNode> instances = new LinkedHashMap<>(), relations = new LinkedHashMap<>();
	private final Map<String, Integer> typeCounts = new LinkedHashMap<>();
	private final GraphSnapshot graph;
	private final Map<String, List<JsonNode>> edgeRecords = new LinkedHashMap<>();

	FactReadSnapshot(ObjectNode committed) {
		state = committed;
		List<GraphSnapshot.Node> nodes = new ArrayList<>();
		List<GraphSnapshot.Edge> edges = new ArrayList<>();
		for (JsonNode instance : state.path("instances")) {
			String id = instance.path("instanceId").asString(), type = instance.path("objectTypeRef").asString();
			instances.put(id, instance); typeCounts.merge(type, 1, Integer::sum);
			Map<String, Object> properties = new LinkedHashMap<>();
			instance.path("propertyValues").properties().forEach(entry -> {
				JsonNode value = entry.getValue();
				if (value.isString()) properties.put(entry.getKey(), value.asString());
				else if (value.isNumber()) properties.put(entry.getKey(), new BigDecimal(value.asString()));
				else if (value.isBoolean()) properties.put(entry.getKey(), value.asBoolean());
			});
			nodes.add(new GraphSnapshot.Node(id, type, properties));
		}
		for (JsonNode edge : state.path("relationInstances")) {
			String id = edge.path("relationId").asString(); relations.put(id, edge);
		}
		for (var group : RelationRecords.groups(relations.values()).entrySet()) {
			JsonNode first = group.getValue().getFirst();
			if (group.getValue().stream().anyMatch(record -> record.has("recordSchemaVersion"))) {
				edgeRecords.put(group.getKey(), List.copyOf(group.getValue()));
				edges.add(new GraphSnapshot.Edge(group.getKey(), first.path("relationTypeRef").asString(), first.path("sourceInstanceId").asString(), first.path("targetInstanceId").asString()));
			} else for (JsonNode record : group.getValue()) {
				String id = record.path("relationId").asString(); edgeRecords.put(id, List.of(record));
				edges.add(new GraphSnapshot.Edge(id, record.path("relationTypeRef").asString(), record.path("sourceInstanceId").asString(), record.path("targetInstanceId").asString()));
			}
		}
		graph = new GraphSnapshot(revision(), nodes, edges);
	}
	public String constraintMode() { return com.xiyuan.ontology.objectfact.service.FactPolicy.of(state).name(); }
	public long revision() { return state.path("revision").asLong(); }
	public int instanceCount() { return instances.size(); }
	public int relationCount() { return relations.size(); }
	public Map<String, Integer> typeCounts() { return Collections.unmodifiableMap(typeCounts); }
	public GraphSnapshot graph() { return graph; }
	public ObjectNode instance(String id) { JsonNode value = instances.get(id); return value == null ? null : (ObjectNode) value.deepCopy(); }
	public ObjectNode relation(String id) { JsonNode value = relations.get(id); return value == null ? null : (ObjectNode) value.deepCopy(); }
	public List<JsonNode> edgeRecords(String id) { return edgeRecords.getOrDefault(id, List.of()).stream().map(JsonNode::deepCopy).map(value -> (JsonNode) value).toList(); }
	public List<JsonNode> relationRecords() { return relations.values().stream().map(JsonNode::deepCopy).map(value -> (JsonNode) value).toList(); }
	public int relationGroupCount() { return edgeRecords.size(); }
	public boolean hasRelationMark(String id, String ref, String path) {
		for (JsonNode mark : instances.get(id).path("marks")) {
			String key = mark.path("modelElementRef").asString();
			if (key.equals(ref) || key.equals("relations." + ref) || key.equals(path) || key.startsWith(path + ".")) return true;
		}
		return false;
	}
	public boolean hasMark(String id, String mark) {
		for (JsonNode flag : instances.get(id).path("marks")) if (mark.equals(flag.path("markKind").asString())) return true;
		return false;
	}
	public JsonNode classifications() {
		return state.has("classificationDimensions") ? state.path("classificationDimensions").deepCopy() : tools.jackson.databind.node.JsonNodeFactory.instance.arrayNode();
	}
	public JsonNode lastCheck() { return state.path("lastCheck").deepCopy(); }
	public int recordCount() { return state.path("records").size(); }
	public boolean affectsDimension(int index, String id) {
		JsonNode event = state.path("records").get(index);
		if (event.path("classifications").has(id) || id.equals(event.path("dimensionId").asString(""))) return true;
		for (JsonNode key : event.path("ids")) if (id.equals(key.asString(""))) return true;
		return false;
	}
	public JsonNode record(int index) { return state.path("records").get(index).deepCopy(); }
}
