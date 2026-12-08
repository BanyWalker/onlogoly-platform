// Uses in-memory API responses: running this test never writes to the user's scenario workspace.
// SCENARIO_TEST_URL points to Vite; PLAYWRIGHT_MODULE can point to an existing local installation.
import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const { scenarios } = JSON.parse(await readFile(new URL("../../../ontology/model-packages/ops/fixtures/scenarios.json", import.meta.url), "utf8"));

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const baseUrl = process.env.SCENARIO_TEST_URL || "http://127.0.0.1:5173";
const output = resolve(process.env.SCENARIO_TEST_OUTPUT || "../../.tmp/scenario-browser");
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ channel: "chrome", headless: true });
const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
page.setDefaultTimeout(8000);
const errors = [];
page.on("pageerror", error => errors.push(error.message));
page.on("console", message => {
	if (message.type() === "error") errors.push(message.text());
});
const bundles = new Map(
	scenarios.map(scenario => [
		scenario.scenarioId,
		{
			...structuredClone(scenario),
			goal: scenario.definition.goal,
			status: "DRAFT",
			generation: 1,
			draftRevision: 1,
			releaseRevision: 0,
			releases: [],
			runs: [],
			updatedAt: "2026-10-23T00:00:00Z"
		}
	])
);
let draftSaves = 0;
let trialRequest;
await page.route(/\/api\/v1\/scenarios(?:\/|\?|$)/, async route => {
	const request = route.request();
	const path = new URL(request.url()).pathname;
	const respond = data => route.fulfill({ json: { data } });
	if (path === "/api/v1/scenarios") return respond({ items: [...bundles.values()], total: bundles.size });
	const match = path.match(/^\/api\/v1\/scenarios\/([^/]+)\/(edit-bundle|draft|trial-runs|runs)$/);
	const bundle = match && bundles.get(decodeURIComponent(match[1]));
	if (!bundle) return route.abort();
	if (match[2] === "edit-bundle") return respond(bundle);
	if (match[2] === "runs") return respond(bundle.runs);
	if (match[2] === "draft" && request.method() === "PUT") {
		Object.assign(bundle, request.postDataJSON(), { generation: bundle.generation + 1, draftRevision: bundle.draftRevision + 1 });
		draftSaves += 1;
		return respond(bundle);
	}
	if (match[2] === "trial-runs" && request.method() === "POST") {
		trialRequest = request.postDataJSON();
		const run = {
			runId: "RUN-BROWSER-TEST",
			scenarioId: bundle.scenarioId,
			mode: "TRIAL",
			status: "COMPLETED",
			acceptedAt: "2026-10-23T01:00:00Z"
		};
		bundle.runs.push(run);
		return respond({ run, inputIssues: [], outputs: { deliveryStatus: "OBSERVED" } });
	}
	return route.abort();
});
const dialog = () => page.getByRole("dialog").filter({ visible: true });
const card = name => page.locator(".scenario-launcher-card").filter({ hasText: name });
const button = (scope, name) => scope.getByRole("button", { name, exact: true });
const assertLaunchVisible = async () => {
	await page.locator(".scenario-launch-type-card").nth(3).waitFor({ state: "visible" });
	assert.equal(await page.locator(".scenario-launch-type-card").count(), 4);
	assert.equal(await page.locator(".scenario-launch-records").isVisible(), true);
};
const closeConfig = async () => {
	await button(dialog(), "保存入口配置").click();
	await dialog().waitFor({ state: "hidden" });
};

try {
	// Regression: the immediate watcher must render reactive launcher props instead of throwing DataCloneError.
	for (const scenario of scenarios) {
		await page.goto(`${baseUrl}/scenario-editor?id=${scenario.scenarioId}&tab=launch`, { waitUntil: "networkidle" });
		await assertLaunchVisible();
		assert.equal(await page.locator(".scenario-launcher-card").count(), scenario.launchers.length);
	}
	// The catalog's direct link and switching from the design tab must show the same content.
	await page.goto(`${baseUrl}/scenarios`, { waitUntil: "networkidle" });
	const dailyRow = page.locator(".el-table__row").filter({ hasText: "SC-DEMO-OPS-DAILY-ALERTS" });
	await button(dailyRow, "启动配置").click();
	await assertLaunchVisible();
	await page.getByRole("tab", { name: "编排设计", exact: true }).click();
	await page.getByRole("tab", { name: "启动与触发", exact: true }).click();
	await assertLaunchVisible();

	// Existing entry edit/save, switch and simulation each cross a reactive-object cloning boundary.
	const existingSchedule = card("每天 09:00 巡检");
	await button(existingSchedule, "配置").click();
	await dialog().locator(".scenario-schedule-preview").waitFor({ state: "visible" });
	await closeConfig();
	await existingSchedule.locator(".el-switch").click();
	await button(existingSchedule, "模拟启动").click();
	await button(dialog(), "记录模拟结果").click();
	await dialog().waitFor({ state: "hidden" });
	assert.equal(await page.locator(".scenario-launch-records .el-table__row").count(), 1);

	await page.locator(".scenario-launch-type-card").filter({ hasText: "定时触发" }).click();
	await dialog().getByRole("textbox", { name: "入口名称", exact: true }).fill("浏览器回归定时入口");
	await closeConfig();
	await button(card("浏览器回归定时入口"), "配置").click();
	await button(dialog(), "删除入口").click();
	await dialog().waitFor({ state: "hidden" });
	assert.equal(await page.locator(".scenario-launcher-card").count(), 2);
	// Remaining entries must remain clonable after deletion, including when re-opening their configuration.
	await button(existingSchedule, "配置").click();
	await closeConfig();
	const save = button(page, "保存草稿");
	assert.equal(await save.isEnabled(), true);
	await save.click();
	await page.getByText("草稿已保存", { exact: true }).waitFor();
	assert.equal(draftSaves, 1);
	assert.equal(bundles.get("SC-DEMO-OPS-DAILY-ALERTS").launchers[1].enabled, true);
	await button(page, "刷新").click();
	await assertLaunchVisible();
	await page.reload({ waitUntil: "networkidle" });
	await assertLaunchVisible();
	await page.screenshot({ path: resolve(output, "launch-visible.png"), fullPage: true });

	// Trial tab must still render and submit through its component event after removing obsolete fallback markup.
	await page.goto(`${baseUrl}/scenario-editor?id=SC-DEMO-OPS-ALERT-TRIAGE&tab=trial`, { waitUntil: "networkidle" });
	await page.locator(".scenario-trial-input-panel").waitFor({ state: "visible" });
	await button(page, "载入 79 / 80 边界示例").click();
	await button(page, "冻结输入并试运行").click();
	await page.locator(".scenario-trial-result-summary").getByText("RUN-BROWSER-TEST", { exact: true }).waitFor();
	assert.equal(trialRequest.mode, "TRIAL");
	assert.ok(trialRequest.operationKey);
	await page.screenshot({ path: resolve(output, "trial-visible.png"), fullPage: true });
	assert.deepEqual(errors, []);
	const report = { scenarios: scenarios.length, draftSaves, launchAndTrialVisible: true, errors };
	await writeFile(resolve(output, "result.json"), JSON.stringify(report, null, 2));
	console.log(JSON.stringify(report, null, 2));
} finally {
	await browser.close();
}
