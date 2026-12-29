import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { before, after, test } from "node:test";
import { createServer } from "vite";

let server, graph, explore, routing, density;
before(async () => {
	server = await createServer({
		configFile: false,
		server: { middlewareMode: true, hmr: false },
		optimizeDeps: { noDiscovery: true }
	});
	[graph, explore, routing, density] = await Promise.all(
		["topology", "exploration", "topology-routing", "graph-density"].map(name =>
			server.ssrLoadModule("/src/modules/object-model/" + name + ".ts")
		)
	);
});
after(async () => server?.close());
async function sample(name) {
	const file = new URL("../../../ontology/model-packages/graph-examples/" + name + ".json", import.meta.url);
	const { model, views } = JSON.parse(await readFile(file, "utf8"));
	const objects = model.objectTypes.map(o => ({ ...o, parentTypeId: o.parentId }));
	const relations = model.relationTypes.map(e => ({ ...e, sourceType: e.sourceId, targetType: e.targetIds }));
	const edges = graph.branches(objects, relations);
	const story =
		views?.[0].paths?.[0].steps.map(step => edges.find(e => e.id === step.relationId && e.target === step.targetId)) ?? [];
	return { objects, edges, story, model, views };
}
test("从旧服务下载时仅删除关系定义上的领域字段，标准包与工作空间导出均可回读", async () => {
	const { serializeModel } = await server.ssrLoadModule("/src/modules/object-model/graph-export.ts");
	const { model } = await sample("minimal");
	const legacy = structuredClone(model);
	for (const relation of legacy.relationTypes) {
		relation.domainId = legacy.objectTypes[0].domainId;
		relation.crossDomainDeclared = true;
	}
	assert.deepEqual(JSON.parse(serializeModel({ model: legacy })), { model });
	const snapshot = { objects: legacy.objectTypes, relations: legacy.relationTypes, revisions: legacy.relationTypes };
	assert.deepEqual(JSON.parse(serializeModel(snapshot)), { ...snapshot, relations: model.relationTypes });
	assert.ok(legacy.relationTypes.every(r => r.domainId && r.crossDomainDeclared));
	assert.deepEqual(JSON.parse(serializeModel({ model })), { model });
});
test("领域导航保留零类型的目录项，模型范围按绑定过滤，拓扑不补占位对象", async () => {
	const { model, objects } = await sample("minimal");
	const directory = model.domains.map(d => ({ ...d, domainId: d.id }));
	const [first, empty] = directory;
	const available = objects.filter(o => o.domainId === first.id);
	const groups = explore.groupDomains(directory, available);
	assert.deepEqual(
		groups.map(g => g.id),
		directory.map(d => d.id)
	);
	assert.deepEqual(
		groups.flatMap(g => g.objects),
		available
	);
	assert.deepEqual(groups[1].objects, []);
	const scoped = explore.groupDomains(directory, available, [first, empty]);
	assert.deepEqual(scoped, groups.slice(0, 2));
	assert.deepEqual(explore.groupDomains(directory, [], [empty]), [groups[1]]);
	assert.deepEqual(explore.groupDomains([], available), [groups[0]]);
	const ring = explore.neighbors(
		empty.id,
		groups.map(g => g.id),
		graph.branches(available, []),
		id => id
	);
	assert.ok(ring.list.every(g => !g.edges.length));
});
test("动态模式保留稀疏图的所有连线，主线和手动标记不改变关系全集", async () => {
	const { objects, edges, story, views } = await sample("with-views");
	const snapshot = structuredClone(edges);
	const home = id => objects.find(o => o.id === id).domainId;
	const path = edges.filter(density.collectMainlines(edges, [views[0]]).has);
	assert.deepEqual(path, story);
	const main = new Set(path);
	const routes = routing.routeTopology(graph.layout(objects, edges, 1.6, "all"), graph.bundleBranches(edges));
	assert.equal(density.displayBranches(edges, "dynamic", main, home, routes), edges);
	assert.deepEqual(
		density.displayBranches(edges, "story", main, home),
		edges.filter(e => main.has(e))
	);
	assert.deepEqual(density.displayBranches(edges, "full", main, home), snapshot);
	assert.deepEqual(edges, snapshot);
});
test("动态模式以合并后的有向线判定密度，重复定义、自关联和跨域线均保留", async () => {
	const { edges, objects } = await sample("minimal");
	const home = id => objects.find(o => o.id === id).domainId;
	const repeated = Array.from({ length: 8 }, () => structuredClone(edges)).flat();
	assert.ok(repeated.length > 24);
	assert.ok(repeated.some(e => e.source === e.target));
	assert.ok(repeated.some(e => home(e.source) !== home(e.target)));
	const routes = routing.routeTopology(graph.layout(objects, repeated, 1.6, "all"), graph.bundleBranches(repeated));
	assert.equal(density.displayBranches(repeated, "dynamic", new Set(), home, routes), repeated);
});
test("连线数量多但分布稀疏时不收起", async () => {
	const { edges } = await sample("minimal");
	const sparse = Array.from({ length: 4 }, (_, i) =>
		edges.map(e => ({ ...e, source: i + "/" + e.source, target: i + "/" + e.target }))
	).flat();
	assert.ok(graph.bundleBranches(sparse).length > 24);
	assert.equal(
		density.displayBranches(sparse, "dynamic", new Set(), id => id),
		sparse
	);
});
test("动态模式保留主线及同向明细、域内普通线、低连接对象和每个跨域方向", async () => {
	const { edges, objects } = await sample("with-views");
	const home = id => objects.find(o => o.id === id).domainId;
	const sources = [...new Set(edges.map(e => e.source))].slice(0, 5);
	const dense = sources.flatMap(source => sources.map(target => ({ ...edges.find(e => e.source === source), target })));
	const primary = dense.find(e => home(e.source) !== home(e.target));
	const parallel = { ...primary };
	const leaf = edges.find(e => !sources.includes(e.source) && sources.includes(e.target) && home(e.source) !== home(e.target));
	assert.ok(primary && leaf);
	const all = [...dense, parallel, leaf];
	const main = new Set([primary]);
	const bundles = graph.bundleBranches(all);
	const routes = bundles.map(edge => ({
		edge,
		points: [
			{ x: 0, y: 0 },
			{ x: 200, y: 0 }
		]
	}));
	const visible = density.displayBranches(all, "dynamic", main, home, routes);
	assert.ok(visible.length < all.length);
	for (const e of all.filter(
		e => e === primary || e === parallel || e === leaf || (e.source !== e.target && home(e.source) === home(e.target))
	))
		assert.ok(visible.includes(e));
	const directions = lines =>
		new Set(
			lines
				.filter(e => home(e.source) !== home(e.target))
				.flatMap(e => ["in/" + e.target, "out/" + e.source, home(e.source) + "/" + home(e.target)])
		);
	assert.deepEqual(directions(visible), directions(all));
	assert.deepEqual(density.displayBranches(all, "story", main, home, routes), [primary]);
	assert.equal(density.displayBranches(all, "full", main, home, routes), all);
	const scoped = all.filter(e => home(e.source) === home(e.target));
	assert.equal(density.displayBranches(scoped, "dynamic", main, home, routes), scoped);
	// Every route now has its own free track, even though the degrees have not changed.
	const free = bundles.map((edge, i) => ({
		edge,
		points: [
			{ x: 0, y: i * 8 },
			{ x: 200, y: i * 8 }
		]
	}));
	assert.equal(density.displayBranches(all, "dynamic", main, home, free), all);
});

