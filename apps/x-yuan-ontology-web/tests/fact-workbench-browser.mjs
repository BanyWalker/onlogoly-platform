// Non-mutating workbench smoke test. The two server versions serve the same JSON fixture.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const sample = JSON.parse(
	await readFile(new URL("../../../tools/object-fact/examples/ops-demo-topology.json", import.meta.url), "utf8")
);
const base = process.env.FACT_TEST_URL || "http://127.0.0.1:5174";
const browser = await chromium.launch({ channel: "chrome", headless: true });
const page = await browser.newPage({ viewport: { width: 1560, height: 920 } });
page.setDefaultTimeout(12000);
const errors = [],
	writes = [];
page.on("pageerror", e => errors.push(e.message));
let mode = "empty",
	fallbacks = 0;
const nodes = [],
	edges = [];
for (let i = 0; i < 30; i++) {
	for (const n of sample.instances) {
		const key = i + "-" + n.instanceKey;
		nodes.push({ ...n, instanceKey: key, instanceId: key, typeName: n.objectTypeRef, businessIdentityText: key, marks: [] });
	}
	for (const r of sample.relations) {
		const id = "group-" + edges.length;
		edges.push({
			...r,
			sourceInstanceId: i + "-" + r.sourceKey,
			targetInstanceId: i + "-" + r.targetKey,
			groupId: id,
			relationName: r.relationTypeRef,
			recordCount: 1,
			recordIds: [id],
			recordPreview: []
		});
	}
}
await page.route("**/api/**", route => {
	const req = route.request();
	if (req.method() !== "GET") {
		writes.push(req.url());
		return route.abort();
	}
	const path = new URL(req.url()).pathname.split("/facts/")[1];
	if (!path) return route.continue();
	const empty = mode === "empty",
		meta = { revision: 5, instanceCount: empty ? 0 : nodes.length, relationCount: empty ? 0 : edges.length };
	const send = data => route.fulfill({ json: { data } });
	if (path === "object-types") return send({ ...meta, types: [], domains: [], relations: [] });
	if (path === "instances" && empty) return send({ ...meta, items: [], total: 0, page: 1, pageSize: 50 });
	if (path === "graph") return send({ ...meta, nodes: [], edges: [], truncated: false, total: 0 });
	if (path === "graph/index") {
		if (mode === "legacy") return route.fulfill({ status: 404, json: {} });
		return send({ ...meta, nodes, edges, total: nodes.length, truncated: false });
	}
	if (path === "export") {
		fallbacks++;
		return send({
			instances: nodes,
			relations: edges.map(e => ({
				...e,
				sourceKey: e.sourceInstanceId,
				targetKey: e.targetInstanceId,
				recordId: e.recordIds[0]
			}))
		});
	}
	if (path.startsWith("instances/")) {
		const id = decodeURIComponent(path.slice("instances/".length));
		const find = k => nodes.find(n => n.instanceId === k);
		return send({
			...find(id),
			revision: 5,
			propertyValues: {},
			referenceValues: {},
			outbound: edges.filter(e => e.sourceInstanceId === id).map(e => ({ ...e, other: find(e.targetInstanceId) })),
			inbound: edges.filter(e => e.targetInstanceId === id).map(e => ({ ...e, other: find(e.sourceInstanceId) }))
		});
	}
	return route.abort();
});
try {
	const button = name => page.getByRole("button", { name, exact: true }).first();
	const tab = label => page.locator(".fw-bar nav").getByText(label, { exact: true }).click();
	await page.goto(base + "/object-instance-modeling");
	await button("导入拓扑").waitFor();
	await button("导入拓扑").click();
	await page.getByText("导入完整实例拓扑", { exact: true }).waitFor();
	await page.keyboard.press("Escape");
	await page.locator(".el-dialog:visible").waitFor({ state: "hidden" });
	for (mode of ["full", "legacy"]) {
		await button("刷新").click();
		await page.locator(".desk-body[aria-busy=false]").waitFor();
		await page.locator(".fact-network").waitFor();
		assert.equal(await page.locator(".inventory-head .fw-badge").innerText(), String(nodes.length));
		const origin = (await page.locator(".fw-bar nav").boundingBox()).x;
		await button("全部连通").click();
		const board = page.locator(".net-board");
		const title = await page.locator(".net-title").innerText();
		assert.equal(await board.locator(".node.hub strong").innerText(), title);
		assert.equal(await board.locator(".node button").count(), 0);
		const group = board.locator(".node:has(.node-title b)").first();
		const members = Number(await group.locator(".node-title b").innerText());
		assert.equal(await group.locator(":scope > .fw-cut").count(), 2);
		// The preview rows now open real instance relationships. The header opens the group.
		await group.locator(".node-title").click();
		await page.locator(".side-tools button").click();
		assert.equal(await board.locator(".node.item").count(), members);
		await board.locator(".branch button").click();
		assert.equal(await board.locator(".node.item").count(), 0);
		await board.locator(".wire").first().press("Enter");
		await page.locator(".net-pair").first().waitFor();
		await button("关闭明细").click();
		await button("全部展开").click();
		const count = await page.locator(".net-board .node").count();
		assert.ok(count > 1 && count <= sample.instances.length);
		await button("聚合显示").click();
		await tab("实例浏览");
		await page.locator(".fw-props").waitFor();
		await tab("集合分析");
		await button("类型矩阵").click();
		await page.locator(".analysis-card .cell").first().click();
		assert.equal((await page.locator(".fw-bar nav").boundingBox()).x, origin);
		assert.ok((await page.locator(".analysis-card").last().locator("tbody tr").count()) > 0);
		await tab("总拓扑");
		await button("实例全景").click();
	}
	assert.equal(fallbacks, 1);
	// Use a member preview, not the group header, to open a named card.
	const preview = page.locator(".node .previewName").first();
	await preview.click();
	await page.locator(".rvCard.center").waitFor();
	await button("两跳").click();
	await button("全部").click();
	await page.locator(".depth-list button").first().click();
	await page.locator(".net-board canvas").waitFor();
	const dock = await button("实例关系").boundingBox();
	const countText = await page.locator(".net-counts button").first().innerText();
	await button("放大").click();
	const zoom = await page.locator(".percent").innerText();
	await button("分组概览").click();
	assert.equal(await page.locator(".net-counts button").first().innerText(), countText);
	await button("实例分布").click();
	await page.locator(".progress").waitFor();
	await button("实例关系").click();
	assert.deepEqual(await button("实例关系").boundingBox(), dock);
	assert.equal(await page.locator(".percent").innerText(), zoom);
	await button("直接").click();
	await page.locator(".rvCard.center").waitFor();
	await button("全库总览").click();
	assert.equal(await page.locator(".net-counts button").first().innerText(), nodes.length.toLocaleString() + " 个实例");
	await page.locator(".inv-foot").getByText("加载全部").click();
	assert.equal(await page.locator(".instance-list button").count(), nodes.length);
	mode = "empty";
	await button("数据管理").click();
	const manual = page.getByRole("menuitem", { name: "手动画布" });
	await manual.waitFor();
	assert.equal(await page.getByRole("menuitem", { name: /约束模式/ }).count(), 0);
	await manual.click();
	await button("返回工作台").waitFor();
	assert.equal(await page.locator(".fact-toolbar").getByRole("button", { name: /约束模式|严格模式|宽松模式|探索模式/ }).count(), 0);
	assert.deepEqual(writes, []);
	assert.deepEqual(errors, []);
	console.log("PASS: empty, import dialog, full and legacy snapshots, connectivity, details, matrix, relationship views and progressive loading");
} finally {
	await browser.close();
}
