package com.xiyuan.ontology.objectfact.graph;

import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.Iterator;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;

/** Bounded in-memory implementation. Each execution has isolated traversal state. */
public final class IndexedGraphQuery implements GraphQuery {
	@Override public Result execute(GraphSnapshot graph, Request request) {
		if (!graph.nodes().containsKey(request.source()) || (request.target() != null && !graph.nodes().containsKey(request.target())))
			throw new IllegalArgumentException("Source or target node does not exist");
		return new Search(graph, request).run();
	}
	private static final class Search {
		private final GraphSnapshot graph;
		private final Request request;
		private final Set<String> nodes = new LinkedHashSet<>(), edges = new LinkedHashSet<>();
		private final List<Path> paths = new ArrayList<>();
		private final Set<String> endpoints = new HashSet<>();
		private int expansions;
		private String stopReason;
		Search(GraphSnapshot graph, Request request) { this.graph = graph; this.request = request; }
		Result run() {
			if (allowed(request.source())) {
				Path start = new Path(List.of(request.source()), List.of());
				if (request.mode() == Mode.PATHS) depthFirst(start);
				else breadthFirst(start);
			}
			return new Result(graph.revision(), new ArrayList<>(nodes), new ArrayList<>(edges), paths, stopReason != null, stopReason, expansions);
		}
		private boolean allowed(String id) { return request.nodeFilters().stream().allMatch(filter -> filter.matches(graph.nodes().get(id))); }
		private boolean accepts(Path path) {
			int depth = path.relationIds().size(); String last = last(path);
			return depth >= request.minDepth() && (request.pattern().isEmpty() || depth % request.pattern().size() == 0)
				&& (request.target() == null || request.target().equals(last))
				&& (request.resultTypes().isEmpty() || request.resultTypes().contains(graph.nodes().get(last).type()));
		}
		private boolean add(Path path) {
			if (request.mode() != Mode.PATHS && endpoints.contains(last(path))) return true;
			long extra = path.nodeIds().stream().filter(id -> !nodes.contains(id)).count();
			if (nodes.size() + extra > request.maxNodes()) { stopReason = "MAX_NODES"; return false; }
			if (request.mode() == Mode.PATHS && paths.size() == request.maxPaths()) { stopReason = "MAX_PATHS"; return false; }
			nodes.addAll(path.nodeIds()); edges.addAll(path.relationIds()); paths.add(path); endpoints.add(last(path)); return true;
		}
		private void breadthFirst(Path start) {
			ArrayDeque<Path> queue = new ArrayDeque<>(); queue.add(start);
			// Reachability can merge states only without path-dependent pattern/minDepth semantics.
			boolean merge = request.pattern().isEmpty() && request.minDepth() <= 1;
			Set<String> seen = new HashSet<>(); seen.add(request.source());
			while (!queue.isEmpty() && stopReason == null) {
				Path path = queue.remove();
				if (accepts(path)) {
					if (!add(path)) return;
					if (request.mode() == Mode.SHORTEST_PATH) return;
				}
				if (path.relationIds().size() == request.maxDepth()) continue;
				Iterator<GraphSnapshot.Edge> adjacent = adjacent(last(path), path.relationIds().size());
				while (adjacent.hasNext() && stopReason == null) {
					Path next = extend(path, adjacent.next());
					if (next != null && (!merge || seen.add(last(next)))) queue.add(next);
				}
			}
		}
		private void depthFirst(Path path) {
			if (accepts(path) && !add(path)) return;
			if (path.relationIds().size() == request.maxDepth() || request.target().equals(last(path))) return;
			Iterator<GraphSnapshot.Edge> adjacent = adjacent(last(path), path.relationIds().size());
			while (adjacent.hasNext() && stopReason == null) {
				Path next = extend(path, adjacent.next()); if (next != null) depthFirst(next);
			}
		}
		private Iterator<GraphSnapshot.Edge> adjacent(String id, int depth) {
			Direction direction = step(depth).direction();
			if (direction == Direction.OUT) return graph.outgoing(id).iterator();
			if (direction == Direction.IN) return graph.incoming(id).iterator();
			return java.util.stream.Stream.concat(graph.outgoing(id).stream(), graph.incoming(id).stream().filter(edge -> !edge.source().equals(id))).iterator();
		}
		private Step step(int depth) { return request.pattern().isEmpty() ? new Step(Set.of(), request.direction(), Set.of()) : request.pattern().get(depth % request.pattern().size()); }
		private Path extend(Path path, GraphSnapshot.Edge edge) {
			if (expansions == request.maxExpansions()) { stopReason = "MAX_EXPANSIONS"; return null; }
			expansions++;
			Step step = step(path.relationIds().size());
			if ((!request.relationTypes().isEmpty() && !request.relationTypes().contains(edge.type())) || (!step.relationTypes().isEmpty() && !step.relationTypes().contains(edge.type()))) return null;
			String other = edge.source().equals(last(path)) ? edge.target() : edge.source();
			if (path.nodeIds().contains(other) || !allowed(other) || (!step.nodeTypes().isEmpty() && !step.nodeTypes().contains(graph.nodes().get(other).type()))) return null;
			List<String> ids = new ArrayList<>(path.nodeIds()), relations = new ArrayList<>(path.relationIds()); ids.add(other); relations.add(edge.id());
			return new Path(ids, relations);
		}
		private static String last(Path path) { return path.nodeIds().get(path.nodeIds().size() - 1); }
	}
}
