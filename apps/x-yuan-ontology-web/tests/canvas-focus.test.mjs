import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createServer } from "vite";

let server, canvasFocus;
before(async () => {
	server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, optimizeDeps: { noDiscovery: true, include: [] }, appType: "custom" });
	({ canvasFocus } = await server.ssrLoadModule("/src/modules/object-model/canvas-focus.ts"));
});
after(async () => { await server?.close(); });

const connection = (id, sourceType, targetType, extra = {}) => ({ id, sourceType, targetType, ...extra });
const ids = new Set(["a", "b", "c", "d", "isolated"]);
const connections = [
	connection("out", "a", "b"), connection("in", "c", "a"),
	connection("branch-1", "a", "b", { bundleId: "bundle" }),
	connection("branch-2", "a", "b", { bundleId: "bundle" }),
	connection("trunk", "a", "b", { bundleId: "bundle" }),
	connection("self", "a", "a"), connection("other", "b", "d", { groupId: "pinned", relationIds: ["selected"] }),
	connection("hidden-target", "a", "hidden"), connection("hidden-source", "hidden", "a")
];

test("node hover highlights all visible incoming, outgoing, parallel and self connections, including bundle branches", () => {
	const focus = canvasFocus(ids, connections, { origins: [], hoveredNodeId: "a" });
	assert.deepEqual(focus.nodes, new Set(["a", "b", "c"]));
	assert.deepEqual(focus.edges, new Set(["out", "in", "branch-1", "branch-2", "trunk", "self"]));
	assert.equal(focus.active, true);
	assert.equal(focus.nodeHover, true);
});

test("hover takes priority over selection, search results, pinned groups and stale edge hover, then restores them", () => {
	const options = { origins: ["d"], activeGroupId: "pinned", selectedRelationId: "selected", hoveredBundleId: "bundle" };
	const focus = canvasFocus(ids, connections, { ...options, hoveredNodeId: "c" });
	assert.deepEqual(focus.nodes, new Set(["c", "a"]));
	assert.deepEqual(focus.edges, new Set(["in"]));
	const restored = canvasFocus(ids, connections, options);
	assert.deepEqual(restored.nodes, new Set(["d", "b", "a"]));
	assert.deepEqual(restored.edges, new Set(["branch-1", "branch-2", "trunk", "other"]));
	assert.equal(restored.nodeHover, false);
});

test("an isolated displayed node still highlights itself; hidden origins cannot dim the graph", () => {
	const isolated = canvasFocus(ids, connections, { origins: ["a"], hoveredNodeId: "isolated" });
	assert.deepEqual(isolated.nodes, new Set(["isolated"]));
	assert.equal(isolated.edges.size, 0);
	assert.equal(isolated.active, true);
	const hidden = canvasFocus(ids, connections, { origins: ["hidden"], hoveredNodeId: "removed" });
	assert.equal(hidden.nodes.size, 0);
	assert.equal(hidden.active, false);
});

test("visible union targets and opposite directions highlight independently without recursively including neighbors' connections", () => {
	const edges = [connection("a-b", "a", "b"), connection("a-c", "a", "c"), connection("b-a", "b", "a"), connection("c-d", "c", "d")];
	const focus = canvasFocus(ids, edges, { origins: [], hoveredNodeId: "a" });
	assert.deepEqual(focus.nodes, new Set(["a", "b", "c"]));
	assert.deepEqual(focus.edges, new Set(["a-b", "a-c", "b-a"]));
});

test("graph reload preserves automatic/manual local positions at the same revision while accepting fresh model fields", async () => {
	const { useObjectModelStore } = await server.ssrLoadModule("/src/modules/object-model/store.ts");
	const { objectModelApi } = await server.ssrLoadModule("/src/modules/object-model/api.ts");
	const { terminologyApi } = await server.ssrLoadModule("/src/modules/terminology/api.ts");
	const { createPinia } = await server.ssrLoadModule("pinia");
	const previousGraph = objectModelApi.fetchGraph, previousDomains = terminologyApi.domains;
	let revision = 3;
	try {
		objectModelApi.fetchGraph = async () => ({
			layoutRevision: revision, domains: [], relations: [],
			objects: [{ id: "a", name: "updated", layout: { x: 0, y: 0 } }, { id: "new", name: "new", layout: { x: 20, y: 30 } }]
		});
		terminologyApi.domains = async () => ({ items: [] });
		const store = useObjectModelStore(createPinia());
		store.layoutRevision = revision;
		store.objects = [{ id: "a", name: "old", layout: { x: 600, y: 300 } }];
		const command = { before: { a: { x: 100, y: 100 } }, after: { a: { x: 600, y: 300 } } };
		store.layoutUndoStack = [command];
		// A genuinely new object invalidates the old layout history.
		await store.loadGraph({ background: true });
		assert.equal(store.objects[0].name, "updated");
		assert.deepEqual(store.objects[0].layout, { x: 600, y: 300 });
		assert.deepEqual(store.objects[1].layout, { x: 20, y: 30 });
		assert.equal(store.layoutUndoStack.length, 0);
		store.layoutUndoStack = [command];
		const reference = store.objects;
		await store.loadGraph({ background: true });
		assert.equal(store.objects, reference, "unchanged reads must not rebuild the canvas");
		assert.equal(store.layoutUndoStack.length, 1);
		await store.loadGraph();
		assert.deepEqual(store.objects[0].layout, { x: 600, y: 300 });
		assert.equal(store.layoutUndoStack.length, 1);
		revision++;
		await store.loadGraph({ background: true });
		assert.equal(store.layoutRevision, revision);
		assert.deepEqual(store.objects[0].layout, { x: 0, y: 0 });
		assert.equal(store.layoutUndoStack.length, 0);
	} finally {
		objectModelApi.fetchGraph = previousGraph;
		terminologyApi.domains = previousDomains;
	}
});
