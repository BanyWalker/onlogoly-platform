import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { after, before, test } from "node:test";
import { createServer } from "vite";

let server, hierarchy, useStore, api, createPinia;
before(async () => {
	server = await createServer({ server: { middlewareMode: true, hmr: false }, optimizeDeps: { noDiscovery: true, include: [] }, appType: "custom" });
	hierarchy = await server.ssrLoadModule("/src/modules/object-model/type-hierarchy.ts");
	useStore = (await server.ssrLoadModule("/src/modules/object-model/store.ts")).useObjectModelStore;
	api = (await server.ssrLoadModule("/src/modules/object-model/api.ts")).objectModelApi;
	createPinia = (await server.ssrLoadModule("pinia")).createPinia;
});
after(async () => { await server?.close(); });

function assertReachable(layout) {
	for (const node of layout.nodes) {
		assert(node.y >= 24 && node.x >= 24);
		assert(node.y + node.height + 24 <= layout.height);
		assert(node.x + hierarchy.TYPE_NODE_WIDTH + 24 <= layout.width);
	}
	for (let a = 0; a < layout.nodes.length; a++) for (let b = a + 1; b < layout.nodes.length; b++) {
		const left = layout.nodes[a], right = layout.nodes[b];
		assert(left.x + hierarchy.TYPE_NODE_WIDTH <= right.x || right.x + hierarchy.TYPE_NODE_WIDTH <= left.x || left.y + left.height <= right.y || right.y + right.height <= left.y, `${left.id} overlaps ${right.id}`);
	}
}

test("all company types and inheritance edges stay reachable without card overlap", async () => {
	const model = JSON.parse(await readFile(new URL("../../../ontology/model-packages/company/company-abstract.v0.9.json", import.meta.url), "utf8"));
	const layout = hierarchy.typeHierarchyLayout(model.objects);
	assert.equal(layout.nodes.length, 44);
	assert.equal(layout.edges.length, 27);
	assert.equal(new Set(layout.nodes.map(node => node.id)).size, 44);
	assertReachable(layout);
});

test("wrapped long labels enlarge their subtree rather than clipping text or later families", () => {
	const layout = hierarchy.typeHierarchyLayout([
		{ id: "parent", name: "很长的抽象类型名称".repeat(14) },
		{ id: "child", name: "子类型", parentTypeId: "parent" },
		{ id: "long-identifier-".repeat(9), name: "独立类型" }
	]);
	assert(layout.nodes.find(node => node.id === "parent").height > 88);
	assertReachable(layout);
	assert.equal(layout.edges.length, 1);
});

test("orphan and cyclic input cannot hide types or loop forever", () => {
	const layout = hierarchy.typeHierarchyLayout([{ id: "a", name: "A", parentTypeId: "b" }, { id: "b", name: "B", parentTypeId: "a" }, { id: "orphan", name: "Orphan", parentTypeId: "missing" }]);
	assert.equal(new Set(layout.nodes.map(node => node.id)).size, 3);
	assertReachable(layout);
});

function storeFor(t) {
	const originalObject = api.fetchObjectType, originalRelation = api.fetchRelation;
	t.after(() => { api.fetchObjectType = originalObject; api.fetchRelation = originalRelation; });
	return useStore(createPinia());
}

test("closing the definition drawer preserves the selected type", async t => {
	const store = storeFor(t);
	api.fetchObjectType = async id => ({ id, name: id });
	await store.openObject("abstract-a");
	store.closeDrawer();
	assert.equal(store.selectedObjectId, "abstract-a");
	assert.equal(store.currentObject, null);
	assert.equal(store.drawerVisible, false);
});

test("rapid type selection is immediate and a slower response cannot replace the latest type", async t => {
	const store = storeFor(t), pending = {};
	api.fetchObjectType = id => new Promise(resolve => { pending[id] = resolve; });
	const first = store.openObject("abstract-a"), latest = store.openObject("abstract-b");
	assert.equal(store.selectedObjectId, "abstract-b");
	pending["abstract-b"]({ id: "abstract-b" }); await latest;
	pending["abstract-a"]({ id: "abstract-a" }); await first;
	assert.equal(store.currentObject.id, "abstract-b");
	assert.equal(store.selectedObjectId, "abstract-b");
});

test("closing during a type request cannot reopen the drawer later", async t => {
	const store = storeFor(t); let resolve;
	api.fetchObjectType = () => new Promise(done => { resolve = done; });
	const pending = store.openObject("abstract-a");
	store.closeDrawer(); resolve({ id: "abstract-a" }); await pending;
	assert.equal(store.drawerVisible, false);
	assert.equal(store.currentObject, null);
	assert.equal(store.selectedObjectId, "abstract-a");
});

test("creating a new type clears the old selection and discards a pending definition", async t => {
	const store = storeFor(t); let resolve;
	api.fetchObjectType = () => new Promise(done => { resolve = done; });
	const pending = store.openObject("abstract-a"); store.startCreateObject();
	resolve({ id: "abstract-a" }); await pending;
	assert.equal(store.selectedObjectId, "");
	assert.equal(store.drawerMode, "create-object");
	assert.equal(store.currentObject, null);
});

test("a pending relation response cannot override a newer type selection", async t => {
	const store = storeFor(t); let resolve;
	api.fetchRelation = () => new Promise(done => { resolve = done; });
	api.fetchObjectType = async id => ({ id });
	const previous = store.openRelation("old-link"); await store.openObject("abstract-b");
	resolve({ id: "old-link" }); await previous;
	assert.equal(store.drawerMode, "object");
	assert.equal(store.currentObject.id, "abstract-b");
	assert.equal(store.currentRelation, null);
});
