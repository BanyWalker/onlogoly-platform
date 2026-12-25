// Read-only browser check against the current model. Compare actual SVG routes, not only the footer count.
import assert from "node:assert/strict";

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const browser = await chromium.launch({ channel: "chrome", headless: true });
try {
	const page = await browser.newPage({ viewport: { width: 1680, height: 960 } });
	const errors = [];
	page.on("pageerror", error => errors.push(error.message));
	await page.route("**/api/**", route => (route.request().method() === "GET" ? route.continue() : route.abort()));
	const response = page.waitForResponse(r => new URL(r.url()).pathname === "/api/v1/object-model/graph");
	await page.goto((process.env.GRAPH_TEST_URL || "http://127.0.0.1:5174") + "/object-model");
	const { objects, relations, domains } = (await (await response).json()).data;
	const vertices = page.locator(".workbench .vertex");
	await vertices.first().waitFor();
	const ids = new Set(objects.filter(o => o.status !== "deprecated").map(o => o.id));
	const edges = relations
		.filter(r => r.status !== "deprecated" && ids.has(r.sourceType))
		.flatMap(r =>
			[r.targetType]
				.flat()
				.filter(t => ids.has(t))
				.map(t => [r.id, r.sourceType, t])
		);
	const direct = id => edges.filter(([, source, target]) => source === id || target === id);
	const id = [...ids].sort((a, b) => direct(b).length - direct(a).length)[0];
	assert.ok(direct(id).length, "当前模型需要包含业务关系");
	const panel = page.locator(".workbench .content > aside");
	const rows = panel.locator(".direct-relation");
	const wires = () =>
		page
			.locator(".edges g[data-from]")
			.evaluateAll(lines => lines.map(g => [g.dataset.from, g.dataset.to, g.querySelector(".wire").getAttribute("d")]).sort());
	const rowKeys = () =>
		rows.evaluateAll(items => items.map(b => [b.dataset.relationId, b.dataset.source, b.dataset.target]).sort());
	const modes = page.locator(".density");
	const routing = page.getByRole("group", { name: "走线方式" });
	const toggle = name => routing.getByRole("button", { name }).click();
	const checkDefaultRouting = async () => {
		const buttons = routing.getByRole("button");
		assert.deepEqual(await buttons.evaluateAll(items => items.map(b => b.getAttribute("aria-label"))), [
			"斜向连线",
			"独立连线",
			"等宽线束"
		]);
		assert.equal(await buttons.first().getAttribute("aria-pressed"), "true");
		assert.equal(await page.locator(".edges.diagonal").count(), 1);
	};
	await checkDefaultRouting();
	const canvas = page.locator(".workbench .scene");
	const camera = () => canvas.evaluate(el => el.style.transform);
	const initial = await wires();
	const transform = await camera();
	const domainsById = new Map(objects.map(o => [o.id, o.domainId]));
	const key = (a, b) => JSON.stringify([a, b]);
	const all = new Set(edges.map(([, a, b]) => key(a, b)));
	const directions = lines =>
		new Set(
			lines.flatMap(([a, b]) => {
				const from = domainsById.get(a),
					to = domainsById.get(b);
				return from === to ? [] : ["out/" + a, "in/" + b, key(from, to)];
			})
		);
	assert.deepEqual(directions(initial), directions(edges.map(([, a, b]) => [a, b])));
	assert.deepEqual(new Set(initial.flatMap(([a, b]) => [a, b])), new Set(edges.flatMap(([, a, b]) => [a, b])));
	const hidden = new Set(all);
	for (const [a, b] of initial) assert.ok(hidden.delete(key(a, b)));
	const counts = new Map();
	for (const k of hidden) {
		for (const endpoint of new Set(JSON.parse(k))) counts.set(endpoint, (counts.get(endpoint) ?? 0) + 1);
	}
	const badges = page.locator(".scene .expand-lines, .scene [data-expand-id]");
	assert.equal(await badges.count(), 0);
	const expand = panel.getByRole("button", { name: "展开连线", exact: true });
	const collapse = panel.getByRole("button", { name: "收起连线", exact: true });
	const clearHover = () => page.locator(".range-button").hover();
	const legend = page.locator(".workbench footer .topology-legend");
	await legend.locator("i.dashed").waitFor();
	assert.ok((await legend.innerText()).includes("继承关系"));
	assert.doesNotMatch(await page.locator(".workbench footer").innerText(), /悬停|单击查看|双击聚焦/);
	const pressed = page.locator('.workbench .vertex[aria-pressed="true"]');
	const litPairs = () =>
		page.locator(".edges g.lit[data-from]").evaluateAll(items => items.map(g => [g.dataset.from, g.dataset.to]).sort());
	const checkObjectSelection = async (objectId, visible) => {
		await panel.locator("h3").hover();
		assert.equal(await pressed.getAttribute("data-object-id"), objectId);
		assert.ok(await pressed.evaluate(el => el.matches(".important:not(.muted)")));
		assert.deepEqual(
			await litPairs(),
			visible
				.filter(([a, b]) => a === objectId || b === objectId)
				.map(([a, b]) => [a, b])
				.sort()
		);
	};
	const checkEdgeSelection = async (a, b) => {
		await panel.locator("h3").hover();
		assert.equal(await pressed.count(), 0);
		assert.deepEqual(await litPairs(), [[a, b]]);
		const ends = await page.locator(".vertex.important:not(.muted)").evaluateAll(items => items.map(el => el.dataset.objectId));
		assert.deepEqual(new Set(ends), new Set([a, b]));
	};
	const parents = new Map(objects.map(o => [o.id, o.parentTypeId]));
	const inherited = page.locator(".edges .inherited-wire");
	const inheritancePaths = () =>
		inherited.evaluateAll(paths => paths.map(p => [p.dataset.from, p.dataset.to, p.getAttribute("d")]).sort());
	const expectedInheritance = child => {
		const chain = new Set([child]);
		let parent = parents.get(child);
		while (ids.has(parent) && !chain.has(parent)) {
			chain.add(parent);
			parent = parents.get(parent);
		}
		chain.delete(child);
		const own = new Set(direct(child).map(([r]) => r));
		const pairs = edges
			.filter(([r, a, b]) => !own.has(r) && (chain.has(a) || chain.has(b)))
			.map(([, a, b]) => key(chain.has(a) ? child : a, chain.has(b) ? child : b));
		return new Set(pairs);
	};
	const children = [...ids].filter(child => parents.get(child) && expectedInheritance(child).size);
	assert.equal(await inherited.count(), 0);
	if (children.length) {
		const example = children.find(child => !direct(child).length) ?? children[0];
		const deep = children.find(child => parents.get(parents.get(child))) ?? example;
		const checkHover = async (child, scope = "全部") => {
			const before = await camera();
			const vertex = page.locator(`.vertex[data-object-id="${child}"]`);
			await vertex.hover();
			const expected = [...expectedInheritance(child)].filter(pair => {
				const [a, b] = JSON.parse(pair);
				return scope === "全部" || (domainsById.get(a) === domainsById.get(b)) === (scope === "域内");
			});
			const preview = await inheritancePaths();
			assert.deepEqual(preview.map(([a, b]) => key(a, b)).sort(), expected.sort());
			assert.equal(await camera(), before);
			await clearHover();
			assert.equal(await inherited.count(), 0);
			assert.equal(await camera(), before);
			await vertex.click();
			await panel.locator("h3").hover();
			assert.deepEqual(await inheritancePaths(), preview);
			await panel.getByRole("tab").nth(1).click();
			assert.deepEqual(await inheritancePaths(), preview);
			await page.locator(`.vertex[data-object-id="${parents.get(child)}"]`).hover();
			assert.deepEqual(await inheritancePaths(), preview);
			await panel.locator(".dismiss").click();
			assert.equal(await inherited.count(), 0);
			await page.waitForFunction(value => document.querySelector(".workbench .scene").style.transform === value, before);
		};
		for (const style of ["斜向连线", "独立连线", "等宽线束"]) {
			await toggle(style);
			await checkHover(example);
		}
		await toggle("斜向连线");
		await modes.getByRole("button", { name: "完整" }).click();
		await checkHover(deep);
		await modes.getByRole("button", { name: "动态" }).click();
		for (const scope of ["域内", "跨域", "全部"]) {
			await page.locator(".range-button").click();
			await page.getByRole("menuitem", { name: new RegExp("^" + scope) }).click();
			await checkHover(example, scope);
		}
		assert.deepEqual(await wires(), initial);
		assert.equal(await camera(), transform);
		console.log("继承线悬停预览、选中保持、移出还原、走线方式与关系范围核对通过");
	}
	const adjacent = id => new Set(direct(id).map(([, a, b]) => key(a, b)));
	const most = [...counts.keys()].sort((a, b) => adjacent(b).size - adjacent(a).size)[0];
	if (most) {
		const vertex = page.locator(`.vertex[data-object-id="${most}"]`);
		const checkExpanded = async expectedCamera => {
			const now = await wires();
			assert.deepEqual(new Set(now.filter(([a, b]) => a === most || b === most).map(([a, b]) => key(a, b))), adjacent(most));
			assert.equal(now.length, initial.length + counts.get(most));
			assert.equal(await camera(), expectedCamera);
			assert.equal(await badges.count(), 0);
		};
		await vertex.hover();
		await checkExpanded(transform);
		await clearHover();
		assert.deepEqual(await wires(), initial);
		await vertex.click();
		await collapse.waitFor();
		await panel.locator("h3").hover();
		await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
		const docked = await camera();
		await checkExpanded(docked);
		const crossing = page.locator(".edges g.dim[data-from] .branch-hit").first();
		if (await crossing.count()) {
			await crossing.dispatchEvent("mouseenter");
			assert.deepEqual(new Set((await litPairs()).map(([a, b]) => key(a, b))), adjacent(most));
			await crossing.dispatchEvent("mouseleave");
		}
		await collapse.click();
		assert.deepEqual(await wires(), initial);
		await expand.click();
		await checkExpanded(docked);
		await page.keyboard.press("Escape");
		assert.deepEqual(await wires(), initial);
		assert.equal(await camera(), docked);
		await expand.click();
		await collapse.click();
		assert.deepEqual(await wires(), initial);
		await expand.click();
		await page.locator(".workbench .stage").click({ position: { x: 4, y: 4 } });
		assert.equal(await camera(), docked);
		assert.deepEqual(await wires(), initial);
		assert.deepEqual(await rowKeys(), direct(most).sort());
		await panel.locator(".dismiss").click();
		await page.waitForFunction(value => document.querySelector(".workbench .scene").style.transform === value, transform);
		console.log("无节点角标，悬停、详情展开、收起与视角核对通过，直接连线", adjacent(most).size, "条");
	}
	const areas = await page.locator(".cross-badge").evaluateAll(items => items.map(b => b.dataset.domainId));
	for (const area of areas) {
		const button = page.locator(`.cross-badge[data-domain-id="${area}"]`);
		const incident = (a, b) => (domainsById.get(a) === area) !== (domainsById.get(b) === area);
		const total = new Set(edges.filter(([, a, b]) => incident(a, b)).map(([, a, b]) => key(a, b))).size;
		const drawn = initial.filter(([a, b]) => incident(a, b)).length;
		assert.equal((await button.textContent()).replace(/\s/g, ""), "跨域" + (drawn === total ? total : drawn + "/" + total) + "↗");
		await button.click();
		assert.equal((await wires()).filter(([a, b]) => incident(a, b)).length, total);
		assert.equal(await page.locator(".edges g.lit").count(), total);
		assert.equal(await camera(), transform);
		await page.keyboard.press("Escape");
		assert.deepEqual(await wires(), initial);
	}
	if (areas.length) {
		const cross = page.locator(".cross-badge").first();
		await cross.click();
		await page.getByRole("button", { name: "跨域明细" }).click();
		const inspector = panel.locator(".branch-inspector");
		const total = edges.filter(([, a, b]) => (domainsById.get(a) === areas[0]) !== (domainsById.get(b) === areas[0])).length;
		assert.equal(await inspector.locator(".branch-target").count(), total);
		await inspector.locator(".el-select").first().click();
		await page.locator(".el-select-dropdown:visible .el-select-dropdown__item").nth(1).click();
		await page.keyboard.press("Escape");
		await panel.waitFor({ state: "hidden" });
		assert.deepEqual(await wires(), initial);
		assert.equal(await camera(), transform);
		// Opening a local view while details are docked must not resize the canvas.
		await page.locator(`.vertex[data-object-id="${id}"]`).click();
		await rows.first().waitFor();
		await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
		const docked = await camera();
		await cross.click();
		await inspector.waitFor();
		assert.equal(await camera(), docked);
		await page.keyboard.press("Escape");
		await rows.first().waitFor();
		assert.deepEqual(await rowKeys(), direct(id).sort());
		assert.equal(await camera(), docked);
		await panel.locator(".dismiss").click();
		await page.waitForFunction(value => document.querySelector(".workbench .scene").style.transform === value, transform);
	}
	await modes.getByRole("button", { name: "完整" }).click();
	const complete = await wires();
	assert.equal(await badges.count(), 0);
	assert.equal(complete.length, all.size);
	assert.deepEqual(
		complete.filter(([a, b]) => !hidden.has(key(a, b))),
		initial
	);
	assert.equal(await camera(), transform);
	console.log("动态", initial.length, "/ 完整", complete.length, "个有向连线，", areas.length, "个领域的跨域展开核对通过");
	const pairs = lines => lines.map(([a, b]) => key(a, b));
	await toggle("独立连线");
	const fullIndependent = await wires();
	assert.deepEqual(pairs(fullIndependent), pairs(complete));
	assert.equal(await camera(), transform);
	await modes.getByRole("button", { name: "动态" }).click();
	assert.deepEqual(
		await wires(),
		fullIndependent.filter(([a, b]) => !hidden.has(key(a, b)))
	);
	assert.equal(await camera(), transform);
	await modes.getByRole("button", { name: "完整" }).click();
	await toggle("等宽线束");
	const fullBundle = await wires();
	assert.deepEqual(pairs(fullBundle), pairs(complete));
	await modes.getByRole("button", { name: "动态" }).click();
	const simpleBundle = await wires();
	assert.deepEqual(pairs(simpleBundle), pairs(initial));
	if (most) {
		const vertex = page.locator(`.vertex[data-object-id="${most}"]`);
		await vertex.hover();
		const expanded = (await wires()).filter(([a, b]) => a === most || b === most);
		assert.deepEqual(new Set(pairs(expanded)), adjacent(most));
		await clearHover();
		assert.deepEqual(await wires(), simpleBundle);
	}
	assert.deepEqual(
		fullBundle.filter(([a, b]) => !hidden.has(key(a, b))),
		simpleBundle
	);
	assert.equal(await camera(), transform);
	assert.equal(await badges.count(), 0);
	const widths = await page
		.locator(".edges .wire-group:not(.highlight) .ink")
		.evaluateAll(ink => ink.map(path => getComputedStyle(path).strokeWidth));
	assert.ok(new Set(widths).size <= 1);
	const trunks = page.locator(".edges .trunk-hit");
	if (await trunks.count()) {
		const point = await trunks.evaluateAll(items => {
			for (const path of items.sort((a, b) => b.getTotalLength() - a.getTotalLength())) {
				for (const part of [0.5, 0.25, 0.75]) {
					const p = path.getPointAtLength(path.getTotalLength() * part).matrixTransform(path.getScreenCTM());
					if (document.elementFromPoint(p.x, p.y) === path) return [p.x, p.y];
				}
			}
		});
		assert.ok(point);
		await page.mouse.move(...point);
		const tip = page.locator(".wire-tip");
		await tip.waitFor();
		const hot = page.locator(".edges g.lit[data-from]");
		const endpoints = await hot.evaluateAll(items => items.map(g => [g.dataset.from, g.dataset.to]));
		assert.ok(endpoints.length >= 2);
		assert.ok([0, 1].some(index => endpoints.every(pair => pair[index] === endpoints[0][index])));
		assert.ok((await tip.innerText()).includes(endpoints.length + " 条连线"));
		await page.mouse.click(...point);
		await clearHover();
		assert.equal(await hot.count(), endpoints.length);
		assert.equal(await camera(), transform);
		await page.getByRole("button", { name: "查看线束关系" }).click();
		const drawer = page.locator(".el-drawer:visible");
		const definitions = new Set(edges.filter(([, a, b]) => endpoints.some(([x, y]) => x === a && y === b)).map(([id]) => id));
		await drawer.locator(".list-group").first().waitFor();
		assert.equal(await drawer.locator(".list-group").count(), definitions.size);
		await page.keyboard.press("Escape");
		await drawer.waitFor({ state: "hidden" });
		await page.keyboard.press("Escape");
		assert.equal(await page.getByRole("button", { name: "取消固定" }).count(), 0);
		assert.deepEqual(await wires(), simpleBundle);
		await page.mouse.click(...point);
		await page.locator(".workbench .stage").click({ position: { x: 4, y: 4 } });
		assert.equal(await page.getByRole("button", { name: "取消固定" }).count(), 0);
		assert.equal(await camera(), transform);
	}
	await toggle("斜向连线");
	assert.deepEqual(await wires(), initial);
	assert.equal(await camera(), transform);
	assert.equal(await trunks.count(), 0);
	console.log("独立、斜向和等宽线束的关系覆盖、视角和线束交互核对通过");
	for (const density of ["动态", "完整"]) {
		await page.locator(".density").getByRole("button", { name: density }).click();
		const before = await wires();
		const vertex = page.locator(`.vertex[data-object-id="${id}"]`);
		await vertex.hover();
		const preview = await wires();
		await vertex.click();
		await rows.first().waitFor();
		assert.deepEqual(await rowKeys(), direct(id).sort());
		assert.equal(await collapse.count(), Number(density === "动态" && counts.has(id)));
		assert.equal(await panel.locator(".el-select").count(), 0);
		await checkObjectSelection(id, preview);
		assert.deepEqual(await wires(), preview);
		const tabs = panel.locator(".details-tabs").getByRole("tab");
		assert.equal(await tabs.count(), 3);
		for (const index of [1, 2, 0]) {
			await tabs.nth(index).click();
			assert.equal(await panel.locator(".el-tabs__nav-wrap.is-scrollable").count(), 0);
			assert.ok(await tabs.evaluateAll(items => items.every(el => el.scrollWidth <= el.clientWidth + 1)));
			await checkObjectSelection(id, preview);
			assert.deepEqual(await wires(), preview);
		}
		if (await collapse.count()) await collapse.click();
		assert.deepEqual(await wires(), before);
		const first = rows.first();
		const [source, target] = await first.evaluate(el => [el.dataset.source, el.dataset.target]);
		await first.hover();
		assert.equal(await page.locator(`.edges g.lit[data-from="${source}"][data-to="${target}"]`).count(), 1);
		await clearHover();
		assert.deepEqual(await wires(), before);
		const folded = direct(id).find(([, a, b]) => !before.some(([x, y]) => x === a && y === b));
		const pick = folded
			? panel.locator(`.direct-relation[data-source="${folded[1]}"][data-target="${folded[2]}"]`).first()
			: rows.last();
		const [a, b] = await pick.evaluate(el => [el.dataset.source, el.dataset.target]);
		await pick.click();
		await panel.locator(".relation-endpoints").waitFor();
		await checkEdgeSelection(a, b);
		const after = await wires();
		assert.deepEqual(
			after.filter(([x, y]) => !(folded && x === a && y === b)),
			before
		);
		await panel.getByText("← 返回详情").click();
		assert.deepEqual(await rowKeys(), direct(id).sort());
		await checkObjectSelection(id, before);
		assert.deepEqual(await wires(), before);
		await panel.locator(".dismiss").click();
		assert.equal(await pressed.count(), 0);
		assert.deepEqual(await wires(), before);
		console.log(density, before.length, "条连线，详情", direct(id).length, "条");
	}
	const lines = await wires();
	const between = (a, b) => edges.filter(([, source, target]) => source === a && target === b);
	const single = lines.find(([a, b]) => a !== b && between(a, b).length === 1);
	if (single) {
		const [a, b] = single;
		await page.locator(`.edges g[data-from="${a}"][data-to="${b}"] .branch-hit`).dispatchEvent("click");
		await panel.locator(".relation-endpoints").waitFor();
		await checkEdgeSelection(a, b);
		for (const style of ["等宽线束", "独立连线", "斜向连线"]) {
			await toggle(style);
			await checkEdgeSelection(a, b);
		}
		await page.keyboard.press("Escape");
		await panel.waitFor({ state: "hidden" });
		assert.deepEqual(await wires(), lines);
	}
	const merged = lines.find(([a, b]) => between(a, b).length > 1);
	if (merged) {
		const [a, b] = merged;
		await page.locator(`.edges g[data-from="${a}"][data-to="${b}"] .branch-hit`).dispatchEvent("click");
		await rows.first().waitFor();
		assert.deepEqual(await rowKeys(), between(a, b).sort());
		await checkEdgeSelection(a, b);
		await rows.first().click();
		await panel.locator(".relation-endpoints").waitFor();
		await checkEdgeSelection(a, b);
		await panel.getByText("← 返回详情").click();
		await checkEdgeSelection(a, b);
		await panel.locator(".dismiss").click();
		assert.deepEqual(await wires(), lines);
	}
	console.log("对象、单条及合并连线选中状态、关系详情与返回核对通过");
	const empty = domains.find(d => d.objectCount === 0);
	if (empty) {
		const folders = page.locator(".catalog .folder");
		assert.equal(await folders.count(), domains.length);
		const folder = folders.filter({ has: page.getByText(empty.name, { exact: true }) });
		assert.equal(await folder.locator("small").innerText(), "0");
		await folder.click();
		await panel.getByRole("heading", { name: empty.name, exact: true }).waitFor();
		if (empty.description) assert.ok((await panel.innerText()).includes(empty.description));
		await panel.getByRole("button", { name: "查询关系清单" }).click();
		const drawer = page.locator(".el-drawer:visible");
		await drawer.locator(".list-group").first().waitFor();
		assert.equal(await drawer.locator(".list-group").count(), new Set(edges.map(([key]) => key)).size);
		const [relationId] = edges[0];
		await drawer.locator("input").fill(relationId);
		await drawer.getByText(relationId, { exact: true }).first().waitFor();
		await page.keyboard.press("Escape");
		await drawer.waitFor({ state: "hidden" });
		await page.getByRole("button", { name: "全量拓扑" }).click();
		await vertices.first().waitFor();
		assert.equal(await vertices.count(), ids.size);
		assert.deepEqual(await wires(), lines);
		console.log("空领域说明、关系检索与拓扑节点数核对通过");
	}
	if (areas.length) {
		await page.getByRole("button", { name: "领域总览", exact: true }).click();
		const rays = page.locator(".rays > g");
		await rays.locator(".tag").first().click();
		const drawer = page.locator(".el-drawer:visible");
		await drawer.waitFor();
		assert.equal(await page.locator(".rays > g.selected").count(), 1);
		await page.keyboard.press("Escape");
		await drawer.waitFor({ state: "hidden" });
		assert.equal(await page.locator(".rays > g.selected").count(), 0);
		await page.getByRole("button", { name: "全量拓扑", exact: true }).click();
		await vertices.first().waitFor();
	}
	await toggle("独立连线");
	await page.reload();
	await vertices.first().waitFor();
	await checkDefaultRouting();
	assert.deepEqual(errors, []);
} finally {
	await browser.close();
}
