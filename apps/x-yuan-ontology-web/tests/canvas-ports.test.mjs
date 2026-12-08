import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createServer } from "vite";

let server, ports, layout;
before(async () => {
	server = await createServer({ server: { middlewareMode: true, hmr: false }, optimizeDeps: { noDiscovery: true, include: [] }, appType: "custom" });
	ports = await server.ssrLoadModule("/src/modules/object-model/canvas-ports.ts");
	layout = await server.ssrLoadModule("/src/modules/object-model/canvas-layout.ts");
});
after(async () => { await server?.close(); });
const pair = (id, source, target, sourceSide, targetSide, count = 1) => [
	{ id: id + ":s", connectionId: id, otherEndpointId: id + ":t", objectId: source, otherId: target, side: sourceSide, portIds: Array.from({ length: count }, (_, i) => id + ":s" + i) },
	{ id: id + ":t", connectionId: id, otherEndpointId: id + ":s", objectId: target, otherId: source, side: targetSide, portIds: [id + ":t0"] }
];
function intersects(a, b, c, d) {
	const cross = (p, q, r) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
	return cross(a, b, c) * cross(a, b, d) < 0 && cross(c, d, a) * cross(c, d, b) < 0;
}

test("opposite directions keep the same lane order on both cards", () => {
	const positions = { a: { x: 0, y: 0 }, b: { x: 0, y: 196 } };
	const requests = [...pair("forward", "a", "b", "p-bottom", "p-top"), ...pair("reverse", "b", "a", "p-top", "p-bottom")];
	const result = ports.arrangeConnectionPorts(positions, requests);
	assert(!intersects(result.get("forward:s0"), result.get("forward:t0"), result.get("reverse:s0"), result.get("reverse:t0")));
	assert.notEqual(result.get("forward:s0").x, result.get("reverse:t0").x);
});

test("stacked party/project/commerce connections do not form an avoidable X near the party", () => {
	const positions = { party: { x: 740, y: 276 }, project: { x: 740, y: 472 }, commerce: { x: 740, y: 668 }, company: { x: 1070, y: 276 } };
	const requests = [...pair("bundle-commerce", "commerce", "party", "p-top", "p-bottom", 4), ...pair("participates", "party", "project", "p-bottom", "p-top"), ...pair("leads", "company", "project", "p-bottom", "p-top")];
	const result = ports.arrangeConnectionPorts(positions, requests);
	const source = result.get("bundle-commerce:s0"), target = result.get("bundle-commerce:t0");
	const center = { x: (source.x + result.get("bundle-commerce:s3").x) / 2, y: source.y - 14 };
	assert(!intersects(center, target, result.get("participates:s0"), result.get("participates:t0")));
	assert.equal(result.get("bundle-commerce:s1").x - source.x, 5);
	assert.equal(result.size, 9);
	assert.deepEqual(ports.arrangeConnectionPorts(positions, [...requests].reverse()), result);
});

test("crowded endpoint groups remain on their card boundary with unique real ports", () => {
	const positions = { hub: { x: 0, y: 0 } };
	const requests = [];
	for (let i = 0; i < 12; i++) {
		positions["n" + i] = { x: 500, y: i * 50 };
		requests.push(...pair("r" + i, "hub", "n" + i, "p-right", "p-left", i % 3 + 1));
	}
	const before = structuredClone(requests);
	const result = ports.arrangeConnectionPorts(positions, requests);
	const local = requests.filter(r => r.objectId === "hub").flatMap(r => r.portIds.map(id => result.get(id)));
	assert(local.every(p => p.x === layout.NODE_WIDTH && p.y >= 20 - 1e-7 && p.y <= layout.NODE_HEIGHT - 20 + 1e-7));
	assert.equal(new Set(local.map(p => p.y)).size, local.length);
	assert.deepEqual(requests, before);
});

