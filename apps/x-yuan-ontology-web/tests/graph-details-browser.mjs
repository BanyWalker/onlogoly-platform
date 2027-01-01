// Read-only browser check against the current model. Compare actual SVG routes, not only the footer count.
import assert from "node:assert/strict";

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const browser = await chromium.launch({ channel: "chrome", headless: true });
try {
	const page = await browser.newPage({ viewport: { width: 1680, height: 960 } });
	const errors = [];
	page.on("pageerror", error => errors.push(error.message));
	// Hold the classification request until the graph and domain directory
	// have arrived. No provisional layout or empty state should be painted.
	let releaseCatalog;
	const catalogGate = new Promise(resolve => {
		releaseCatalog = resolve;
	});
	await page.route("**/api/**", async route => {
		if (route.request().method() !== "GET") return route.abort();
		if (new URL(route.request().url()).pathname === "/api/v1/facts/object-types") await catalogGate;
		return route.continue();
	});
	const response = page.waitForResponse(r => new URL(r.url()).pathname === "/api/v1/object-model/graph");
	const directory = page.waitForResponse(r => new URL(r.url()).pathname === "/api/v1/terminology/domains");
	await page.goto((process.env.GRAPH_TEST_URL || "http://127.0.0.1:5174") + "/object-model");
	const { objects, relations, domains } = (await (await response).json()).data;
	await (await directory).finished();
	await page.locator(".workbench .stage").waitFor();
	await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
	assert.equal(await page.locator(".workbench .stage .scene, .workbench .stage .empty").count(), 0);
	assert.ok(await page.locator(".workbench .surface > .el-loading-mask").isVisible());
	releaseCatalog();
	const vertices = page.locator(".workbench .vertex");
	await vertices.first().waitFor();
	const catalog = page.locator("#graph-catalog");
	const openCatalog = page.getByRole("button", { name: "展开对象目录" });
	assert.ok(await catalog.isHidden());
	assert.ok(await openCatalog.isVisible());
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
	// Check unscaled CSS dimensions so camera changes cannot mask oversized labels.
	const sizes = await vertices.evaluateAll(items =>
		items.map(el => [el.offsetWidth, el.offsetHeight, getComputedStyle(el.querySelector("span")).fontSize])
	);
	for (const size of sizes) assert.deepEqual(size, [110, 32, "14px"]);
	const types = await page
		.locator(".leaf-group .classification-node")
		.evaluateAll(items => items.map(el => [el.offsetHeight, getComputedStyle(el.querySelector("span")).fontSize]));
	for (const size of types) assert.deepEqual(size, [26, "14px"]);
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
	const visiblePoint = paths =>
		paths.evaluateAll(items => {
			for (const path of items.sort((a, b) => b.getTotalLength() - a.getTotalLength())) {
				for (const part of [0.5, 0.25, 0.75]) {
					const p = path.getPointAtLength(path.getTotalLength() * part).matrixTransform(path.getScreenCTM());
					if (document.elementFromPoint(p.x, p.y) === path) return [p.x, p.y];
				}
			}
		});
	const strokeWidth = selector =>
		page
			.locator(selector)
			.first()
			.evaluate(el => parseFloat(getComputedStyle(el).strokeWidth));
	// A real pointer activates CSS :hover, unlike dispatching mouseenter alone.
	const checkHoverStroke = async (paths, visible) => {
		const point = await visiblePoint(paths);
		assert.ok(point);
		await page.mouse.move(...point);
		const hit = page.locator(".edges .branch-hit:hover");
		assert.ok((await strokeWidth(".edges .branch-hit:hover")) >= 7);
		assert.equal(await hit.evaluate(el => getComputedStyle(el).stroke), "rgba(0, 0, 0, 0)");
		const width = await strokeWidth(visible);
		assert.ok(width > 0 && width < 2, "连线高亮应保持纤细");
		return point;
	};
	const legend = page.locator(".workbench footer .topology-legend");
	await legend.locator("i.dashed").waitFor();
	assert.ok((await legend.innerText()).includes("继承关系"));
	assert.doesNotMatch(await page.locator(".workbench footer").innerText(), /悬停|单击查看|双击聚焦/);
	const pressed = page.locator('.workbench .vertex[aria-pressed="true"]');
	const namesById = new Map(relations.map(r => [r.id, r.name]));
	const checkLabels = async child => {
		const inheritedPairs = child ? expectedInheritance(child) : new Map();
		const details = await page.locator(".edges").evaluate(svg => {
			const paths = Array.from(svg.querySelectorAll("g.lit[data-from], .inherited-wire"), el => [
				el.classList.contains("inherited-wire"),
				el.dataset.from,
				el.dataset.to
			]);
			const labels = Array.from(svg.querySelectorAll(".edge-label"), el => ({
				pair: [el.classList.contains("inherited-preview"), el.dataset.labelFrom, el.dataset.labelTo],
				text: el.textContent
			}));
			return { paths, labels };
		});
		assert.deepEqual(details.labels.map(l => l.pair).sort(), details.paths.sort());
		for (const {
			pair: [inherited, a, b],
			text
		} of details.labels) {
			const ids = inherited ? [...inheritedPairs.get(key(a, b))] : edges.filter(([, s, t]) => s === a && t === b).map(([r]) => r);
			const expected = ids.map(id => namesById.get(id)).join("");
			assert.equal(text.replaceAll("、", ""), expected.replaceAll("、", ""));
		}
	};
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
		await checkLabels();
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
		const pairs = new Map();
		for (const [r, a, b] of edges) {
			if (own.has(r) || !(chain.has(a) || chain.has(b))) continue;
			const pair = key(chain.has(a) ? child : a, chain.has(b) ? child : b);
			if (!pairs.has(pair)) pairs.set(pair, new Set());
			pairs.get(pair).add(r);
		}
		return pairs;
	};
	const children = [...ids].filter(child => parents.get(child) && expectedInheritance(child).size);
	const inheritedRows = panel.locator(".inherited-relation");
	const checkInheritedDetails = async (child, allowOpen) => {
		const expected = [...expectedInheritance(child)].flatMap(([pair, relations]) =>
			[...relations].map(id => [id, ...JSON.parse(pair)])
		);
		assert.deepEqual(await rowKeys(), direct(child).sort());
		const actual = await inheritedRows.evaluateAll(items =>
			items.map(b => ({
				key: [b.dataset.relationId, b.dataset.source, b.dataset.target],
				origin: b.closest(".connection-group").querySelector(".inherited-source")?.textContent,
				title: b.title
			}))
		);
		assert.deepEqual(actual.map(row => row.key).sort(), expected.sort());
		assert.equal(
			(await panel.getByRole("tab").first().innerText()).trim(),
			"业务关系 · " + (direct(child).length + expected.length)
		);
		const chain = new Set();
		for (let owner = parents.get(child); ids.has(owner) && !chain.has(owner); owner = parents.get(owner)) chain.add(owner);
		const originals = ([id, from, to]) =>
			edges.filter(([r, a, b]) => r === id && (chain.has(a) ? child : a) === from && (chain.has(b) ? child : b) === to);
		const displayed = await panel
			.locator(".connection-group .relation-item")
			.evaluateAll(items => items.map(b => [b.dataset.relationId, b.dataset.source, b.dataset.target]));
		const order = displayed.map(([id, from, to]) => {
			const direction = from === to ? 2 : from === child ? 0 : 1;
			const declarations = originals([id, from, to]);
			const depth = direct(child).some(([r]) => r === id)
				? 0
				: 1 + [...chain].findIndex(owner => declarations.some(([, a, b]) => a === owner || b === owner));
			return [direction, depth];
		});
		assert.deepEqual(
			order,
			[...order].sort(([a, x], [b, y]) => a - b || x - y),
			"业务关系应先按方向分组，再按继承层级排列"
		);
		for (const row of actual) {
			const owners = [...chain].filter(owner => originals(row.key).some(([, a, b]) => a === owner || b === owner));
			assert.equal(row.origin, "继承自 " + owners.map(id => objects.find(o => o.id === id).name).join("、"));
			assert.ok(row.title.startsWith(row.origin));
		}
		if (!allowOpen) return;
		const index = actual.findIndex(row => row.key[2] === child && originals(row.key).length === 1);
		const row = actual[Math.max(0, index)];
		const button = inheritedRows.nth(Math.max(0, index));
		await button.hover();
		const lit = () =>
			page.locator(".inherited-wire:not(.faded)").evaluateAll(lines => lines.map(el => [el.dataset.from, el.dataset.to]));
		assert.deepEqual(await lit(), [row.key.slice(1)]);
		await button.click();
		await panel.locator(".relation-endpoints").waitFor();
		assert.equal(await panel.locator(".inherited-source").innerText(), row.origin);
		assert.deepEqual(await lit(), [row.key.slice(1)]);
		if (index >= 0) {
			const [, a, b] = originals(row.key)[0];
			const endpoints = await panel.locator(".relation-endpoints").innerText();
			for (const id of [a, b]) assert.ok(endpoints.includes(objects.find(o => o.id === id).name));
		}
		await panel.getByText("← 返回详情").click();
		await inheritedRows.first().waitFor();
		await panel.locator("h3").hover();
		assert.equal(await inheritedRows.count(), expected.length);
	};
	assert.equal(await inherited.count(), 0);
	if (children.length) {
		const example = children.find(child => !direct(child).length) ?? children[0];
		const deep =
			children.find(child => parents.get(parents.get(child)) && direct(child).length) ??
			children.find(child => parents.get(parents.get(child))) ??
			example;
		const checkHover = async (child, scope = "全部") => {
			const before = await camera();
			const vertex = page.locator(`.vertex[data-object-id="${child}"]`);
			await vertex.hover();
			const expected = [...expectedInheritance(child).keys()].filter(pair => {
				const [a, b] = JSON.parse(pair);
				return scope === "全部" || (domainsById.get(a) === domainsById.get(b)) === (scope === "域内");
			});
			const preview = await inheritancePaths();
			await checkLabels(child);
			assert.deepEqual(preview.map(([a, b]) => key(a, b)).sort(), expected.sort());
			assert.equal(await camera(), before);
			await clearHover();
			assert.equal(await inherited.count(), 0);
			assert.equal(await camera(), before);
			await vertex.click();
			await panel.locator("h3").hover();
			await checkInheritedDetails(child, scope === "全部");
			await checkLabels(child);
			assert.deepEqual(await inheritancePaths(), preview);
			if (preview.length) {
				const tag = page.locator(".edge-label.inherited-preview").first();
				// The SVG group can include a long leader. Hover the actual relation name.
				await tag.locator("text").first().hover();
				assert.equal(await page.locator(".wire-tip").count(), 0);
				assert.ok(await tag.isVisible());
				assert.ok(await tag.getAttribute("aria-label"));
				await clearHover();
			}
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
		await checkLabels(most);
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
	await checkHoverStroke(page.locator(".edges.diagonal g[data-from] .branch-hit"), ".edges .lit .wire");
	await clearHover();
	await toggle("独立连线");
	await checkHoverStroke(page.locator(".edges g[data-from] .branch-hit"), ".edges .lit .wire");
	await clearHover();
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
		const point = await checkHoverStroke(trunks, ".edges .wire-group.highlight .ink");
		await page.locator(".edge-label.hover-label").first().waitFor();
		const hot = page.locator(".edges g.lit[data-from]");
		const endpoints = await hot.evaluateAll(items => items.map(g => [g.dataset.from, g.dataset.to]));
		assert.ok(endpoints.length >= 2);
		assert.ok([0, 1].some(index => endpoints.every(pair => pair[index] === endpoints[0][index])));
		assert.equal(await page.locator(".wire-tip").count(), 0);
		assert.equal(await page.locator(".edge-label.hover-label").count(), endpoints.length);
		await checkLabels();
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
		assert.equal(await tabs.count(), 4);
		for (const index of [1, 2, 3, 0]) {
			await tabs.nth(index).click();
			if (index === 3) {
				const metrics = panel.locator(".object-metrics");
				await metrics.waitFor();
				const count = await metrics.locator("li").count();
				assert.equal(await tabs.nth(index).innerText(), "指标 · " + count);
				if (count) {
					const search = metrics.getByRole("textbox");
					await search.fill(await metrics.locator("strong").first().innerText());
					assert.ok(await metrics.locator("li").count());
					await search.clear();
					assert.equal(await metrics.locator("li").count(), count);
				} else assert.match(await metrics.innerText(), /暂未配置指标/);
			}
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
		const hit = page.locator(`.edges g[data-from="${a}"][data-to="${b}"] .branch-hit`);
		await hit.dispatchEvent("mouseenter");
		await checkLabels();
		assert.equal(await page.locator(".stage [role=tooltip]").count(), 0);
		await hit.dispatchEvent("click");
		await panel.locator(".relation-endpoints").waitFor();
		await checkEdgeSelection(a, b);
		const other = page.locator(".edges g.dim[data-from] .branch-hit").first();
		if (await other.count()) {
			await other.dispatchEvent("mouseenter");
			const preview = page.locator(".edge-label.hover-label");
			assert.equal(await preview.count(), 1);
			assert.equal(await preview.evaluate(el => getComputedStyle(el).pointerEvents), "none");
			assert.ok((await strokeWidth(".edges g.preview .wire")) < (await strokeWidth(".edges g.lit .wire")));
			assert.deepEqual(await litPairs(), [[a, b]]);
			await other.dispatchEvent("mouseleave");
			await checkLabels();
		}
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
		await openCatalog.click();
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
	const familyLinks = [...parents].filter(([child, parent]) => ids.has(child) && ids.has(parent));
	if (familyLinks.length) {
		const hierarchyTab = page.getByRole("button", { name: "类型继承", exact: true });
		const allTab = page.getByRole("button", { name: "全量拓扑", exact: true });
		const treeCards = page.locator(".workbench .explore-node .paper");
		const checkTree = async expected => {
			await treeCards.first().waitFor();
			const drawn = await page
				.locator(".rays > g[data-child]")
				.evaluateAll(lines => lines.map(line => [line.dataset.child, line.dataset.parent]));
			assert.deepEqual(drawn.sort(), [...expected].sort());
			const types = await treeCards.evaluateAll(nodes => nodes.map(node => node.dataset.id));
			assert.deepEqual(types.sort(), [...new Set(expected.flat())].sort());
			const problems = await page.locator(".workbench .scene").evaluate(scene => {
				const problems = [];
				const boxes = new Map([...scene.querySelectorAll(".paper")].map(el => [el.dataset.id, el.getBoundingClientRect()]));
				const rules = [...scene.parentElement.querySelectorAll(".tree-guide .level-rule")].map(
					el => el.getBoundingClientRect().top
				);
				const level = box => rules.filter(y => y < box.top).length;
				const frames = new Map([...scene.querySelectorAll(".family")].map(el => [el.dataset.family, el.getBoundingClientRect()]));
				for (const group of scene.querySelectorAll(".rays > g[data-child]")) {
					const { parent, child } = group.dataset;
					const from = boxes.get(parent),
						to = boxes.get(child);
					const frame = frames.get(parent);
					if (level(from) + 1 !== level(to) || from.bottom >= to.top) problems.push([child, "层级"]);
					if (frame && (to.left < frame.left || to.right > frame.right || to.top < frame.top || to.bottom > frame.bottom))
						problems.push([child, "分组"]);
					const path = group.querySelector(".link"),
						transform = path.getScreenCTM();
					const pointAt = t => path.getPointAtLength(t).matrixTransform(transform);
					const length = path.getTotalLength(),
						end = pointAt(length);
					if (
						Math.abs(pointAt(0).y - from.bottom) > 2 ||
						Math.hypot(Math.max(0, to.left - end.x, end.x - to.right), Math.max(0, to.top - end.y, end.y - to.bottom)) > 2
					)
						problems.push([child, "端点"]);
					for (let i = 0; i < length; i += 6) {
						const p = pointAt(i);
						for (const [id, box] of boxes)
							if (id !== parent && id !== child && p.x > box.left && p.x < box.right && p.y > box.top && p.y < box.bottom) {
								problems.push([child, "穿过", id]);
								break;
							}
					}
				}
				return problems;
			});
			assert.deepEqual(problems, []);
			assert.equal(await page.locator(".workbench .subtools [title='下一页'], .explore-node .more").count(), 0);
			assert.ok((await page.locator(".workbench footer").textContent()).includes(expected.length + " 条继承关系"));
		};
		const root = familyLinks.find(([, parent]) => !ids.has(parents.get(parent)))[1];
		const treeView = async () => {
			await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
			return page.locator(".workbench .stage").evaluate(stage => {
				const frame = stage.getBoundingClientRect();
				const cards = [...stage.querySelectorAll(".paper")].map(node => {
					const rect = node.getBoundingClientRect();
					return {
						id: node.dataset.id,
						x: rect.left - frame.left,
						y: rect.top - frame.top,
						size: [node, node.querySelector(".tile"), node.querySelector("strong")].map(el =>
							Math.round(el.getBoundingClientRect().height * 10)
						),
						right: rect.right - frame.left
					};
				});
				return {
					cards,
					width: frame.width,
					levels: [...stage.querySelectorAll(".level-title")].map(el => {
						const box = el.getBoundingClientRect();
						return [el.textContent, Math.round(box.left - frame.left), Math.round(box.top - frame.top), box.height];
					}),
					zoom: stage.closest(".surface").querySelector(".zoom").textContent.trim()
				};
			});
		};
		const checkStable = (baseline, current) => {
			assert.equal(current.zoom, baseline.zoom);
			assert.deepEqual(current.levels, baseline.levels);
			for (const { id, size } of current.cards) assert.deepEqual(size, baseline.cards.find(c => c.id === id).size);
		};
		await page.locator(`.vertex[data-object-id="${root}"]`).click();
		await hierarchyTab.click();
		await checkTree(familyLinks);
		const overview = await treeView();
		assert.ok(overview.levels.length >= 2 && overview.levels.every(([, x]) => x >= 0 && x < 24));
		assert.ok(parseInt(overview.zoom) <= 100);
		const sorted = [...overview.cards].sort((a, b) => a.right - b.right);
		for (const card of [sorted[0], sorted.at(-1)]) {
			await page.locator(`.paper[data-id="${card.id}"]`).click();
			await panel.waitFor();
			const inspected = await treeView();
			checkStable(overview, inspected);
			const selected = inspected.cards.find(c => c.id === card.id);
			assert.ok(selected.right <= inspected.width && selected.x >= 0);
			if (card.right < inspected.width - 15) assert.ok(Math.abs(selected.x - card.x) < 1);
			await panel.locator('[title="关闭详情"]').click();
			await panel.waitFor({ state: "hidden" });
			assert.deepEqual(await treeView(), overview);
		}
		await page.locator(`.paper[data-id="${root}"]`).click();
		await panel.getByText("查看分支 →").click();
		const descendants = new Set([root]);
		for (const parent of descendants) for (const [child, owner] of familyLinks) if (owner === parent) descendants.add(child);
		await checkTree(familyLinks.filter(([, parent]) => descendants.has(parent)));
		// A branch with linked types fits the cards and their extra row to the stage.
		// Check that fit first, then exercise the fixed-scale hierarchy without the extra row.
		const grouped = page.locator(".stage .classification-node");
		let baseline = overview;
		if (await grouped.count()) {
			await treeView();
			const outside = await page.locator(".workbench .stage").evaluate(stage => {
				const b = stage.getBoundingClientRect();
				return Array.from(stage.querySelectorAll(".classification-node,.paper"))
					.filter(el => {
						const r = el.getBoundingClientRect();
						return r.left < b.left - 1 || r.right > b.right + 1 || r.top < b.top - 1 || r.bottom > b.bottom + 1;
					})
					.map(el => el.textContent);
			});
			assert.deepEqual(outside, []);
			await page.getByRole("button", { name: "查看全部继承" }).click();
			await checkTree(familyLinks);
			await page.locator(".subtools .show-classes").click();
			assert.equal(await grouped.count(), 0);
			baseline = await treeView();
			await page.locator(`.paper[data-id="${root}"]`).click();
			await panel.getByText("查看分支 →").click();
			await checkTree(familyLinks.filter(([, parent]) => descendants.has(parent)));
		}
		const branch = await treeView();
		checkStable({ ...baseline, levels: baseline.levels.slice(0, branch.levels.length) }, branch);
		await page.locator('.workbench .zoom [title="缩小"]').click();
		const manual = await treeView();
		assert.notEqual(manual.zoom, branch.zoom);
		assert.deepEqual(
			manual.levels.map(l => l[1]),
			branch.levels.map(l => l[1])
		);
		await page.getByRole("button", { name: "查看全部继承" }).click();
		await checkTree(familyLinks);
		assert.equal((await treeView()).zoom, manual.zoom);
		await page.locator(".subtools [title='后退']").click();
		await checkTree(familyLinks.filter(([, parent]) => descendants.has(parent)));
		checkStable(manual, await treeView());
		await allTab.click();
		await hierarchyTab.click();
		await checkTree(familyLinks);
		await allTab.click();
		await vertices.first().waitFor();
		console.log("类型继承默认全部展开、分支查看、返回与重新进入核对通过", familyLinks.length, "条");
	}
	await toggle("独立连线");
	await page.reload();
	await vertices.first().waitFor();
	await checkDefaultRouting();
	const views = page.getByRole("navigation", { name: "对象建模视图" });
	const topology = views.getByRole("button", { name: "全量拓扑" });
	assert.ok(await catalog.isHidden());
	await openCatalog.click();
	const folder = catalog.locator(".folder[aria-expanded]").first();
	if (await folder.count()) await folder.click();
	await catalog.getByRole("button", { name: "收起对象目录" }).click();
	for (const name of ["领域总览", "对象聚焦", "路径探索", "类型继承"]) {
		await views.getByRole("button", { name }).click();
		assert.ok(await catalog.isVisible(), name);
		if (await folder.count()) assert.equal(await folder.getAttribute("aria-expanded"), "true");
		await topology.click();
		assert.ok(await catalog.isHidden());
		assert.ok(await openCatalog.isVisible());
	}
	console.log("全量拓扑自动收起目录、其他视图恢复目录及领域展开状态核对通过");
	// Near a footer wrap boundary a hover used to move the zoom buttons to another row.
	// A manual zoom makes any resulting stage resize shift the node under the pointer.
	const stage = page.locator(".workbench .stage");
	const sideWidth = page.viewportSize().width - (await stage.boundingBox()).width;
	const settle = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
	for (const width of [905, 1140]) {
		await page.setViewportSize({ width: Math.round(sideWidth + width), height: 944 });
		await settle();
		await page.locator('.workbench .zoom [title="缩小"]').click();
		await settle();
		const index = await vertices.evaluateAll(items =>
			items.findIndex(el => {
				const r = el.getBoundingClientRect();
				return (
					!el.classList.contains("important") && el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
				);
			})
		);
		assert.ok(index >= 0, "需要一个可悬停的普通节点");
		const node = vertices.nth(index);
		const bounds = async () => [await stage.boundingBox(), await camera(), await node.boundingBox()];
		const before = await bounds();
		const { x, y, width: w, height: h } = before[2];
		for (const dx of [0, 1, 0]) {
			await page.mouse.move(x + w / 2 + dx, y + h / 2);
			await settle();
			assert.deepEqual(await bounds(), before, "悬停时画布和节点应保持原位");
			assert.ok(await node.evaluate(el => el.matches(".important:hover")));
		}
		await clearHover();
		await settle();
		assert.deepEqual(await bounds(), before, "移出后应保持手动视角");
	}
	console.log("全量拓扑窄屏悬停、连续微移与移出位置核对通过");
	assert.deepEqual(errors, []);
} finally {
	await browser.close();
}
