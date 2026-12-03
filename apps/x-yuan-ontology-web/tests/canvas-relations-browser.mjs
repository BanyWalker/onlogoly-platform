// Run against the local UI. All model reads use a fixture; writes are intercepted.
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const output = resolve(process.env.RELATIONS_TEST_OUTPUT || "../../../tool-results/multi-relations-20261203");
await mkdir(output, { recursive: true });
const object = (id, name, x, y) => ({ id, name, domainId: "demo", identityAttrNames: ["编号"], completeness: "complete", status: "active", revision: 1, layout: { x, y } });
const relation = (id, name, sourceType = "a", targetType = "b") => ({ id, name, sourceType, targetType, sourceCardinality: { min: 0, max: "N" }, targetCardinality: { min: 0, max: "N" }, compositionKind: "Association", status: "active", revision: 1 });
const fixture = {
	layoutRevision: 1, domains: [{ domainId: "demo", name: "关系示例", color: "#38A6F2" }],
	objects: [object("a", "组织 A", 100, 100), object("b", "设施 B", 760, 100), object("c", "项目 C", 100, 480)],
	relations: [relation("manage", "管理"), relation("use", "使用"), relation("depend", "依赖"), relation("own", "持有"), relation("serve", "服务于", "b", "a"), relation("report", "上报给", "b", "a"), relation("build", "建设", "a", "c"), relation("parent", "上级", "c", "c"), relation("subordinate", "下级", "c", "c")]
};
const originalRelations = structuredClone(fixture.relations);
const browser = await chromium.launch({ channel: "chrome", headless: true });
const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
page.setDefaultTimeout(20000);
const errors = [], writes = [], detailReads = [], checks = [];
page.on("pageerror", error => errors.push(error.message));
await page.route("**/api/**", async route => {
	const request = route.request(), url = new URL(request.url());
	const respond = data => route.fulfill({ json: { requestId: "relations-browser", data } });
	if (request.method() !== "GET") {
		writes.push({ method: request.method(), path: url.pathname });
		if (request.method() === "PUT" && url.pathname.endsWith("/object-model/layout")) {
			const { positions } = request.postDataJSON();
			for (const item of fixture.objects) if (positions[item.id]) item.layout = positions[item.id];
			return respond({ layoutRevision: ++fixture.layoutRevision });
		}
		return route.fulfill({ status: 500, json: { message: "Test blocks model writes" } });
	}
	if (url.pathname.endsWith("/object-model/graph")) return respond(fixture);
	if (url.pathname.endsWith("/terminology/domains")) return respond({ items: [{ id: "demo", name: "关系示例", code: "DEMO" }] });
	if (url.pathname.includes("/relationships/")) {
		const id = decodeURIComponent(url.pathname.split("/").at(-1));
		detailReads.push(id);
		return respond({ ...fixture.relations.find(item => item.id === id), definition: "浏览器验证示例", domainId: "demo", termRefs: [] });
	}
	return route.continue();
});
async function snapshot() {
	await page.waitForFunction(() => {
		const state = document.querySelector(".object-canvas")?.__vueParentComponent.setupState;
		const queue = state?.graph?.renderer.schedule.queue;
		return queue && !queue.isFlushing && !queue.isFlushPending && !queue.queue.length;
	});
	return page.evaluate(() => {
		const component = document.querySelector(".object-canvas").__vueParentComponent;
		const state = component.setupState;
		return {
			edges: state.graph.getEdges().map(edge => ({ id: edge.id, source: edge.getSourceCellId(), target: edge.getTargetCellId(), ...edge.getData() })),
			positions: Object.fromEntries(state.graph.getNodes().map(node => [node.id, node.getPosition()])),
			zoom: state.graph.zoom(),
			relations: component.props.relations
		};
	});
}
async function edgeCount(expected) {
	await page.waitForFunction(count => document.querySelector(".object-canvas")?.__vueParentComponent.setupState.graph?.getEdges().length === count, expected);
	return snapshot();
}
async function mode(label, expected) {
	await page.locator(".relation-display-select .el-select__wrapper").click();
	await page.getByRole("option", { name: label, exact: true }).click();
	await page.getByRole("listbox").waitFor({ state: "hidden" });
	return edgeCount(expected);
}
async function clickBundle(source, target) {
	const state = await snapshot();
	const edge = state.edges.find(item => item.source === source && item.target === target && item.collapsed);
	assert(edge, `missing bundle ${source} → ${target}`);
	await page.locator(`[data-cell-id=${JSON.stringify(edge.id)}] .x6-edge-labels rect`).click();
	await page.getByRole("region", { name: "对象间关系列表" }).waitFor();
}
function verifyRoutes(state) {
	for (const edge of state.edges) {
		assert(edge.routePoints?.length >= 2, `missing route: ${edge.id}`);
		for (let index = 1; index < edge.routePoints.length; index++) {
			const a = edge.routePoints[index - 1], b = edge.routePoints[index];
			for (const position of Object.values(state.positions)) {
				const crosses = a.y === b.y ? a.y > position.y && a.y < position.y + 112 && Math.max(a.x, b.x) > position.x && Math.min(a.x, b.x) < position.x + 250 : a.x > position.x && a.x < position.x + 250 && Math.max(a.y, b.y) > position.y && Math.min(a.y, b.y) < position.y + 112;
				assert(!crosses, `${edge.id} crosses a card`);
			}
		}
	}
}
try {
	await page.goto(process.env.RELATIONS_TEST_URL || "http://127.0.0.1:5174/object-model");
	const initial = await edgeCount(6);
	assert.equal(initial.edges.filter(edge => edge.collapsed).length, 1);
	assert.equal(initial.edges.find(edge => edge.collapsed).labelText, "4 种关系");
	assert.equal(initial.edges.filter(edge => edge.source === "b" && edge.target === "a").length, 2);
	verifyRoutes(initial);
	checks.push("智能显示：四种同向关系聚合，反向关系与自关系独立显示");
	await clickBundle("a", "b");
	assert.equal(await page.locator(".relation-group-item").count(), 4);
	await page.screenshot({ path: resolve(output, "smart-group-list.png") });
	await page.getByRole("button", { name: "展开此组连线", exact: true }).click();
	const expanded = await edgeCount(9);
	verifyRoutes(expanded);
	assert.equal(new Set(expanded.edges.filter(edge => edge.source === "a" && edge.target === "b").map(edge => JSON.stringify(edge.routePoints))).size, 4);
	assert.deepEqual(expanded.positions, initial.positions);
	assert.equal(expanded.zoom, initial.zoom);
	await page.getByRole("button", { name: "折叠此组连线", exact: true }).click();
	await edgeCount(6);
	checks.push("当前组可以展开和重新折叠，保留节点位置、缩放和四条独立线路");
	await page.getByRole("button", { name: "关闭关系列表" }).click();
	await clickBundle("a", "b");
	await page.locator(".relation-group-item").filter({ hasText: "依赖" }).click();
	await page.getByText("关系配置 · 依赖", { exact: true }).waitFor();
	assert.deepEqual(detailReads, ["depend"]);
	assert.equal((await snapshot()).edges.find(edge => edge.collapsed).selected, true);
	await page.getByRole("button", { name: "关闭此对话框" }).click();
	checks.push("从聚合列表打开准确的关系配置，聚合线反映选中状态");
	const overview = await mode("总览聚合", 4);
	verifyRoutes(overview);
	assert.equal(overview.edges.filter(edge => edge.collapsed).length, 3);
	await clickBundle("c", "c");
	assert.equal(await page.locator(".relation-group-item").count(), 2);
	await page.keyboard.press("Escape");
	assert.equal(await page.locator(".relation-group-panel").count(), 0);
	await page.screenshot({ path: resolve(output, "overview.png") });
	const allExpanded = await mode("全部展开", 9);
	verifyRoutes(allExpanded);
	assert.equal(allExpanded.edges.filter(edge => edge.collapsed).length, 0);
	await page.screenshot({ path: resolve(output, "expanded.png") });
	checks.push("三种模式切换正常，自关系可聚合查看，Esc 关闭列表");
	await mode("智能显示", 6);
	await clickBundle("a", "b");
	await page.getByRole("button", { name: "关闭关系列表" }).click();
	// Real drag, with the layout request acknowledged only in memory.
	const card = await page.locator('[data-cell-id="a"] rect').first().boundingBox();
	await page.mouse.move(card.x + 100, card.y + 24);
	await page.mouse.down();
	await page.mouse.move(card.x + 125, card.y + 49, { steps: 8 });
	await page.mouse.up();
	await page.waitForFunction(() => !document.querySelector(".layout-history-actions button").disabled);
	const moved = await snapshot();
	assert.notDeepEqual(moved.positions.a, initial.positions.a);
	verifyRoutes(moved);
	await mode("全部展开", 9);
	assert.deepEqual((await snapshot()).positions, moved.positions);
	assert.deepEqual((await snapshot()).relations, originalRelations);
	assert.deepEqual(writes, [{ method: "PUT", path: "/api/v1/object-model/layout" }]);
	checks.push("拖动后重算聚合和展开线路；显示操作不写模型，布局写入仅在内存确认");
	await page.setViewportSize({ width: 1100, height: 800 });
	await mode("智能显示", 6);
	await clickBundle("a", "b");
	const panel = await page.locator(".relation-group-panel").boundingBox();
	assert(panel.x >= 0 && panel.x + panel.width <= 1100 && panel.y + panel.height <= 800);
	checks.push("窄窗口下列表保持在画布内");
	assert.deepEqual(errors, []);
	await writeFile(resolve(output, "browser-check.json"), JSON.stringify({ checks, errors, interceptedWrites: writes, detailReads }, null, 2));
	console.log(JSON.stringify({ checks, errors, interceptedWrites: writes }, null, 2));
}
catch (error) {
	await page.screenshot({ path: resolve(output, "failure.png") });
	throw error;
}
finally { await browser.close(); }
