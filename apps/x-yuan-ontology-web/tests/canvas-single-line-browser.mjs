// Exercise the real canvas, then an in-memory model with reverse, union and
// self relations. UI interactions must never write workspace definitions.
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const output = resolve(process.env.SINGLE_LINE_OUTPUT || "../../../tool-results/single-line-relations-20261207");
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ channel: "chrome", headless: true });
const page = await browser.newPage({ viewport: { width: 1840, height: 1120 } });
page.setDefaultTimeout(15000);
const errors = [], writes = [], checks = [];
page.on("pageerror", error => errors.push(error.message));
await page.route("**/api/**", async route => {
	if (route.request().method() === "GET") return route.continue();
	writes.push({ path: new URL(route.request().url()).pathname, method: route.request().method() });
	return route.abort();
});
async function idle() {
	await page.waitForFunction(() => {
		const graph = document.querySelector(".object-canvas")?.__vueParentComponent.setupState.graph;
		const q = graph?.renderer.schedule.queue;
		return graph?.getNodes().length && q && !q.isFlushing && !q.isFlushPending && !q.queue.length && graph.getEdges().every(edge => graph.findViewByCell(edge)?.routePoints);
	});
	await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}
async function snapshot() {
	await idle();
	return page.evaluate(() => {
		const component = document.querySelector(".object-canvas").__vueParentComponent, graph = component.setupState.graph;
		const failures = [], luminance = color => {
			const rgb = color.match(/^#([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i);
			return rgb ? .2126 * parseInt(rgb[1], 16) + .7152 * parseInt(rgb[2], 16) + .0722 * parseInt(rgb[3], 16) : 0;
		};
		const edges = graph.getEdges().map(edge => {
			const data = edge.getData(), view = graph.findViewByCell(edge), points = data.routePoints;
			if (data.part === "branch") failures.push([edge.id, "branch remains"]);
			for (const end of ["source", "target"]) {
				const ref = end === "source" ? edge.getSource() : edge.getTarget();
				const node = graph.getCellById(ref.cell), port = node?.getPort(ref.port);
				if (!port) { failures.push([edge.id, end, "missing real port"]); continue; }
				const { x, y } = port.args, { width, height } = node.getSize();
				if (!component.props.readOnly && port.attrs.hitArea.magnet !== true) failures.push([edge.id, end, "port is not connectable"]);
				if (x < -.01 || x > width + .01 || y < -.01 || y > height + .01 || ![Math.abs(x), Math.abs(y), Math.abs(x - width), Math.abs(y - height)].some(value => value < .01)) failures.push([edge.id, end, "port off boundary"]);
				const origin = node.getPosition(), expected = { x: origin.x + x, y: origin.y + y }, actual = end === "source" ? view.sourcePoint : view.targetPoint;
				if (Math.hypot(actual.x - expected.x, actual.y - expected.y) > .05) failures.push([edge.id, end, "line and port drift"]);
				const dot = graph.findViewByCell(node).findPortElem(ref.port, "circle"), box = dot.getBoundingClientRect();
				const center = graph.clientToLocal({ x: box.x + box.width / 2, y: box.y + box.height / 2 });
				if (Math.hypot(center.x - actual.x, center.y - actual.y) > .05) failures.push([edge.id, end, "SVG dot drift"]);
				if (!component.props.edgeColor && luminance(port.attrs.circle.fill) >= luminance(edge.attr("line/stroke"))) failures.push([edge.id, end, "port is not darker than line"]);
			}
			if (points.length !== (data.sourceType === data.targetType ? 4 : 2)) failures.push([edge.id, "unexpected route"]);
			if (edge.attr("line/sourceMarker") != null) failures.push([edge.id, "floating source marker"]);
			if (data.collapsed) {
				if (data.labelText !== String(data.relationIds.length)) failures.push([edge.id, "incorrect count badge"]);
				const own = graph.getCellById(data.sourceType).getPorts().filter(port => port.id.startsWith(`${edge.id}:source`));
				if (own.length !== 1) failures.push([edge.id, "aggregate has multiple source ports"]);
				if (!view.container.querySelector(".relationship-count-label")) failures.push([edge.id, "missing badge"]);
			}
			return { id: edge.id, ...data, source: edge.getSource(), target: edge.getTarget(), lineColor: edge.attr("line/stroke") };
		});
		const connectedPorts = graph.getNodes().flatMap(node => node.getPorts()).filter(port => !port.id.startsWith("p-"));
		if (connectedPorts.length !== edges.length * 2) failures.push(["extra virtual or disconnected ports remain"]);
		return { failures, edges, positions: Object.fromEntries(graph.getNodes().map(node => [node.id, node.getPosition()])), zoom: graph.zoom(), relations: component.props.relations };
	});
}
async function audit(name) {
	const state = await snapshot();
	assert.deepEqual(state.failures, [], name);
	checks.push({ name, edges: state.edges.length, groups: state.edges.filter(edge => edge.collapsed).length });
	return state;
}
async function mode(label) {
	await page.locator(".relation-display-select .el-select__wrapper").filter({ hasText: /聚合显示|全部展开/ }).click();
	await page.getByRole("option", { name: label, exact: true }).click();
	await page.waitForFunction(mode => document.querySelector(".object-canvas").__vueParentComponent.props.relationDisplay === mode, label === "全部展开" ? "expanded" : "auto");
	await idle();
}
function badge(edge) { return page.locator(`[data-cell-id=${JSON.stringify(edge.id)}] .relationship-count-label`); }
try {
	await page.goto((process.env.SINGLE_LINE_URL || "http://127.0.0.1:5174") + "/object-model");
	const initial = await audit("current model: one real port at each end of each group");
	const group = initial.edges.find(edge => edge.collapsed && edge.sourceType !== edge.targetType);
	assert(group, "current model supplies a relationship group");
	await badge(group).hover();
	await page.locator('[role="tooltip"][aria-label="聚合关系明细"]').waitFor({ state: "visible" });
	const hoverText = await page.locator('[role="tooltip"][aria-label="聚合关系明细"]').innerText();
	for (const id of group.relationIds) assert(hoverText.includes(initial.relations.find(relation => relation.id === id).name));
	await badge(group).click();
	await page.getByRole("button", { name: "折叠此组连线", exact: true }).waitFor();
	const expanded = await audit("clicking count directly expands only the chosen group");
	assert.equal(expanded.edges.filter(edge => edge.groupId === group.groupId).length, group.relationIds.length);
	assert(expanded.edges.filter(edge => edge.groupId === group.groupId).every(edge => !edge.collapsed));
	assert.deepEqual(expanded.positions, initial.positions);
	assert.equal(expanded.zoom, initial.zoom);
	assert.deepEqual(expanded.relations, initial.relations);
	await page.getByRole("button", { name: "折叠此组连线", exact: true }).click();
	await page.getByRole("button", { name: "展开此组连线", exact: true }).waitFor();
	const folded = await audit("folding restores a single line and two ports");
	assert.equal(folded.edges.filter(edge => edge.groupId === group.groupId).length, 1);
	await page.getByRole("button", { name: "关闭关系列表" }).click();
	await page.mouse.move(420, 150);
	await page.evaluate(() => document.querySelector(".object-canvas").__vueParentComponent.setupState.graph.trigger("blank:click"));
	await page.screenshot({ path: resolve(output, "single-line-current-model.png") });
	for (const zoom of [50, 100, 150]) {
		await page.evaluate(zoom => document.querySelector(".object-canvas").__vueParentComponent.exposed.setZoomPercent(zoom), zoom);
		await audit(`zoom ${zoom}: no floating ports`);
	}
	await mode("全部展开");
	assert((await audit("global expanded view")).edges.every(edge => !edge.collapsed));
	await mode("聚合显示");
	await audit("global aggregate view");
	const origin = initial.positions[group.sourceType];
	for (const offset of [{ x: 40, y: 28 }, { x: 0, y: 0 }]) {
		await page.evaluate(({ id, origin, offset }) => {
			const graph = document.querySelector(".object-canvas").__vueParentComponent.setupState.graph, node = graph.getCellById(id);
			graph.trigger("node:mousedown", { node, e: { button: 0 } });
			node.setPosition(origin.x + offset.x, origin.y + offset.y);
			graph.trigger("node:moving", { node });
		}, { id: group.sourceType, origin, offset });
		await audit(`drag ${offset.x},${offset.y}: endpoints and lines stay attached`);
	}
	await page.reload(); await idle();
	await page.setViewportSize({ width: 1440, height: 900 });
	await audit("narrow viewport");
	await page.screenshot({ path: resolve(output, "single-line-1440.png") });

	const object = (id, name, x, y) => ({ id, name, domainId: "demo", identityAttrNames: ["编号"], completeness: "complete", status: "active", revision: 1, layout: { x, y } });
	const relation = (id, sourceType, targetType) => ({ id, name: id, sourceType, targetType, sourceCardinality: { min: 0, max: "N" }, targetCardinality: { min: 0, max: "N" }, compositionKind: "Association", status: "active", revision: 1 });
	const fixture = { layoutRevision: 1, domains: [{ domainId: "demo", name: "验证", color: "#38A6F2" }], objects: [object("a", "主体", 100, 100), object("b", "公司", 500, 100), object("c", "资料", 100, 350)], relations: [relation("hold", "a", ["b", "c"]), relation("control", "a", "b"), relation("publish", "a", "c"), relation("reverse-1", "b", "a"), relation("reverse-2", "b", "a"), relation("parent", "c", "c"), relation("child", "c", "c")] };
	await page.route("**/api/v1/object-model/graph*", route => route.fulfill({ json: { requestId: "single-line-test", data: fixture } }));
	await page.reload();
	await page.waitForFunction(() => document.querySelector(".object-canvas")?.__vueParentComponent.setupState.graph?.getNodes().some(node => node.id === "a"));
	const mixed = await audit("union, reverse and self groups each have their own single line");
	assert.equal(mixed.edges.length, 4);
	assert(mixed.edges.every(edge => edge.collapsed && edge.labelText === "2"));
	await mode("全部展开");
	const all = await audit("expanded fixture restores every relation and union branch");
	assert.equal(all.edges.length, 8);
	assert(all.edges.every(edge => !edge.collapsed));
	await mode("聚合显示");
	const self = (await snapshot()).edges.find(edge => edge.sourceType === edge.targetType);
	await badge(self).hover();
	await badge(self).click();
	await page.getByRole("button", { name: "折叠此组连线", exact: true }).waitFor();
	const selfExpanded = await audit("self group expands to two genuine loops without floating markers");
	assert.equal(selfExpanded.edges.filter(edge => edge.sourceType === edge.targetType).length, 2);
	assert.deepEqual(writes, []); assert.deepEqual(errors, []);
	await writeFile(resolve(output, "verification.json"), JSON.stringify({ status: "PASS", checks, errors, writes }, null, 2));
	console.log(JSON.stringify({ status: "PASS", checks, errors, writes }, null, 2));
} catch (error) {
	await page.screenshot({ path: resolve(output, "failure.png") });
	throw error;
} finally { await browser.close(); }