test("局部交叉和贴线仅收起拥挤通道中的冗余线，跨网格边界也能判定", async () => {
	const { objects, edges } = await sample("with-views");
	const home = id => objects.find(o => o.id === id).domainId;
	const [a, b] = objects.slice(0, 2),
		[c, d] = objects.slice(3, 5);
	const links = [a, b].flatMap(s => [c, d].map(t => ({ ...edges[0], source: s.id, target: t.id })));
	const local = [a, b, c, d].map((s, i) => ({ ...edges[1], source: s.id, target: [b, a, d, c][i].id }));
	const all = [...links, ...local];
	const target = links[0];
	function check(tracks) {
		const routes = graph.bundleBranches(all).map((edge, i) => {
			const y = i ? 300 + i * 20 : 79;
			return {
				edge,
				points: tracks[i - 4] ?? [
					{ x: 0, y },
					{ x: 240, y }
				]
			};
		});
		return density.displayBranches(all, "dynamic", new Set(), home, routes);
	}
	const crossing = xs =>
		xs.map(x => [
			{ x, y: 0 },
			{ x, y: 150 }
		]);
	const overlap = (y, x) => [
		[
			{ x: 0, y },
			{ x, y }
		]
	];
	const folded = all.filter(e => e !== target);
	assert.deepEqual(check(crossing([61, 72, 83, 94])), folded);
	assert.deepEqual(check(crossing([10, 70, 130, 190])), all);
	assert.deepEqual(check(crossing([61, 72, 83])), all);
	assert.deepEqual(check(overlap(81, 48)), folded);
	assert.deepEqual(check(overlap(81, 47)), all);
	assert.deepEqual(check(overlap(85, 180)), all);
});
test("全部主线逐视图求并集，重复分支只画一次且不引入不同主线间的额外连线", async () => {
	const { edges, views, story } = await sample("with-views");
	const all = density.collectMainlines(edges, views);
	const other = edges.filter(density.collectMainlines(edges, [views[1]]).has);
	assert.deepEqual(other.map(graph.branchRef), views[1].emphasis.branches);
	const expected = new Set([...story, ...other]);
	assert.deepEqual(
		edges.filter(all.has),
		edges.filter(e => expected.has(e))
	);
	const union = edges.filter(e => all.byObject.has(e.source) && all.byObject.has(e.target));
	assert.ok(union.some(e => !all.has(e)));
	const repeated = density.collectMainlines(edges, [...views, views[0]]);
	assert.deepEqual(edges.filter(repeated.has), edges.filter(all.has));
	const filtered = structuredClone(edges).filter(e => e.id !== story[0].id);
	const main = new Set(filtered.filter(all.has));
	assert.equal(main.size, expected.size - 1);
	assert.deepEqual(
		density.displayBranches(filtered, "story", main, () => ""),
		[...main]
	);
	assert.equal(
		density.displayBranches(filtered, "full", main, () => ""),
		filtered
	);
});

test("继承主线只投影勾选的子类型分支，不改变原关系、兄弟类型或统计", async () => {
	const { objects, edges, views } = await sample("with-views");
	const original = structuredClone(edges);
	const child = objects.find(o => o.parentTypeId);
	const sibling = objects.find(o => o.id !== child.id && o.parentTypeId === child.parentTypeId);
	const parent = edges.find(e => e.target === child.parentTypeId);
	for (const direction of [parent, { ...parent, source: parent.target, target: parent.source }]) {
		const declared = edges.map(e => (e === parent ? direction : e));
		const ids = new Set([child.id, sibling.id, parent.source]);
		const options = density.inheritedBetween(objects, declared, ids).filter(e => e.id === parent.id);
		assert.equal(options.length, 2);
		const pick = options.find(e => e.source === child.id || e.target === child.id);
		const selection = density.toggleBranch(density.mainlineSelection(declared), pick);
		assert.deepEqual(selection.branches, []);
		assert.deepEqual(selection.inheritedBranches, [graph.branchRef(pick)]);
		const saved = { ...views[0], emphasis: JSON.parse(JSON.stringify(selection)) };
		const resolved = density.collectMainlines(declared, [saved]);
		assert.deepEqual(options.filter(resolved.has), [pick]);
		assert.deepEqual(declared.filter(resolved.has), []);
		assert.deepEqual(density.mainlineSelection(declared, saved), selection);
		const extra = density.toggleBranch(selection, direction);
		assert.deepEqual(density.toggleBranch(extra, direction).inheritedBranches, selection.inheritedBranches);
		assert.equal(density.toggleBranch(selection, pick).inheritedBranches, undefined);
		assert.equal(density.mainlineNodes([parent.source], [], selection.inheritedBranches).inheritedBranches, undefined);
	}
	assert.deepEqual(edges, original);
});

