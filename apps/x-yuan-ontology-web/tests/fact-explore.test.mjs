import { test } from "node:test";
import assert from "node:assert/strict";
import { indexFacts, pathSteps } from "../src/modules/object-fact/network.ts";
import { atlasLayout, atlasSelection, atlasSubset } from "../src/modules/object-fact/atlas.ts";
import {
	inventory,
	includeSelected,
	neighbors,
	pairPages,
	references,
	traverse,
	within,
	hopText
} from "../src/modules/object-fact/network-explore.ts";

const node = instanceId => ({ instanceId, objectTypeRef: "type", displayName: instanceId });
function edge(a, b, recordCount = 1, relationName = "r") {
	return {
		sourceInstanceId: a,
		targetInstanceId: b,
		relationName,
		groupId: a + b,
		recordCount,
		recordIds: [],
		recordPreview: []
	};
}
const graph = {
	nodes: [..."abcdefghij"].map(node),
	edges: [
		edge("a", "b"),
		edge("c", "a", 3),
		edge("c", "b"),
		edge("b", "d"),
		edge("d", "c"),
		edge("e", "d"),
		edge("e", "e", 2),
		edge("e", "f"),
		edge("g", "h")
	]
};
const index = indexFacts(graph);
test("depth is cumulative, preserves directions and counts all records between reachable nodes", () => {
	const walk = traverse(index, "a");
	assert.deepEqual(
		walk.layers.map(l => l.length),
		[1, 2, 1, 1, 1]
	);
	assert.deepEqual(
		walk.layers.map((_, i) => hopText(i)),
		["全部", "直接", "两跳", "三跳", "四跳"]
	);
	const { net } = within(walk, 3);
	assert.equal(net.nodes.length, 5);
	assert.equal(net.records, 10);
	assert.equal(pathSteps(net, "f").length, 0);
	assert.equal(pathSteps(net, "e").at(-1).edge.sourceInstanceId, "e");
	assert.equal(within(walk, 0).net.records, 11);
	assert.equal(within(walk, 4).net, walk.full);
	assert.equal(within(traverse(index, "i"), 0).net.nodes.length, 1);
});
test("overview separates independent relations and isolated instances, without dropping either", () => {
	const { full, main, others, isolated } = inventory(index);
	assert.equal(main.nodes.length, 6);
	assert.equal(others.length, 1);
	assert.equal(isolated.length, 2);
	assert.equal(full.records, main.records + others[0].records);
});
test("off-page card selections keep the center and filter links without dropping the original page", () => {
	const ids = ["a", "b", "c"];
	const edges = graph.edges.slice(0, 3);
	assert.deepEqual(includeSelected(index, "a", ids, edges, ["b", "c"], 0, "all", ""), { ids, edges, pages: 0 });
	const mixed = includeSelected(index, "a", ids, [edges[0]], ["b", "c", "d", "i"], 0, "out", "");
	assert.deepEqual(mixed.ids, ["a", "b", "c", "d", "i"]);
	assert.deepEqual(mixed.edges, [edges[0]]);
	const selected = [..."bcdefghij"];
	const first = includeSelected(index, "a", ids, edges, selected, 0, "all", "");
	assert.equal(first.pages, 2);
	assert.deepEqual(first.ids, [..."abcdefghi"]);
	assert.deepEqual(first.edges, graph.edges);
	const last = includeSelected(index, "a", ids, edges, selected, 1, "all", "");
	assert.deepEqual(last.ids, ["a", "j"]);
	assert.deepEqual(last.edges, []);
});
test("atlas keeps every connected component, record, direction and self-loop", () => {
	const data = indexFacts({ ...graph, edges: [...graph.edges, edge("a", "b", 3, "s"), edge("b", "a", 2, "t")] });
	const { full } = inventory(data);
	const net = atlasSubset(full, "");
	const result = atlasLayout(net);
	assert.equal(net.records, full.records);
	assert.equal(result.points.length, 8);
	assert.ok(result.points.every(p => p.x >= 0 && p.y >= 0 && p.x <= 1 && p.y <= 1));
	assert.equal(result.wires.length, graph.edges.length + 1);
	assert.equal(result.wires.filter(w => w.source === "a" && w.target === "b")[0].count, 4);
	assert.equal(result.wires.find(w => w.source === "b" && w.target === "a").reverse, true);
	assert.equal(result.wires.find(w => w.source === w.target).count, 2);
	assert.deepEqual(result.points, atlasLayout(net).points);
	assert.equal(
		result.wires.reduce((s, w) => s + w.count, 0),
		net.records
	);
	assert.deepEqual(
		atlasSubset(full, "s").nodes.map(n => n.instanceId),
		["a", "b"]
	);
	assert.equal(atlasSubset(full, "s").records, 3);
	assert.equal(atlasSubset(full, "absent").nodes.length, 0);
	assert.deepEqual(atlasLayout(atlasSubset(inventory(indexFacts({ nodes: graph.nodes, edges: [] })).full, "")).points, []);
	const selected = atlasSelection(net.edges, new Set(["a", "b", "i"]));
	assert.equal(selected.inside, 6);
	assert.equal(selected.outside, 5);
});
test("repeated atlas layouts never lose nodes in dense and disconnected graphs", () => {
	const nodes = Array.from({ length: 520 }, (_, i) => node(String(i)));
	const edges = nodes.slice(1, -2).map((n, i) => edge(String(i), n.instanceId));
	edges.push(edge("518", "519"));
	const result = atlasLayout(atlasSubset(inventory(indexFacts({ nodes, edges })).full, ""));
	assert.equal(result.points.length, nodes.length);
	assert.equal(result.wires.length, edges.length);
	assert.equal(result.islands.length, 1);
	assert.ok(result.points.every(p => p.x >= 0 && p.y >= 0 && p.x <= 1 && p.y <= 1));
});
test("direct and two-hop cards preserve cross-links, branch parents and filtered direction", () => {
	const filter = { direction: "all", name: "", search: "", branch: "", depth: 1, page: 0 };
	assert.equal(neighbors(index, "a", filter).edges.length, 3);
	assert.equal(neighbors(index, "a", { ...filter, direction: "in" }).direct, 3);
	assert.equal(neighbors(index, "a", { ...filter, depth: 2 }).total, 3);
	assert.equal(neighbors(index, "a", { ...filter, branch: "b" }).nodes.length, 3);
	const pages = pairPages(graph.edges);
	assert.deepEqual(pages.flat(), graph.edges);
	for (const page of pages) assert.ok(new Set(page.flatMap(e => [e.sourceInstanceId, e.targetInstanceId])).size <= 8);
});
test("references require a unique self-identifying record and never alter business counts", () => {
	const doc = { ...node("o"), displayName: "K · Test", propertyValues: { id: "K", text: ["K｜Test｜2020-01-01"] } };
	const owner = { ...node("a"), propertyValues: { some: ["K｜Test｜2020-01-01", "K｜Test｜2020-01-01"] } };
	const e = { ...edge("a", "b"), sourceRef: "K｜Test" };
	const data = { instances: [doc, owner] };
	const single = indexFacts({ nodes: [doc, owner, node("b")], edges: [e] });
	const resolved = references(single, data);
	assert.deepEqual(resolved.refs.get("a"), ["o"]);
	assert.deepEqual(resolved.citedBy.get("o"), ["a"]);
	assert.deepEqual(resolved.usedBy.get("o"), [e]);
	assert.equal(traverse(single, "o").full.records, 0);
	const duplicate = { ...doc, instanceId: "p" };
	const dup = references(indexFacts({ nodes: [doc, duplicate, owner], edges: [] }), { instances: [doc, duplicate, owner] });
	assert.equal(dup.refs.size, 0);
});
