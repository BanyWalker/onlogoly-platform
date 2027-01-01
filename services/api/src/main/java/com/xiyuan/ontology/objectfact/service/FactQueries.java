package com.xiyuan.ontology.objectfact.service;

import com.xiyuan.ontology.modeling.AttributeTypes;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

import org.springframework.stereotype.Service;
import com.xiyuan.ontology.modeling.ModelingReadFacade;
import com.xiyuan.ontology.modeling.ModelPayloads;
import com.xiyuan.ontology.objectfact.api.FactException;
import com.xiyuan.ontology.objectfact.storage.FactStorage;
import com.xiyuan.ontology.objectfact.storage.FactReadSnapshot;
import com.xiyuan.ontology.objectfact.graph.GraphQuery;
import com.xiyuan.ontology.objectfact.graph.IndexedGraphQuery;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ArrayNode;
import tools.jackson.databind.node.JsonNodeFactory;
import tools.jackson.databind.node.ObjectNode;

@Service
public class FactQueries {
	private final FactStorage storage;
	private final ModelingReadFacade models;
	private final GraphQuery graphQuery = new IndexedGraphQuery();
	public FactQueries(FactStorage storage, ModelingReadFacade models) { this.storage = storage; this.models = models; }

	private <T> T read(java.util.function.Function<FactReadSnapshot, T> action) { return models.withReferenceRead(() -> action.apply(storage.snapshot())); }

	public ObjectNode catalog() {
		return read(state -> {
			FactCatalog catalog = new FactCatalog(models.snapshot());
			ObjectNode result = base(state);
			ArrayNode types = result.putArray("types"), relations = result.putArray("relations"), domains = result.putArray("domains");
			Map<String, Integer> counts = state.typeCounts();
			for (JsonNode value : catalog.objects.values()) {
				String id = value.path("id").asString();
				ObjectNode item = (ObjectNode) value.deepCopy();
				item.put("instanceCount", counts.getOrDefault(id, 0));
				if (state.creationDisabled(id)) item.put("creationDisabled", true);
				types.add(item);
			}
			catalog.relations.values().forEach(relations::add); catalog.domains.values().forEach(domains::add);
			result.put("constraintMode", state.constraintMode());
			result.set("lastCheck", state.lastCheck());
			result.set(FactClassifications.KEY, state.classifications());
			var nodes = state.graph().nodes();
			result.set("classificationNodeStats", FactClassifications.nodeStats(state.classifications(), catalog,
					id -> nodes.containsKey(id) ? nodes.get(id).type() : null, state::instance, state::relationRecords));
			return result;
		});
	}

	/** Exchange records, never a lossy graph projection. Version 2 preserves stable IDs. */
	public ObjectNode exportTopology() {
		return read(state -> {
			FactCatalog catalog = new FactCatalog(models.snapshot());
			ObjectNode result = JsonNodeFactory.instance.objectNode().put("schemaVersion", "2.0").put("kind", "instance-topology").put("sourceRef", "WORKSPACE_EXPORT");
			result.set(FactClassifications.KEY, state.classifications());
			state.exportSeries(result);
			ArrayNode instances = result.putArray("instances"), relations = result.putArray("relations");
			for (String id : state.graph().nodes().keySet()) {
				JsonNode instance = state.instance(id);
				ObjectNode item = (ObjectNode) instance.deepCopy();
				item.put("instanceKey", id);
				item.put("displayName", summary(instance, catalog).path("displayName").asString());
				instances.add(item);
			}
			for (JsonNode record : state.relationRecords()) {
				ObjectNode item = (ObjectNode) record.deepCopy();
				item.put("recordId", record.path("relationId").asString());
				item.put("sourceKey", record.path("sourceInstanceId").asString());
				item.put("targetKey", record.path("targetInstanceId").asString());
				item.remove(List.of("relationId", "sourceInstanceId", "targetInstanceId", "domainId", "crossDomainDeclared"));
				relations.add(item);
			}
			return result;
		});
	}

