// Read live facts and use an in-memory crossing fixture. Never write workspace data.
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const output = resolve(process.env.EDGE_VISIBILITY_OUTPUT || "../../../tool-results/instance-edge-visibility-20261207");
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ channel: "chrome", headless: true });
const page = await browser.newPage({ viewport: { width: 1840, height: 1120 } });
page.setDefaultTimeout(15000);
const errors = [], writes = [], checks = [];
page.on("pageerror", error => errors.push(error.message));
await page.route("**/api/**", route => {
	if (route.request().method() === "GET") return route.continue();
	writes.push(route.request().url());
	return route.abort();
});
async function idle() {
	await page.waitForFunction(() => {
		const graph = document.querySelector(".object-canvas")?.__vueParentComponent.setupState.graph;
		const queue = graph?.renderer.schedule.queue;
		return graph?.getNodes().length && queue && !queue.isFlushing && !queue.isFlushPending && !queue.queue.length && graph.getEdges().every(edge => graph.findViewByCell(edge)?.routePoints);
	});
	await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}
async function snapshot() {
	await idle();
	return page.evaluate(() => {
		const graph = document.querySelector(".object-canvas").__vueParentComponent.setupState.graph;
		return graph.getEdges().map(edge => {
			const line = graph.findViewByCell(edge).findOne("line");
			return { id: edge.id, ...edge.getData(), opacity: Number(line.getAttribute("opacity")), color: line.getAttribute("stroke"), zIndex: edge.getZIndex() };
		});
	});
}
const base = process.env.EDGE_VISIBILITY_URL || "http://127.0.0.1:5174";
try {
	await page.goto(`${base}/object-instance-modeling`, { waitUntil: "networkidle" });
	await idle();
	await page.mouse.move(1, 1);
	await page.evaluate(() => document.querySelector(".object-canvas").__vueParentComponent.setupState.graph.trigger("blank:click"));
	const facts = await snapshot();
	assert(facts.every(edge => edge.opacity >= 0.6), "all ordinary instance connections must remain visible, including card crossings");
	checks.push({ name: "live instance connections", edges: facts.length, crossings: facts.filter(edge => edge.crossedNodeIds.length).length });
	await page.screenshot({ path: resolve(output, "after.png") });

	const object = (id, x, y) => ({ id, name: id, domainId: "demo", identityAttrNames: [], completeness: "draft", status: "active", revision: 1, layout: { x, y } });
	const fixture = {
		layoutRevision: 1, domains: [{ domainId: "demo", name: "Test", color: "#38A6F2" }],
		objects: [object("source", 100, 100), object("blocker", 430, 250), object("target", 760, 400)],
		relations: [{ id: "connection", name: "connection", sourceType: "source", targetType: "target", sourceCardinality: { min: 0, max: "N" }, targetCardinality: { min: 0, max: "N" }, compositionKind: "Association", status: "active", revision: 1 }]
	};
	await page.route("**/api/v1/object-model/graph*", route => route.fulfill({ json: { requestId: "edge-visibility-test", data: fixture } }));
	await page.goto(`${base}/object-model`, { waitUntil: "networkidle" });
	await idle();
	// The workbench initially arranges a new topology. Move the fixture locally
	// to reproduce a through-line without persisting any layout operation.
	await page.evaluate(objects => {
		const component = document.querySelector(".object-canvas").__vueParentComponent;
		const graph = component.setupState.graph, blocker = graph.getCellById("blocker");
		graph.trigger("node:mousedown", { node: blocker, e: { button: 0 } });
		for (const object of objects) graph.getCellById(object.id).setPosition(object.layout.x, object.layout.y);
		graph.trigger("node:moving", { node: blocker });
		component.exposed.zoomToFit();
	}, fixture.objects);
	const [crossing] = await snapshot();
	assert.deepEqual(crossing.crossedNodeIds, ["blocker"]);
	assert(crossing.opacity >= 0.6, "an intervening card must not fade the visible segments of the entire line");
	await page.screenshot({ path: resolve(output, "crossing-default.png") });
	await page.evaluate(() => {
		const graph = document.querySelector(".object-canvas").__vueParentComponent.setupState.graph;
		graph.trigger("node:mouseenter", { node: graph.getCellById("source") });
	});
	const [focused] = await snapshot();
	assert(focused.opacity > crossing.opacity);
	assert(focused.zIndex > 10, "focus reveals the continuous path above the intervening card");
	await page.evaluate(() => {
		const graph = document.querySelector(".object-canvas").__vueParentComponent.setupState.graph;
		graph.trigger("node:mouseleave", { node: graph.getCellById("source") });
	});
	assert.equal((await snapshot())[0].opacity, crossing.opacity, "ending focus restores a readable ordinary connection");
	checks.push({ name: "crossing default, focused and restored", defaultOpacity: crossing.opacity, focusedOpacity: focused.opacity });
	assert.deepEqual(errors, []);
	assert.deepEqual(writes, []);
	await writeFile(resolve(output, "browser-verification.json"), JSON.stringify({ status: "PASS", checks, errors, writes }, null, 2));
	console.log(JSON.stringify({ status: "PASS", checks }));
} finally {
	await browser.close();
}
