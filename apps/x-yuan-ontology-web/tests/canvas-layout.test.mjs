import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { after, before, test } from "node:test";
import { createServer } from "vite";

let server, layout, routing;
before(async () => {
	server = await createServer({ server: { middlewareMode: true, hmr: false }, optimizeDeps: { noDiscovery: true, include: [] }, appType: "custom" });
	layout = await server.ssrLoadModule("/src/modules/object-model/canvas-layout.ts");
	routing = await server.ssrLoadModule("/src/modules/object-model/canvas-routing.ts");
});
after(async () => { await server?.close(); });
const object = (id, domainId = "A") => ({ id, name: id, domainId, status: "active", layout: { x: 100, y: 100 } });
const relation = (sourceType, targetType, status = "active") => ({ id: `${sourceType}-${targetType}`, sourceType, targetType, status });
function assertNoOverlap(positions) {
	const points = Object.values(positions);
	for (let a = 0; a < points.length; a++) for (let b = a + 1; b < points.length; b++) {
		assert(Math.abs(points[a].x - points[b].x) >= layout.NODE_WIDTH + 24 || Math.abs(points[a].y - points[b].y) >= layout.NODE_HEIGHT + 24, `overlap: ${a}, ${b}`);
	}
}
test("all layouts place cycles, union targets, disconnected nodes and self links without overlap", () => {
	const objects = ["a", "b", "c", "d", "e", "f"].map(id => object(id));
	const relations = [relation("a", ["b", "c", "missing"]), relation("b", "a"), relation("b", "c"), relation("c", "c"), relation("d", "e"), relation("f", "a", "deprecated")];
	for (const direction of ["horizontal", "vertical"]) {
		const positions = layout.relationshipLayout(objects, relations, direction);
		assert.equal(Object.keys(positions).length, objects.length);
		assertNoOverlap(positions);
		assert.deepEqual(layout.relationshipLayout([...objects].reverse(), [...relations].reverse(), direction), positions);
		assert.deepEqual(layout.relationshipLayout(objects.map(node => ({ ...node, layout: positions[node.id] })), relations, direction), positions);
	}
});
test("horizontal and vertical views preserve the same clusters and only transpose their axes", () => {
	const objects = ["a", "b", "c", "d", "e", "f", "g"].map((id, i) => ({ ...object(id, i < 4 ? "A" : "B"), layout: { x: 100 + i * 37, y: 200 + i * 19 } }));
	const relations = [relation("a", ["b", "c"]), relation("b", "d"), relation("e", "f")];
	const horizontal = layout.relationshipLayout(objects, relations, "horizontal");
	const vertical = layout.relationshipLayout(objects, relations, "vertical");
	assert.deepEqual(layout.relationshipLayout(objects, relations), horizontal);
	for (const { id } of objects) {
		assert.equal((horizontal[id].x - 100) / layout.LAYOUT_STEP_X, (vertical[id].y - 200) / layout.LAYOUT_STEP_Y);
		assert.equal((horizontal[id].y - 200) / layout.LAYOUT_STEP_Y, (vertical[id].x - 100) / layout.LAYOUT_STEP_X);
	}
	assertNoOverlap(horizontal);
	assertNoOverlap(vertical);
	// Role multiplicity and arrow direction cannot turn clustering back into a
	// rank-based sort. The same connected pairs produce the same arrangement.
	const reversed = relations.flatMap(edge => [edge.targetType].flat().map(target => relation(target, edge.sourceType)));
	assert.deepEqual(layout.relationshipLayout(objects, [...reversed, reversed[0], relation("a", "a")]), horizontal);
});
test("the 39-object company graph keeps strong links nearby in both directions", async () => {
	const model = JSON.parse(await readFile(new URL("../../../ontology/model-packages/company/company-abstract.v0.3.json", import.meta.url), "utf8"));
	const objects = model.objects.map(node => ({ ...node, layout: { x: 100, y: 100 } }));
	assert.equal(objects.length, 39);
	const views = ["horizontal", "vertical"].map(direction => layout.relationshipLayout(objects, model.relations, direction));
	for (const positions of views) {
		assertNoOverlap(positions);
		const distance = (a, b) => Math.hypot(positions[a].x - positions[b].x, positions[a].y - positions[b].y);
		const links = model.relations.flatMap(edge => [edge.targetType].flat().filter(id => id !== edge.sourceType).map(id => [edge.sourceType, id]));
		const linkMean = links.reduce((sum, [a, b]) => sum + distance(a, b), 0) / links.length;
		let allTotal = 0, allCount = 0;
		for (let a = 0; a < objects.length; a++) for (let b = a + 1; b < objects.length; b++) { allTotal += distance(objects[a].id, objects[b].id); allCount++; }
		assert(linkMean < allTotal / allCount * 0.8, `linked ${linkMean}, overall ${allTotal / allCount}`);
	}
	for (const { id } of objects) {
		assert.equal((views[0][id].x - 100) / layout.LAYOUT_STEP_X, (views[1][id].y - 100) / layout.LAYOUT_STEP_Y);
		assert.equal((views[0][id].y - 100) / layout.LAYOUT_STEP_Y, (views[1][id].x - 100) / layout.LAYOUT_STEP_X);
	}
});
test("readable navigation chooses a connected hub or the user's selection", () => {
	const objects = ["a", "b", "c", "d"].map(id => object(id));
	const relations = [relation("a", ["b", "c", "d"]), ...Array.from({ length: 8 }, () => relation("b", "c")), relation("b", "b"), relation("b", "d", "deprecated"), relation("b", "missing")];
	assert.equal(layout.relationshipFocusId(objects, relations), "a");
	assert.equal(layout.relationshipFocusId(objects, relations, ["c"]), "c");
	assert.equal(layout.relationshipFocusId(objects, relations, ["missing"]), "a");
	assert.equal(layout.relationshipFocusId([], []), undefined);
	assert.deepEqual(layout.relationshipLayout([], []), {});
});
test("routing avoids a card in the direct path and keeps self links outside their node", () => {
	const positions = { a: { x: 0, y: 0 }, blocker: { x: 360, y: 0 }, b: { x: 720, y: 0 } };
	const requests = [
		{ id: "a-b", source: { x: 250, y: 56 }, target: { x: 720, y: 56 }, sourceSide: "p-right", targetSide: "p-left" },
		{ id: "a-a", source: { x: 250, y: 70 }, target: { x: 125, y: 112 }, sourceSide: "p-right", targetSide: "p-bottom" }
	];
	const routes = routing.routeConnections(positions, requests);
	assert.equal(routes.size, 2);
	for (const [id, route] of routes) {
		assert.deepEqual(route.points[0], requests.find(request => request.id === id).source);
		assert.deepEqual(route.points.at(-1), requests.find(request => request.id === id).target);
		for (let i = 1; i < route.points.length; i++) {
			const a = route.points[i - 1], b = route.points[i];
			assert(a.x === b.x || a.y === b.y);
			for (const p of Object.values(positions)) {
				const hit = a.y === b.y
					? a.y > p.y && a.y < p.y + 112 && Math.max(a.x, b.x) > p.x && Math.min(a.x, b.x) < p.x + 250
					: a.x > p.x && a.x < p.x + 250 && Math.max(a.y, b.y) > p.y && Math.min(a.y, b.y) < p.y + 112;
				assert(!hit, `${id} crosses a card`);
			}
		}
	}
	routing.placeRouteLabels(routes, positions, new Map([["a-b", "long relationship label"], ["a-a", "self relation"]]));
	assert(routes.get("a-b").label);
	assert.deepEqual(routing.routeConnections(positions, [...requests].reverse()), routing.routeConnections(positions, requests));
});