	public ObjectNode instances(String type, String domain, String query, String mark, int page, int pageSize) {
		return instances(type, domain, query, mark, page, pageSize, false);
	}

	public ObjectNode instances(String type, String domain, String query, String mark, int page, int pageSize, boolean includeSubtypes) {
		return instances(type, domain, query, mark, page, pageSize, includeSubtypes, "", "");
	}

	public ObjectNode instances(String type, String domain, String query, String mark, int page, int pageSize,
			boolean includeSubtypes, String dimensionId, String termId) {
		if (!termId.isBlank() && dimensionId.isBlank()) throw new FactException(400, "OF_QUERY_INVALID", "筛选分类项时须提供维度标识");
		if (page < 1 || pageSize < 1 || pageSize > 5000) throw new FactException(400, "OF_QUERY_INVALID", "page 必须大于 0，pageSize 范围为 1..5000");
		return read(state -> {
			FactCatalog catalog = new FactCatalog(models.snapshot());
			List<String> matched = new ArrayList<>();
			Set<String> types = expandTypes(csv(type), catalog, includeSubtypes), domains = csv(domain);
			var filter = dimensionId.isBlank() ? null : FactClassifications.filter(state.classifications(), dimensionId, termId);
			for (var entry : state.graph().nodes().entrySet()) {
				String id = entry.getKey();
				if ((filter == null || filter.test(id, entry.getValue().type())) && matches(state, id, catalog, types, domains, query, mark)) matched.add(id);
			}
			ObjectNode result = base(state); result.put("total", matched.size()); result.put("page", page); result.put("pageSize", pageSize);
			ArrayNode items = result.putArray("items");
			long start = (long) (page - 1) * pageSize;
			for (long index = start; index < Math.min(start + pageSize, matched.size()); index++) items.add(summary(state.instance(matched.get((int) index)), catalog));
			return result;
		});
	}

	public ObjectNode detail(String id) {
		return read(state -> {
			FactCatalog catalog = new FactCatalog(models.snapshot());
			JsonNode instance = find(state, id);
			ObjectNode result = summary(instance, catalog); result.set("propertyValues", instance.path("propertyValues").deepCopy());
			if (instance.has("recordRefs")) result.set("recordRefs", instance.path("recordRefs").deepCopy());
			ObjectNode classifications = result.putObject("classifications");
			for (JsonNode dim : state.classifications()) {
				if (FactClassifications.applies(dim, instance.path("objectTypeRef").asString()) && dim.path("links").has(id))
					classifications.set(dim.path("id").asString(), dim.path("links").path(id));
			}
			ObjectNode references = references(state, catalog, id);
			result.set("outbound", references.path("outbound")); result.set("inbound", references.path("inbound"));
			ObjectNode derived = result.putObject("referenceValues");
			JsonNode type = catalog.objects.get(instance.path("objectTypeRef").asString());
			if (type != null) for (JsonNode attribute : type.path("attributes")) if (AttributeTypes.instanceReference(attribute)) {
				ArrayNode values = derived.putArray(attribute.path("name").asString());
				Set<String> seen = new HashSet<>();
				for (JsonNode edge : references.path("outbound")) if (attribute.path("relationRef").asString().equals(edge.path("relationTypeRef").asString()) && seen.add(edge.path("other").path("instanceId").asString())) values.add(edge.path("other"));
			}
			result.put("revision", state.revision()); return result;
		});
	}

	public ObjectNode references(String id) {
		return read(state -> { find(state, id); ObjectNode result = references(state, new FactCatalog(models.snapshot()), id); result.put("revision", state.revision()); return result; });
	}

