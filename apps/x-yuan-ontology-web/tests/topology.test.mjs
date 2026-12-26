import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { after, before, test } from "node:test";
import { createServer } from "vite";

let server, graph;
before(async () => {
	server = await createServer({
		configFile: false,
		server: { middlewareMode: true, hmr: false },
		optimizeDeps: { noDiscovery: true }
	});
	graph = await server.ssrLoadModule("/src/modules/object-model/topology.ts");
});
after(async () => server?.close());

async function sample(file) {
	const url = new URL("../../../ontology/model-packages/graph-examples/" + file + ".json", import.meta.url);
	const { model, views } = JSON.parse(await readFile(url, "utf8"));
	const objects = model.objectTypes.map(o => ({ ...o, parentTypeId: o.parentId }));
	const relations = model.relationTypes.map(r => ({ ...r, sourceType: r.sourceId, targetType: r.targetIds }));
	return { objects, relations, edges: graph.branches(objects, relations), views };
}

test("主线分支按来源、关系和目标区分反向、平行、自环和多个目标", async () => {
	const { edges } = await sample("minimal");
	const a = edges.find(e => e.source !== e.target);
	const b = edges.find(e => e.target !== a.source && e.target !== a.target);
	const reverse = { ...a, source: a.target, target: a.source };
	const parallel = { ...a, id: a.id + "-other" };
	const loop = { ...a, target: a.source };
	const outgoing = { ...a, target: b.target };
	const all = [a, reverse, parallel, loop, outgoing];
	assert.equal(new Set(all.map(graph.branchKey)).size, all.length);
	for (const edge of all) {
		const ref = graph.branchRef(edge);
		assert.deepEqual(ref, { sourceId: edge.source, relationId: edge.id, targetId: edge.target });
		assert.deepEqual(
			all.filter(e => graph.branchKey(e) === graph.branchKey(ref)),
			[edge]
		);
	}
});

test("每个关系目标单独计数，保留自环及字符串标识", async () => {
	const { objects, relations, edges } = await sample("minimal");
	assert.equal(
		edges.length,
		relations.reduce((count, r) => count + r.targetType.length, 0)
	);
	assert.equal(new Set(edges.map(e => e.id)).size, relations.length);
	const loop = edges.find(e => e.source === e.target);
	assert.ok(loop);
	assert.deepEqual(graph.shortestPath(edges, loop.source, loop.target, true), [loop]);
	const targets = relations.find(r => r.targetType.length > 1).targetType;
	const reduced = graph.branches(
		objects.filter(o => o.id !== targets[0]),
		relations
	);
	assert.ok(reduced.some(e => e.target === targets[1]));
	assert.ok(!reduced.some(e => e.source === targets[0] || e.target === targets[0]));
});

test("继承关系按方向投影到当前子类，保留自环，合并重复目标并避开已有直接定义", async () => {
	const { edges } = await sample("minimal");
	const incoming = edges.find(e => e.source !== e.target);
	const parent = incoming.target,
		ancestor = parent + "-base",
		child = parent + "-child";
	const ancestors = new Set([parent, ancestor]);
	const outgoing = { ...incoming, id: incoming.id + "-out", source: ancestor, target: incoming.source };
	const loop = { ...incoming, id: incoming.id + "-loop", source: parent };
	const secondTarget = { ...incoming, target: ancestor };
	const other = { ...incoming, id: incoming.id + "-other" };
	const original = [incoming, outgoing, loop, secondTarget, other];
	const before = structuredClone(original);
	const projected = graph.inheritedBranches(original, child, ancestors);
	assert.deepEqual(projected, [
		{ ...incoming, target: child, declarations: [incoming, secondTarget] },
		{ ...outgoing, source: child, declarations: [outgoing] },
		{ ...loop, source: child, target: child, declarations: [loop] },
		{ ...other, target: child, declarations: [other] }
	]);
	assert.deepEqual(projected.map(graph.declaringTypes), [[parent, ancestor], [ancestor], [parent], [parent]]);
	assert.deepEqual(graph.inheritedBranches([...original, { ...incoming, target: child }], child, ancestors), projected.slice(1));
	assert.deepEqual(graph.inheritedBranches(original, child, new Set()), []);
	assert.deepEqual(original, before);
});

