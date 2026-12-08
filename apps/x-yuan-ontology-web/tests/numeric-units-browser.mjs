// Model and fact writes stay in browser fixtures; the active workspace is read-only.
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const base = process.env.NUMERIC_UNITS_URL || "http://127.0.0.1:5174";
const output = resolve(process.env.NUMERIC_UNITS_OUTPUT || "../../../tool-results/numeric-units-20261208");
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ channel: "chrome", headless: true });
const page = await browser.newPage({ viewport: { width: 1600, height: 1060 } });
page.setDefaultTimeout(15000);
const errors = [],
	unexpectedWrites = [],
	modelWrites = [],
	factWrites = [],
	checks = [];
page.on("pageerror", error => errors.push(error.message));
const live = (await (await page.request.get(`${base}/api/v1/object-model/export`)).json()).data;
const type = {
	id: "OBJ-UNIT-CHECK",
	name: "数值单位验证",
	definition: "验证数值属性的可选单位。",
	domainId: live.domains[0].domainId,
	identitySpec: { attributes: ["CODE"], mode: "SINGLE" },
	status: "active",
	completeness: "draft",
	revision: 1,
	attributes: [
		{ id: "CODE", name: "编号", dataType: "String", required: true, nullable: false, cardinality: { min: 1, max: 1 } },
		{ id: "VALUE", name: "测量值", dataType: "Decimal", required: false, nullable: false, cardinality: { min: 0, max: 1 } },
		{ id: "COUNT", name: "计数", dataType: "Integer", required: false, nullable: false, cardinality: { min: 0, max: 1 } },
		{
			id: "SAMPLES",
			name: "采样值",
			dataType: "Decimal",
			unit: "ms",
			required: false,
			nullable: false,
			cardinality: { min: 0, max: "N" }
		}
	],
	actions: [],
	termRefs: []
};
const fact = {
	instanceId: "INST-UNIT-CHECK",
	objectTypeRef: type.id,
	displayName: "单位验证实例",
	typeName: type.name,
	domainId: type.domainId,
	domainName: live.domains[0].name,
	businessIdentity: { 编号: "U1" },
	businessIdentityText: "U1",
	sourceRef: "MANUAL",
	propertyValues: { 编号: "U1", 测量值: 0, 计数: 3, 采样值: [0, 2.5] },
	referenceValues: {},
	marks: [],
	inbound: [],
	outbound: [],
	revision: 1
};
await page.route("**/api/**", async route => {
	const request = route.request(),
		path = new URL(request.url()).pathname;
	const respond = data => route.fulfill({ json: { requestId: "numeric-unit-browser", data } });
	if (request.method() === "PATCH" && path === `/api/v1/object-types/${type.id}`) {
		const body = request.postDataJSON();
		modelWrites.push(structuredClone(body));
		// Match the API's merge behavior so omission cannot accidentally clear an old unit.
		body.attributes = body.attributes.map(attribute => ({
			...type.attributes.find(item => item.id === attribute.id),
			...attribute
		}));
		Object.assign(type, body, { revision: type.revision + 1 });
		return respond(type);
	}
	if (request.method() === "PATCH" && path === `/api/v1/facts/instances/${fact.instanceId}`) {
		const body = request.postDataJSON();
		factWrites.push(structuredClone(body));
		Object.assign(fact.propertyValues, body.propertyValues);
		return respond({ revision: ++fact.revision });
	}
	if (request.method() !== "GET") {
		unexpectedWrites.push({ method: request.method(), path });
		return route.abort();
	}
	if (path === "/api/v1/object-model/graph")
		return respond({
			layoutRevision: 1,
			domains: live.domains,
			objects: [{ ...type, identityAttrNames: ["编号"], layout: { x: 100, y: 100 } }],
			relations: []
		});
	if (path === `/api/v1/object-types/${type.id}`) return respond(type);
	if (path === "/api/v1/facts/object-types")
		return respond({
			types: [{ ...type, instanceCount: 1 }],
			relations: [],
			domains: live.domains,
			revision: 1,
			instanceCount: 1,
			relationCount: 0
		});
	if (path === "/api/v1/facts/graph")
		return respond({ nodes: [fact], edges: [], instanceCount: 1, relationCount: 0, revision: fact.revision });
	if (path === "/api/v1/facts/instances")
		return respond({ items: [fact], total: 1, page: 1, pageSize: 50, revision: fact.revision });
	if (path === `/api/v1/facts/instances/${fact.instanceId}`) return respond(fact);
	return route.continue();
});
async function selectNode(id) {
	await page.waitForFunction(
		id => document.querySelector(".object-canvas")?.__vueParentComponent.setupState.graph?.getCellById(id),
		id
	);
	await page.evaluate(id => {
		const graph = document.querySelector(".object-canvas").__vueParentComponent.setupState.graph;
		graph.trigger("node:click", { node: graph.getCellById(id), e: {} });
	}, id);
}
async function openAttribute(name) {
	await page.goto(`${base}/object-model`, { waitUntil: "networkidle" });
	await selectNode(type.id);
	const drawer = page.locator(".model-drawer:visible");
	await drawer.getByRole("tab", { name: "属性", exact: true }).click();
	await drawer
		.locator(".attribute-card")
		.filter({ has: page.locator(".attribute-name", { hasText: name }) })
		.click();
	return drawer;
}
async function saveModel(drawer, count) {
	await drawer.getByRole("button", { name: "保存", exact: true }).click();
	await page.waitForFunction(() => !document.querySelector(".model-drawer .drawer-status"));
	assert.equal(modelWrites.length, count);
}
async function openFact() {
	await page.goto(`${base}/object-instance-modeling`, { waitUntil: "networkidle" });
	await selectNode(fact.instanceId);
	const drawer = page.locator(".fact-editor-drawer:visible");
	await drawer.getByRole("tab", { name: "属性", exact: true }).click();
	return drawer;
}
const field = (drawer, name) =>
	drawer.locator(".fact-property-field").filter({ has: page.locator(".property-label", { hasText: name }) });
