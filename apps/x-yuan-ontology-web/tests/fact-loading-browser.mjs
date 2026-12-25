// Read-only checks against the running instance graph.
import assert from "node:assert/strict";

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const browser = await chromium.launch({ channel: "chrome", headless: true });
const base = process.env.FACT_TEST_URL || "http://127.0.0.1:5174";
const page = await browser.newPage({ viewport: { width: 1700, height: 1100 } });
const checkCalls = [];
let holdGraph;
page.setDefaultTimeout(60000);
await page.addInitScript(() => {
	const NativeWorker = window.Worker;
	window.layoutRequests = 0;
	window.Worker = class extends NativeWorker {
		postMessage(...args) { window.layoutRequests++; return super.postMessage(...args); }
		set onmessage(listener) { super.onmessage = event => setTimeout(() => listener(event), 1000); }
	};
});
await page.route("**/api/**", async route => {
	if (route.request().method() === "POST" && route.request().url().includes("/facts/check")) {
		checkCalls.push({ busy: await page.locator(".fact-canvas-host").getAttribute("aria-busy"), revision: route.request().headers()["if-match"] });
		return route.fulfill({ json: { data: { checkedCount: 0, pendingReview: [], invalidRef: [] } } });
	}
	if (route.request().method() !== "GET") return route.abort();
	if (route.request().url().includes("/facts/graph")) {
		if (holdGraph) await holdGraph;
		else await new Promise(resolve => setTimeout(resolve, 2000));
	}
	return route.continue();
});
try {
	await page.goto(`${base}/object-instance-modeling?view=canvas`);
	const mask = page.locator(".fact-body > .el-loading-mask");
	await mask.waitFor({ state: "visible" });
	assert.match(await mask.innerText(), /正在加载实例和关系/);
	await page.waitForFunction(() => window.layoutRequests > 0);
	assert(await mask.isVisible(), "loading stays visible during automatic layout");
	await mask.waitFor({ state: "hidden" });
	await page.waitForFunction(() => {
		const canvas = document.querySelector(".object-canvas")?.getBoundingClientRect();
		return canvas && [...document.querySelectorAll(".object-canvas .x6-node")].some(node => {
			const rect = node.getBoundingClientRect();
			return rect.right > canvas.left && rect.left < canvas.right && rect.bottom > canvas.top && rect.top < canvas.bottom;
		});
	});
	const list = page.locator(".fact-type-scroll");
	await list.evaluate(element => { element.scrollTop = element.scrollHeight; });
	const item = list.locator(".fact-type-item").last();
	const importButton = page.locator(".fact-toolbar").getByRole("button", { name: "导入拓扑" });
	const toolbarButtons = ["导入拓扑", "新建实例", "连线", "一致性检查", "自动布局", "刷新", "操作记录"].map(name => page.locator(".fact-toolbar").getByRole("button", { name, exact: true }));
	const toolbarState = async () => Promise.all(toolbarButtons.map(button => button.evaluate(element => ({ disabled: element.disabled, x: element.getBoundingClientRect().x, y: element.getBoundingClientRect().y, width: element.getBoundingClientRect().width }))));
	const toolbarBefore = await toolbarState();
	assert(toolbarBefore.every(button => !button.disabled));
	assert(await importButton.isEnabled());
	const importBefore = await importButton.evaluate(element => ({ rect: element.getBoundingClientRect().toJSON(), color: getComputedStyle(element).backgroundColor }));
	await item.click();
	await page.locator(".fact-type-item.is-selected").waitFor();
	await page.waitForFunction(() => document.querySelector(".fact-canvas-host")?.getAttribute("aria-busy") === "true");
	assert.deepEqual(await toolbarState(), toolbarBefore, "refresh should neither disable nor move toolbar actions");
	assert(await importButton.isEnabled(), "filtering should not disable the import entry point");
	const importDuring = await importButton.evaluate(element => ({ rect: element.getBoundingClientRect().toJSON(), color: getComputedStyle(element).backgroundColor }));
	assert.deepEqual(importDuring, importBefore, "filtering should not move or recolor the import button");
	await importButton.click();
	const dialog = page.locator(".el-dialog:visible");
	await dialog.locator('input[type="file"]').setInputFiles({ name: "topology.json", mimeType: "application/json", buffer: Buffer.from("{}") });
	assert(await dialog.getByRole("button", { name: "校验并导入" }).isDisabled(), "import must wait for the active refresh");
	await page.waitForFunction(() => document.querySelector(".fact-canvas-host")?.getAttribute("aria-busy") === "false");
	assert(await dialog.getByRole("button", { name: "校验并导入" }).isEnabled());
	await dialog.getByRole("button", { name: "关闭", exact: true }).click();
	await page.locator(".fact-canvas-host > .el-loading-mask").waitFor({ state: "hidden" });
	const before = await item.evaluate(element => ({ y: element.getBoundingClientRect().y, scroll: element.closest(".fact-type-scroll").scrollTop, height: element.closest(".fact-type-scroll").clientHeight }));
	await item.click();
	await page.waitForFunction(() => !document.querySelector(".fact-type-item.is-selected"));
	const after = await item.evaluate(element => ({ y: element.getBoundingClientRect().y, scroll: element.closest(".fact-type-scroll").scrollTop, height: element.closest(".fact-type-scroll").clientHeight }));
	assert.deepEqual(after, before, "clearing the last selection must not move the list or change its viewport");
	assert(await page.locator(".fact-type-reset").isDisabled());
	assert.equal(await page.locator(".fact-body > .el-loading-mask").count(), 0, "filter refresh must not cover the type list");
	await page.waitForFunction(() => document.querySelector(".fact-canvas-host")?.getAttribute("aria-busy") === "true");
	await page.locator(".fact-toolbar").getByRole("button", { name: "新建实例" }).click();
	const drawer = page.locator(".fact-editor-drawer:visible");
	await drawer.waitFor();
	await drawer.getByRole("button", { name: "取消", exact: true }).click();
	await page.waitForFunction(() => document.querySelector(".fact-canvas-host")?.getAttribute("aria-busy") === "false");
	await page.locator(".fact-toolbar").getByRole("button", { name: "刷新", exact: true }).click();
	await page.waitForFunction(() => document.querySelector(".fact-canvas-host")?.getAttribute("aria-busy") === "true");
	const checkResponse = page.waitForResponse(response => response.url().includes("/facts/check"));
	await page.locator(".fact-toolbar").getByRole("button", { name: "一致性检查" }).click();
	assert.equal(checkCalls.length, 0, "consistency check must not write using a revision while refresh is pending");
	await checkResponse;
	assert.equal(checkCalls.length, 1);
	assert.equal(checkCalls[0].busy, "false", "consistency check runs after refresh completes");
	assert(checkCalls[0].revision, "consistency check sends a revision");
	await page.waitForFunction(() => document.querySelector(".fact-canvas-host")?.getAttribute("aria-busy") === "false");
	await page.locator(".fact-canvas-host > .el-loading-mask").waitFor({ state: "hidden" });
	const smallType = await list.locator(".fact-type-item").evaluateAll(elements => {
		const item = elements.find(element => {
			const count = Number(element.querySelector(".fact-type-count")?.textContent);
			return count >= 2 && count <= 5 && !element.querySelector(".fact-type-abstract");
		});
		return item?.getAttribute("data-type-id");
	});
	assert(smallType, "the live graph must have a small populated type for this check");
	await page.evaluate(() => {
		const store = document.querySelector(".object-fact-page").__vueParentComponent.setupState.store;
		const original = store.layout;
		window.layoutRuns = [];
		store.layout = direction => {
			window.layoutRuns.push({ direction, loading: store.loading, types: store.graph.nodes.map(node => node.objectTypeRef) });
			return original(direction);
		};
	});
	let releaseGraph;
	holdGraph = new Promise(resolve => { releaseGraph = resolve; });
	await list.locator(`[data-type-id="${smallType}"]`).click();
	await page.waitForFunction(() => document.querySelector(".fact-canvas-host")?.getAttribute("aria-busy") === "true");
	await page.locator(".fact-toolbar").getByRole("button", { name: "自动布局" }).click({ timeout: 5000 });
	await page.getByRole("menuitem", { name: "纵向布局" }).click({ timeout: 5000 });
	assert.equal(await page.evaluate(() => window.layoutRuns.length), 0, "layout must wait for the selected graph to load");
	holdGraph = undefined;
	releaseGraph();
	await page.waitForFunction(() => document.querySelector(".fact-canvas-host")?.getAttribute("aria-busy") === "false");
	await page.waitForFunction(() => window.layoutRuns.length === 1);
	const layoutRun = await page.evaluate(() => window.layoutRuns[0]);
	assert.equal(layoutRun.direction, "vertical");
	assert.equal(layoutRun.loading, false);
	assert(layoutRun.types.length >= 2 && layoutRun.types.every(type => type === smallType), "layout uses the newly filtered graph");
	const failure = await browser.newPage();
	await failure.route("**/api/**", route => {
		if (route.request().url().includes("/facts/graph")) return route.fulfill({ status: 503, json: {} });
		return route.request().method() === "GET" ? route.continue() : route.abort();
	});
	await failure.goto(`${base}/object-instance-modeling?view=canvas`);
	await failure.getByText("实例事实暂时无法加载").waitFor();
	assert.equal(await failure.locator(".fact-body").getAttribute("aria-busy"), "false");
	await failure.locator(".fact-body > .el-loading-mask").waitFor({ state: "hidden" });
	console.log("PASS: loading, visible graph after layout, and failure recovery");
} finally { await browser.close(); }
