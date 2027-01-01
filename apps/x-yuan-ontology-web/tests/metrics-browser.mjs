// Run against any workspace. Block writes even if a button changes its default action.
import assert from "node:assert/strict";
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const browser = await chromium.launch({ channel: "chrome", headless: true });
const page = await browser.newPage();
const url = process.env.METRICS_URL || "http://127.0.0.1:5174";
const errors = [];
page.setDefaultTimeout(12000);
page.on("pageerror", error => errors.push(error.message));
await page.route("**/api/**", route => {
	if (route.request().method() === "GET") return route.continue();
	errors.push(route.request().url());
	return route.abort();
});
const panel = page.locator(".metric-viewport").first();
const button = action =>
	panel
		.locator('[data-do="' + action + '"]')
		.filter({ visible: true })
		.first();
try {
	await page.goto(url + "/metrics");
	await panel.locator(".catalog").waitFor();
	for (const width of [2299, 1440, 1280]) {
		await page.setViewportSize({ width, height: 900 });
		const outer = await page.locator(".ctff-workspace").boundingBox();
		const content = await panel.locator(".work").boundingBox();
		assert.ok(Math.abs(outer.width - content.width) < 2, "工作区有多余留白或溢出");
	}
	await button("filterCats").click();
	const dialog = panel.locator("#mc-categories");
	for (const [width, height] of [
		[2200, 1200],
		[1280, 720],
		[390, 750],
		[568, 320]
	]) {
		await page.setViewportSize({ width, height });
		await dialog.evaluate(d => {
			const nav = d.querySelector(".cat-nav");
			const items = d.querySelector(".cat-items");
			const top = query => d.querySelector(query).getBoundingClientRect().top;
			if (d.scrollHeight > d.clientHeight + 1 || d.scrollWidth > d.clientWidth + 1) throw Error("弹窗整体溢出");
			if (items.clientHeight < 60) throw Error("可见分类项区域过小");
			if (nav.clientHeight && nav.clientHeight !== items.clientHeight) throw Error("左右列表未对齐");
			const fixed = [".cat-head", ".filter-fields", ".cat-cap", ".cat-term-head", "#cat-current", ".cat-footer"];
			const before = fixed.map(top);
			nav.scrollTop = nav.scrollHeight;
			if (items.scrollTop) throw Error("维度列表带动了右侧分类");
			const left = nav.scrollTop;
			items.scrollTop = items.scrollHeight;
			if (nav.scrollTop !== left || fixed.some((q, i) => before[i] !== top(q))) throw Error("标题或操作区发生偏移");
			nav.scrollTop = items.scrollTop = 0;
		});
	}
	await page.setViewportSize({ width: 1440, height: 900 });
	await dialog.locator("#cat-query").fill("no-matching-category-" + Date.now());
	await dialog.locator(".empty").waitFor();
	await dialog.locator('[data-do="resetQuery"]').click();
	await page.keyboard.press("Escape");
	await dialog.waitFor({ state: "hidden" });
	const usage = panel.locator(".usage-row").filter({ hasText: "对象类型" }).getByText("查看关联", { exact: true }).first();
	if (await usage.count()) {
		await usage.click();
		await page.waitForURL("**/object-model?**");
		const params = new URL(page.url()).searchParams;
		const target = page.locator('.workbench .vertex.important[aria-pressed="true"]');
		const inspector = page.locator(".workbench .content > aside");
		await inspector.locator(".object-metrics li[aria-current]").waitFor();
		assert.equal(await target.getAttribute("data-object-id"), params.get("metricType"));
		assert.match(await inspector.locator(".details-tabs .is-active").first().innerText(), /指标/);
		assert.equal(await page.locator(".model-drawer:visible").count(), 0);
		const node = await target.boundingBox();
		const stage = await page.locator(".workbench .stage").boundingBox();
		const info = await inspector.boundingBox();
		assert.ok(node.x >= stage.x && node.x + node.width <= info.x, "指标所属节点被遮挡");
		assert.ok(node.y >= stage.y && node.y + node.height <= stage.y + stage.height, "指标所属节点不在画布内");
		await page.goto(url + "/metrics");
		await panel.locator(".catalog").waitFor();
	}
	await button("new").click();
	await panel.locator("[data-key=name]").fill("浏览器只读检查" + Date.now());
	await panel.locator("[data-key=desc]").fill("核对选填关联和公式交互");
	await button("next").click();
	await button("method:calc").click();
	for (const id of ["functions", "templates"]) {
		assert.equal(await button(id).getAttribute("aria-expanded"), "false");
		await button(id).click();
		assert.equal(await button(id).getAttribute("aria-expanded"), "true");
		await button(id).click();
		assert.equal(await button(id).getAttribute("aria-expanded"), "false");
	}
	await panel.locator(".fx-toolbar .fx-fn").first().hover();
	await panel.locator("#mc-fx-help").waitFor();
	await panel.locator(".fx-name").nth(0).fill("输入一");
	await panel.locator(".fx-name").nth(1).fill("输入二");
	await panel.locator("#fx-formula").fill("DIVIDE(A,B)");
	assert.ok(await button("save").isEnabled());
	await button("next").click();
	await button("selectTypes").click();
	await panel.locator("#td-search").waitFor();
	await button("relations").click();
	assert.deepEqual(errors, []);
	console.log("PASS  指标管理布局、公式说明与展开状态、可选关联、类型搜索");
} finally {
	await browser.close();
}
