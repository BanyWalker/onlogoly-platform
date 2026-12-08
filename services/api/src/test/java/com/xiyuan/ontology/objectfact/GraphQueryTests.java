package com.xiyuan.ontology.objectfact;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import com.xiyuan.ontology.objectfact.api.FactException;
import com.xiyuan.ontology.objectfact.api.GraphQueryPayload;
import com.xiyuan.ontology.objectfact.graph.GraphQuery;
import com.xiyuan.ontology.objectfact.graph.GraphSnapshot;
import com.xiyuan.ontology.objectfact.graph.IndexedGraphQuery;
import com.xiyuan.ontology.objectfact.storage.FactStorage;
import tools.jackson.databind.json.JsonMapper;
import static org.junit.jupiter.api.Assertions.*;

class GraphQueryTests {
	@TempDir Path directory;
	private GraphSnapshot graph;
	private final JsonMapper json = JsonMapper.builder().build();
	private final GraphQuery engine = new IndexedGraphQuery();
	@BeforeEach void fixture() throws Exception {
		Files.createDirectories(directory.resolve(".facts-store"));
		try (var input = getClass().getResourceAsStream("/fix-graph-001/facts.json")) {
			Files.copy(input, directory.resolve(".facts-store/current.json"));
		}
		try (var storage = new Store(directory)) { graph = storage.snapshot().graph(); }
	}
	private GraphQuery.Result query(String extra) {
		return engine.execute(graph, GraphQueryPayload.parse(json.readTree("{\"source\":\"INST-000001\"" + extra + "}")));
	}
	@Test void neighborsHonorDirectionTypesAndParallelEdgesWithoutRepeatingEndpoints() {
		var out = query(",\"mode\":\"NEIGHBORS\",\"relationTypes\":[\"HAS\"]");
		assertEquals(1, out.paths().size()); assertEquals(List.of("INST-000001", "INST-000002"), out.nodeIds());
		var in = query(",\"mode\":\"NEIGHBORS\",\"direction\":\"IN\"");
		assertEquals(List.of("INST-000001", "INST-000003"), in.nodeIds());
		var both = query(",\"mode\":\"NEIGHBORS\",\"direction\":\"BOTH\"");
		assertEquals(4, both.paths().size());
	}
	@Test void pathsKeepIntermediateNodesAndRepeatOnlyTheDeclaredPattern() {
		var result = query(",\"mode\":\"PATHS\",\"target\":\"INST-000005\",\"minDepth\":4,\"maxDepth\":4,\"resultTypes\":[\"NODE\"],\"pattern\":[{\"relationTypes\":[\"HAS\"]},{\"relationTypes\":[\"TO\"]}]");
		assertEquals(2, result.paths().size()); assertEquals(5, result.nodeIds().size());
		assertTrue(result.nodeIds().contains("INST-000002")); assertFalse(result.relationIds().contains("RELI-000005"));
		assertTrue(result.paths().stream().allMatch(path -> path.relationIds().size() == 4));
	}
	@Test void shortestPathUsesTheRequestedRelationsAndDepth() {
		assertEquals(1, query(",\"mode\":\"SHORTEST_PATH\",\"target\":\"INST-000005\"").paths().get(0).relationIds().size());
		assertEquals(2, query(",\"mode\":\"SHORTEST_PATH\",\"target\":\"INST-000005\",\"relationTypes\":[\"HAS\",\"TO\"]").paths().get(0).relationIds().size());
		assertTrue(query(",\"mode\":\"SHORTEST_PATH\",\"target\":\"INST-000007\"").paths().isEmpty());
		assertEquals(0, query(",\"mode\":\"SHORTEST_PATH\",\"target\":\"INST-000001\",\"minDepth\":0").paths().get(0).relationIds().size());
	}
	@Test void typedDateAndDecimalFiltersDoNotTreatMissingFactsAsZero() {
		String path = ",\"mode\":\"PATHS\",\"target\":\"INST-000005\",\"minDepth\":4,\"maxDepth\":4,\"relationTypes\":[\"HAS\",\"TO\"]";
		assertTrue(query(path + ",\"nodeFilters\":[{\"nodeTypes\":[\"OBSERVATION\"],\"property\":\"observedOn\",\"operator\":\"EQ\",\"value\":\"2024-12-31\"}]").paths().isEmpty());
		assertTrue(query(path + ",\"nodeFilters\":[{\"nodeTypes\":[\"OBSERVATION\"],\"property\":\"ratio\",\"operator\":\"GTE\",\"value\":0}]").paths().isEmpty());
		assertEquals(1, query(",\"mode\":\"NEIGHBORS\",\"relationTypes\":[\"HAS\"],\"nodeFilters\":[{\"nodeTypes\":[\"OBSERVATION\"],\"property\":\"ratio\",\"value\":45.78934}]").paths().size());
		assertEquals(2, query(path + ",\"nodeFilters\":[{\"nodeTypes\":[\"OBSERVATION\"],\"property\":\"observedOn\",\"operator\":\"LTE\",\"value\":\"2025-12-31\"}]").paths().size());
	}
	@Test void cyclesTerminateAndEveryReturnedPathRemainsSimple() {
		var result = query(",\"mode\":\"PATHS\",\"direction\":\"BOTH\",\"target\":\"INST-000005\",\"maxDepth\":32");
		assertFalse(result.truncated());
		for (var path : result.paths()) assertEquals(path.nodeIds().size(), new HashSet<>(path.nodeIds()).size());
	}
	@Test void limitsReportIncompleteResultsAndNeverOverrunTheirBudget() {
		assertEquals("MAX_PATHS", query(",\"mode\":\"PATHS\",\"target\":\"INST-000005\",\"maxPaths\":1").stopReason());
		var expansion = query(",\"maxExpansions\":1");
		assertEquals("MAX_EXPANSIONS", expansion.stopReason()); assertEquals(1, expansion.expansions());
		var nodes = query(",\"maxNodes\":1"); assertEquals("MAX_NODES", nodes.stopReason()); assertTrue(nodes.nodeIds().size() <= 1);
		assertFalse(query(",\"mode\":\"NEIGHBORS\",\"relationTypes\":[\"HAS\"],\"maxNodes\":2").truncated());
	}
	@Test void malformedQueriesAreRejectedRatherThanSilentlyBroadeningTraversal() {
		for (String bad : List.of("{\"source\":1}", "{\"source\":\"x\",\"maxDepth\":33}", "{\"source\":\"x\",\"maxDepth\":1.1}", "{\"source\":\"x\",\"mode\":\"PATHS\"}", "{\"source\":\"x\",\"direction\":\"SIDEWAYS\"}", "{\"source\":\"x\",\"relationTypes\":\"HAS\"}", "{\"source\":\"x\",\"typo\":1}", "{\"source\":\"x\",\"nodeFilters\":[{\"property\":\"ratio\"}]}"))
			assertEquals("OF_QUERY_INVALID", assertThrows(FactException.class, () -> GraphQueryPayload.parse(json.readTree(bad)), bad).code());
	}
	@Test void graphCollectionsAreImmutable() {
		assertThrows(UnsupportedOperationException.class, () -> graph.nodes().clear());
		assertThrows(UnsupportedOperationException.class, () -> graph.outgoing("INST-000001").clear());
		assertThrows(UnsupportedOperationException.class, () -> graph.nodes().get("INST-000002").properties().clear());
	}
	private static class Store extends FactStorage implements AutoCloseable { Store(Path path) { super(path); } }
}
