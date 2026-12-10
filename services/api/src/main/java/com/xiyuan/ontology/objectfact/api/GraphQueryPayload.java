package com.xiyuan.ontology.objectfact.api;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import com.xiyuan.ontology.objectfact.graph.GraphQuery;
import tools.jackson.databind.JsonNode;

/** Strict JSON adapter; the query engine has no Jackson or HTTP dependency. */
public final class GraphQueryPayload {
	private GraphQueryPayload() { }
	public static GraphQuery.Request parse(JsonNode body) {
		try {
			fields(body, Set.of("mode", "source", "target", "direction", "relationTypes", "resultTypes", "pattern", "nodeFilters", "relationFilters", "minDepth", "maxDepth", "maxNodes", "maxPaths", "maxExpansions"));
			GraphQuery.Mode mode = enumeration(body, "mode", GraphQuery.Mode.class, GraphQuery.Mode.REACHABLE);
			GraphQuery.Direction direction = enumeration(body, "direction", GraphQuery.Direction.class, GraphQuery.Direction.OUT);
			List<GraphQuery.Step> pattern = new ArrayList<>();
			for (JsonNode step : array(body, "pattern")) {
				fields(step, Set.of("relationTypes", "direction", "nodeTypes"));
				pattern.add(new GraphQuery.Step(strings(step, "relationTypes"), enumeration(step, "direction", GraphQuery.Direction.class, direction), strings(step, "nodeTypes")));
			}
			List<GraphQuery.PropertyFilter> filters = new ArrayList<>();
			for (JsonNode filter : array(body, "nodeFilters")) {
				fields(filter, Set.of("nodeTypes", "property", "operator", "value"));
				JsonNode value = filter.path("value");
				Object scalar = value.isString() ? value.asString() : value.isNumber() ? new BigDecimal(value.asString()) : value.isBoolean() ? value.asBoolean() : null;
				if (filter.has("value") && scalar == null) throw new IllegalArgumentException("Filter value must be a string, number or boolean");
				filters.add(new GraphQuery.PropertyFilter(strings(filter, "nodeTypes"), text(filter, "property", null), enumeration(filter, "operator", GraphQuery.Operator.class, GraphQuery.Operator.EQ), scalar));
			}
			List<GraphQuery.PropertyFilter> relationFilters = new ArrayList<>();
			for (JsonNode filter : array(body, "relationFilters")) {
				fields(filter, Set.of("relationTypes", "property", "operator", "value"));
				JsonNode value = filter.path("value");
				Object scalar = value.isString() ? value.asString() : value.isNumber() ? new BigDecimal(value.asString()) : value.isBoolean() ? value.asBoolean() : null;
				if (filter.has("value") && scalar == null) throw new IllegalArgumentException("Filter value must be a scalar");
				relationFilters.add(new GraphQuery.PropertyFilter(strings(filter, "relationTypes"), text(filter, "property", null), enumeration(filter, "operator", GraphQuery.Operator.class, GraphQuery.Operator.EQ), scalar));
			}
			return new GraphQuery.Request(mode, text(body, "source", null), text(body, "target", null), direction,
				strings(body, "relationTypes"), strings(body, "resultTypes"), pattern, filters, relationFilters,
				integer(body, "minDepth", 1), integer(body, "maxDepth", mode == GraphQuery.Mode.NEIGHBORS ? 1 : 6),
				integer(body, "maxNodes", 500), integer(body, "maxPaths", 100), integer(body, "maxExpansions", 10000));
		} catch (IllegalArgumentException error) { throw new FactException(400, "OF_QUERY_INVALID", error.getMessage()); }
	}
	private static void fields(JsonNode node, Set<String> allowed) {
		if (!node.isObject()) throw new IllegalArgumentException("Query and filter entries must be objects");
		for (String key : node.propertyNames()) if (!allowed.contains(key)) throw new IllegalArgumentException("Unknown query field: " + key);
	}
	private static Iterable<JsonNode> array(JsonNode node, String field) {
		if (!node.has(field)) return List.of();
		if (!node.path(field).isArray()) throw new IllegalArgumentException(field + " must be an array");
		return node.path(field);
	}
	private static Set<String> strings(JsonNode node, String field) {
		Set<String> result = new HashSet<>();
		for (JsonNode item : array(node, field)) {
			if (!item.isString() || item.asString().isBlank()) throw new IllegalArgumentException(field + " requires nonempty strings");
			result.add(item.asString());
		}
		return result;
	}
	private static String text(JsonNode node, String field, String fallback) {
		if (!node.has(field)) return fallback;
		if (!node.path(field).isString() || node.path(field).asString().isBlank()) throw new IllegalArgumentException(field + " must be a nonempty string");
		return node.path(field).asString();
	}
	private static int integer(JsonNode node, String field, int fallback) {
		if (!node.has(field)) return fallback;
		if (!node.path(field).isIntegralNumber() || !node.path(field).canConvertToInt()) throw new IllegalArgumentException(field + " must be an integer");
		return node.path(field).asInt();
	}
	private static <T extends Enum<T>> T enumeration(JsonNode node, String field, Class<T> type, T fallback) {
		return node.has(field) ? Enum.valueOf(type, text(node, field, null)) : fallback;
	}
}
