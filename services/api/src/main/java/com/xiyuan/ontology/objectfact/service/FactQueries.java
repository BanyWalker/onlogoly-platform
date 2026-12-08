package com.xiyuan.ontology.objectfact.service;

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
			for (JsonNode value : catalog.objects.values()) { ObjectNode item = (ObjectNode) value.deepCopy(); item.put("instanceCount", counts.getOrDefault(value.path("id").asString(), 0)); types.add(item); }
			catalog.relations.values().forEach(relations::add); catalog.domains.values().forEach(domains::add);
			result.set("lastCheck", state.lastCheck());
			return result;
		});
	}

	public ObjectNode instances(String type, String domain, String query, String mark, int page, int pageSize) {
		return instances(type, domain, query, mark, page, pageSize, false);
	}

	public ObjectNode instances(String type, String domain, String query, String mark, int page, int pageSize, boolean includeSubtypes) {
		if (page < 1 || pageSize < 1 || pageSize > 5000) throw new FactException(400, "OF_QUERY_INVALID", "page 必须大于 0，pageSize 范围为 1..5000");
		return read(state -> {
			FactCatalog catalog = new FactCatalog(models.snapshot());
			List<String> matched = new ArrayList<>();
			Set<String> types = expandTypes(csv(type), catalog, includeSubtypes), domains = csv(domain);
			for (String id : state.graph().nodes().keySet()) if (matches(state, id, catalog, types, domains, query, mark)) matched.add(id);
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
			ObjectNode references = references(state, catalog, id);
			result.set("outbound", references.path("outbound")); result.set("inbound", references.path("inbound"));
			ObjectNode derived = result.putObject("referenceValues");
			JsonNode type = catalog.objects.get(instance.path("objectTypeRef").asString());
			if (type != null) for (JsonNode attribute : type.path("attributes")) if ("Reference".equals(attribute.path("dataType").asString())) {
				ArrayNode values = derived.putArray(attribute.path("name").asString());
				for (JsonNode edge : references.path("outbound")) if (attribute.path("relationRef").asString().equals(edge.path("relationTypeRef").asString())) values.add(edge.path("other"));
			}
			result.put("revision", state.revision()); return result;
		});
	}

	public ObjectNode references(String id) {
		return read(state -> { find(state, id); ObjectNode result = references(state, new FactCatalog(models.snapshot()), id); result.put("revision", state.revision()); return result; });
	}

	private ObjectNode references(FactReadSnapshot state, FactCatalog catalog, String id) {
		ObjectNode result = JsonNodeFactory.instance.objectNode(); ArrayNode out = result.putArray("outbound"), in = result.putArray("inbound");
		for (var edge : state.graph().outgoing(id)) out.add(reference(state.relation(edge.id()), state.instance(edge.target()), catalog));
		for (var edge : state.graph().incoming(id)) in.add(reference(state.relation(edge.id()), state.instance(edge.source()), catalog));
		return result;
	}
	private ObjectNode reference(JsonNode edge, JsonNode other, FactCatalog catalog) {
		ObjectNode result = ModelPayloads.factRelation((ObjectNode) edge); result.remove("binding");
		JsonNode definition = catalog.relations.get(edge.path("relationTypeRef").asString());
		result.put("relationName", definition == null ? edge.path("relationTypeRef").asString() : definition.path("name").asString());
		if (other != null) result.set("other", summary(other, catalog));
		return result;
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

	public ObjectNode queryGraph(GraphQuery.Request request) {
		return read(state -> {
			find(state, request.source()); if (request.target() != null) find(state, request.target());
			GraphQuery.Result found = graphQuery.execute(state.graph(), request);
			FactCatalog catalog = new FactCatalog(models.snapshot());
			ObjectNode result = base(state); result.put("modelVersion", catalog.version);
			result.put("mode", request.mode().name()); result.put("truncated", found.truncated());
			if (found.stopReason() == null) result.putNull("stopReason"); else result.put("stopReason", found.stopReason());
			result.put("expansions", found.expansions()); result.put("found", !found.paths().isEmpty());
			ArrayNode nodes = result.putArray("nodes"), edges = result.putArray("edges"), paths = result.putArray("paths");
			found.nodeIds().forEach(id -> nodes.add(summary(state.instance(id), catalog)));
			found.relationIds().forEach(id -> edges.add(graphEdge(state, catalog, id)));
			for (GraphQuery.Path path : found.paths()) {
				ObjectNode item = paths.addObject(); item.put("depth", path.relationIds().size());
				ArrayNode ids = item.putArray("nodeIds"), relations = item.putArray("relationIds");
				path.nodeIds().forEach(ids::add); path.relationIds().forEach(relations::add);
			}
			return result;
		});
	}
	private ObjectNode graphEdge(FactReadSnapshot state, FactCatalog catalog, String id) {
		ObjectNode edge = ModelPayloads.factRelation(state.relation(id)); edge.remove("binding");
		JsonNode definition = catalog.relations.get(edge.path("relationTypeRef").asString());
		edge.put("relationName", definition == null ? edge.path("relationTypeRef").asString() : definition.path("name").asString());
		return edge;
	}

	public ObjectNode batches(int page, int size) {
		if (page < 1 || size < 1 || size > 200) throw new FactException(400, "OF_QUERY_INVALID", "操作记录分页范围不合法");
		return read(state -> {
			ObjectNode result = base(state); int count = state.recordCount(); result.put("total", count);
			ArrayNode items = result.putArray("items"); long offset = (long) (page - 1) * size;
			for (long index = count - 1L - offset; index >= Math.max(0, count - offset - size); index--) items.add(state.record((int) index));
			return result;
		});
	}

	private static ObjectNode base(FactReadSnapshot state) { ObjectNode result = JsonNodeFactory.instance.objectNode(); result.put("revision", state.revision()); result.put("instanceCount", state.instanceCount()); result.put("relationCount", state.relationCount()); return result; }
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