test("the active 17-object model has compact, deterministic, non-overlapping positions", async () => {
	const model = JSON.parse(await readFile(new URL("../../../ontology/model-packages/company/company-abstract.v0.5.2.json", import.meta.url), "utf8"));
	const objects = model.objects.map(node => ({ ...node, layout: node.graph }));
	const positions = layout.relationshipLayout(objects, model.relations);
	assert.equal(Object.keys(positions).length, 17);
	assertNoOverlap(positions);
	assert.deepEqual(layout.relationshipLayout([...objects].reverse(), [...model.relations].reverse()), positions);
	const points = Object.values(positions);
	const width = Math.max(...points.map(p => p.x)) - Math.min(...points.map(p => p.x)) + layout.NODE_WIDTH;
	const height = Math.max(...points.map(p => p.y)) - Math.min(...points.map(p => p.y)) + layout.NODE_HEIGHT;
	assert(width <= 2000 && height <= 650, `unnecessarily sparse layout: ${width} × ${height}`);
});

test("short and multiline relationship labels retain collision-free centers when zoomed out", () => {
	const positions = { a: { x: 0, y: 0 }, b: { x: 330, y: 0 } };
	for (const scale of [1, 2]) {
		const routes = new Map([
			["operation", { vertices: [], points: [{ x: 250, y: 56 }, { x: 330, y: 56 }] }],
			["roles", { vertices: [], points: [{ x: 250, y: 84 }, { x: 290, y: 84 }, { x: 290, y: 196 }, { x: 330, y: 196 }] }]
		]);
		routing.placeRouteLabels(routes, positions, new Map([["operation", "运营"], ["roles", "记录持有人\n指定持有标的"]]), scale);
		for (const [id, route] of routes) {
			assert(route.label?.center, `label lost while zoomed out: ${id}`);
			assert(route.label.distance >= 0 && route.label.distance <= 1);
			assert(Number.isFinite(route.label.center.x) && Number.isFinite(route.label.center.y));
		}
	}
});

