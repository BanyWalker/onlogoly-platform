package com.xiyuan.ontology.objectfact.storage;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import com.xiyuan.ontology.objectfact.graph.GraphSnapshot;
import com.xiyuan.ontology.objectfact.service.RelationRecords;
import com.xiyuan.ontology.objectfact.service.SeriesIntegrity;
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
	public boolean creationDisabled(String type) { return SeriesIntegrity.creationDisabled(state, type); }
	public ObjectNode temporalConfig() {
		var copy = tools.jackson.databind.node.JsonNodeFactory.instance.objectNode();
		if (state.has("temporal")) copy.set("temporal", state.path("temporal").deepCopy());
		return copy;
	}
	public void exportSeries(ObjectNode output) {
		if (!state.path("temporal").has("seriesBindings")) return;
		output.set("temporal", state.path("temporal").deepCopy());
		output.set("temporalEntries", state.path("temporalEntries").deepCopy());
	}

	public ObjectNode series() {
		var result = temporalConfig().put("revision", revision());
		var rows = result.putArray("entries");
		var directory = result.putObject("owners");
		for (var node : instances.values()) {
			var info = directory.putObject(node.path("instanceId").asString())
				.put("name", node.path("displayName").asString()).put("type", node.path("objectTypeRef").asString());
			if (node.has("recordRefs")) info.set("refs", node.path("recordRefs").deepCopy());
		}
		for (var edge : relations.values()) {
			var source = edge.path("sourceInstanceId").asString();
			var target = edge.path("targetInstanceId").asString();
			var info = directory.putObject(edge.path("relationId").asString())
				.put("name", directory.path(source).path("name").asString()+" → "+directory.path(target).path("name").asString())
				.put("type", edge.path("relationTypeRef").asString()).put("source", source).put("target", target);
			if (edge.has("recordRefs")) info.set("refs", edge.path("recordRefs").deepCopy());
			if (edge.has("referenceLinks")) info.set("links", edge.path("referenceLinks").deepCopy());
		}
		copySeriesRows(rows, null);
		return result;
	}

	private void copySeriesRows(tools.jackson.databind.node.ArrayNode rows, String metricId) {
		Map<String,JsonNode> dates = new LinkedHashMap<>();
		for (var entry : state.path("temporalEntries")) if (!entry.has("metricId"))
			dates.put(entry.path("id").asString(), entry.path("times"));
		for (var entry : state.path("temporalEntries")) if (entry.has("metricId")) {
			if (metricId != null && !metricId.equals(entry.path("metricId").asString())) continue;
			var copy = (ObjectNode)entry.deepCopy();
			if (copy.has("timeRef")) copy.set("times", dates.get(copy.path("timeRef").asString()).deepCopy());
			rows.add(copy);
		}
	}

	public ObjectNode seriesVersion(String id) {
		for (var entry : state.path("temporalEntries")) {
			if (!entry.has("metricId") || !(id.equals(entry.path("legacyId").asString("")) || id.equals(entry.path("id").asString()))) continue;
			var version = (ObjectNode)entry.deepCopy();
			if (version.has("timeRef")) for (var clock : state.path("temporalEntries"))
				if (version.path("timeRef").equals(clock.path("id"))) version.set("times",clock.path("times").deepCopy());
			return version;
		}
		return null;
	}

	/** Resolve a former definition link without adding a node to the business graph. */
	public ObjectNode archivedSeries(String id) {
		for (var def : state.path("temporal").path("seriesDefinitions")) {
			String original = def.path("instanceId").asString();
			if (!id.equals(original) && !id.equals("series-" + original)) continue;
			var result = tools.jackson.databind.node.JsonNodeFactory.instance.objectNode().put("metricId", "series-" + original);
			result.set("seriesDefinition", def.deepCopy());
			copySeriesRows(result.putArray("entries"), original);
			return result;
		}
		return null;
	}

	public tools.jackson.databind.node.ArrayNode temporalEntries(String ownerId) {
		var rows = tools.jackson.databind.node.JsonNodeFactory.instance.arrayNode();
		for (JsonNode item : state.path("temporalEntries"))
			if (ownerId.equals(item.path("ownerId").asString())) rows.add(item.deepCopy());
		return rows;
	}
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