try {
	let drawer = await openAttribute("测量值");
	const checkbox = drawer.getByRole("checkbox", { name: "设置单位", exact: true });
	assert.equal(await checkbox.isChecked(), false);
	assert.equal(await drawer.getByRole("textbox", { name: "单位内容", exact: true }).count(), 0);
	await drawer.getByText("设置单位", { exact: true }).click();
	await drawer.getByRole("button", { name: "保存", exact: true }).click();
	await drawer.getByRole("alert").filter({ hasText: "勾选单位后须填写单位内容" }).waitFor();
	assert.equal(modelWrites.length, 0);
	await drawer.getByRole("textbox", { name: "单位内容", exact: true }).fill("自定义单位/次");
	await saveModel(drawer, 1);
	drawer = await openAttribute("测量值");
	assert.equal(await drawer.getByRole("checkbox", { name: "设置单位", exact: true }).isChecked(), true);
	assert.equal(await drawer.getByRole("textbox", { name: "单位内容", exact: true }).inputValue(), "自定义单位/次");
	await page.screenshot({ path: resolve(output, "unit-configuration.png") });
	checks.push("decimal opt-in, required unit content, save and reload");
	drawer = await openAttribute("计数");
	await drawer.getByText("设置单位", { exact: true }).click();
	await drawer.getByRole("textbox", { name: "单位内容", exact: true }).fill("个");
	await saveModel(drawer, 2);
	drawer = await openAttribute("编号");
	assert.equal(await drawer.getByRole("checkbox", { name: "设置单位", exact: true }).count(), 0);
	checks.push("integer units and no unit control for text attributes");
	drawer = await openFact();
	assert.equal((await field(drawer, "测量值").locator(".property-value").innerText()).trim(), "0 自定义单位/次");
	assert.equal((await field(drawer, "计数").locator(".property-value").innerText()).trim(), "3 个");
	assert.equal((await field(drawer, "采样值").locator(".property-value").innerText()).trim(), "0 ms、2.5 ms");
	await page.screenshot({ path: resolve(output, "unit-values.png") });
	await drawer.getByRole("button", { name: "编辑", exact: true }).click();
	assert.equal((await field(drawer, "测量值").locator(".el-input__suffix").innerText()).trim(), "自定义单位/次");
	assert.equal((await field(drawer, "计数").locator(".el-input__suffix").innerText()).trim(), "个");
	await field(drawer, "采样值").getByText("单位：ms", { exact: true }).waitFor();
	assert.equal(await drawer.getByRole("button", { name: "保存", exact: true }).isDisabled(), true);
	await field(drawer, "测量值").getByRole("spinbutton").fill("1.25");
	await drawer.getByRole("button", { name: "保存", exact: true }).click();
	await drawer.getByRole("button", { name: "编辑", exact: true }).waitFor();
	assert.equal(factWrites.length, 1);
	assert.deepEqual(factWrites[0].propertyValues, { 测量值: 1.25 });
	assert.equal(typeof fact.propertyValues.测量值, "number");
	checks.push("read and edit display units while facts retain numeric types");
	drawer = await openAttribute("测量值");
	await drawer.getByText("设置单位", { exact: true }).click();
	assert.equal(await drawer.getByRole("textbox", { name: "单位内容", exact: true }).count(), 0);
	await saveModel(drawer, 3);
	assert.equal(modelWrites[2].attributes.find(attribute => attribute.id === "VALUE").unit, null);
	drawer = await openAttribute("测量值");
	assert.equal(await drawer.getByRole("checkbox", { name: "设置单位", exact: true }).isChecked(), false);
	drawer = await openFact();
	assert.equal((await field(drawer, "测量值").locator(".property-value").innerText()).trim(), "1.25");
	checks.push("unchecking sends explicit null and clears persisted display");
	assert.deepEqual(errors, []);
	assert.deepEqual(unexpectedWrites, []);
	await writeFile(
		resolve(output, "browser-verification.json"),
		JSON.stringify({ status: "PASS", checks, modelWrites, factWrites, errors, unexpectedWrites }, null, 2)
	);
	console.log(JSON.stringify({ status: "PASS", checks }));
} catch (error) {
	await page.screenshot({ path: resolve(output, "failure.png") });
	throw error;
} finally {
	await browser.close();
}