test("facing ports align without merging opposite-direction relationships or moving cards", () => {
	const positions = { a: { x: 0, y: 0 }, b: { x: 330, y: 8 } };
	const requests = [
		{ id: "forward", sourceId: "a", targetId: "b", sourceSide: "p-right", targetSide: "p-left", source: { x: 250, y: 56 }, target: { x: 330, y: 64 } },
		{ id: "other-action", sourceId: "b", targetId: "a", sourceSide: "p-left", targetSide: "p-right", source: { x: 330, y: 84 }, target: { x: 250, y: 76 } }
	];
	const before = structuredClone({ positions, requests });
	const aligned = routing.alignConnectionPorts(positions, requests);
	assert.deepEqual({ positions, requests }, before);
	for (const request of aligned) {
		assert.equal(request.source.y, request.target.y);
		assert.equal(routing.routeConnections(positions, [request]).get(request.id).vertices.length, 0);
	}
	assert(Math.abs(aligned[0].source.y - aligned[1].target.y) >= 12);
	assert.deepEqual(routing.alignConnectionPorts(positions, [...requests].reverse()).reverse(), aligned);
});

test("port alignment cannot turn an obstructed path into a straight line or move a self link", () => {
	const positions = { a: { x: 0, y: 0 }, blocker: { x: 330, y: 0 }, b: { x: 660, y: 0 } };
	const requests = [
		{ id: "obstructed", sourceId: "a", targetId: "b", sourceSide: "p-right", targetSide: "p-left", source: { x: 250, y: 56 }, target: { x: 660, y: 64 } },
		{ id: "self", sourceId: "a", targetId: "a", sourceSide: "p-right", targetSide: "p-bottom", source: { x: 250, y: 80 }, target: { x: 125, y: 112 } }
	];
	assert.deepEqual(routing.alignConnectionPorts(positions, requests), requests);
});

test("parallel relationships have separate tracks around an intervening card", () => {
	const positions = { a: { x: 0, y: 0 }, blocker: { x: 330, y: 0 }, b: { x: 660, y: 0 } };
	const requests = [28, 56, 84].map(y => ({ id: `edge-${y}`, source: { x: 250, y }, target: { x: 660, y }, sourceSide: "p-right", targetSide: "p-left" }));
	const routes = routing.routeConnections(positions, requests);
	assert.equal(routes.size, 3);
	const horizontalTracks = new Set();
	for (const route of routes.values()) {
		for (let i = 1; i < route.points.length; i++) {
			const a = route.points[i - 1], b = route.points[i];
			if (a.y !== b.y || Math.abs(a.x - b.x) < 250) continue;
			assert(a.y <= -24 || a.y >= 136, "a route crosses the intervening card");
			assert(!horizontalTracks.has(a.y), "different relationships share the same corridor track");
			horizontalTracks.add(a.y);
		}
	}
	assert(horizontalTracks.size >= 3);
});

test("a short relationship label stays on its straight link instead of floating above it", () => {
	const routes = new Map([["short-link", { vertices: [], points: [{ x: 250, y: 56 }, { x: 310, y: 56 }] }]]);
	routing.placeRouteLabels(routes, { a: { x: 0, y: 0 }, b: { x: 310, y: 0 } }, new Map([["short-link", "提供"]]));
	assert.equal(routes.get("short-link").label.offset, 0);
	assert.deepEqual(routes.get("short-link").label.center, { x: 280, y: 56 });
});

test("a crowded card spreads independent relationships across sides without dropping or merging any", () => {
	const positions = { hub: { x: 0, y: 0 }, other: { x: 660, y: -196 } };
	const requests = Array.from({ length: 10 }, (_, i) => ({ id: `role-${i}`, sourceId: "other", targetId: "hub", sourceSide: "p-left", targetSide: "p-right" }));
	const before = structuredClone(requests);
	const balanced = routing.balanceConnectionSides(positions, requests);
	assert.deepEqual(requests, before);
	assert.equal(balanced.length, 10);
	assert.equal(new Set(balanced.map(item => item.id)).size, 10);
	assert(balanced.filter(item => item.targetSide === "p-right").length <= 7);
	assert(balanced.some(item => item.targetSide === "p-top"));
	assert.deepEqual(routing.balanceConnectionSides(positions, [...requests].reverse()).reverse(), balanced);
});
