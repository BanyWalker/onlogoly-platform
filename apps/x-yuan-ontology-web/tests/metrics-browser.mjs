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
