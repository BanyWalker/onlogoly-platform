package com.xiyuan.ontology.objectfact.graph;

import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** Immutable graph values and adjacency indexes; independent of JSON and persistence. */
public final class GraphSnapshot {
	public record Node(String id, String type, Map<String, Object> properties, Map<String, String> propertyTypes) {
		public Node(String id, String type, Map<String, Object> properties) { this(id, type, properties, Map.of()); }
		public Node {
			if (id == null || id.isBlank() || type == null || type.isBlank()) throw new IllegalArgumentException("Node identity/type are required");
			Map<String, Object> values = new LinkedHashMap<>();
			properties.forEach((key, value) -> {
				if (value instanceof Number number) values.put(key, new java.math.BigDecimal(number.toString()));
				else if (value instanceof String || value instanceof Boolean) values.put(key, value);
				else throw new IllegalArgumentException("Graph properties must be immutable scalar values");
			});
			properties = Map.copyOf(values);
			propertyTypes = Map.copyOf(propertyTypes);
		}
	}
	public record Edge(String id, String type, String source, String target) { }
	private final long revision;
	private final Map<String, Node> nodes;
	private final Map<String, Edge> edges;
	private final Map<String, List<Edge>> outgoing;
	private final Map<String, List<Edge>> incoming;

	public GraphSnapshot(long revision, List<Node> nodes, List<Edge> edges) {
		this.revision = revision;
		Map<String, Node> byId = new LinkedHashMap<>();
		for (Node node : nodes) if (byId.put(node.id(), node) != null) throw new IllegalArgumentException("Duplicate node: " + node.id());
		Map<String, Edge> byEdge = new LinkedHashMap<>();
		Map<String, List<Edge>> out = new LinkedHashMap<>(), in = new LinkedHashMap<>();
		for (Edge edge : edges) {
			if (!byId.containsKey(edge.source()) || !byId.containsKey(edge.target())) throw new IllegalArgumentException("Dangling edge: " + edge.id());
			if (byEdge.put(edge.id(), edge) != null) throw new IllegalArgumentException("Duplicate edge: " + edge.id());
			out.computeIfAbsent(edge.source(), ignored -> new ArrayList<>()).add(edge);
			in.computeIfAbsent(edge.target(), ignored -> new ArrayList<>()).add(edge);
		}
		this.nodes = Collections.unmodifiableMap(byId);
		this.edges = Collections.unmodifiableMap(byEdge);
		this.outgoing = freeze(out); this.incoming = freeze(in);
	}
	private static Map<String, List<Edge>> freeze(Map<String, List<Edge>> source) {
		Map<String, List<Edge>> result = new LinkedHashMap<>();
		source.forEach((key, value) -> result.put(key, List.copyOf(value)));
		return Collections.unmodifiableMap(result);
	}
	public long revision() { return revision; }
	public Map<String, Node> nodes() { return nodes; }
	public Map<String, Edge> edges() { return edges; }
	public List<Edge> outgoing(String id) { return outgoing.getOrDefault(id, List.of()); }
	public List<Edge> incoming(String id) { return incoming.getOrDefault(id, List.of()); }
}
