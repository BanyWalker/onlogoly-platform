package com.xiyuan.ontology.objectfact.graph;

import java.math.BigDecimal;
import java.util.List;
import java.util.Set;

/** Storage-neutral query contract. Paths are simple (no repeated nodes). */
public interface GraphQuery {
	enum Mode { NEIGHBORS, REACHABLE, PATHS, SHORTEST_PATH }
	enum Direction { OUT, IN, BOTH }
	enum Operator { EQ, LT, LTE, GT, GTE, EXISTS }
	record Step(Set<String> relationTypes, Direction direction, Set<String> nodeTypes) {
		public Step {
			if (direction == null) throw new IllegalArgumentException("Pattern direction is required");
			relationTypes = Set.copyOf(relationTypes); nodeTypes = Set.copyOf(nodeTypes);
		}
	}
	record PropertyFilter(Set<String> nodeTypes, String property, Operator operator, Object value) {
		public PropertyFilter {
			nodeTypes = Set.copyOf(nodeTypes);
			if (property == null || property.isBlank() || operator == null) throw new IllegalArgumentException("Invalid property filter");
			if (operator != Operator.EXISTS && !(value instanceof String || value instanceof Boolean || value instanceof Number))
				throw new IllegalArgumentException("Property filter requires a scalar value");
			if (value instanceof Number number) value = new BigDecimal(number.toString());
		}
		public boolean matches(GraphSnapshot.Node node) {
			if (!nodeTypes.isEmpty() && !nodeTypes.contains(node.type())) return true;
			Object actual = node.properties().get(property);
			if (actual == null) return false;
			if (operator == Operator.EXISTS) return true;
			int order;
			if (actual instanceof Number && value instanceof Number) order = new BigDecimal(actual.toString()).compareTo(new BigDecimal(value.toString()));
			else if (actual instanceof String a && value instanceof String b) {
				String type = node.propertyTypes().getOrDefault(property, "String");
				if (Set.of("Date", "DateTime").contains(type)) {
					Integer comparison = com.xiyuan.ontology.modeling.TemporalValues.compare(type, a, b);
					if (comparison == null) return false;
					order = comparison;
				} else order = a.compareTo(b);
			}
			else if (actual instanceof Boolean a && value instanceof Boolean b && operator == Operator.EQ) order = a.compareTo(b);
			else return false;
			return switch (operator) { case EQ -> order == 0; case LT -> order < 0; case LTE -> order <= 0; case GT -> order > 0; case GTE -> order >= 0; case EXISTS -> true; };
		}
	}
	record Request(Mode mode, String source, String target, Direction direction, Set<String> relationTypes,
		Set<String> resultTypes, List<Step> pattern, List<PropertyFilter> nodeFilters, List<PropertyFilter> relationFilters,
		int minDepth, int maxDepth, int maxNodes, int maxPaths, int maxExpansions) {
		public Request(Mode mode, String source, String target, Direction direction, Set<String> relationTypes,
			Set<String> resultTypes, List<Step> pattern, List<PropertyFilter> nodeFilters, int minDepth, int maxDepth, int maxNodes, int maxPaths, int maxExpansions) {
			this(mode, source, target, direction, relationTypes, resultTypes, pattern, nodeFilters, List.of(), minDepth, maxDepth, maxNodes, maxPaths, maxExpansions);
		}
		public Request {
			if (mode == null || direction == null || source == null || source.isBlank()) throw new IllegalArgumentException("mode/source/direction are required");
			if ((mode == Mode.PATHS || mode == Mode.SHORTEST_PATH) && (target == null || target.isBlank())) throw new IllegalArgumentException("target is required for path queries");
			if (minDepth < 0 || maxDepth < minDepth || maxDepth > 32 || maxNodes < 1 || maxNodes > 500 || maxPaths < 1 || maxPaths > 100
				|| maxExpansions < 1 || maxExpansions > 100000) throw new IllegalArgumentException("Invalid graph query limits");
			if (mode == Mode.NEIGHBORS && (maxDepth != 1 || minDepth > 1)) throw new IllegalArgumentException("NEIGHBORS uses maxDepth=1");
			relationTypes = Set.copyOf(relationTypes); resultTypes = Set.copyOf(resultTypes);
			pattern = List.copyOf(pattern); nodeFilters = List.copyOf(nodeFilters); relationFilters = List.copyOf(relationFilters);
			if (pattern.size() > 16 || nodeFilters.size() > 32 || relationFilters.size() > 32) throw new IllegalArgumentException("Too many pattern steps or filters");
		}
	}
	record Path(List<String> nodeIds, List<String> relationIds) {
		public Path { nodeIds = List.copyOf(nodeIds); relationIds = List.copyOf(relationIds); }
	}
	record Result(long revision, List<String> nodeIds, List<String> relationIds, List<Path> paths,
		boolean truncated, String stopReason, int expansions) {
		public Result { nodeIds = List.copyOf(nodeIds); relationIds = List.copyOf(relationIds); paths = List.copyOf(paths); }
	}
	Result execute(GraphSnapshot graph, Request request);
}
