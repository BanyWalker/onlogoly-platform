// Read the running topology and exercise local focus only. Block workspace writes.
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const output = resolve(process.env.HOVER_TEST_OUTPUT || "../../../tool-results/canvas-hover-20261213");
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ channel: "chrome", headless: true });
const page = await browser.newPage({ viewport: { width: 2264, height: 1167 } });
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
		return !document.querySelector('.fact-body[aria-busy="true"], .fact-canvas-host[aria-busy="true"]') && graph?.getNodes().length && queue && !queue.isFlushing && !queue.isFlushPending && !queue.queue.length && graph.getNodes().every(node => graph.findViewByCell(node)?.findOne("body")) && graph.getEdges().every(edge => graph.findViewByCell(edge)?.routePoints);
	});
	await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}

async function snapshot() {
	await idle();
	return page.evaluate(() => {
		const graph = document.querySelector(".object-canvas").__vueParentComponent.setupState.graph;
		return {
			nodes: graph.getNodes().map(node => ({ id: node.id, position: node.getPosition(), opacity: Number(graph.findViewByCell(node).findOne("body").getAttribute("opacity")) })),
			edges: graph.getEdges().map(edge => {
				const view = graph.findViewByCell(edge);
				// Arrow clipping can shift rendered text by a fraction of a pixel;
				// the assigned label positions must remain unchanged during focus.
				return { id: edge.id, source: edge.getSourceCellId(), target: edge.getTargetCellId(), opacity: Number(view.findOne("line").getAttribute("opacity")), labels: edge.getLabels().map(label => label.position) };
			})
		};
	});
}

function verifyFocus(state, origin) {
	const neighbors = new Set([origin]);
	for (const edge of state.edges) {
		const incident = edge.source === origin || edge.target === origin;
		assert.equal(edge.opacity, incident ? 0.95 : 0.08, `focus of ${edge.id}`);
		if (incident) { neighbors.add(edge.source); neighbors.add(edge.target); }
	}
	for (const node of state.nodes) assert.equal(node.opacity, neighbors.has(node.id) ? 1 : 0.24, `focus of ${node.id}`);
}

async function hover(id, entering = true) {
	return page.evaluate(({ id, entering }) => {
		const graph = document.querySelector(".object-canvas").__vueParentComponent.setupState.graph;
		const start = performance.now();
		graph.trigger(entering ? "node:mouseenter" : "node:mouseleave", { node: graph.getCellById(id) });
		return performance.now() - start;
	}, { id, entering });
}

try {
	await page.goto(`${process.env.HOVER_TEST_URL || "http://127.0.0.1:5174"}/object-instance-modeling`, { waitUntil: "networkidle" });
	await idle();
	await page.mouse.move(1, 1);
	const initial = await snapshot();
	assert(initial.nodes.length > 2 && initial.edges.length > 1, "a populated instance topology is required");
	const origin = initial.nodes.find(node => initial.edges.filter(edge => edge.source === node.id || edge.target === node.id).length === 2)?.id ?? initial.edges[0].source;
	const other = initial.edges.find(edge => edge.source !== origin && edge.target !== origin)?.source;
	assert(other, "a second neighborhood is required");
	await page.evaluate(id => document.querySelector(".object-canvas").__vueParentComponent.exposed.centerOn(id), origin);
	await page.locator(`.x6-node[data-cell-id="${origin}"] > rect`).first().hover();
	verifyFocus(await snapshot(), origin);
	await page.mouse.move(1, 1);
	assert.deepEqual(await snapshot(), initial, "real mouse leave restores the graph");
	await page.evaluate(() => { window.hoverPorts = [...document.querySelectorAll(".object-canvas .x6-port")]; });
	await hover(origin);
	verifyFocus(await snapshot(), origin);
	await page.screenshot({ path: resolve(output, "hover.png") });
	await hover(origin, false);
	assert.deepEqual(await snapshot(), initial, "leaving restores all styles, card coordinates and label positions");
	assert(await page.evaluate(() => window.hoverPorts.every(port => port.isConnected)), "hover must preserve real connection magnets");
	checks.push({ name: "direct neighborhood, restoration, stable labels and connection ports", nodes: initial.nodes.length, edges: initial.edges.length });

	await page.evaluate(id => document.querySelector(".object-canvas").__vueParentComponent.emit("selection-change", [id]), origin);
	const selected = await snapshot();
	verifyFocus(selected, origin);
	await hover(other);
	verifyFocus(await snapshot(), other);
	await hover(other, false);
	assert.deepEqual(await snapshot(), selected, "leaving hover restores the selected neighborhood");
	await page.evaluate(() => document.querySelector(".object-canvas").__vueParentComponent.emit("selection-change", []));
	await idle();
	checks.push({ name: "hover takes priority over selection and restores selection" });

	// Consecutive enter events reproduce rapid pointer changes without an idle frame.
	await page.evaluate(ids => {
		const graph = document.querySelector(".object-canvas").__vueParentComponent.setupState.graph;
		for (const id of ids) graph.trigger("node:mouseenter", { node: graph.getCellById(id) });
	}, [origin, other, origin, other]);
	verifyFocus(await snapshot(), other);
	await hover(other, false);
	assert.deepEqual(await snapshot(), initial);
	checks.push({ name: "rapid pointer changes show the last neighborhood" });

	const timings = [];
	for (let i = 0; i < 6; i++) {
		timings.push(await hover(origin));
		await idle();
		timings.push(await hover(origin, false));
		await idle();
	}
	const sorted = [...timings].sort((a, b) => a - b);
	const medianMs = sorted[Math.floor(sorted.length / 2)];
	assert(medianMs < Number(process.env.HOVER_BUDGET_MS || 50), `hover handler median ${medianMs.toFixed(1)} ms exceeds the response budget`);
	checks.push({ name: "hover handler response", medianMs, timings });

	await page.goto(`${process.env.HOVER_TEST_URL || "http://127.0.0.1:5174"}/object-model`, { waitUntil: "networkidle" });
	await idle();
	const query = await page.evaluate(() => document.querySelector(".object-canvas").__vueParentComponent.props.objects[0].name.slice(0, 2));
	await page.locator(".model-search input").fill(query);
	await idle();
	assert(await page.locator(".object-canvas .search-text-match").count(), "search must still annotate matching text");
	const searchState = await snapshot();
	const modelOrigin = searchState.edges[0].source;
	await hover(modelOrigin);
	verifyFocus(await snapshot(), modelOrigin);
	await hover(modelOrigin, false);
	assert.deepEqual(await snapshot(), searchState, "leaving hover restores search focus");
	assert(await page.locator(".object-canvas .search-text-match").count(), "hover preserves search annotations");
	await page.locator(".model-search input").fill("");
	await idle();
	assert.equal(await page.locator(".object-canvas .search-text-match").count(), 0, "clearing search removes annotations");
	checks.push({ name: "shared model canvas retains search annotations and restores search focus" });
	assert.deepEqual(errors, []);
	assert.deepEqual(writes, []);
	await writeFile(resolve(output, "verification.json"), JSON.stringify({ status: "PASS", checks, errors, writes }, null, 2));
	console.log(JSON.stringify({ status: "PASS", checks }, null, 2));
} catch (error) {
	await page.screenshot({ path: resolve(output, "failure.png") });
	throw error;
} finally {
	await browser.close();
}