	/**
	 * Instance references share the graph projection: one entry per relation group
	 * (relation type + directed source + directed target), never one entry per record.
	 */
	private ObjectNode references(FactReadSnapshot state, FactCatalog catalog, String id) {
		ObjectNode result = JsonNodeFactory.instance.objectNode(); ArrayNode out = result.putArray("outbound"), in = result.putArray("inbound");
		for (var edge : state.graph().outgoing(id)) out.add(referenceGroup(state, catalog, edge.id(), state.instance(edge.target())));
		for (var edge : state.graph().incoming(id)) in.add(referenceGroup(state, catalog, edge.id(), state.instance(edge.source())));
		return result;
	}
	private ObjectNode referenceGroup(FactReadSnapshot state, FactCatalog catalog, String edgeId, JsonNode other) {
		List<JsonNode> records = state.edgeRecords(edgeId);
		JsonNode first = records.getFirst();
		JsonNode definition = catalog.relations.get(first.path("relationTypeRef").asString());
		ObjectNode group = RelationRecords.view(first, definition);
		group.remove(List.of("propertyValues", "referenceLinks", "recordId", "recordRevision"));
		group.put("groupId", RelationRecords.groupId(first));
		// A group holding several records has no single relation identity; record-level operations use recordIds.
		if (records.size() > 1) group.remove("relationId");
		group.put("recordCount", records.size());
		ArrayNode ids = group.putArray("recordIds"); records.forEach(record -> ids.add(record.path("relationId").asString()));
		ArrayNode preview = group.putArray("recordPreview"); records.stream().limit(3).forEach(record -> preview.add(RelationRecords.view(record, definition)));
		describe(group, state, definition, records);
		if (other != null) group.set("other", summary(other, catalog));
		return group;
	}

	public ObjectNode graph(String types, String domains, String focus, int hops, int limit) {
		return graph(types, domains, "", "", focus, hops, limit);
	}

	public ObjectNode graph(String types, String domains, String query, String mark, String focus, int hops, int limit) {
		return graph(types, domains, query, mark, focus, hops, limit, false);
	}

	public ObjectNode graph(String types, String domains, String query, String mark, String focus, int hops, int limit, boolean includeSubtypes) {
		if (hops < 0 || hops > 3 || limit < 1 || limit > 500) throw new FactException(400, "OF_QUERY_INVALID", "hops 范围为 0..3，limit 范围为 1..500");
		return read(state -> {
			FactCatalog catalog = new FactCatalog(models.snapshot());
			Set<String> eligible = new LinkedHashSet<>();
			Set<String> selectedTypes = expandTypes(csv(types), catalog, includeSubtypes), selectedDomains = csv(domains);
			for (String id : state.graph().nodes().keySet()) if (matches(state, id, catalog, selectedTypes, selectedDomains, query, mark)) eligible.add(id);
			Set<String> candidates = new LinkedHashSet<>(eligible);
			if (focus != null && !focus.isBlank()) {
				find(state, focus);
				candidates.clear(); List<String> frontier = new ArrayList<>();
				if (eligible.contains(focus)) { candidates.add(focus); frontier.add(focus); }
				for (int hop = 0; hop < hops && !frontier.isEmpty(); hop++) {
					List<String> next = new ArrayList<>();
					for (String id : frontier) {
						for (var edge : state.graph().outgoing(id)) if (eligible.contains(edge.target()) && candidates.add(edge.target())) next.add(edge.target());
						for (var edge : state.graph().incoming(id)) if (eligible.contains(edge.source()) && candidates.add(edge.source())) next.add(edge.source());
					}
					frontier = next;
				}
			}
			ObjectNode result = base(state); result.put("total", candidates.size()); result.put("truncated", candidates.size() > limit);
			Set<String> chosen = new LinkedHashSet<>(candidates.stream().limit(limit).toList());
			ArrayNode nodes = result.putArray("nodes"), graphEdges = result.putArray("edges");
			chosen.forEach(id -> nodes.add(summary(state.instance(id), catalog)));
			for (var edge : state.graph().edges().values()) if (chosen.contains(edge.source()) && chosen.contains(edge.target())) {
				graphEdges.add(graphEdge(state, catalog, edge.id()));
			}
			return result;
		});
	}