test("增删节点不推断主线关系，逐条勾选、删除和重选节点只影响明确关联的分支", async () => {
	const { edges, story, views } = await sample("with-views");
	const [first, last] = story;
	const sibling = edges.find(e => e.id === last.id && e.target !== last.target);
	const parallel = { ...first, id: first.id + "-other" };
	const reverse = { ...first, source: first.target, target: first.source, id: first.id + "-back" };
	const loop = { ...first, target: first.source, id: first.id + "-loop" };
	const all = [...edges, parallel, reverse, loop];
	const objectIds = [...new Set(all.flatMap(e => [e.source, e.target]))];
	const view = { ...views[0], paths: [] };
	const selected = emphasis => all.filter(density.collectMainlines(all, [{ ...view, emphasis }]).has);
	assert.deepEqual(selected({ objectIds }), []);
	const one = density.toggleBranch(density.mainlineSelection(all), last);
	assert.deepEqual(one.objectIds, [last.source, last.target]);
	assert.deepEqual(selected(one), [last]);
	const expanded = density.mainlineNodes(objectIds, one.branches);
	assert.deepEqual(selected(expanded), [last]);
	const two = density.toggleBranch(expanded, first);
	assert.deepEqual(selected(two), story);
	assert.ok(!selected(two).includes(sibling));
	for (const edge of [sibling, parallel, reverse, loop]) {
		const added = density.toggleBranch(two, edge);
		assert.deepEqual(selected(added), [...story, edge]);
		assert.deepEqual(density.toggleBranch(added, edge), two);
	}
	const removed = density.mainlineNodes(
		objectIds.filter(id => id !== last.target),
		two.branches
	);
	assert.deepEqual(selected(removed), [first]);
	assert.deepEqual(selected(density.mainlineNodes(objectIds, removed.branches)), [first]);
	assert.deepEqual(selected({ ...one, branches: [{ ...one.branches[0], sourceId: first.source }] }), []);
	const focus = explore.neighbors(
		last.source,
		objectIds,
		all,
		undefined,
		density.collectMainlines(all, [{ ...view, emphasis: two }]).has
	);
	assert.ok(focus.list.find(g => g.id === last.target).strong);
	assert.ok(!focus.list.find(g => g.id === sibling.target).strong);
});

test("清空显式关系不回退到路径或关系定义，旧视图只读明确指定的路径或关系", async () => {
	const { edges, views, story } = await sample("with-views");
	const [first] = views;
	const cleared = { ...first, emphasis: { ...first.emphasis, objectIds: [] } };
	assert.equal(density.hasMainline(cleared), false);
	assert.equal(density.collectMainlines(edges, [cleared]).byObject.size, 0);
	assert.equal(edges.some(density.collectMainlines(edges, []).has), false);
	const pathsOnly = { ...first, emphasis: undefined };
	const path = density.collectMainlines(edges, [pathsOnly]);
	assert.deepEqual(edges.filter(path.has), story);
	const relationIds = [story.at(-1).id];
	const objectIds = first.emphasis.objectIds;
	const explicit = { ...first, emphasis: { objectIds, relationIds, branches: [] } };
	assert.deepEqual(edges.filter(density.collectMainlines(edges, [explicit]).has), []);
	assert.deepEqual(density.mainlineSelection(edges, { ...first, emphasis: { objectIds } }), first.emphasis);
	const legacy = { ...first, paths: [], emphasis: { objectIds, relationIds } };
	assert.deepEqual(edges.filter(density.collectMainlines(edges, [legacy]).has), [story.at(-1)]);
	const partial = { ...first, emphasis: { objectIds: objectIds.slice(1) } };
	assert.deepEqual(edges.filter(density.collectMainlines(edges, [partial]).has), []);
	const byId = density.collectMainlines(edges, [{ ...first, paths: [], emphasis: { relationIds } }]);
	assert.deepEqual(
		edges.filter(byId.has),
		edges.filter(e => relationIds.includes(e.id))
	);
	assert.ok(edges.filter(byId.has).length > story.filter(byId.has).length);
});