test("a compact source group retains every original relation while the target has one port", () => {
	const positions = { a: { x: 0, y: 0 }, b: { x: 660, y: 0 } };
	for (let count = 2; count <= 8; count++) {
		const requests = pair("bundle", "a", "b", "p-right", "p-left", count);
		const result = ports.arrangeConnectionPorts(positions, requests);
		const sources = requests[0].portIds.map(id => result.get(id));
		assert.equal(result.size, count + 1);
		assert(Math.max(...sources.map(p => p.y)) - Math.min(...sources.map(p => p.y)) <= 30);
		assert(sources.every(p => p.x === layout.NODE_WIDTH));
		assert.equal(result.get("bundle:t0").x, 660);
	}
});

test("incoming connections from the same column at different distances keep angular lane order", () => {
	const positions = { company: { x: 1070, y: 276 }, facility: { x: 1070, y: 472 }, business: { x: 1400, y: 668 } };
	const requests = [...pair("company-contains", "company", "business", "p-bottom", "p-top"), ...pair("facility-supports", "facility", "business", "p-bottom", "p-top")];
	const result = ports.arrangeConnectionPorts(positions, requests);
	assert(!intersects(result.get("company-contains:s0"), result.get("company-contains:t0"), result.get("facility-supports:s0"), result.get("facility-supports:t0")));
});

test("a lone diagonal link stays at the midpoint on every side", () => {
	for (const [side, otherSide, far] of [
		["p-top", "p-bottom", { x: 1500, y: -500 }],
		["p-bottom", "p-top", { x: -1500, y: 500 }],
		["p-left", "p-right", { x: -800, y: 1200 }],
		["p-right", "p-left", { x: 800, y: -1200 }]
	]) {
		const requests = pair("diagonal", "hub", "far", side, otherSide);
		const result = ports.arrangeConnectionPorts({ hub: { x: 0, y: 0 }, far }, requests);
		const point = result.get("diagonal:s0");
		if (side === "p-top" || side === "p-bottom") assert.equal(point.x, layout.NODE_WIDTH / 2);
		else assert.equal(point.y, layout.NODE_HEIGHT / 2);
	}
});

test("mixed relation groups occupy a centered interval with room between groups", () => {
	const positions = { hub: { x: 100, y: 100 }, a: { x: -1200, y: -400 }, b: { x: 1600, y: -600 }, c: { x: 2500, y: -400 } };
	const requests = [...pair("a", "hub", "a", "p-top", "p-bottom"), ...pair("b", "hub", "b", "p-top", "p-bottom", 3), ...pair("c", "hub", "c", "p-top", "p-bottom", 2)];
	const result = ports.arrangeConnectionPorts(positions, requests);
	const local = requests.filter(r => r.objectId === "hub").map(r => r.portIds.map(id => result.get(id).x).sort((a, b) => a - b)).sort((a, b) => a[0] - b[0]);
	const left = local[0][0], right = local.at(-1).at(-1);
	assert.equal((left + right) / 2, positions.hub.x + layout.NODE_WIDTH / 2);
	assert(left >= positions.hub.x + 20 && right <= positions.hub.x + layout.NODE_WIDTH - 20);
	for (let i = 1; i < local.length; i++) assert(local[i][0] - local[i - 1].at(-1) >= 20);
	assert.equal(new Set(local.flat()).size, local.flat().length);
});

test("busy sides expand outwards instead of stacking all connections at the midpoint", () => {
	function arrange(count) {
		const positions = { hub: { x: 0, y: 0 } }, requests = [];
		for (let i = 0; i < count; i++) {
			positions["n" + i] = { x: 3000 + i * 100, y: 500 };
			requests.push(...pair("r" + i, "hub", "n" + i, "p-bottom", "p-top"));
		}
		const result = ports.arrangeConnectionPorts(positions, requests);
		return requests.filter(r => r.objectId === "hub").map(r => result.get(r.portIds[0]).x).sort((a, b) => a - b);
	}
	const light = arrange(3), busy = arrange(10);
	assert.equal((light[0] + light.at(-1)) / 2, layout.NODE_WIDTH / 2);
	assert(light[0] >= layout.NODE_WIDTH / 2 - 45 && light.at(-1) <= layout.NODE_WIDTH / 2 + 45);
	assert(busy.at(-1) - busy[0] > 150);
	assert(busy[0] >= 20 - 1e-7 && busy.at(-1) <= layout.NODE_WIDTH - 20 + 1e-7);
	assert.equal(new Set(busy).size, busy.length);
});
