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
		{ id: "a-b", source: { x: layout.NODE_WIDTH, y: layout.NODE_HEIGHT / 2 }, target: { x: 720, y: layout.NODE_HEIGHT / 2 }, sourceSide: "p-right", targetSide: "p-left" },
		{ id: "a-a", source: { x: layout.NODE_WIDTH, y: layout.NODE_HEIGHT - 30 }, target: { x: layout.NODE_WIDTH / 2, y: layout.NODE_HEIGHT }, sourceSide: "p-right", targetSide: "p-bottom" }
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
					? a.y > p.y && a.y < p.y + layout.NODE_HEIGHT && Math.max(a.x, b.x) > p.x && Math.min(a.x, b.x) < p.x + layout.NODE_WIDTH
					: a.x > p.x && a.x < p.x + layout.NODE_WIDTH && Math.max(a.y, b.y) > p.y && Math.min(a.y, b.y) < p.y + layout.NODE_HEIGHT;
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
	const requests = [0.25, 0.5, 0.75].map(ratio => {
		const y = layout.NODE_HEIGHT * ratio;
		return { id: `edge-${y}`, source: { x: layout.NODE_WIDTH, y }, target: { x: 660, y }, sourceSide: "p-right", targetSide: "p-left" };
	});
	const routes = routing.routeConnections(positions, requests);
	assert.equal(routes.size, 3);
	const horizontalTracks = new Set();
	for (const route of routes.values()) {
		for (let i = 1; i < route.points.length; i++) {
			const a = route.points[i - 1], b = route.points[i];
			if (a.y !== b.y || Math.abs(a.x - b.x) < layout.NODE_WIDTH) continue;
			assert(a.y <= -24 || a.y >= layout.NODE_HEIGHT + 24, "a route crosses the intervening card");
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

test("crowded relationship labels stay on their own lines without callouts", () => {
	const routes = new Map(Array.from({ length: 18 }, (_, i) => [
		`crowded-${i}`, { vertices: [], points: [{ x: 250, y: 56 }, { x: 420, y: 56 }] }
	]));
	const labels = new Map([...routes.keys()].map((id, i) => [id, i % 2 ? "审计机构为" : "条款义务主体为"]));
	routing.placeRouteLabels(routes, { a: { x: 0, y: 0 }, b: { x: 420, y: 0 } }, labels);
	for (const route of routes.values()) {
		assert.equal(route.label.offset, 0);
		assert.equal(route.label.center.y, 56);
		assert(route.label.center.x >= 250 && route.label.center.x <= 420);
	}
});

test("labels use an unobstructed route segment before falling back to a card overlap", () => {
	const points = [{ x: 250, y: 56 }, { x: 500, y: 56 }, { x: 500, y: 210 }, { x: 720, y: 210 }];
	const routes = new Map([["around-card", { vertices: points.slice(1, -1), points }]]);
	routing.placeRouteLabels(routes, { blocker: { x: 280, y: 0 } }, new Map([["around-card", "审计机构为"]]));
	const center = routes.get("around-card").label.center;
	assert(Math.abs(center.y - 210) <= 8, "prefer the free horizontal segment below the card");
	assert(center.x >= 500 && center.x <= 720);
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

test("direct connections keep parallel and reverse relations as separate straight segments", () => {
	const requests = [
		{ id: "forward", sourceId: "a", targetId: "b", source: { x: 250, y: 40 }, target: { x: 660, y: 240 } },
		{ id: "parallel", sourceId: "a", targetId: "b", source: { x: 250, y: 68 }, target: { x: 660, y: 268 } },
		{ id: "reverse", sourceId: "b", targetId: "a", source: { x: 660, y: 296 }, target: { x: 250, y: 96 } }
	];
	const original = structuredClone(requests);
	const routes = routing.directConnectionRoutes(requests);
	assert.equal(routes.size, 3);
	for (const request of requests) {
		assert.deepEqual(routes.get(request.id).vertices, []);
		assert.deepEqual(routes.get(request.id).points, [request.source, request.target]);
	}
	assert.deepEqual(requests, original);
});

test("diagonal labels remain exactly on the line even when crowded", () => {
	const a = { x: 0, y: 0 }, b = { x: 400, y: 300 };
	const routes = new Map(Array.from({ length: 10 }, (_, i) => [String(i), { vertices: [], points: [a, b] }]));
	routing.placeRouteLabels(routes, {}, new Map([...routes.keys()].map(id => [id, "关系名称"] )));
	for (const { label } of routes.values()) {
		const anchor = { x: a.x + (b.x - a.x) * label.distance, y: a.y + (b.y - a.y) * label.distance };
		const dx = label.center.x - anchor.x, dy = label.center.y - anchor.y;
		assert.equal(label.offset, 0);
		assert(Math.hypot(dx, dy) < 1e-7);
	}
});

test("self relationships start and end on the card boundary without extending into the preceding row", () => {
	const { NODE_WIDTH: width, NODE_HEIGHT: height, LAYOUT_STEP_Y: step } = layout;
	for (const [side, source, target] of [
		["p-top", { x: 80, y: 0 }, { x: 104, y: 0 }],
		["p-bottom", { x: 80, y: height }, { x: 104, y: height }],
		["p-left", { x: 0, y: 28 }, { x: 0, y: 52 }],
		["p-right", { x: width, y: 28 }, { x: width, y: 52 }]
	]) {
		const request = { id: "self", sourceId: "a", targetId: "a", source, target, sourceSide: side, targetSide: side };
		const route = routing.directConnectionRoutes([request]).get("self");
		assert.deepEqual(route.points[0], source);
		assert.deepEqual(route.points.at(-1), target);
		assert.equal(route.vertices.length, 2);
		for (const point of route.vertices) {
			assert(point.x <= 0 || point.x >= width || point.y <= 0 || point.y >= height, "loop stays outside its own card");
			assert(point.y > height - step, "loop stays below the preceding row");
		}
		const display = routing.routeLabelText("基础标的为（同类型）", route.points);
		assert.equal(display, "基础标的为（同类型）", "a short loop does not force the name into a tall column");
	}
});

test("long names wrap on short lines without losing the authoritative text", () => {
	const text = "条款义务主体为";
	const display = routing.routeLabelText(text, [{ x: 0, y: 0 }, { x: 80, y: 0 }]);
	assert(display.includes("\n"));
	assert.equal(display.replaceAll("\n", ""), text);
});

test("short local labels reserve their gap before a long through-line label", () => {
	const { NODE_WIDTH: width, NODE_HEIGHT: height, LAYOUT_STEP_Y: step } = layout;
	const long = { vertices: [], points: [{ x: width / 2, y: step * 2 - 14 }, { x: width / 2, y: height }] };
	const short = { vertices: [], points: [{ x: width / 2 + 20, y: height }, { x: width / 2 + 20, y: step }] };
	const routes = new Map([["long", long], ["short", short]]);
	routing.placeRouteLabels(routes, { party: { x: 0, y: 0 }, project: { x: 0, y: step }, commerce: { x: 0, y: step * 2 } }, new Map([["long", "4种关系"], ["short", "参与项目"]]));
	const halfLabelHeight = (routing.RELATION_LABEL_LINE_HEIGHT + 12) / 2;
	assert(short.label.center.y > height + halfLabelHeight && short.label.center.y < step - halfLabelHeight);
	assert(long.label.center.y > step + height + halfLabelHeight && long.label.center.y < step * 2 - halfLabelHeight, "use the lower free gap instead of covering the local label");
});
