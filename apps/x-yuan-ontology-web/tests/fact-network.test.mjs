import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
	groupGraph,
	indexFacts,
	initialFocus,
	layoutNetwork,
	neighborhood,
	typeKey,
	wirePath
} from "../src/modules/object-fact/network.ts";
import { captionWidth, overviewPaths, wireCaption } from "../src/modules/object-fact/network-routing.ts";

async function example() {
	const file = new URL("../../../tools/object-fact/examples/ops-demo-topology.json", import.meta.url);
	const raw = JSON.parse(await readFile(file, "utf8"));
	return {
		nodes: raw.instances.map(n => ({ ...n, instanceId: n.instanceKey, typeName: n.objectTypeRef })),
		edges: raw.relations.map((r, i) => ({
			...r,
			groupId: String(i),
			sourceInstanceId: r.sourceKey,
			targetInstanceId: r.targetKey,
			recordCount: 1,
			relationName: r.relationTypeRef
		}))
	};
}

test("the connected view equals transitive closure and preserves every directed group", async () => {
	const graph = await example();
	const first = graph.edges[0];
	graph.edges.push({
		...first,
		groupId: "reverse",
		sourceInstanceId: first.targetInstanceId,
		targetInstanceId: first.sourceInstanceId,
		recordCount: 3
	});
	graph.edges.push({ ...first, groupId: "loop", targetInstanceId: first.sourceInstanceId, recordCount: 2 });
	const index = indexFacts(graph);
	for (const root of graph.nodes) {
		const ids = new Set([root.instanceId]);
		let old;
		do {
			old = ids.size;
			for (const edge of graph.edges)
				if (ids.has(edge.sourceInstanceId) || ids.has(edge.targetInstanceId)) {
					ids.add(edge.sourceInstanceId);
					ids.add(edge.targetInstanceId);
				}
		} while (old !== ids.size);
		const expected = graph.edges.filter(e => ids.has(e.sourceInstanceId));
		const view = neighborhood(index, root.instanceId, "connected");
		assert.deepEqual(new Set(view.nodes.map(n => n.instanceId)), ids);
		assert.equal(
			view.records,
			expected.reduce((s, e) => s + e.recordCount, 0)
		);
		assert.equal(view.boundary, 0);
		for (const open of [false, true]) {
			const laidOut = layoutNetwork(view, new Set(open ? graph.nodes.map(n => typeKey(n.objectTypeRef)) : []));
			assert.equal(laidOut.root.title, root.displayName);
			assert.deepEqual([laidOut.root.x, laidOut.root.y], [0, 0]);
			for (const card of laidOut.cards) {
				if (card.branch) {
					assert.equal(card.title, card.members[0].displayName);
					const block = laidOut.blocks.find(b => b.key === card.branch);
					assert.ok(Math.abs(card.x - block.x) * 2 + card.w <= block.w);
					assert.ok(Math.abs(card.y - block.y) * 2 + card.h <= block.h);
				}
				for (const other of laidOut.cards) {
					if (card === other) continue;
					assert.ok(Math.abs(card.x - other.x) * 2 >= card.w + other.w || Math.abs(card.y - other.y) * 2 >= card.h + other.h);
				}
			}
			if (open) assert.equal(laidOut.cards.length, ids.size);
			assert.equal(laidOut.owners.size, ids.size);
			assert.equal(laidOut.links.flatMap(l => l.groups).length, expected.length);
			assert.equal(
				laidOut.links.reduce((n, l) => n + l.count, 0),
				view.records
			);
			assert.equal(new Set(laidOut.cards.map(c => [c.x, c.y].join(","))).size, laidOut.cards.length);
			for (const link of laidOut.links) {
				assert.doesNotMatch(wirePath(link, false).d, /NaN|Infinity/);
				for (const e of link.groups) {
					assert.equal(laidOut.owners.get(e.sourceInstanceId), link.source);
					assert.equal(laidOut.owners.get(e.targetInstanceId), link.target);
				}
			}
		}
	}
});
test("a shared node two steps from both peers is included but does not absorb the other peer's branch", async () => {
	const { nodes, edges } = await example();
	const [first, second] = nodes.filter(n => n.objectTypeRef === nodes[0].objectTypeRef);
	const [left, shared, right] = nodes.filter(n => n.objectTypeRef !== first.objectTypeRef);
	const chain = [first, left, shared, right, second];
	const index = indexFacts({
		nodes: chain,
		edges: chain.slice(1).map((n, i) => ({
			...edges[i],
			sourceInstanceId: n.instanceId,
			targetInstanceId: chain[i].instanceId,
			recordCount: i + 1
		}))
	});
	const local = neighborhood(index, first.instanceId, "local");
	assert.deepEqual(local.nodes, [first, left, shared]);
	assert.equal(local.boundary, 3);
	assert.equal(local.records, 3);
	const all = neighborhood(index, first.instanceId, "connected");
	assert.deepEqual(all.nodes, chain);
	assert.equal(all.records, 10);
});
test("overview routes have distinct endpoints, readable captions and no synthetic members", async () => {
	const sample = await example();
	const index = indexFacts(sample);
	const start = initialFocus(index);
	const diversity = id => new Set(index.adjacent.get(id)?.map(e => e.relationTypeRef)).size;
	assert.equal(diversity(start), Math.max(...sample.nodes.map(n => diversity(n.instanceId))));
	const net = neighborhood(index, start, "connected");
	const { cards, links } = layoutNetwork(net, new Set());
	const routes = overviewPaths(cards, links);
	assert.equal(routes.size, links.length);
	assert.ok([...routes.values()].some(p => p.visible));
	assert.equal(cards.flatMap(c => c.members).length, net.nodes.length);
	const labels = [];
	for (const [link, p] of routes) {
		assert.doesNotMatch(p.d, /NaN|Infinity/);
		if (!p.visible) continue;
		const width = captionWidth(wireCaption(link.name));
		for (const obj of [...cards, ...labels]) {
			assert.ok(Math.abs(p.x - obj.x) * 2 >= width + obj.w || Math.abs(p.y - obj.y) * 2 >= 22 + obj.h);
		}
		labels.push({ x: p.x, y: p.y, w: width, h: 22 });
	}
});
test("local exploration retains direct edges and tallies external records separately", async () => {
	const graph = await example(),
		index = indexFacts(graph);
	for (const root of graph.nodes) {
		const view = neighborhood(index, root.instanceId, "local");
		const owners = groupGraph(view, new Set()).owners;
		let boundary = 0;
		for (const e of graph.edges) {
			const from = owners.has(e.sourceInstanceId),
				to = owners.has(e.targetInstanceId);
			if (e.sourceInstanceId === root.instanceId || e.targetInstanceId === root.instanceId) assert.ok(from && to);
			assert.equal(view.edges.includes(e), from && to);
			if (from !== to) boundary += e.recordCount;
		}
		assert.equal(view.boundary, boundary);
	}
});
test("empty and isolated workspaces do not manufacture links", async () => {
	const { nodes } = await example();
	const root = nodes[0];
	assert.equal(neighborhood(indexFacts({ nodes: [], edges: [] }), root.instanceId, "connected").nodes.length, 0);
	const view = neighborhood(indexFacts({ nodes, edges: [] }), root.instanceId, "local");
	assert.deepEqual(view.nodes, [root]);
	assert.equal(view.records, 0);
});
test("a large chain crosses the manual canvas cap and groups before rendering", async () => {
	const g = await example();
	const length = 10000;
	const nodes = Array.from({ length }, (_, i) => ({ ...g.nodes[0], instanceId: String(i) }));
	const edges = nodes
		.slice(1)
		.map((n, i) => ({ ...g.edges[0], groupId: n.instanceId, sourceInstanceId: String(i), targetInstanceId: n.instanceId }));
	const index = indexFacts({ nodes, edges });
	const view = neighborhood(index, "0", "connected");
	const graph = layoutNetwork(view, new Set());
	assert.equal(graph.cards.length, 2);
	assert.equal(view.records, length - 1);
	assert.equal(view.nodes.length, length);
	assert.equal(neighborhood(index, "0", "local").nodes.length, 2);
});