test("跨域按对端、定义与目标逐层展开，保留反向分支和自关联", async () => {
	const { objects, edges } = await sample("with-views");
	const home = id => objects.find(o => o.id === id).domainId;
	const groups = density.byDefinition(edges);
	assert.equal(groups.length, new Set(edges.map(e => e.id)).size);
	assert.equal(groups.flatMap(g => g.items).length, edges.length);
	assert.ok(groups.some(g => g.items.length > 1));
	for (const id of new Set(objects.map(o => o.domainId))) {
		const selection = { kind: "cross", id };
		const all = edges.filter(e => (home(e.source) === id) !== (home(e.target) === id));
		const pair = density.inspectBranches(edges, selection, home);
		assert.deepEqual(pair.all, all);
		assert.deepEqual(pair.visible, all);
		assert.equal(pair.selected, "");
		for (const peer of pair.peers) {
			const selected = density.inspectBranches(edges, selection, home, peer.id);
			assert.equal(selected.visible.length, peer.count);
			for (const group of selected.groups)
				assert.deepEqual(density.inspectBranches(edges, selection, home, peer.id, group.id).visible, group.items);
		}
	}
	const sampleLoop = await sample("minimal");
	const loops = density.inspectBranches(
		sampleLoop.edges,
		{ kind: "loops", id: "" },
		id => sampleLoop.objects.find(o => o.id === id).domainId
	);
	assert.deepEqual(
		loops.visible,
		sampleLoop.edges.filter(e => e.source === e.target)
	);
});
test("对象详情不受画布密度限制，跨领域、出入向和自关联分支全部保留", async () => {
	const { objects, edges } = await sample("minimal");
	const home = id => objects.find(o => o.id === id).domainId;
	const id = edges.find(e => e.source === e.target).source,
		selection = { kind: "object", id };
	const direct = edges.filter(e => e.source === id || e.target === id);
	const repeated = Array.from({ length: 15 }, () => edges).flat();
	const initial = density.inspectBranches(repeated, selection, home);
	assert.equal(initial.selected, "");
	assert.ok(initial.peers.length > 1);
	assert.deepEqual(
		initial.visible,
		repeated.filter(e => e.source === id || e.target === id)
	);
	assert.deepEqual(density.inspectBranches(edges, selection, home).visible, direct);
});
test("侧栏按定义计数，多个目标和自环不重复增加同一对象的关系数", async () => {
	const { objects, edges } = await sample("minimal");
	const degree = graph.relationDegrees(edges);
	for (const o of objects)
		assert.equal(degree.get(o.id) ?? 0, new Set(edges.filter(e => [e.source, e.target].includes(o.id)).map(e => e.id)).size);
});
test("全量拓扑为每个有向合并组保留路线，绕开对象并对齐主线", async () => {
	for (const file of ["minimal", "with-views"]) {
		const { objects, edges, story } = await sample(file);
		const layout = graph.layout(objects, edges, 1.7, "all", story);
		const bundles = graph.bundleBranches(edges);
		const lines = routing.routeTopology(layout, bundles, story);
		const primary = story.map(step => lines.find(l => l.edge.source === step.source && l.edge.target === step.target));
		assert.ok(
			routing
				.placeLabels(
					primary.map(l => ({ name: l.edge.name, points: l.points })),
					layout
				)
				.every(Boolean)
		);
		assert.equal(lines.length, bundles.length);
		assert.equal(lines.flatMap(l => l.edge.members).length, edges.length);
		assert.ok(lines.some(l => l.d.includes("Q")));
		for (const line of lines) {
			const { points, edge } = line;
			assert.ok(!line.d.includes("NaN"));
			for (const [i, p] of points.entries()) {
				if (!i) continue;
				const prev = points[i - 1];
				assert.ok(p.x === prev.x || p.y === prev.y);
				for (const [id, node] of layout.positions) {
					const dx = Math.max(0, Math.min(p.x, prev.x) - node.x, node.x - Math.max(p.x, prev.x));
					const dy = Math.max(0, Math.min(p.y, prev.y) - node.y, node.y - Math.max(p.y, prev.y));
					assert.ok(dx >= graph.nodeWidth / 2 || dy >= graph.nodeHeight / 2, edge.id + " crosses " + id);
				}
			}
		}
		for (const e of story) assert.equal(layout.positions.get(e.source).y, layout.positions.get(e.target).y);
	}
});
test("聚焦时每条线保留全部关系名称，标签避开节点和其他标签", async () => {
	const { objects, edges } = await sample("with-views");
	const layout = graph.layout(objects, edges, 1.7, "all");
	const parallel = { ...edges[0], id: edges[0].id + "-parallel", name: edges.at(-1).name };
	const lines = routing.routeTopology(layout, graph.bundleBranches([...edges, parallel]), [], "diagonal");
	const labels = routing.placeFocusLabels(lines, layout, parallel.source);
	assert.deepEqual(new Set(labels.map(tag => tag.edge)), new Set(lines.map(line => line.edge)));
	assert.equal(labels.length, lines.length);
	const obstacles = [...layout.positions.values()].map(p => ({ ...p, width: graph.nodeWidth, height: graph.nodeHeight }));
	for (const tag of labels) {
		assert.equal(
			tag.rows.join("").replaceAll("、", ""),
			tag.edge.members
				.map(m => m.name)
				.join("")
				.replaceAll("、", "")
		);
		for (const box of obstacles) {
			assert.ok(Math.abs(tag.x - box.x) * 2 >= tag.width + box.width || Math.abs(tag.y - box.y) * 2 >= tag.height + box.height);
		}
		obstacles.push(tag);
	}
});
test("斜向连线保留端点与自环，用带圆角的 45 度线段绕开对象", async () => {
	const { objects, edges } = await sample("with-views");
	const layout = graph.layout(objects, edges, 1.7, "all");
	const bundles = graph.bundleBranches(edges);
	const lines = routing.routeTopology(layout, bundles, [], "diagonal");
	assert.deepEqual(
		lines.map(line => line.edge),
		bundles
	);
	let diagonals = 0;
	for (const { points, d } of lines) {
		for (let i = 1; i < points.length; i++) {
			const a = points[i - 1],
				b = points[i];
			const dx = b.x - a.x,
				dy = b.y - a.y;
			if (dx && dy) {
				diagonals++;
				assert.equal(Math.abs(dx), Math.abs(dy));
				assert.ok(i > 1 && i < points.length - 1);
				assert.ok(d.includes("Q"));
			}
			const span = Math.max(Math.abs(dx), Math.abs(dy));
			assert.ok(span > 0);
			for (let step = 0; step <= span; step++) {
				const x = a.x + (step * dx) / span,
					y = a.y + (step * dy) / span;
				for (const node of layout.positions.values()) {
					assert.ok(Math.abs(node.x - x) >= graph.nodeWidth / 2 || Math.abs(node.y - y) >= graph.nodeHeight / 2);
				}
			}
		}
	}
	assert.ok(diagonals > 0);
});
test("主线顺序不受目录、关系顺序和反向分支影响", async () => {
	const { objects, story } = await sample("with-views");
	const ids = [story[0].source, ...story.map(e => e.target)];
	const last = story.at(-1);
	const reverse = { ...last, id: last.id + "-reverse", source: last.target, target: last.source };
	const edges = [reverse, ...story.toReversed()];
	const layout = graph.layout(objects.toReversed(), edges, 1.7, "all", edges, new Set(ids.toReversed()));
	const points = ids.map(id => layout.positions.get(id));
	assert.ok(points.every((p, i) => p.y === points[0].y && (!i || points[i - 1].x < p.x)));
	const routes = routing.routeTopology(layout, graph.bundleBranches(edges), edges, "diagonal");
	assert.ok(routes.filter(r => r.edge.id !== reverse.id).every(r => r.points.length === 2));
	const back = routes.find(r => r.edge.id === reverse.id);
	assert.ok(back.points[0].x > back.points.at(-1).x);
});
test("线束共享同向的前缀或后缀，保留方向、同端点定义和自环，过滤后按剩余分支命中", () => {
	const plan = {
		positions: new Map([
			["a", { x: 80, y: 180 }],
			["b", { x: 520, y: 80 }],
			["c", { x: 520, y: 280 }],
			["d", { x: 520, y: 180 }]
		]),
		regions: []
	};
	for (const incoming of [false, true]) {
		const edges = ["b", "c", "d", "d", "a"].map((id, i) => ({
			id: String(i),
			name: String(i),
			source: incoming ? id : "a",
			target: incoming ? "a" : id
		}));
		const bundles = graph.bundleBranches(edges);
		const routes = routing.routeTopology(plan, bundles, [], new Set(edges));
		assert.deepEqual(
			routes.flatMap(r => r.edge.members),
			edges
		);
		for (const r of routes) {
			for (const [id, p] of [
				[r.edge.source, r.points[0]],
				[r.edge.target, r.points.at(-1)]
			]) {
				const center = plan.positions.get(id);
				assert.ok(Math.abs(p.x - center.x) === graph.nodeWidth / 2 + 1 || Math.abs(p.y - center.y) === graph.nodeHeight / 2 + 1);
			}
		}
		const { groups, trunks } = routing.groupWires(routes);
		assert.equal(groups.length, 2);
		assert.ok(trunks.some(t => t.edges.length === 3));
		assert.ok(trunks.every(t => t.edges.every(e => e.source !== e.target)));
		assert.deepEqual(routing.groupWires([routes[0]]).trunks, []);
		assert.ok(routing.groupWires(routes.slice(1)).trunks.every(t => !t.edges.includes(routes[0].edge)));
	}
});
test("交叉、逆向和独立线路不会误作共用线束", () => {
	const plan = {
		positions: new Map([
			["a", { x: 80, y: 160 }],
			["b", { x: 520, y: 160 }],
			["c", { x: 300, y: 50 }],
			["d", { x: 300, y: 270 }]
		]),
		regions: []
	};
	const edges = [
		["a", "b"],
		["b", "a"],
		["c", "d"]
	].map(([source, target], i) => ({ source, target, id: String(i), name: String(i) }));
	const routes = routing.routeTopology(plan, graph.bundleBranches(edges), [], new Set(edges));
	assert.equal(routes.length, 3);
	assert.equal(routing.groupWires(routes).groups.length, 3);
	assert.equal(routing.groupWires(routes).trunks.length, 0);
});
test("领域总览按中心统计跨域连线，保留双向箭头和无连线领域", async () => {
	const { objects, edges, model } = await sample("with-views");
	const home = id => objects.find(o => o.id === id).domainId;
	for (const d of model.domains) {
		const all = model.domains.map(o => o.id);
		const groups = explore.neighbors(d.id, all, edges, home);
		assert.equal(groups.list.length, all.length - 1);
		assert.equal(
			groups.list.flatMap(g => g.edges).length,
			edges.filter(e => (home(e.source) === d.id) !== (home(e.target) === d.id)).length
		);
		for (const g of groups.list) {
			assert.equal(
				g.incoming,
				g.edges.some(e => home(e.target) === d.id)
			);
			assert.equal(
				g.outgoing,
				g.edges.some(e => home(e.source) === d.id)
			);
		}
		const plan = explore.exploreLayout("domains", d.id, groups.list, [], 1.7);
		assert.equal(plan.cards.length, all.length);
		assert.equal(plan.links.length, groups.list.filter(g => g.edges.length).length);
	}
});
test("对象聚焦把正反向关系合并到同一邻居，自关联单独列出", async () => {
	const { objects, edges } = await sample("minimal");
	const loop = edges.find(e => e.source === e.target);
	const e = edges.find(e => e.source !== e.target);
	const mirror = { ...e, source: e.target, target: e.source };
	const result = explore.neighbors(
		e.source,
		objects.map(o => o.id),
		[e, mirror]
	);
	assert.equal(result.list.length, 1);
	assert.ok(result.list[0].incoming && result.list[0].outgoing);
	const self = explore.neighbors(
		loop.source,
		objects.map(o => o.id),
		edges
	);
	assert.ok(self.loops.includes(loop));
	assert.ok(self.list.every(g => g.id !== loop.source));
});
test("继承全图同时展开多棵树、各层不分页，按父类型查看时保留所有后代", async () => {
	const { objects } = await sample("with-views");
	const parents = objects.filter(o => !o.parentTypeId);
	const children = objects.filter(o => o.parentTypeId);
	const root = children[0].parentTypeId;
	const other = parents.find(o => o.id !== root);
	const extra = parents.filter(o => o !== other && o.id !== root);
	// Reuse the fixture types to exercise both an additional root and a third level.
	extra[0].parentTypeId = other.id;
	for (const type of extra.slice(1)) type.parentTypeId = children[0].id;
	const groups = graph.branches(objects, [], true).map(edge => ({
		id: edge.source,
		edges: [edge],
		incoming: false,
		outgoing: true,
		strong: false
	}));
	for (const ratio of [0.7, 1.6, 2.4]) {
		const plan = explore.exploreLayout("hierarchy", "", groups, [], ratio);
		const cards = new Map(plan.cards.map(card => [card.id, card]));
		assert.equal(cards.size, objects.length);
		assert.equal(plan.cards.length, cards.size);
		assert.equal(plan.links.length, groups.length);
		assert.deepEqual(new Set(plan.cards.filter(c => c.hero).map(c => c.id)), new Set([root, other.id]));
		assert.equal(plan.levels.length, 3);
		const levelOf = node => plan.levels.findLastIndex(level => level.top <= node.y);
		for (const {
			edges: [edge]
		} of plan.links) {
			const child = cards.get(edge.source),
				parent = cards.get(edge.target);
			assert.equal(levelOf(child), levelOf(parent) + 1);
			assert.ok(parent.y + parent.height / 2 < child.y - child.height / 2);
		}
		for (const a of plan.cards) {
			assert.ok(
				a.x >= a.width / 2 && a.x + a.width / 2 <= plan.width && a.y >= a.height / 2 && a.y + a.height / 2 <= plan.height
			);
			for (const b of plan.cards)
				if (a !== b)
					assert.ok(Math.abs(a.x - b.x) >= (a.width + b.width) / 2 || Math.abs(a.y - b.y) >= (a.height + b.height) / 2);
		}
		const subtree = explore.exploreLayout("hierarchy", root, groups, [], ratio);
		assert.equal(subtree.links.length, groups.length - 1);
		const nested = explore.exploreLayout("hierarchy", children[0].id, groups, [], ratio);
		for (const branch of [subtree, nested]) {
			assert.equal(branch.width, plan.width);
			assert.equal(branch.height, plan.height);
			for (const band of branch.levels) assert.deepEqual(band, plan.levels[band.number - 1]);
			for (const { id, width, height, hero } of branch.cards) {
				const original = cards.get(id);
				assert.deepEqual([width, height, hero], [original.width, original.height, original.hero]);
			}
		}
		assert.ok(nested.cards.find(card => card.id === children[0].id).branchRoot);
		assert.deepEqual(
			nested.levels.map(level => level.number),
			[2, 3]
		);
		assert.ok(!subtree.cards.some(c => c.id === other.id || c.id === extra[0].id));
	}
});
test("同一父类型的子类可分多行，始终位于同一层和同一分组内", async () => {
	const { objects } = await sample("with-views");
	const [root, ...kids] = objects;
	const branches = graph.branches([root, ...kids.map(kid => ({ ...kid, parentTypeId: root.id }))], [], true);
	const groups = branches.map(edge => ({ id: edge.source, edges: [edge], incoming: false, outgoing: true, strong: false }));
	const plan = explore.exploreLayout("hierarchy", root.id, groups, [], 1.4, 960);
	assert.equal(plan.levels.length, 2);
	assert.equal(plan.frames.length, 1);
	const [box] = plan.frames;
	assert.equal(box.parent, root.id);
	const members = plan.cards.filter(card => !card.hero);
	assert.equal(members.length, kids.length);
	assert.ok(new Set(members.map(c => c.y)).size > 1);
	for (const card of members) {
		assert.ok(card.width >= 150);
		assert.ok(card.y - card.height / 2 >= box.y && card.y + card.height / 2 <= box.y + box.height);
		assert.ok(card.x - card.width / 2 >= box.x && card.x + card.width / 2 <= box.x + box.width);
	}
});
test("反向最短路径保持模型箭头，继承图父类型居上", async () => {
	const { objects, story } = await sample("with-views");
	const path = explore.exploreLayout("path", story.at(-1).target, [], [...story].reverse(), 1.6);
	assert.ok(path.links.every(l => l.incoming && !l.outgoing));
	const steps = explore.routeSteps(story.at(-1).target, [...story].reverse());
	assert.ok(steps.every(s => s.reverse));
	assert.equal(steps.at(-1).to, story[0].source);
	assert.equal(path.cards.at(-1).id, story[0].source);
	const edges = graph.branches(objects, [], true),
		root = edges[0].target;
	const child = objects.find(o => o.id === edges[0].source);
	const all = new Map(objects.map(o => [o.id, o]));
	assert.equal(explore.lineage(child, all)[1].id, root);
	const inherited = all.get(root).attributes?.map(a => a.name) ?? [];
	const declared = child.attributes?.map(a => a.name) ?? [];
	all.set(root, { ...all.get(root), attributeNames: inherited });
	const grouped = explore.lineage({ ...child, attributeNames: [...inherited, ...declared] }, all);
	assert.deepEqual(grouped[0].declaredNames, declared);
	assert.deepEqual(grouped[1].declaredNames, inherited);
	all.set(root, { ...all.get(root), parentTypeId: child.id });
	assert.equal(explore.lineage(child, all).length, 2);
	const kids = edges.filter(e => e.target === root).map(e => ({ id: e.source, incoming: false, outgoing: true, edges: [e] }));
	const tree = explore.exploreLayout("hierarchy", root, kids, [], 1.6);
	assert.equal(tree.cards[0].id, root);
	assert.ok(tree.cards.slice(1).every(c => c.y > tree.cards[0].y));
	assert.equal(tree.links.length, kids.length);
});