	/** One consistent topology snapshot. Record properties are fetched through the paged group endpoint. */
	public ObjectNode graphIndex() {
		return read(state -> {
			FactCatalog catalog = new FactCatalog(models.snapshot());
			ObjectNode result = base(state);
			result.put("total", state.graph().nodes().size()).put("truncated", false);
			ArrayNode nodes = result.putArray("nodes"), edges = result.putArray("edges");
			for (String id : state.graph().nodes().keySet()) nodes.add(summary(state.instance(id), catalog));
			for (var edge : state.graph().edges().values()) {
				List<JsonNode> records = state.edgeRecords(edge.id());
				JsonNode first = records.getFirst(), model = catalog.relations.get(edge.type());
				ObjectNode item = edges.addObject();
				item.put("groupId", RelationRecords.groupId(first));
				item.put("sourceInstanceId", edge.source()).put("targetInstanceId", edge.target());
				item.put("relationTypeRef", edge.type());
				describe(item, state, model, records);
				item.put("sourceRef", first.path("sourceRef").asString("")).put("recordCount", records.size());
				ArrayNode ids = item.putArray("recordIds");
				for (JsonNode record : records) ids.add(record.path("relationId").asString());
				item.putArray("recordPreview");
			}
			return result;
		});
	}

	public ObjectNode queryGraph(GraphQuery.Request request) {
		return read(state -> {
			find(state, request.source()); if (request.target() != null) find(state, request.target());
			FactCatalog catalog = new FactCatalog(models.snapshot());
			Map<String, List<JsonNode>> matchedRecords = new java.util.LinkedHashMap<>();
			for (var edge : state.graph().edges().values()) {
				List<JsonNode> matching = state.edgeRecords(edge.id()).stream().filter(record -> matchesRecord(record, catalog, request.relationFilters())).toList();
				if (!matching.isEmpty()) matchedRecords.put(edge.id(), matching);
			}
			var typedNodes = new ArrayList<com.xiyuan.ontology.objectfact.graph.GraphSnapshot.Node>();
			for (var node : state.graph().nodes().values()) {
				Map<String, String> types = new java.util.LinkedHashMap<>();
				JsonNode definition = catalog.objects.get(node.type());
				if (definition != null) for (JsonNode field : definition.path("attributes")) types.put(field.path("name").asString(), AttributeTypes.valueType(field));
				typedNodes.add(new com.xiyuan.ontology.objectfact.graph.GraphSnapshot.Node(node.id(), node.type(), node.properties(), types));
			}
			var projected = new com.xiyuan.ontology.objectfact.graph.GraphSnapshot(state.revision(), typedNodes, state.graph().edges().values().stream().filter(edge -> matchedRecords.containsKey(edge.id())).toList());
			GraphQuery.Result found = graphQuery.execute(projected, request);
			ObjectNode result = base(state); result.put("modelVersion", catalog.version);
			result.put("mode", request.mode().name()); result.put("truncated", found.truncated());
			if (found.stopReason() == null) result.putNull("stopReason"); else result.put("stopReason", found.stopReason());
			result.put("expansions", found.expansions()); result.put("found", !found.paths().isEmpty());
			ArrayNode nodes = result.putArray("nodes"), edges = result.putArray("edges"), paths = result.putArray("paths");
			found.nodeIds().forEach(id -> nodes.add(summary(state.instance(id), catalog)));
			found.relationIds().forEach(id -> edges.add(graphEdge(state, catalog, id, matchedRecords.get(id))));
			for (GraphQuery.Path path : found.paths()) {
				ObjectNode item = paths.addObject(); item.put("depth", path.relationIds().size());
				ArrayNode ids = item.putArray("nodeIds"), relations = item.putArray("relationIds");
				path.nodeIds().forEach(ids::add); path.relationIds().forEach(relations::add);
			}
			return result;
		});
	}
	private ObjectNode graphEdge(FactReadSnapshot state, FactCatalog catalog, String id) {
		return graphEdge(state, catalog, id, state.edgeRecords(id));
	}
	private ObjectNode graphEdge(FactReadSnapshot state, FactCatalog catalog, String id, List<JsonNode> records) {
		JsonNode first = records.getFirst();
		JsonNode definition = catalog.relations.get(first.path("relationTypeRef").asString());
		ObjectNode edge = RelationRecords.view(first, definition); edge.remove(List.of("propertyValues", "referenceLinks", "recordId", "recordRevision"));
		edge.put("groupId", RelationRecords.groupId(first));
		if (id.startsWith("RGRP-")) edge.remove("relationId");
		edge.put("recordCount", records.size());
		edge.put("visibleRecordCount", state.edgeRecords(id).size()); edge.put("matchedRecordCount", records.size());
		ArrayNode ids = edge.putArray("recordIds"); records.forEach(record -> ids.add(record.path("relationId").asString()));
		ArrayNode preview = edge.putArray("recordPreview"); records.stream().limit(3).forEach(record -> preview.add(RelationRecords.view(record, definition)));
		describe(edge, state, definition, records);
		return edge;
	}
	private void describe(ObjectNode item, FactReadSnapshot state, JsonNode definition, List<JsonNode> records) {
		JsonNode first = records.getFirst();
		String ref = first.path("relationTypeRef").asString();
		if (FactPolicy.custom(first)) {
			item.put("modelStatus", "CUSTOM").put("relationName", first.path("customName").asString());
			return;
		}
		item.put("relationName", definition == null ? ref : definition.path("name").asString());
		boolean review = !FactCatalog.active(definition);
		for (JsonNode record : records) {
			if (review) break;
			String path = "relations." + record.path("relationId").asString();
			review = state.hasRelationMark(first.path("sourceInstanceId").asString(), ref, path)
					|| state.hasRelationMark(first.path("targetInstanceId").asString(), ref, path);
		}
		item.put("modelStatus", review ? "DEVIATION" : "STANDARD");
	}
	private boolean matchesRecord(JsonNode record, FactCatalog catalog, List<GraphQuery.PropertyFilter> filters) {
		if (filters.isEmpty()) return true;
		JsonNode definition = catalog.relations.get(record.path("relationTypeRef").asString());
		Map<String, Object> properties = new java.util.LinkedHashMap<>();
		Map<String, String> propertyTypes = new java.util.LinkedHashMap<>();
		if (RelationRecords.enabled(definition)) for (JsonNode attribute : definition.path("recordSchema").path("attributes")) {
			JsonNode value = record.path("propertyValues").path(attribute.path("id").asString());
			Object scalar = value.isString() ? value.asString() : value.isNumber() ? new java.math.BigDecimal(value.asString()) : value.isBoolean() ? value.asBoolean() : null;
			if (scalar != null) { properties.put(attribute.path("id").asString(), scalar); properties.put(attribute.path("name").asString(), scalar); }
			propertyTypes.put(attribute.path("id").asString(), AttributeTypes.valueType(attribute));
			propertyTypes.put(attribute.path("name").asString(), AttributeTypes.valueType(attribute));
		}
		var candidate = new com.xiyuan.ontology.objectfact.graph.GraphSnapshot.Node(record.path("relationId").asString(), record.path("relationTypeRef").asString(), properties, propertyTypes);
		return filters.stream().allMatch(filter -> filter.matches(candidate));
	}