test("合并线保留每条定义、反向边和自环", async () => {
	const { edges } = await sample("minimal");
	const edge = edges.find(e => e.source !== e.target);
	const loop = edges.find(e => e.source === e.target);
	const other = { ...edge, id: edge.id + "-2" };
	const reverse = { ...edge, source: edge.target, target: edge.source };
	const groups = graph.bundleBranches([edge, reverse, other, loop]);
	assert.deepEqual(
		groups.map(g => g.members),
		[[edge, other], [reverse], [loop]]
	);
	assert.equal(groups[0].name, "2 种关系");
	assert.deepEqual(
		graph.focusBranches([edge, reverse, other, loop], edge.source, 1, "out").filter(e => e !== loop),
		[edge, other]
	);
});

test("一跳只显示直接关系，路径节点按步骤排列", async () => {
	const { edges, views, objects } = await sample("with-views");
	const path = views[0].paths[0].steps.map(s => edges.find(e => e.id === s.relationId && e.target === s.targetId));
	const start = path[0].source;
	assert.deepEqual(graph.focusBranches(path, start, 1, "both"), [path[0]]);
	assert.deepEqual(graph.focusBranches(path, start, 1, "in"), []);
	assert.deepEqual(graph.focusBranches(path, start, path.length, "out"), path);
	const ids = [start, ...path.map(e => e.target)];
	for (const ratio of [0.75, 2]) {
		const plan = graph.layout(objects.filter(o => ids.includes(o.id)).reverse(), path, ratio, "path");
		const axis = ratio > 1 ? "x" : "y";
		for (const e of path) assert.ok(plan.positions.get(e.source)[axis] < plan.positions.get(e.target)[axis]);
	}
});

test("路径和邻域按方向计算，反向查询保留原始箭头", async () => {
	const { edges, views } = await sample("with-views");
	const path = views[0].paths[0].steps.map(s => edges.find(e => e.id === s.relationId && e.target === s.targetId));
	const first = path[0].source;
	const last = path.at(-1).target;
	assert.deepEqual(graph.shortestPath(path, first, last, true), path);
	assert.deepEqual(graph.shortestPath(path, last, first, true), []);
	assert.deepEqual(graph.shortestPath(path, last, first, false), [...path].reverse());
	assert.equal(graph.neighborhood(path, first, 1, "out").size, 2);
	assert.equal(graph.neighborhood(path, first, 1, "in").size, 1);
	assert.ok(graph.neighborhood(path, first, path.length, "both").has(last));
});

test("领域与继承布局不会遗漏孤立对象或重复放置节点", async () => {
	const { objects, relations, edges } = await sample("with-views");
	const hierarchy = graph.branches(objects, relations, true);
	assert.equal(hierarchy.length, objects.filter(o => o.parentTypeId).length);
	for (const ratio of [0.6, 1.5, 3]) {
		for (const mode of ["all", "focus", "hierarchy"]) {
			const result = graph.layout(objects, mode === "hierarchy" ? hierarchy : edges, ratio, mode);
			assert.equal(result.positions.size, objects.length);
			const points = [...result.positions.values()];
			for (let i = 0; i < points.length; i++) {
				const { x, y } = points[i];
				assert.ok(x >= 0 && x <= result.width && y >= 0 && y <= result.height);
				for (const other of points.slice(i + 1))
					assert.ok(Math.abs(x - other.x) >= graph.nodeWidth || Math.abs(y - other.y) >= graph.nodeHeight);
			}
			if (mode === "hierarchy")
				for (const e of hierarchy) assert.ok(result.positions.get(e.source).y > result.positions.get(e.target).y);
		}
	}
	assert.equal(graph.layout([], [], 1, "all").positions.size, 0);
});
