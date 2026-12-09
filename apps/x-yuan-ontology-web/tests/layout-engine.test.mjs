import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createServer } from "vite";

let server, layout, engine;
before(async () => {
	server = await createServer({ server: { middlewareMode: true, hmr: false }, optimizeDeps: { noDiscovery: true, include: [] }, appType: "custom" });
	layout = await server.ssrLoadModule("/src/modules/object-model/canvas-layout.ts");
	engine = await server.ssrLoadModule("/src/modules/object-model/layout-engine.ts");
});
after(async () => { await server?.close(); });

const object = (id, domainId = "A", x = 10, y = 20) => ({ id, domainId, layout: { x, y } });
const relation = (sourceType, targetType) => ({ id: `${sourceType}-${targetType}`, sourceType, targetType, status: "active" });
function fakeWorker() {
	return {
		calls: 0,
		postMessage(request) {
			this.calls++;
			queueMicrotask(() => this.onmessage({ data: { id: request.id, positions: layout.relationshipLayout(request.objects, request.relations, request.direction) } }));
		},
		terminate() {}
	};
}

test("cache and in-flight requests reuse relative positions without changing layout results", async () => {
	const worker = fakeWorker(), service = engine.createLayoutEngine(() => worker);
	const objects = [object("a"), object("b"), object("c", "B")], relations = [relation("a", "b")];
	const [first, concurrent] = await Promise.all([service.layout(objects, relations, "horizontal"), service.layout(objects, relations, "horizontal")]);
	assert.deepEqual(first, layout.relationshipLayout(objects, relations, "horizontal"));
	assert.deepEqual(concurrent, first);
	assert.equal(worker.calls, 1);
	const moved = objects.map(item => ({ ...item, layout: { x: item.layout.x + 100, y: item.layout.y + 50 } }));
	assert.deepEqual(await service.layout(moved.reverse(), relations, "horizontal"), layout.relationshipLayout(moved, relations, "horizontal"));
	assert.equal(worker.calls, 1);
	await service.layout(objects, relations, "vertical");
	await service.layout(objects.map(item => item.id === "a" ? { ...item, domainId: "B" } : item), relations, "horizontal");
	await service.layout(objects, [...relations, relation("b", "c")], "horizontal");
	assert.equal(worker.calls, 4);
});

test("worker failure falls back to the same layout and remains usable", async () => {
	let attempts = 0;
	const service = engine.createLayoutEngine(() => { attempts++; throw new Error("worker unavailable"); });
	const objects = [object("a"), object("b")], relations = [relation("a", "b")];
	assert.deepEqual(await service.layout(objects, relations, "horizontal"), layout.relationshipLayout(objects, relations, "horizontal"));
	assert.deepEqual(await service.layout(objects, relations, "vertical"), layout.relationshipLayout(objects, relations, "vertical"));
	assert.equal(attempts, 1);
});