	public ObjectNode batches(int page, int size, String dimensionId) {
		if (page < 1 || size < 1 || size > 200) throw new FactException(400, "OF_QUERY_INVALID", "操作记录分页范围不合法");
		return read(state -> {
			ObjectNode result = base(state); int count = state.recordCount(); result.put("total", count);
			ArrayNode items = result.putArray("items"); long offset = (long) (page - 1) * size;
			if (dimensionId.isBlank()) {
				for (long index = count - 1L - offset; index >= Math.max(0, count - offset - size); index--) items.add(state.record((int) index));
			} else {
				int matched = 0;
				for (int index = count - 1; index >= 0; index--) {
					if (!state.affectsDimension(index, dimensionId)) continue;
					if (matched++ >= offset && items.size() < size) items.add(state.record(index));
				}
				result.put("total", matched);
			}
			return result;
		});
	}

	private static ObjectNode base(FactReadSnapshot state) { ObjectNode result = JsonNodeFactory.instance.objectNode(); result.put("revision", state.revision()); result.put("instanceCount", state.instanceCount()); result.put("relationCount", state.relationCount()); result.put("relationGroupCount", state.relationGroupCount()); return result; }
	private static ObjectNode find(FactReadSnapshot state, String id) {
		ObjectNode value = state.instance(id); if (value == null) throw new FactException(404, "OF_INSTANCE_NOT_FOUND", "实例不存在：" + id); return value;
	}
	private static Set<String> csv(String value) { return value == null || value.isBlank() ? Set.of() : new HashSet<>(List.of(value.split(","))); }
	private static boolean matches(FactReadSnapshot state, String id, FactCatalog catalog, Set<String> types, Set<String> domains, String query, String mark) {
		String objectType = state.graph().nodes().get(id).type();
		if (!types.isEmpty() && !types.contains(objectType)) return false;
		JsonNode type = catalog.objects.get(objectType);
		if (!domains.isEmpty() && (type == null || !domains.contains(type.path("domainId").asString()))) return false;
		if (mark != null && !mark.isBlank() && !state.hasMark(id, mark)) return false;
		String text = query == null ? "" : query.trim().toLowerCase(Locale.ROOT);
		if (text.isEmpty()) return true;
		JsonNode instance = state.instance(id), summary = summary(instance, catalog);
		return summary.path("displayName").asString().toLowerCase(Locale.ROOT).contains(text)
				|| summary.path("fullName").asString().toLowerCase(Locale.ROOT).contains(text)
				|| instance.path("businessIdentity").toString().toLowerCase(Locale.ROOT).contains(text) || instance.path("instanceId").asString().toLowerCase(Locale.ROOT).contains(text);
	}
	private static Set<String> expandTypes(Set<String> selected, FactCatalog catalog, boolean include) {
		if (!include || selected.isEmpty()) return selected;
		Set<String> expanded = new HashSet<>(selected);
		for (String actual : catalog.objects.keySet()) if (selected.stream().anyMatch(expected -> catalog.assignable(actual, expected))) expanded.add(actual);
		return expanded;
	}

