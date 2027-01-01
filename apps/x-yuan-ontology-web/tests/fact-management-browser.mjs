// Read-only smoke test. No seed data, user changes or draft saves.
import assert from "node:assert/strict";

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const browser = await chromium.launch({ channel: "chrome", headless: true });
const base = process.env.FACT_TEST_URL || "http://127.0.0.1:5174";
const page = await browser.newPage({ viewport: { width: 1600, height: 925 } });
const errors = [];
const writes = [];
page.on("pageerror", error => errors.push(error.message));
page.on("request", req => {
	if (req.method() !== "GET" && req.url().includes("/facts/")) writes.push(req.url());
});
try {
	await page.goto(base + "/fact-provenance");
	const tabs = page.locator(".fd-nav button");
	await tabs.first().waitFor();
	assert.equal(await tabs.count(), 3);
	for (const [index, selector] of [".fd-values", ".fd-leads", ".fd-docs"].entries()) {
		await tabs.nth(index).click();
		await page.locator(selector + ":visible").waitFor();
		await page.getByRole("button", { name: "手工录入" }).click();
		const manual = page.locator(".fd-modal:visible");
		await manual.locator("textarea").waitFor();
		assert.equal(await manual.getByRole("combobox").count(), 0);
		assert.equal(await manual.getByText(/关联来源资料/).count(), 0);
		const file = manual.locator('input[type="file"]');
		assert.equal(await file.count(), 1);
		assert.equal(await file.getAttribute("multiple"), null);
		await file.setInputFiles({ name: "check.txt", mimeType: "text/plain", buffer: Buffer.from("本地原文") });
		await manual.getByText("check.txt", { exact: true }).waitFor();
		await manual.getByText("移除", { exact: true }).click();
		await manual.locator(".fd-upload").waitFor();
		await manual.getByText("取消", { exact: true }).click();
		await page.locator(".fd-modal").waitFor({ state: "hidden" });
	}
	for (const width of [1600, 1280, 1920]) {
		await page.setViewportSize({ width, height: 810 });
		const header = await page
			.locator(".fd-docs thead th")
			.nth(1)
			.evaluate(async th => {
				const grid = th.closest(".fd-grid");
				grid.scrollTop = 87;
				await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
				const rect = th.getBoundingClientRect();
				const style = getComputedStyle(th);
				return {
					offset: rect.top - grid.getBoundingClientRect().top,
					top: th.contains(document.elementFromPoint(rect.left + 10, rect.top + 8)),
					bg: style.backgroundColor
				};
			});
		assert.ok(header.top && Math.abs(header.offset) < 3, JSON.stringify(header));
		assert.ok(!header.bg.startsWith("rgba("), "Sticky header must be opaque");
	}
	await tabs.first().click();
	const recheck = page.locator(".fd-values tbody").getByText("重新核验", { exact: true }).first();
	if (await recheck.isVisible()) {
		await recheck.click();
		await page.locator(".fd-dialog:visible,.fd-modal:visible").getByText("核对结果", { exact: true }).waitFor();
	}
	// Read an existing example without writing fixtures or visiting external links.
	const view = (await (await page.request.get(base + "/api/v1/facts/provenance")).json()).data;
	if (view.documents) {
		for (const doc of Object.values(view.documents)) assert.deepEqual(Object.keys(doc).sort(), ["name", "url"]);
		const sample = view.temporalEntries?.find(e => e.metricId && view.evidenceLinks["time:" + e.id]?.some(r => r.sources.length));
		if (sample) {
			const reads = [];
			page.on("request", req => {
				if (req.url().includes("/api/v1/facts/provenance")) reads.push(new URL(req.url()));
			});
			await page.goto(base + "/object-instance-modeling");
			await page.getByText("存量指标时序", { exact: true }).first().click();
			const panel = page.locator(".series-body:visible").first();
			await panel.getByPlaceholder("搜索主体、日期、分类、旧编号或记录版本").fill(sample.id);
			await panel
				.getByText(/第 \d+ 版/)
				.first()
				.click();
			const trace = panel.getByText("追溯事实", { exact: true });
			await trace.waitFor();
			assert.equal(reads.length, 0, "读取时序不需要资料接口");
			await trace.click();
			await page.locator(".trace:visible a[href^=http]").first().waitFor();
			assert.equal(reads.length, 1);
			assert.equal(reads[0].pathname, "/api/v1/facts/provenance/trace");
			assert.equal(reads[0].searchParams.get("target"), "time:" + sample.id);
		}
	}
	assert.deepEqual(errors, []);
	assert.deepEqual(writes, []);
	console.log("事实管理页签、手工录入、表头滚动与重新核验只读走查通过");
} finally {
	await browser.close();
}
