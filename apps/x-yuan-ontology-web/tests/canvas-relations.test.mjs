import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createServer } from "vite";

let server, relations;
before(async () => {
	server = await createServer({ server: { middlewareMode: true, hmr: false }, optimizeDeps: { noDiscovery: true, include: [] }, appType: "custom" });
	relations = await server.ssrLoadModule("/src/modules/object-model/canvas-relations.ts");
});
after(async () => { await server?.close(); });
const edge = (id, sourceType = "a", targetType = "b", status = "active") => ({ id, name: id, sourceType, targetType, status });
const groups = items => relations.groupCanvasRelations(items, new Set(["a", "b", "c"]));

test("smart mode shows one to three independent relationships and bundles four or more", () => {
	for (let count = 1; count <= 8; count++) {
		const items = Array.from({ length: count }, (_, index) => edge(`relation-${index}`));
		const display = relations.displayCanvasRelations(groups(items), "auto");
		assert.equal(display.length, count < 4 ? count : 1);
		assert.equal(display[0].collapsed, count >= 4);
		assert.deepEqual(display.flatMap(item => item.relations.map(relation => relation.id)).sort(), items.map(item => item.id).sort());
	}
});

test("opposite directions, union targets and self relationships retain their own groups", () => {
	const grouped = groups([edge("union", "a", ["b", "c", "b"]), edge("forward"), edge("reverse", "b", "a"), edge("self1", "a", "a"), edge("self2", "a", "a")]);
	const display = relations.displayCanvasRelations(grouped, "overview");
	assert.equal(display.length, 4);
	assert.deepEqual(display.find(item => item.sourceType === "a" && item.targetType === "b").relations.map(item => item.id), ["forward", "union"]);
	assert.equal(display.find(item => item.sourceType === "b").collapsed, false);
	assert.equal(display.find(item => item.sourceType === item.targetType).collapsed, true);
	assert.equal(display.find(item => item.targetType === "c").relations[0].id, "union");
});

test("local expand and collapse affect only the requested direction and pair", () => {
	const grouped = groups([edge("f1"), edge("f2"), edge("r1", "b", "a"), edge("r2", "b", "a")]);
	const forward = grouped.find(item => item.sourceType === "a");
	let display = relations.displayCanvasRelations(grouped, "overview", { [forward.id]: true });
	assert.equal(display.length, 3);
	assert.equal(display.filter(item => item.collapsed).length, 1);
	display = relations.displayCanvasRelations(grouped, "expanded", { [forward.id]: false });
	assert.equal(display.length, 3);
	assert.equal(display.find(item => item.collapsed).groupId, forward.id);
});

test("deprecated relationships and hidden endpoints are excluded from counts", () => {
	const grouped = groups([edge("active"), edge("retired", "a", "b", "deprecated"), edge("missing-source", "missing"), edge("union", "a", ["b", "missing"])]);
	assert.equal(grouped.length, 1);
	assert.equal(grouped[0].relations.length, 2);
	assert.equal(relations.displayCanvasRelations(grouped, "auto").length, 2);
});

test("grouping is deterministic, ignores duplicate inputs and never changes definitions", () => {
	const items = [edge("second"), edge("first", "a", ["b", "c"]), edge("second")];
	const before = structuredClone(items);
	const grouped = groups(items);
	for (const mode of ["auto", "expanded", "overview"]) {
		assert.deepEqual(relations.displayCanvasRelations(grouped, mode), relations.displayCanvasRelations(groups([...items].reverse()), mode));
		assert.deepEqual(items, before);
		const display = relations.displayCanvasRelations(grouped, mode);
		assert.equal(new Set(display.map(item => item.id)).size, display.length);
	}
	assert.strictEqual(grouped[0].relations.find(item => item.id === "first"), items[1]);
});

test("pair and edge identities remain distinct when model identifiers contain separators", () => {
	const grouped = relations.groupCanvasRelations([edge("r:a", "a:b", "c"), edge("r:b", "a", "b:c")], new Set(["a:b", "c", "a", "b:c"]));
	assert.equal(grouped.length, 2);
	assert.equal(new Set(relations.displayCanvasRelations(grouped, "overview").map(item => item.id)).size, 2);
});
