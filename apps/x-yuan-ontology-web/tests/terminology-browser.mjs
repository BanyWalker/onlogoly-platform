// Run against an isolated API workspace. PLAYWRIGHT_MODULE can point to an existing local installation.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const url = process.env.TERMINOLOGY_TEST_URL;
if (!url) throw new Error("Set TERMINOLOGY_TEST_URL to a Vite server connected to an isolated test workspace");
const output = process.env.TERMINOLOGY_TEST_OUTPUT || "../../.tmp/terminology-browser";
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ channel: "chrome", headless: true });
const stamp = String(Date.now());
const domainName = `测试领域${stamp}`,
	groupA = `词表A${stamp}`,
	groupB = `词表B${stamp}`,
	termName = `告警${stamp}`;
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
page.on("pageerror", error => errors.push(error.message));
const dialog = () => page.getByRole("dialog").filter({ visible: true });
const tab = async name => page.getByRole("tab", { name: new RegExp(`^${name}\\s*\\d*$`) }).click();
const fill = async (label, value) => dialog().getByRole("textbox", { name: label, exact: true }).fill(value);
const save = async () => {
	await dialog().getByRole("button", { name: "保存", exact: true }).click();
	await dialog().waitFor({ state: "hidden" });
};
const select = async (label, name) => {
	await dialog()
		.getByRole("combobox", { name: label, exact: true })
		.locator("xpath=ancestor::div[contains(@class, 'el-select__wrapper')]")
		.click();
	await page.getByRole("option", { name, exact: true }).click();
	await page.keyboard.press("Escape");
};
const search = async keyword => {
	await page.locator("#tm-keyword").fill(keyword);
	await page.getByRole("button", { name: "查询", exact: true }).click();
};
const row = name => page.locator(".tm-results .el-table__row").filter({ hasText: name });
try {
	await page.goto(`${url}/terminology`, { waitUntil: "networkidle" });
	await page.getByRole("button", { name: "新建术语" }).waitFor();
	await tab("领域");
	await page.getByRole("button", { name: "新建领域" }).click();
	await fill("名称", domainName);
	await fill("编码", `E2E_${stamp}`);
	await save();
	await tab("词表");
	for (const name of [groupA, groupB]) {
		await page.getByRole("button", { name: "新建词表" }).click();
		await fill("名称", name);
		await save();
	}
	await tab("术语");
	await page.getByRole("button", { name: "新建术语" }).click();
	await dialog().getByRole("button", { name: "保存", exact: true }).click();
	await dialog().locator(".el-form-item__error").nth(2).waitFor();
	assert.ok((await dialog().locator(".el-form-item__error").count()) >= 3);
	await fill("名称", termName);
	await fill("定义", "异常条件触发时产生的通知。\n".repeat(80));
	await fill("别名", `报警${stamp}，ＡＬＥＲＴ；alert`);
	await select("所属领域", domainName);
	await select("所属词表", groupA);
	await select("所属词表", groupB);
	assert.equal(await dialog().locator(".el-form-item").count(), 5);
	await save();
	await search(`报警${stamp}`);
	assert.equal(await row(termName).count(), 1);
	// Query remains unchanged until submitted.
	await page.locator("#tm-keyword").fill("无匹配关键词");
	assert.equal(await row(termName).count(), 1);
	await page.locator("#tm-keyword").press("Enter");
	await page.getByText("暂无匹配结果", { exact: true }).waitFor();
	await search(termName);
	await row(termName).getByRole("button", { name: termName, exact: true }).click();
	assert.equal(await dialog().locator("dt").count(), 5);
	assert.equal(
		(await dialog().locator("dd").nth(1).textContent()).length,
		"异常条件触发时产生的通知。\n".repeat(80).trim().length
	);
	await dialog().getByRole("button", { name: "关闭", exact: true }).click();
	// Dirty Esc retains input until an explicit discard.
	await row(termName).getByRole("button", { name: "编辑", exact: true }).click();
	await fill("名称", `${termName}未保存`);
	await page.keyboard.press("Escape");
	await dialog().getByText("还有未保存的内容，是否放弃本次编辑？", { exact: true }).waitFor();
	assert.equal(await dialog().getByRole("textbox", { name: "名称", exact: true }).inputValue(), `${termName}未保存`);
	await dialog().getByRole("button", { name: "放弃并关闭" }).click();
	await tab("领域");
	await search(domainName);
	await row(domainName).getByRole("button", { name: "删除", exact: true }).click();
	await page.getByRole("dialog", { name: "无法删除领域" }).waitFor();
	await page.getByRole("button", { name: "知道了", exact: true }).click();
	await tab("词表");
	await search(groupA);
	await row(groupA).getByRole("button", { name: "查看术语" }).click();
	assert.equal(await row(termName).count(), 1);
	await tab("词表");
	await search(groupA);
	await row(groupA).getByRole("button", { name: "删除", exact: true }).click();
	await page.getByText(new RegExp("保留全部术语")).waitFor();
	await Promise.all([
		page.waitForResponse(r => r.request().method() === "DELETE" && r.status() === 200),
		page.getByRole("button", { name: "确认删除", exact: true }).click()
	]);
	await tab("术语");
	await search(termName);
	await row(termName).waitFor();
	assert.ok((await row(termName).textContent()).includes(groupB));
	assert.ok(!(await row(termName).textContent()).includes(groupA));
	await page.reload({ waitUntil: "networkidle" });
	await search(termName);
	await row(termName).waitFor();
	// Real second client advances the catalog while this editor keeps its original revision.
	await row(termName).getByRole("button", { name: "编辑", exact: true }).click();
	await fill("定义", "本地待保存定义");
	const session = (await (await page.request.get(`${url}/api/v1/terminology/session`)).json()).data;
	const api = `${url}/api/v1/workspaces/${session.workspaceId}/terminology`;
	const before = (await (await page.request.get(api)).json()).data;
	const change = await page.request.post(`${api}/vocabularies`, {
		headers: { "If-Match": `"${before.revision}"` },
		data: { name: `并发词表${stamp}`, description: "" }
	});
	assert.equal(change.status(), 200);
	await dialog().getByRole("button", { name: "保存", exact: true }).click();
	await dialog()
		.getByText(/目录已在其他页面更新/)
		.waitFor();
	assert.equal(await dialog().getByRole("textbox", { name: "定义", exact: true }).inputValue(), "本地待保存定义");
	assert.ok(await dialog().getByRole("button", { name: "保存", exact: true }).isDisabled());
	await dialog().getByRole("button", { name: "刷新目录并核对" }).click();
	await dialog().getByText("目录已刷新，请核对本次输入后再次保存", { exact: true }).waitFor();
	await save();
	// A failed write must leave the editor and original saved data intact.
	await row(termName).getByRole("button", { name: "编辑", exact: true }).click();
	await fill("定义", "失败时保留的输入");
	await page.route("**/terminology/terms/*", route =>
		route.request().method() === "PUT"
			? route.fulfill({
					status: 503,
					contentType: "application/json",
					body: JSON.stringify({ code: "TM_STORAGE_WRITE_FAILED", message: "模拟存储写入失败" })
				})
			: route.continue()
	);
	await dialog().getByRole("button", { name: "保存", exact: true }).click();
	await dialog().getByText("模拟存储写入失败", { exact: true }).waitFor();
	assert.equal(await dialog().getByRole("textbox", { name: "定义", exact: true }).inputValue(), "失败时保留的输入");
	await page.unroute("**/terminology/terms/*");
	await dialog().getByRole("button", { name: "取消", exact: true }).click();
	await dialog().getByRole("button", { name: "放弃并关闭" }).click();
	const state = (await (await page.request.get(api)).json()).data;
	const term = state.terms.find(t => t.name === termName);
	assert.equal(term.definition, "本地待保存定义");
	// Pagination, empty optional groups, and last-page deletion use actual API data.
	let revision = state.revision;
	for (let i = 0; i < 11; i++) {
		const response = await page.request.post(`${api}/terms`, {
			headers: { "If-Match": `"${revision}"` },
			data: {
				name: `分页${stamp}-${String(i).padStart(2, "0")}`,
				definition: "分页验证",
				aliases: [],
				domainIds: term.domainIds,
				vocabularyIds: []
			}
		});
		assert.equal(response.status(), 200);
		revision = (await response.json()).data.revision;
	}
	await Promise.all([
		page.waitForResponse(r => r.url() === api && r.status() === 200),
		page.getByRole("button", { name: "刷新", exact: true }).click()
	]);
	await search(`分页${stamp}`);
	await row(`分页${stamp}-09`).waitFor();
	assert.equal(await page.locator(".tm-results .el-table__row").count(), 10);
	await page.getByRole("button", { name: "下一页" }).click();
	assert.equal(await page.locator(".tm-results .el-table__row").count(), 1);
	const ungrouped = page.locator(".tm-results .el-table__row").first();
	assert.equal(await ungrouped.locator("td").nth(4).innerText(), "");
	await ungrouped.getByRole("button", { name: "删除", exact: true }).click();
	await page.getByRole("button", { name: "确认删除", exact: true }).click();
	await page.locator(".tm-pagination .number.is-active").filter({ hasText: "1" }).waitFor();
	await page.getByRole("button", { name: "重置", exact: true }).click();
	await page.screenshot({ path: `${output}/desktop.png`, fullPage: true });
	for (const viewport of [
		{ width: 1440, height: 900 },
		{ width: 390, height: 844 }
	]) {
		await page.setViewportSize(viewport);
		await page.getByRole("button", { name: "新建术语" }).click();
		await dialog().getByRole("textbox", { name: "名称", exact: true }).click();
		const bounds = await dialog().locator(".el-dialog").boundingBox();
		assert.ok(
			bounds.x >= 0 &&
				bounds.y >= 0 &&
				bounds.x + bounds.width <= viewport.width + 1 &&
				bounds.y + bounds.height <= viewport.height + 1
		);
		assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
		await page.screenshot({ path: `${output}/editor-${viewport.width}.png`, fullPage: true });
		await page.keyboard.press("Escape");
		await dialog().waitFor({ state: "hidden" });
	}
	assert.deepEqual(errors, []);
	console.log(
		JSON.stringify({
			result: "PASS",
			viewport: ["1440x900", "390x844"],
			scenarios: [
				"CRUD",
				"validation",
				"five-fields",
				"active-query",
				"detail",
				"dirty-Esc",
				"domain-protection",
				"group-delete-keeps-terms",
				"reload",
				"conflict",
				"failed-save",
				"pagination",
				"empty-group",
				"responsive"
			]
		})
	);
} catch (error) {
	await page.screenshot({ path: `${output}/failure.png`, fullPage: true });
	console.error(await page.locator("body").innerText());
	throw error;
} finally {
	await browser.close();
}
