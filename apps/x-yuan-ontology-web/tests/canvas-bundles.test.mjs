import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createServer } from "vite";

let server, bundles;
before(async () => {
	server = await createServer({ server: { middlewareMode: true, hmr: false }, optimizeDeps: { noDiscovery: true, include: [] }, appType: "custom" });
	bundles = await server.ssrLoadModule("/src/modules/object-model/canvas-bundles.ts");
});
after(async () => { await server?.close(); });

test("multiple source endpoints converge outside the source, leaving most distance for one trunk", () => {
	const sources = [{ x: 250, y: 28 }, { x: 250, y: 56 }, { x: 250, y: 84 }], target = { x: 660, y: 56 };
	const original = structuredClone({ sources, target });
	const junction = bundles.bundleJunction(sources, target, "p-right");
	assert(junction.x > 250 && junction.x <= 264);
	assert.equal(junction.y, 56);
	assert(junction.x < target.x);
	assert.deepEqual({ sources, target }, original);
	assert.deepEqual(bundles.bundleJunction([...sources].reverse(), target, "p-right"), junction);
});

test("short, diagonal and reverse bundles never place the junction beyond the target", () => {
	for (const [sources, target, side] of [
		[[{ x: 250, y: 40 }, { x: 250, y: 72 }], { x: 290, y: 56 }, "p-right"],
		[[{ x: 250, y: 40 }, { x: 250, y: 72 }], { x: 500, y: 300 }, "p-right"],
		[[{ x: 660, y: 40 }, { x: 660, y: 72 }], { x: 250, y: 56 }, "p-left"]
	]) {
		const center = { x: sources[0].x, y: 56 }, junction = bundles.bundleJunction(sources, target, side);
		const total = Math.hypot(target.x - center.x, target.y - center.y);
		assert(Math.hypot(junction.x - center.x, junction.y - center.y) < total);
		assert(Math.hypot(junction.x - center.x, junction.y - center.y) <= 14.001);
		assert.equal(junction.y, center.y, "the compact junction leaves the source perpendicularly");
	}
});

test("same-type bundles retain a visible outside junction without creating another type", () => {
	const junction = bundles.bundleJunction([{ x: 100, y: 0 }, { x: 140, y: 0 }], { x: 120, y: 0 }, "p-top", true);
	assert.deepEqual(junction, { x: 120, y: -14 });
});

test("branch IDs remain distinct across direction and separator-containing identifiers", () => {
	const ids = [bundles.branchConnectionId("a:b", "c"), bundles.branchConnectionId("a", "b:c"), bundles.branchConnectionId("b:a", "c")];
	assert.equal(new Set(ids).size, 3);
	assert.notEqual(bundles.branchSourcePortId("bundle", "first"), bundles.branchSourcePortId("bundle", "second"));
});
