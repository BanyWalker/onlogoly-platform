// Exercise production components against isolated JSON fixtures. No workspace API writes.
import assert from "node:assert/strict";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const base = process.env.RELATION_RECORDS_URL || "http://127.0.0.1:5182";
const output = resolve(process.env.RELATION_RECORDS_OUTPUT || "../../../tool-results/relation-records-20261210");
const fixture = JSON.parse(await readFile(new URL("../../../services/api/src/test/resources/fix-relation-records/model.json", import.meta.url), "utf8"));
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ channel: "chrome", headless: true });
const page = await browser.newPage({ viewport: { width: 1800, height: 1100 } });
page.setDefaultTimeout(20000);
const errors = [], checks = [], mutations = [];
page.on("pageerror", error => errors.push(error.message));
let revision = 1, sequence = 10, definitionPatch;
const definitions = structuredClone(fixture.relations);
const nodes = fixture.instances.map((input, index) => ({ ...input, instanceId: `INST-${String(index + 1).padStart(6, '0')}`, typeName: fixture.objects[0].name, domainId: fixture.domains[0].domainId, domainName: fixture.domains[0].name, marks: [], businessIdentity: input.propertyValues, businessIdentityText: input.propertyValues.code, sourceRef: "FIXTURE" }));
const records = [[0, 0, 1], [1, 0, 1], [0, 0, 2], [0, 2, 1]].map(([record, source, target], index) => ({ ...structuredClone(fixture.records[record]), relationId: `RELI-${String(index + 1).padStart(6, '0')}`, recordId: `RELI-${String(index + 1).padStart(6, '0')}`, sourceInstanceId: nodes[source].instanceId, targetInstanceId: nodes[target].instanceId, sourceRef: "FIXTURE", referenceLinks: {}, referenceValues: {} }));
const groupKey = record => "RGRP-" + Buffer.from(JSON.stringify([record.relationTypeRef, record.sourceInstanceId, record.targetInstanceId])).toString("hex");
const detail = record => ({ ...record, groupId: groupKey(record), revision, relationName: definitions.find(type => type.id === record.relationTypeRef).name });
function groups() {
	const grouped = new Map();
	for (const record of records) { const id = groupKey(record); if (!grouped.has(id)) grouped.set(id, []); grouped.get(id).push(record); }
	return [...grouped].map(([groupId, values]) => ({ groupId, relationTypeRef: values[0].relationTypeRef, relationName: definitions.find(type => type.id === values[0].relationTypeRef).name, sourceInstanceId: values[0].sourceInstanceId, targetInstanceId: values[0].targetInstanceId, sourceRef: "FIXTURE", recordCount: values.length, recordIds: values.map(value => value.recordId), recordPreview: values.slice(0, 3).map(detail) }));
}
function catalog() { return { revision, types: fixture.objects.map(type => ({ ...type, instanceCount: nodes.length })), relations: definitions, domains: fixture.domains, instanceCount: nodes.length, relationCount: records.length }; }
await page.route("**/api/**", async route => {
	const request = route.request(), url = new URL(request.url()), path = decodeURIComponent(url.pathname), method = request.method();
	const respond = data => route.fulfill({ json: { requestId: "isolated-browser-fixture", data } });
	if (method !== "GET") mutations.push({ path, method });
	if (path.endsWith("/facts/object-types")) return respond(catalog());
	if (path.endsWith("/facts/graph")) return respond({ ...catalog(), nodes, edges: groups(), total: nodes.length, truncated: false });
	if (path.endsWith("/facts/instances")) return respond({ ...catalog(), items: nodes, total: nodes.length, page: 1, pageSize: 50 });
	if (path.includes("/facts/relation-groups/")) {
		const id = path.split("/relation-groups/")[1].split("/")[0], items = records.filter(record => groupKey(record) === id).map(detail);
		return respond({ items, total: items.length, revision });
	}
	if (path.endsWith("/facts/relation-records") && method === "POST") {
		assert.equal(Number(request.headers()["if-match"]), revision);
		const recordId = `RELI-${String(++sequence).padStart(6, '0')}`;
		const record = { ...request.postDataJSON(), relationId: recordId, recordId, sourceRef: "FIXTURE", referenceValues: {} };
		records.push(record); revision++; return respond(detail(record));
	}
	if (path.includes("/facts/relation-records/")) {
		const id = path.split("/relation-records/")[1].split("/")[0], index = records.findIndex(record => record.recordId === id);
		if (path.endsWith("/history")) return respond({ items: [] });
		if (method === "PATCH") { const body = request.postDataJSON(); Object.assign(records[index].propertyValues, body.propertyValues); records[index].referenceLinks = body.referenceLinks; revision++; return respond(detail(records[index])); }
		if (method === "DELETE") { records.splice(index, 1); revision++; return respond({ deleted: true, revision }); }
		return respond(detail(records[index]));
	}
	if (path.endsWith("/object-model/graph")) return respond({ layoutRevision: 1, domains: fixture.domains, objects: fixture.objects.map((type, index) => ({ ...type, identityAttrNames: [], completeness: "complete", revision: 1, layout: { x: 150 + index * 400, y: 160 } })), relations: definitions });
	if (path.includes("/relationships/")) {
		const definition = definitions.find(type => type.id === path.split("/relationships/")[1]);
		if (method === "PATCH") { definitionPatch = request.postDataJSON(); Object.assign(definition, definitionPatch); definition.revision++; }
		return respond(definition);
	}
	if (path.endsWith("/terminology/domains")) return respond({ items: fixture.domains.map(domain => ({ id: domain.domainId, name: domain.name })) });
	if (path.endsWith("/api-services") || path.endsWith("/mcp-servers")) return respond([]);
	if (path.endsWith("/facts/batches")) return respond({ items: [], total: 0 });
	if (method !== "GET") throw new Error(`Unexpected mutation ${method} ${path}`);
	return respond({ items: [], domains: [], objects: [], relations: [], types: [] });
});
async function canvasReady() {
	await page.waitForFunction(() => document.querySelector(".object-canvas")?.__vueParentComponent.setupState.graph?.getNodes().length > 0);
}
async function selectGroup(id) {
	await page.evaluate(id => {
		const component = document.querySelector(".object-canvas").__vueParentComponent, graph = component.setupState.graph;
		const edge = graph.getEdges().find(edge => edge.getData()?.relationId === id);
		if (!edge) throw new Error("Projected edge missing");
		graph.trigger("edge:click", { edge, e: {} });
	}, id);
}
try {
	await page.goto(`${base}/object-instance-modeling`, { waitUntil: "networkidle" }); await canvasReady();
	await page.waitForFunction(() => document.querySelector(".fact-count")?.textContent.includes("3 关系"));
	const projected = await page.evaluate(() => document.querySelector(".object-canvas").__vueParentComponent.props.relations.map(relation => ({ id: relation.id, source: relation.sourceType, target: relation.targetType, name: relation.name, tooltip: relation.tooltip })));
	assert.equal(projected.length, 3); assert.equal(new Set(projected.map(edge => `${edge.source}:${edge.target}`)).size, 3);
	assert(projected.some(edge => edge.name.includes("2条记录") && edge.tooltip.includes(fixture.records[0].propertyValues[fixture.relations[0].recordSchema.attributes[0].id])));
	checks.push("Same endpoints collapse; different source/target instances stay separate; hover includes record details");
	await selectGroup(groupKey(records[0]));
	const drawer = page.locator(".el-drawer:visible").last();
	await drawer.locator(".record-card").nth(1).waitFor(); assert.equal(await drawer.locator(".record-card").count(), 2);
	await page.screenshot({ path: resolve(output, "relation-records-list.png") });
	await drawer.getByRole("button", { name: "新增关系记录", exact: true }).click();
	const attributes = fixture.relations[0].recordSchema.attributes;
	const field = attribute => drawer.locator(".fact-property-field").filter({ has: page.locator(".property-label", { hasText: attribute.name }) });
	await field(attributes[0]).locator("input").fill("BROWSER-NEW");
	await field(attributes[1]).locator(".el-select").click(); await page.locator(".el-select-dropdown__item:visible").filter({ hasText: "ADVISOR" }).click();
	await field(attributes[2]).locator("input").fill("2026-12-10");
	await drawer.getByRole("button", { name: "保存记录", exact: true }).click();
	await page.waitForFunction(() => document.querySelectorAll(".el-drawer .record-card").length === 3);
	assert.equal(groups().length, 3); assert.equal(records.length, 5); checks.push("Add record through shared typed form without adding a graph line");
	await drawer.locator(".record-card").last().getByRole("button", { name: "编辑", exact: true }).click();
	await field(attributes[3]).getByRole("spinbutton").fill("42");
	await drawer.getByRole("button", { name: "保存记录", exact: true }).click();
	await drawer.locator(".record-card").last().waitFor();
	assert.equal(records.at(-1).propertyValues[attributes[3].id], 42); checks.push("Update a record by stable property ID");
	await drawer.locator(".record-card").last().getByRole("button", { name: "删除此记录", exact: true }).click();
	await page.locator(".el-message-box").getByRole("button", { name: "确定", exact: true }).click();
	await page.waitForFunction(() => document.querySelectorAll(".el-drawer .record-card").length === 2);
	assert.equal(groups().length, 3); checks.push("Deleting one record retains the line and other records");
	await drawer.locator(".el-drawer__close-btn").click();
	await page.goto(`${base}/object-model`, { waitUntil: "networkidle" }); await canvasReady();
	await page.evaluate(id => document.querySelector(".object-canvas").__vueParentComponent.emit("select-relation", id), definitions[0].id);
	const modelDrawer = page.locator(".model-drawer:visible");
	await modelDrawer.getByRole("tab", { name: "关系属性", exact: true }).click();
	assert(await modelDrawer.getByText("定义这类关系需要记录的信息，例如任职关系中的职务、开始日期和结束日期。", { exact: true }).isVisible());
	assert.equal(await modelDrawer.getByRole("tab", { name: "关系规则", exact: true }).count(), 0);
	assert(await modelDrawer.getByText("相同两个对象之间的关系数量", { exact: true }).isVisible());
	await modelDrawer.locator(".el-tab-pane:visible .el-select").click();
	await page.getByRole("option", { name: "最多一条", exact: true }).click();
	await modelDrawer.locator(".attribute-card").filter({ hasText: attributes[3].name }).click();
	await modelDrawer.getByPlaceholder("如 serviceCode").fill("浏览器改名数值");
	await modelDrawer.getByRole("button", { name: "返回属性清单", exact: true }).last().click();
	await modelDrawer.getByRole("button", { name: "新增属性", exact: true }).click();
	await modelDrawer.getByPlaceholder("如 serviceCode").fill("浏览器新增备注");
	await modelDrawer.getByRole("button", { name: "返回属性清单", exact: true }).last().click();
	await modelDrawer.getByRole("button", { name: "保存", exact: true }).click();
	await page.waitForResponse(response => response.url().includes("/object-model/graph") && response.status() === 200);
	assert.equal(definitionPatch.recordSchema.attributes.length, attributes.length + 1);
	assert.equal(definitionPatch.recordPolicy.maxRecordsPerPair, 1);
	assert.equal(definitionPatch.recordSchema.attributes.find(attribute => attribute.id === attributes[3].id).name, "浏览器改名数值");
	checks.push("Relation definition reuses the attribute editor; add and rename survive save without creating a model node");
	await page.screenshot({ path: resolve(output, "relation-property-editor.png") });
	assert.deepEqual(errors, []);
	await writeFile(resolve(output, "browser-verification.json"), JSON.stringify({ status: "PASS", checks, mutations, errors }, null, 2));
	console.log(JSON.stringify({ status: "PASS", checks }, null, 2));
} catch (error) {
	await page.screenshot({ path: resolve(output, "browser-failure.png") });
	await writeFile(resolve(output, "browser-verification.json"), JSON.stringify({ status: "FAIL", checks, mutations, errors, error: error.stack }, null, 2));
	throw error;
} finally { await browser.close(); }