test("classification nodes reserve space without adding type or business edges", async () => {
	const { objects, edges } = await sample("with-views");
	const { classStacks, placeClassStacks, classBoxes } = await server.ssrLoadModule(
		"/src/modules/object-model/classification-nodes.ts"
	);
	const fixture = JSON.parse(
		await readFile(new URL("../../../services/api/src/test/resources/fix-classification.json", import.meta.url), "utf8")
	);
	const dim = fixture.classificationDimensions[0];
	const child = objects.find(o => o.parentTypeId);
	const stats = dim.terms.map(t => ({ dimensionId: dim.id, owner: child.id, termId: t.id, examples: [], count: 0, total: 0 }));
	dim.objectTypeRefs = [child.id];
	for (const t of dim.terms) t.linkedTypeRef = child.id;
	const stacks = classStacks([dim], objects, stats);
	assert.equal(stacks.get(child.id).height, classStacks([dim], objects, stats.slice(0, 1)).get(child.id).height);
	assert.equal(stacks.get(child.id).items.length, dim.terms.length);
	assert.equal(classStacks([dim], objects, []).size, 0);
	const heights = new Map([...stacks].map(([key, s]) => [key, s.height]));
	const groups = graph
		.branches(objects, [], true)
		.map(edge => ({ id: edge.source, edges: [edge], incoming: false, outgoing: true, strong: false }));
	for (const ratio of [0.8, 1.5, 2]) {
		const plan = explore.exploreLayout("hierarchy", "", groups, [], ratio, 1250, heights);
		assert.equal(plan.links.length, groups.length);
		const layout = graph.layout(objects, edges, ratio, "all", [], undefined, heights);
		assert.equal(layout.positions.size, objects.length);
		for (const [shown, cards] of [
			[plan, plan.cards],
			[layout, Array.from(layout.positions, ([id, point]) => ({ id, ...point }))]
		]) {
			const [box] = classBoxes(placeClassStacks(stacks, cards));
			assert.ok(box.bottom <= shown.height);
			for (const card of cards) {
				const width = card.width ?? graph.nodeWidth,
					height = card.height ?? graph.nodeHeight;
				assert.ok(
					card.y + height / 2 <= box.top ||
						card.y - height / 2 >= box.bottom ||
						card.x + width / 2 <= box.left ||
						card.x - width / 2 >= box.right
				);
			}
		}
	}
});

