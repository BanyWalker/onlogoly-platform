// Exercise the running UI using its current model. Layout writes are intercepted
// in memory, so screenshots and interaction checks never alter the workspace.
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const output = resolve(process.env.LAYOUT_TEST_OUTPUT || "../../../tool-results/layout-readable-default-20261201");
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ channel: "chrome", headless: true });
const page = await browser.newPage({ viewport: { width: 2200, height: 1200 } });
page.setDefaultTimeout(20000);
const errors = [], writes = [], checks = [];
page.on("pageerror", error => errors.push(error.message));
await page.route("**/api/v1/object-model/layout", async route => {
	if (route.request().method() !== "PUT") return route.continue();
	writes.push(route.request().postDataJSON());
	const revision = Number(route.request().headers()["if-match"] || 1) + 1;
	return route.fulfill({ json: { requestId: "layout-browser", data: { layoutRevision: revision } } });
});
const state = () => document.querySelector(".object-canvas").__vueParentComponent.setupState;
const evaluate = fn => page.evaluate(fn, state.toString());
async function idle() {
	await page.waitForFunction(source => {
		const state = (0, eval)(`(${source})`)();
		const queue = state.graph?.renderer.schedule.queue;
		return queue && !queue.isFlushing && !queue.isFlushPending && !queue.queue.length;
	}, state.toString());
}
async function snapshot() {
	await idle();
	return evaluate(source => {
		const { graph } = (0, eval)(`(${source})`)();
		const labels = [...document.querySelectorAll(".x6-edge-labels")].filter(element => getComputedStyle(element).display !== "none");
		const cards = [...document.querySelectorAll(".x6-node")].map(element => element.querySelector("rect").getBoundingClientRect());
		const viewport = document.querySelector(".object-canvas").getBoundingClientRect();
		const visibleNodes = cards.filter(card => card.left >= viewport.left && card.right <= viewport.right && card.top >= viewport.top && card.bottom <= viewport.bottom).length;
		const labelBoxes = labels.map(element => element.getBoundingClientRect());
		const intersects = (a, b) => a.left + 2 < b.right && a.right - 2 > b.left && a.top + 2 < b.bottom && a.bottom - 2 > b.top;
		const footerOverlap = intersects(document.querySelector(".canvas-status-bar").getBoundingClientRect(), document.querySelector(".canvas-bottom-right").getBoundingClientRect());
		const cardLabelOverlaps = labelBoxes.filter(label => cards.some(card => intersects(label, card))).length;
		let labelOverlaps = 0;
		for (let i = 0; i < labelBoxes.length; i++) for (let j = i + 1; j < labelBoxes.length; j++) if (intersects(labelBoxes[i], labelBoxes[j])) labelOverlaps++;
		return {
			zoom: graph.zoom(), visibleNodes,
			positions: Object.fromEntries(graph.getNodes().map(node => [node.id, node.getPosition()])),
			edges: graph.getEdges().map(edge => ({ id: edge.id, source: edge.getSourceCellId(), target: edge.getTargetCellId(), points: edge.getData().routePoints })),
			labels: labels.length, cardLabelOverlaps, labelOverlaps, footerOverlap
		};
	});
}
async function layout(name) {
	if (name) {
		await page.locator(".layout-dropdown .el-dropdown__caret-button").click();
		await page.getByRole("menuitem", { name, exact: true }).click();
	}
	else await page.getByRole("button", { name: "自动布局", exact: true }).click();
	await page.waitForFunction(() => !document.querySelector(".layout-history-actions button").disabled && Number(document.querySelector(".zoom-input").value) >= 100);
	await idle();
}
async function setZoom(percent) {
	await page.locator(".zoom-input").fill(String(percent));
	await page.locator(".zoom-input").press("Enter");
	await idle();
}
function verifyRoutes(result) {
	let missing = 0;
	for (const edge of result.edges) {
		if (!edge.points) { missing++; continue; }
		for (let i = 1; i < edge.points.length; i++) {
			const a = edge.points[i - 1], b = edge.points[i];
			for (const [id, p] of Object.entries(result.positions)) {
				const hit = a.y === b.y
					? a.y > p.y + 0.1 && a.y < p.y + 111.9 && Math.max(a.x, b.x) > p.x + 0.1 && Math.min(a.x, b.x) < p.x + 249.9
					: a.x > p.x + 0.1 && a.x < p.x + 249.9 && Math.max(a.y, b.y) > p.y + 0.1 && Math.min(a.y, b.y) < p.y + 111.9;
				assert(!hit, `${edge.id} crosses ${id}`);
			}
		}
	}
	assert.equal(missing, 0, "every relationship has an obstacle-free route");
}
try {
	await page.goto((process.env.LAYOUT_TEST_URL || "http://127.0.0.1:5174") + "/object-model");
	await page.waitForFunction(() => document.querySelectorAll(".x6-node").length === 39);
	const initial = await snapshot();
	assert.equal(initial.zoom, 1, "initial navigation starts at readable scale");
	await layout();
	const compact = await snapshot();
	verifyRoutes(compact);
	assert.equal(compact.cardLabelOverlaps, 0, "overview labels never cover cards");
	assert.equal(compact.labelOverlaps, 0, "overview labels never overlap");
	assert.equal(compact.zoom, 1, "default layout keeps 100% zoom");
	assert.equal(compact.footerOverlap, false, "legend and navigation controls do not overlap");
	assert(compact.visibleNodes < 39, "readability takes priority over fitting the graph");
	await page.screenshot({ path: resolve(output, "horizontal-readable.png") });
	checks.push({ name: "default relationship clustering with readable zoom and panning", zoom: compact.zoom, edges: compact.edges.length });
	await page.getByRole("button", { name: "撤销", exact: true }).click();
	assert.deepEqual((await snapshot()).positions, initial.positions);
	await page.getByRole("button", { name: "重做", exact: true }).click();
	assert.deepEqual((await snapshot()).positions, compact.positions);
	checks.push({ name: "undo and redo restore exact positions" });
	await setZoom(50);
	assert.equal((await snapshot()).zoom, 0.5);
	await layout();
	assert.equal((await snapshot()).zoom, 1, "automatic layout restores readable zoom from overview");
	await setZoom(125);
	await layout();
	assert.equal((await snapshot()).zoom, 1.25, "automatic layout preserves a larger user zoom");
	await page.setViewportSize({ width: 1440, height: 900 });
	assert.equal((await snapshot()).zoom, 1.25, "window resizing does not refit the graph");
	assert.equal((await snapshot()).footerOverlap, false, "narrower windows keep the legend clear of controls");
	await page.setViewportSize({ width: 2200, height: 1200 });
	await setZoom(100);
	await page.getByRole("button", { name: "查看全图", exact: true }).click();
	const overview = await snapshot();
	assert(overview.zoom < 1, "only an explicit overview fits all nodes");
	assert.equal(overview.visibleNodes, 39);
	await page.getByRole("button", { name: "清晰视图", exact: true }).click();
	assert.equal((await snapshot()).zoom, 1);
	checks.push({ name: "initial, automatic and resize zoom favor readability; explicit overview remains available" });
	// Shift selection shows the neighborhood without opening the object drawer.
	await page.locator('[data-cell-id="OBJ-CO-V03-C1"] rect').first().click({ modifiers: ["Shift"] });
	await idle();
	const focused = await snapshot();
	assert(focused.labels > 0, "selected neighborhood reveals relationship names");
	assert.equal(focused.cardLabelOverlaps, 0, "focused labels never cover cards");
	assert.equal(focused.labelOverlaps, 0, "focused labels never overlap");
	await page.screenshot({ path: resolve(output, "company-neighborhood.png") });
	checks.push({ name: "selected node reveals relationships", labels: focused.labels });
	// Use a real drag; do not call the routing implementation from the test.
	await evaluate(source => (0, eval)(`(${source})`)().centerOn("OBJ-CO-V03-I1"));
	const card = await page.locator('[data-cell-id="OBJ-CO-V03-I1"] rect').first().boundingBox();
	const beforeDrag = await snapshot(), writesBeforeDrag = writes.length;
	await page.mouse.move(card.x + card.width / 2, card.y + card.height / 2);
	await page.mouse.down();
	await page.mouse.move(card.x + card.width / 2 + 30, card.y + card.height / 2 + 20, { steps: 8 });
	await page.mouse.up();
	await page.waitForFunction(() => !document.querySelector(".layout-history-actions button").disabled);
	const afterDrag = await snapshot();
	assert.notDeepEqual(afterDrag.positions["OBJ-CO-V03-I1"], beforeDrag.positions["OBJ-CO-V03-I1"]);
	assert.equal(writes.length, writesBeforeDrag + 1);
	verifyRoutes(afterDrag);
	checks.push({ name: "moving a card reroutes every affected track" });
	await page.locator(".model-search input").fill("证券");
	await idle();
	assert((await snapshot()).labels > 0);
	await page.locator(".model-search input").fill("");
	await evaluate(source => (0, eval)(`(${source})`)().emit("selection-change", []));
	await layout("横向布局");
	const horizontal = await snapshot();
	verifyRoutes(horizontal);
	await layout("纵向布局");
	const vertical = await snapshot();
	verifyRoutes(vertical);
	assert.equal(vertical.zoom, 1);
	const originX = Math.min(...Object.values(horizontal.positions).map(p => p.x));
	const originY = Math.min(...Object.values(horizontal.positions).map(p => p.y));
	for (const [id, point] of Object.entries(horizontal.positions)) {
		assert.equal((point.x - originX) / 354, (vertical.positions[id].y - originY) / 240);
		assert.equal((point.y - originY) / 240, (vertical.positions[id].x - originX) / 354);
	}
	await page.screenshot({ path: resolve(output, "vertical-readable.png") });
	await layout();
	assert.deepEqual((await snapshot()).positions, vertical.positions, "main button remembers the chosen orientation");
	checks.push({ name: "directions transpose one clustering result, avoid cards and preserve readable zoom" });
	assert.deepEqual(errors, []);
	console.log(JSON.stringify({ checks, errors, interceptedLayoutWrites: writes.length }, null, 2));
	await writeFile(resolve(output, "browser-check.json"), JSON.stringify({ checks, errors, interceptedLayoutWrites: writes.length, initialZoom: initial.zoom, compact }, null, 2));
}
finally { await browser.close(); }
