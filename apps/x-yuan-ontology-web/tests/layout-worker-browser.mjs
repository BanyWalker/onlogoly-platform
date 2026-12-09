// Read-only integration check against the running model; all API writes are blocked.
import assert from "node:assert/strict";
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const browser = await chromium.launch({ channel: "chrome", headless: true });
const page = await browser.newPage({ viewport: { width: 1720, height: 1100 } });
page.setDefaultTimeout(30000);
const errors = [];
const writes = [];
page.on("pageerror", error => errors.push(error.message));
await page.route("**/api/**", route => {
	if (route.request().method() === "GET") return route.continue();
	if (route.request().method() === "PUT" && route.request().url().includes("/object-model/layout")) {
		writes.push(route.request().postDataJSON());
		return route.fulfill({ json: { requestId: "layout-test", data: { layoutRevision: Number(route.request().headers()["if-match"]) + 1 } } });
	}
	return route.abort();
});
await page.addInitScript(() => {
	const NativeWorker = window.Worker;
	window.layoutRequests = 0;
	window.Worker = class extends NativeWorker {
		postMessage(...args) { window.layoutRequests++; return super.postMessage(...args); }
		set onmessage(listener) { super.onmessage = event => setTimeout(() => listener(event), 1500); }
	};
});
const root = () => document.querySelector(".object-model-page").__vueParentComponent.setupState;
const source = root.toString();
try {
	await page.goto(`${process.env.LAYOUT_TEST_URL || "http://127.0.0.1:5174"}/object-model`);
	await page.waitForFunction(() => window.layoutRequests > 0 && document.querySelectorAll(".x6-node").length > 0);
	// Simulate a drag starting and updating an in-memory position while the Worker is still running.
	const moved = await page.evaluate(source => {
		const state = (0, eval)(`(${source})`)();
		state.preserveBusinessLayout();
		const object = state.canvasObjects[0];
		object.layout = { x: object.layout.x + 123, y: object.layout.y + 77 };
		return { id: object.id, ...object.layout };
	}, source);
	await page.waitForTimeout(1900);
	assert.deepEqual(await page.evaluate(({ source, id }) => {
		const state = (0, eval)(`(${source})`)();
		return { id, ...state.store.objects.find(object => object.id === id).layout };
	}, { source, id: moved.id }), moved, "a delayed automatic layout must not overwrite a user move");
	await page.evaluate(source => { (0, eval)(`(${source})`)().modelView = "concrete"; }, source);
	await page.waitForFunction(() => window.layoutRequests >= 2);
	await page.waitForFunction(source => !(0, eval)(`(${source})`)().layoutCalculating, source);
	await page.evaluate(source => { (0, eval)(`(${source})`)().modelView = "business"; }, source);
	await page.waitForFunction(source => (0, eval)(`(${source})`)().modelView === "business", source);
	assert.deepEqual(await page.evaluate(({ source, id }) => {
		const state = (0, eval)(`(${source})`)();
		return { id, ...state.store.objects.find(object => object.id === id).layout };
	}, { source, id: moved.id }), moved, "returning to the main graph must preserve the move");
	await page.evaluate(source => { (0, eval)(`(${source})`)().modelView = "concrete"; }, source);
	await page.waitForFunction(source => !(0, eval)(`(${source})`)().layoutCalculating, source);
	assert.equal(await page.evaluate(() => window.layoutRequests), 2, "the concrete view should reuse its cached layout");
	await page.evaluate(source => { (0, eval)(`(${source})`)().modelView = "business"; }, source);
	await page.waitForFunction(source => (0, eval)(`(${source})`)().modelView === "business", source);
	await page.evaluate(source => (0, eval)(`(${source})`)().handleLayoutCommand("vertical"), source);
	assert.equal(writes.length, 1, "manual layout must persist the calculated positions");
	await page.evaluate(source => (0, eval)(`(${source})`)().store.undoLayout(), source);
	assert.equal(writes.length, 2, "manual layout remains undoable");
	assert.deepEqual(errors, []);
	console.log("PASS: worker cancellation, view changes, cached layout, manual layout and undo");
} finally { await browser.close(); }