test("standalone owners and their selected classifications appear without synthetic inheritance", async () => {
	const { classStacks, placeClassStacks } = await server.ssrLoadModule("/src/modules/object-model/classification-nodes.ts");
	const { types, classificationDimensions } = JSON.parse(
		await readFile(new URL("../../../services/api/src/test/resources/fix-classification.json", import.meta.url), "utf8")
	);
	const [first, second] = types;
	const dim = structuredClone(classificationDimensions[0]);
	dim.objectTypeRefs = [first.id, second.id];
	dim.terms[0].name = first.name;
	dim.terms[0].linkedTypeRef = first.id;
	dim.terms[2].linkedTypeRef = second.id;
	const stats = dim.terms.map(t => ({
		dimensionId: dim.id,
		owner: t.linkedTypeRef ?? first.id,
		termId: t.id,
		count: 0,
		total: 0,
		examples: []
	}));
	const stacks = classStacks([dim], types, stats);
	assert.deepEqual(
		stacks.get(first.id).items.map(t => t.termId),
		[dim.terms[0].id]
	);
	assert.deepEqual(
		stacks.get(second.id).items.map(t => t.termId),
		[dim.terms[2].id]
	);
	const heights = new Map([...stacks].map(([key, stack]) => [key, stack.height]));
	const all = explore.exploreLayout("hierarchy", "", [], [], 1.5, 1280, heights);
	assert.equal(all.links.length, 0);
	assert.equal(all.cards.length, 2);
	assert.equal(placeClassStacks(stacks, all.cards).length, 2);
	const focus = explore.exploreLayout("hierarchy", second.id, [], [], 1.5, 1280, heights);
	assert.deepEqual(
		focus.cards.map(card => card.id),
		[second.id]
	);
	assert.equal(focus.links.length, 0);
	const mixed = explore.exploreLayout(
		"hierarchy",
		"",
		[{ id: types[3].id, edges: [{ target: types[1].id }] }],
		[],
		1.5,
		1280,
		heights
	);
	assert.equal(mixed.cards.length, 3);
	assert.equal(mixed.links.length, 1);
	assert.equal(new Set(mixed.cards.map(card => card.id)).size, 3);
});

