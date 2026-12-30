// Run on a local workspace that includes the starter temporal plans. No saves.
import assert from "node:assert/strict";

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const browser = await chromium.launch({ channel: "chrome", headless: true });
const base = process.env.FACT_TEST_URL || "http://127.0.0.1:5174";
const page = await browser.newPage({ viewport: { width: 1480, height: 940 } });
const errors = [];
const writes = [];
page.on("pageerror", error => errors.push(error.message));
page.on("request", req => {
	if (req.method() !== "GET" && req.url().includes("/facts/temporal")) writes.push(req.url());
});
const dialog = page.locator(".ts-dialog:visible").last();
const click = text => dialog.getByText(text, { exact: true }).last().click();
try {
	await page.goto(base + "/object-model");
	const trigger = page.locator(".ctff-topbar-actions > .ts-trigger");
	await trigger.waitFor();
	assert.equal(await trigger.innerText(), "时序配置");
	assert.equal(await page.getByText("时序配置", { exact: true }).count(), 1);
	await trigger.click();
	await dialog.locator(".te-plan-row").first().waitFor();
	assert.deepEqual(await dialog.locator(".tl-tabs button").allTextContents(), ["时序方案", "方案关联"]);
	const selected = dialog.locator(".tl-option[aria-pressed=true]");
	assert.equal(await selected.count(), 1);
	await dialog.locator(".tl-option").nth(1).click();
	assert.equal(await selected.locator("b").innerText(), await dialog.locator(".te-name h3").innerText());
	const rows = dialog.locator(".te-field");
	await rows.first().click();
	await dialog.getByText("修改时间字段", { exact: true }).waitFor();
	await click("管理时间字段");
	assert.equal(await dialog.locator(".te-delete-field").count(), await rows.count());
	await click("返回方案");
	await click("修改时序方案");
	await dialog.locator(".pe-line").first().waitFor();
	await click("取消");
	await click("新建时序方案");
	await click("新建时间字段");
	assert.deepEqual(await dialog.getByLabel("时间类型", { exact: true }).locator("option").allTextContents(), [
		"日期",
		"日期和时间",
		"年月",
		"年份"
	]);
	await click("取消新建");
	await click("取消");
	await click("方案关联");
	const choices = dialog.locator("a.g7-row[href]");
	await choices.first().click();
	await dialog.getByLabel("时序方案", { exact: true }).waitFor();
	assert.equal(await dialog.getByText("新建并选用").count(), 0);
	await click("取消");
	await page.locator(".assign-plan").waitFor({ state: "detached" });
	await click("时序方案");
	for (const [width, height] of [
		[1280, 720],
		[980, 800],
		[1480, 940]
	]) {
		await page.setViewportSize({ width, height });
		await page.waitForTimeout(250);
		const rect = await dialog.boundingBox();
		assert.ok(rect && rect.x >= -1 && rect.y >= -1 && rect.x + rect.width <= width + 1 && rect.y + rect.height <= height + 1);
		assert.ok(await dialog.locator(".ts-footer").getByText("新建时序方案").isVisible());
	}
	await click("操作日志");
	await page.getByLabel("搜索操作日志").waitFor();
	await page.locator(".te-audit .el-dialog__footer button").click();
	await page.locator(".te-audit:visible").waitFor({ state: "hidden" });
	await click("关闭");
	await page.goto(base + "/object-instance-modeling");
	await page.locator(".ctff-topbar-actions").waitFor();
	assert.equal(await page.locator(".ctff-topbar-actions .ts-trigger").count(), 0);
	assert.deepEqual(writes, []);
	assert.deepEqual(errors, []);
	console.log("Temporal navigation, selection, dialogs and responsive layout passed");
} finally {
	await browser.close();
}