	public static ObjectNode summary(JsonNode instance, FactCatalog catalog) {
		ObjectNode result = JsonNodeFactory.instance.objectNode();
		for (String field : new String[] { "instanceId", "instanceKey", "objectTypeRef", "businessIdentity", "sourceRef", "batchId", "marks", "createdAt", "updatedAt" }) if (instance.has(field)) result.set(field, instance.path(field).deepCopy());
		JsonNode type = catalog.objects.get(instance.path("objectTypeRef").asString());
		String domain = type == null ? "" : type.path("domainId").asString();
		JsonNode domainDefinition = catalog.domains.get(domain);
		result.put("typeName", type == null ? instance.path("objectTypeRef").asString() : type.path("name").asString()); result.put("domainId", domain);
		result.put("domainName", domainDefinition == null ? domain : domainDefinition.path("name").asString());
		result.put("domainColor", domainDefinition == null ? "#38A6F2" : domainDefinition.path("color").asString("#38A6F2"));
		String identity = String.join(" · ", instance.path("businessIdentity").properties().stream().map(entry -> entry.getValue().asString()).toList());
		result.put("businessIdentityText", identity);
		JsonNode values = instance.path("propertyValues");
		String name = "";
		if (type != null) for (JsonNode attribute : type.path("attributes")) {
			JsonNode value = values.path(attribute.path("name").asString());
			if (attribute.path("displayAsName").asBoolean() && value.isString() && !value.asString().isBlank()) { name = value.asString(); break; }
		}
		if (name.isBlank()) for (String field : new String[] { "name", "displayName", "feature", "hostname", "metricName" }) if (values.path(field).isString() && !values.path(field).asString().isBlank()) { name = values.path(field).asString(); break; }
		String fullName = name.isBlank() ? (identity.isBlank() ? instance.path("instanceId").asString() : identity) : name;
		result.put("fullName", fullName);
		// Legacy reads remain available; new writes require the fixed displayName field.
		String displayName = instance.path("displayName").asString("");
		result.put("displayName", displayName.isBlank() ? fullName : displayName);
		return result;
	}
}
