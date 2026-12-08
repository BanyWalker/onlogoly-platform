import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createServer } from "vite";

let server, visibility;
before(async () => {
	server = await createServer({ server: { middlewareMode: true, hmr: false }, optimizeDeps: { noDiscovery: true, include: [] }, appType: "custom" });
	visibility = await server.ssrLoadModule("/src/modules/object-model/canvas-visibility.ts");
});
after(async () => { await server?.close(); });

test("crossing detection finds horizontal, vertical and diagonal card intersections", () => {
	const positions = { source: { x: 0, y: 0 }, blocker: { x: 330, y: 0 }, target: { x: 660, y: 0 } };
	assert.deepEqual(visibility.crossedNodeIds("source", "target", [{ x: 250, y: 56 }, { x: 660, y: 56 }], positions), ["blocker"]);
	assert.deepEqual(visibility.crossedNodeIds("a", "b", [{ x: 400, y: -100 }, { x: 400, y: 200 }], positions), ["blocker"]);
	assert.deepEqual(visibility.crossedNodeIds("a", "b", [{ x: 300, y: -30 }, { x: 600, y: 150 }], positions), ["blocker"]);
});

test("card endpoints, tangencies and nearby lines are not detected as crossings", () => {
	const positions = { a: { x: 0, y: 0 }, b: { x: 330, y: 0 } };
	assert.deepEqual(visibility.crossedNodeIds("a", "b", [{ x: 250, y: 56 }, { x: 330, y: 56 }], positions), []);
	assert.deepEqual(visibility.crossedNodeIds("source", "target", [{ x: -100, y: 0 }, { x: 700, y: 0 }], positions), []);
	assert.deepEqual(visibility.crossedNodeIds("source", "target", [{ x: -100, y: -10 }, { x: 700, y: -10 }], positions), []);
});

test("ordinary connections stay readable and focus highlights both the stroke and arrowhead", () => {
	const normal = visibility.relationVisibility(false, false, false);
	assert(normal.opacity >= 0.6);
	assert.equal(normal.strokeOpacity, 1, "whole-element opacity fades both the stroke and arrowhead exactly once");
	assert.equal(visibility.relationVisibility(false, true, false).opacity, 0.95);
	assert.equal(visibility.relationVisibility(true, false, true).opacity, 0.95);
	assert.deepEqual(visibility.nodeVisibility(false, false), { body: 1, text: 1, metadata: 1, chip: 1 });
	assert.deepEqual(visibility.nodeVisibility(true, false), { body: 1, text: 1, metadata: 1, chip: 1 });
});

test("unrelated cards fade only during focus, and return to full readability when focus ends", () => {
	assert(visibility.relationVisibility(false, false, true).opacity < visibility.relationVisibility(false, false, false).opacity);
	const dimmed = visibility.nodeVisibility(false, true);
	const restored = visibility.nodeVisibility(false, false);
	for (const field of ["body", "text", "metadata", "chip"]) {
		assert(dimmed[field] < restored[field]);
		assert.equal(restored[field], 1);
	}
	assert.deepEqual(visibility.nodeVisibility(true, true), restored, "focus takes precedence over dimming");
	assert.equal(visibility.nodeVisibility(false, false, true).body, 0.45);
});