test("重复的领域颜色使用空闲色，保留其他配置和模型原值", async () => {
	const { domainColors, domainFills, palette } = await server.ssrLoadModule("/src/modules/object-model/graph-colors.ts");
	const { model } = await sample("with-views");
	const domains = model.domains.map(({ id }) => ({ id, domainId: id }));
	const ids = domains.map(d => d.id);
	const domainDefaults = domains.map(({ id }, i) => ({ id, colorKey: i < 2 ? "violet" : "blue" }));
	const packages = [{ domains, appearance: { domainDefaults } }];
	const before = structuredClone(packages);
	const tones = domainColors(packages, ids);
	assert.equal(tones.get(ids[0]), palette.get("violet"));
	assert.notEqual(tones.get(ids[1]), tones.get(ids[0]));
	if (ids.length > 2) assert.equal(tones.get(ids[2]), palette.get("blue"));
	assert.equal(new Set([...tones.values()].map(tone => domainFills.get(tone))).size, Math.min(ids.length, palette.size));
	assert.deepEqual(domainColors(packages, [...ids].reverse()), tones);
	assert.deepEqual(packages, before);
});

test("全量拓扑自动缩放最高为 100%，手动适应窗口仍可放大", async () => {
	const { compactFrame } = await server.ssrLoadModule("/src/modules/object-model/classification-layout.ts");
	const frame = compactFrame(2400, 1200, 1600, 800, false);
	assert.equal(frame.zoom, 1);
	assert.equal(frame.pan.x, 400);
	assert.ok(compactFrame(2400, 1200, 1600, 800, true).zoom > 1);
});

test("全量拓扑默认居中并保留可读字号，手动适应窗口才缩小到整图", async () => {
	const { compactFrame } = await server.ssrLoadModule("/src/modules/object-model/classification-layout.ts");
	for (const w of [390, 910, 1056, 1538]) {
		const { pan, zoom } = compactFrame(w, 600, 1872, 880, false);
		assert.ok(zoom >= 0.76);
		if (w < 1100) assert.equal(zoom, 0.82);
		assert.ok(Math.abs(w - 1872 * zoom - 2 * pan.x) < 0.001);
		assert.deepEqual(compactFrame(w, 600, 1872, 6000, false), { pan, zoom });
		const fit = compactFrame(w, 600, 1872, 1560, true);
		assert.ok(fit.zoom < zoom && fit.pan.x >= 12 && fit.pan.y >= 20 && fit.pan.y + 1560 * fit.zoom < 600);
	}
});

test("分类分组增加时只向下换行，领域宽高和默认缩放由对象决定", async () => {
	const { objects } = await sample("with-views");
	const { branchLayout, compactFrame } = await server.ssrLoadModule("/src/modules/object-model/classification-layout.ts");
	const { classificationDimensions } = JSON.parse(
		await readFile(new URL("../../../services/api/src/test/resources/fix-classification.json", import.meta.url), "utf8")
	);
	const dim = classificationDimensions[0];
	const seed = objects[0];
	const counts = [12, 6, 2, 16, 7, 11, 2];
	const nodes = counts.flatMap((n, i) =>
		Array.from({ length: n }, (_, j) => ({
			...seed,
			id: JSON.stringify([seed.id, i, j]),
			domainId: JSON.stringify([seed.domainId, i])
		}))
	);
	const stacks = new Map(
		nodes.map(({ id, name }) => [
			id,
			{
				id,
				items: dim.terms.map(t => ({
					...t,
					termId: t.id,
					owner: id,
					ownerName: name,
					dimension: dim.name,
					dimensionId: dim.id
				}))
			}
		])
	);
	const open = { dynamic: new Set(), full: new Set() };
	const marked = new Set([nodes[12].id, nodes[20].id]);
	for (const { w, h } of [
		{ w: 1056, h: 595 },
		{ w: 1142, h: 563 },
		{ w: 1542, h: 783 },
		{ w: 2048, h: 960 }
	]) {
		const single = branchLayout(nodes, new Map([stacks.entries().next().value]), marked, false, open, { w, h });
		const all = branchLayout(nodes, stacks, marked, false, open, { w, h });
		assert.deepEqual(all.regions, single.regions);
		assert.equal(all.width, single.width);
		assert.equal(all.deck, single.deck);
		assert.ok(all.height > single.height);
		assert.equal(all.forest.length, nodes.length);
		assert.ok(all.forest.filter(g => g.firstRow).length <= 4);
		assert.ok(all.forest.every(g => g.x >= 0 && g.x + g.w <= all.width && g.y >= all.deck && g.y + g.h < all.height));
		const { pan, zoom } = compactFrame(w, h, all.width, all.height, false);
		assert.ok(zoom >= (w >= 1500 ? 0.99 : w >= 1142 ? 0.82 : 0.76));
		assert.ok(pan.x >= 12 && pan.y + all.deck * zoom < h);
		const largest = all.regions.find(r => r.items.length === Math.max(...counts));
		assert.ok(Math.abs(largest.x + largest.width / 2 - all.width / 2) < 1);
		for (const [i, r] of all.regions.entries()) {
			assert.ok(r.width <= 4 * 195 && r.y + r.height < all.deck);
			for (const s of all.regions.slice(i + 1)) {
				assert.ok(r.x + r.width <= s.x || s.x + s.width <= r.x || r.y + r.height <= s.y || s.y + s.height <= r.y);
			}
			for (const o of r.items) {
				const p = all.positions.get(o.id);
				assert.ok(p.x - graph.nodeWidth / 2 >= r.x && p.x + graph.nodeWidth / 2 <= r.x + r.width);
				assert.ok(p.y - graph.nodeHeight / 2 >= r.y && p.y + graph.nodeHeight / 2 <= r.y + r.height);
			}
		}
	}
});

