// Verify enum names from the live model without writing model or instance data.
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const base = process.env.FACT_ENUM_URL || "http://127.0.0.1:5174";
const output = resolve(process.env.FACT_ENUM_OUTPUT || "../../../tool-results/fact-enum-labels-20261208");
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ channel: "chrome", headless: true });
const page = await browser.newPage({ viewport: { width: 1720, height: 1100 } });
page.setDefaultTimeout(20000);
const errors = [],
	writes = [],
	checks = [];
page.on("pageerror", error => errors.push(error.message));
await page.route("**/api/**", route => {
	if (route.request().method() === "GET") return route.continue();
	writes.push(route.request().url());
	return route.abort();
});
const get = async path => (await (await page.request.get(`${base}/api/v1/facts/${path}`)).json()).data;
const code = choice => (typeof choice === "string" ? choice : choice.code);
const meaning = choice => (typeof choice === "string" ? "" : choice.label?.trim() || choice.name?.trim() || choice.meaning?.trim() || "");
const text = choice =>
	`${meaning(choice) && meaning(choice) !== code(choice) ? `${meaning(choice)}（${code(choice)}）` : code(choice)}${typeof choice !== "string" && choice.deprecated ? "（已废弃）" : ""}`;
try {
	const catalog = await get("object-types");
	const graph = await get("graph");
	const types = catalog.types.filter(
		type =>
			graph.nodes.some(node => node.objectTypeRef === type.id) &&
			type.attributes.some(attribute => attribute.dataType === "Enumeration")
	);
	assert(types.length > 0, "the live model must contain populated enum types");
	const samples = await Promise.all(
		types.map(async type => {
			const node = graph.nodes.find(item => item.objectTypeRef === type.id);
			const before = await get(`instances/${node.instanceId}`);
			const values = type.attributes.filter(
				attribute => attribute.dataType === "Enumeration" && typeof before.propertyValues[attribute.name] === "string"
			);
			return { type, node, before, values };
		})
	);
	samples.sort((a, b) => b.values.length - a.values.length);
	await page.goto(`${base}/object-instance-modeling?view=canvas`, { waitUntil: "networkidle" });
	await page.waitForFunction(
		count => document.querySelector(".object-canvas")?.__vueParentComponent.setupState.graph?.getNodes().length === count,
		graph.instanceCount
	);
	let inspected = 0;
	for (const { type, node, before, values } of samples) {
		if (!values.length) continue;
		await page.evaluate(async id => {
			const canvas = document.querySelector(".object-canvas").__vueParentComponent.setupState.graph;
			// The manual canvas selects on the first click and opens the selected node on the next.
			canvas.trigger("node:click", { node: canvas.getCellById(id), e: {} });
			await Promise.resolve();
			canvas.trigger("node:click", { node: canvas.getCellById(id), e: {} });
		}, node.instanceId);
		const drawer = page.locator(".fact-editor-drawer:visible");
		await drawer.getByRole("tab", { name: "属性", exact: true }).click();
		const expected = [];
		for (const attribute of values) {
			const choice = attribute.allowedValues?.find(item => code(item) === before.propertyValues[attribute.name]);
			const value = choice ? text(choice) : before.propertyValues[attribute.name];
			const field = drawer
				.locator(".fact-property-field")
				.filter({ has: page.locator(".property-label", { hasText: attribute.name }) });
			assert.equal((await field.locator(".property-value").innerText()).trim(), value);
			expected.push({ attribute: attribute.name, code: before.propertyValues[attribute.name], text: value });
		}
		await drawer.getByRole("button", { name: "编辑", exact: true }).click();
		for (const attribute of values) {
			const choice = attribute.allowedValues?.find(item => code(item) === before.propertyValues[attribute.name]);
			if (!choice) continue;
			const field = drawer
				.locator(".fact-property-field")
				.filter({ has: page.locator(".property-label", { hasText: attribute.name }) });
			assert.equal(
				(await field.locator(":scope > .el-select .el-select__selected-item:not(.el-select__input-wrapper)").innerText()).trim(),
				text(choice)
			);
		}
		const dropdown = drawer
			.locator(".fact-property-field")
			.filter({ has: page.locator(".property-label", { hasText: values[0].name }) })
			.locator(":scope > .el-select");
		await dropdown.click();
		for (const choice of values[0].allowedValues ?? []) {
			await page.locator(".el-select-dropdown__item:visible").getByText(text(choice), { exact: true }).waitFor();
		}
		await dropdown.press("Escape");
		assert.equal(await drawer.getByRole("button", { name: "保存", exact: true }).isDisabled(), true);
		await drawer.getByRole("button", { name: "取消", exact: true }).click();
		if (inspected === 0) {
			const first = drawer
				.locator(".fact-property-field")
				.filter({ has: page.locator(".property-label", { hasText: values[0].name }) });
			await first.scrollIntoViewIfNeeded();
			await page.screenshot({ path: resolve(output, "enum-labels.png") });
		}
		await drawer.getByRole("button", { name: "关闭", exact: true }).click();
		await drawer.waitFor({ state: "hidden" });
		assert.deepEqual(await get(`instances/${node.instanceId}`), before);
		checks.push({ type: type.name, instanceId: node.instanceId, values: expected });
		inspected++;
	}
	assert(inspected > 0);
	assert.deepEqual(errors, []);
	assert.deepEqual(writes, []);
	await writeFile(
		resolve(output, "browser-verification.json"),
		JSON.stringify({ status: "PASS", checks, errors, writes }, null, 2)
	);
	console.log(JSON.stringify({ status: "PASS", checks }));
} finally {
	await browser.close();
}
