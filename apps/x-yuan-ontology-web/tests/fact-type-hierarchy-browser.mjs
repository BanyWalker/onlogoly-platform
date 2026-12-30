// Read-only check of the instance type tree against the live catalog.
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const output = resolve(process.env.FACT_TYPE_TREE_OUTPUT || "../../../tool-results/fact-type-tree-20261207");
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ channel: "chrome", headless: true });
const page = await browser.newPage({ viewport: { width: 1840, height: 1120 } });
page.setDefaultTimeout(15000);
const errors = [],
	writes = [],
	checks = [];
page.on("pageerror", error => errors.push(error.message));
await page.route("**/api/**", route => {
	if (route.request().method() === "GET") return route.continue();
	writes.push(route.request().url());
	return route.abort();
});
const base = process.env.FACT_TYPE_TREE_URL || "http://127.0.0.1:5174";
const item = id => page.locator(`.fact-type-item[data-type-id=${JSON.stringify(id)}]`);
async function graphCount(expected) {
	await page.waitForFunction(
		count => document.querySelector(".object-canvas")?.__vueParentComponent.setupState.graph?.getNodes().length === count,
		expected
	);
}
try {
	const catalog = (await (await page.request.get(`${base}/api/v1/facts/object-types`)).json()).data;
	const belongs = (actual, expected) => {
		const visited = new Set();
		for (let id = actual; id && !visited.has(id); id = catalog.types.find(type => type.id === id)?.parentTypeId) {
			if (id === expected) return true;
			visited.add(id);
		}
		return false;
	};
	const root = catalog.types.find(
		type => type.isAbstract && catalog.types.some(child => child.parentTypeId === type.id && child.instanceCount > 0)
	);
	assert(root, "the catalog must contain an abstract parent with populated subtypes");
	const family = catalog.types.filter(type => belongs(type.id, root.id));
	const total = family.reduce((sum, type) => sum + type.instanceCount, 0);
	const child = family.find(type => type.parentTypeId === root.id && !type.isAbstract && type.instanceCount > 0);
	assert(child);
	await page.goto(`${base}/object-instance-modeling?view=canvas`, { waitUntil: "networkidle" });
	await graphCount(catalog.instanceCount);
	assert.equal((await item(root.id).locator(".fact-type-count").innerText()).trim(), String(total));
	assert.equal((await item(root.id).locator(".fact-type-abstract").innerText()).trim(), "抽象");
	const depth = async id => Number(await item(id).locator("..").getAttribute("data-depth"));
	assert.equal(await depth(child.id), (await depth(root.id)) + 1);
	assert.equal((await item(child.id).locator(".fact-type-count").innerText()).trim(), String(child.instanceCount));
	checks.push({
		name: "abstract parent shows its subtype total",
		parent: root.name,
		total,
		child: child.name,
		childCount: child.instanceCount
	});
	await page.screenshot({ path: resolve(output, "type-tree.png") });

	const includeSubtypes = page.getByRole("checkbox", { name: "包含子类型", exact: true });
	assert.equal(await includeSubtypes.isChecked(), false);
	await item(root.id).click();
	await graphCount(total);
	assert.equal(await includeSubtypes.isChecked(), false, "abstract branches work without the concrete subtype option");
	await page.getByRole("button", { name: `收起${root.name}的子类型`, exact: true }).click();
	assert.equal(await item(child.id).count(), 0);
	await graphCount(total);
	await page.getByRole("button", { name: `展开${root.name}的子类型`, exact: true }).click();
	assert.equal(await item(child.id).count(), 1);
	await item(child.id).click();
	await graphCount(total);
	assert.equal(await item(child.id).getAttribute("aria-pressed"), "true");
	assert.equal(await item(root.id).getAttribute("aria-pressed"), "true");
	await item(root.id).click();
	await graphCount(child.instanceCount);
	checks.push({
		name: "abstract filtering, folding and overlapping selections",
		familyCount: total,
		directChildCount: child.instanceCount
	});
	await page.getByRole("button", { name: "清除筛选", exact: true }).click();
	await graphCount(catalog.instanceCount);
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