test("全量拓扑按所属对象分组，切换密度、展开和收起保持对象位置及单继承关系", async () => {
	const { objects } = await sample("with-views");
	const { classStacks } = await server.ssrLoadModule("/src/modules/object-model/classification-nodes.ts");
	const { branchLayout, compactFrame, classNodeHeight } = await server.ssrLoadModule(
		"/src/modules/object-model/classification-layout.ts"
	);
	const { classificationDimensions } = JSON.parse(
		await readFile(new URL("../../../services/api/src/test/resources/fix-classification.json", import.meta.url), "utf8")
	);
	const source = classificationDimensions[0];
	const before = structuredClone(objects);
	const same = objects.filter(o => o.domainId === objects[0].domainId);
	const owners = [...same, objects.find(o => o.domainId !== same[0].domainId)];
	// Copy the fixture across dimensions to exercise repeated term IDs and the preview limit.
	const dimensions = owners.flatMap(owner =>
		Array.from({ length: 5 }, (_, i) => ({
			...source,
			id: [owner.id, source.id, i].join("/"),
			objectTypeRefs: [owner.id],
			terms: source.terms.map((t, j) => ({ ...t, linkedTypeRef: j < 2 ? owner.id : undefined }))
		}))
	);
	const stats = dimensions.flatMap(d =>
		d.terms.map(t => ({ owner: d.objectTypeRefs[0], dimensionId: d.id, termId: t.id, count: 0, total: 0, examples: [] }))
	);
	const stacks = classStacks(dimensions, objects, stats);
	const open = { dynamic: new Set(), full: new Set() };
	const draw = (full = false, w = 1400, h = 320) => branchLayout(objects, stacks, new Set(), full, open, { w, h });
	const preview = draw();
	assert.equal(preview.positions.size, objects.length);
	assert.equal(preview.forest.length, owners.length);
	assert.equal(
		branchLayout(
			objects.filter(o => !stacks.has(o.id)),
			stacks,
			new Set(),
			false,
			open,
			{ w: 1400, h: 800 }
		),
		undefined
	);
	const frame = plan => plan.forest.map(g => [g.id, g.x, g.y, g.w, g.h, g.route, g.nodes.map(n => n.key)]);
	assert.deepEqual(frame(draw(true)), frame(preview));
	assert.ok(draw(true, 390).forest.every(g => g.nodes.length <= 2));
	const tall = draw(false, 1400, 1000);
	assert.deepEqual(frame(draw(true, 1400, 1000)), frame(tall));
	assert.ok(preview.deck < tall.deck);
	assert.ok(draw(false, 390, 1000).forest.every(g => g.nodes.length <= 2));
	assert.ok(tall.forest.some(g => g.groups.length > 1));
	for (const g of tall.forest) {
		assert.ok(g.groups.every(group => group.nodes.length && group.nodes.every(n => n.y + classNodeHeight < g.h)));
		assert.equal(g.overflow, g.nodes.length < g.items.length);
	}
	for (const entire of [false, true]) {
		const { pan, zoom } = compactFrame(1400, 1000, tall.width, tall.height, entire);
		assert.ok(pan.x >= 12 && Math.abs(1400 - tall.width * zoom - 2 * pan.x) < 0.001);
		assert.ok(pan.y > 0 && pan.y + tall.height * zoom <= 1000);
	}
	for (const g of preview.forest) {
		assert.equal(g.items.length, 10);
		// Never fill a short preview with terms from the next dimension.
		assert.equal(g.nodes.length, 2);
		assert.equal(g.groups.length, 1);
		assert.equal(g.h, 82);
		assert.ok(g.overflow && !g.expanded);
		assert.equal(new Set(g.nodes.map(n => n.y)).size, 1);
		assert.deepEqual(g.anchor, preview.positions.get(g.id));
		assert.ok(g.route.startsWith("M" + g.anchor.x + " " + (g.anchor.y + graph.nodeHeight / 2)));
		assert.ok(g.route.endsWith("L" + (g.x + g.port) + " " + g.y));
	}
	// Exercise a dimension with more terms than either viewport can show.
	const owner = owners[0].id;
	const stack = stacks.get(owner),
		original = stack.items;
	stack.items = original.map(item => ({
		...item,
		dimensionId: original[0].dimensionId,
		termId: JSON.stringify([item.dimensionId, item.termId])
	}));
	assert.equal(draw().forest.find(g => g.id === owner).nodes.length, 3);
	assert.equal(draw(true, 390).forest.find(g => g.id === owner).nodes.length, 2);
	stack.items = original;
	for (const { id } of owners) open.full.add(id);
	const tallExpanded = draw(true, 1400, 1000);
	assert.deepEqual(tallExpanded.positions, tall.positions);
	assert.ok(tallExpanded.forest.every(g => g.expanded && g.items.length === g.nodes.length));
	const expanded = draw(true);
	assert.deepEqual(expanded.positions, preview.positions);
	assert.deepEqual(expanded.regions, preview.regions);
	assert.deepEqual(frame(draw()), frame(preview));
	assert.equal(new Set(expanded.forest.flatMap(g => g.nodes.map(n => n.key))).size, owners.length * 10);
	for (const [i, a] of expanded.classificationBoxes.entries()) {
		assert.ok(a.top >= expanded.deck && a.bottom <= expanded.height && a.left >= 0 && a.right <= expanded.width);
		for (const b of expanded.classificationBoxes.slice(i + 1))
			assert.ok(a.right <= b.left || a.left >= b.right || a.bottom <= b.top || a.top >= b.bottom);
	}
	open.full.clear();
	assert.deepEqual(frame(draw(true)), frame(preview));
	assert.deepEqual(objects, before);
	assert.deepEqual(graph.branches(objects, [], true), graph.branches(before, [], true));
});
