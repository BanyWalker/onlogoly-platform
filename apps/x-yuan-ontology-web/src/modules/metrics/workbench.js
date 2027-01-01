import { parseFilter, rowScope, selectRows } from "./ranges.js";
import { buildSources, definitionKey, facts } from "./sources.js";
import { createEvaluator, functions, byFn, templates, withFormat } from "./formula.js";
import styles from "./metrics.css?inline";

const modes = { direct: "直接记录", ref: "引用取值", calc: "计算取值" };
const numeric = p => p.type === "数值" || p.type === "整数";
const baseType = p => (numeric(p) ? "数值" : p.type);
const grains = [
	["day", "日期"],
	["instant", "时刻（含时区偏移）"]
];
const pretty = s => s.replace(/"[^"]*"|'[^']*'|[*\/-]/g, c => ({ "*": "×", "/": "÷", "-": "−" })[c] || c);

function metricPresentation({ domains, fields }) {
	const descriptionOf = p =>
		p.type === "整数"
			? "仅整数"
			: p.type === "枚举"
				? domains[p.domain]?.name
				: p.type === "日期和时间"
					? grains.find(z => z[0] === p.grain)?.[1]
					: p.type === "实例引用"
						? p.target
						: "";
	function mSummary(m) {
		return [baseType(m), descriptionOf(m), numeric(m) && m.unit, m.type === "数值" && m.prec + " 位小数"]
			.filter(Boolean)
			.join(" · ");
	}
	function from(b) {
		const f = fields.find(x => x.owner === b.type && x.id === b.field);
		return f ? f.path + " · " + f.name : b.path;
	}
	function bindingInfo(m, b) {
		if (m.mode === "calc") return pretty(m.formula);
		if (m.mode === "ref") return from(b);
		return m.plan || "当前值";
	}
	return { descriptionOf, mSummary, from, bindingInfo };
}

export async function loadMetricIndex(signal) {
	const { schema, links, typeIds, allVersions } = buildSources(await facts("metrics", { signal }));
	const { mSummary, bindingInfo } = metricPresentation(schema);
	const versions = new Map(allVersions.map(m => [m.id + "@" + m.v, m]));
	const index = new Map();
	for (const [owner, bindings] of links) {
		const items = bindings.map(b => {
			const m = versions.get(b.metric + "@" + b.version);
			const summary = [bindingInfo(m, b), mSummary(m)].filter(Boolean).join(" · ");
			return { id: m.id, name: m.name, version: m.v, method: modes[m.mode], summary };
		});
		index.set(typeIds.get(owner), items);
	}
	return index;
}

// Use a separate style scope for each editor, including nested type and instance dialogs.
export function mountMetrics(container, params, onSaved, dialog = null) {
	const root = container.shadowRoot || container.attachShadow({ mode: "open" });
	let lifecycle,
		dirty = false;
	const resize = new ResizeObserver(() => container.style.setProperty("--metric-height", container.clientHeight + "px"));
	resize.observe(container);
	const theme = new MutationObserver(setTheme);
	function setTheme() {
		container.dataset.theme = document.documentElement.dataset.ctffTheme || "light";
	}
	theme.observe(document.documentElement, { attributes: true, attributeFilter: ["data-ctff-theme"] });
	setTheme();
	function load() {
		lifecycle?.abort();
		lifecycle = new AbortController();
		dirty = false;
		root.innerHTML =
			"<style>" +
			styles +
			"</style>" +
			`<div id="my-metrics" lang="zh-CN">
  <dialog id="confirm-dialog" aria-labelledby="question-title"></dialog>
  <div class="mc-root"></div>
  <div class="mc-alert" role="status" aria-live="polite" hidden></div>
  <div id="mc-fx-help" role="tooltip" hidden></div>
  <dialog id="type-directory" aria-labelledby="td-title"></dialog>
  <dialog id="mc-categories" aria-labelledby="mc-cat-title"></dialog>
</div>
`;

		const host = root.querySelector("#my-metrics");
		host.dataset.pane = params.get("view");
		const ui = host.querySelector(".mc-root");
		ui.textContent = "正在读取指标…";
		const { signal } = lifecycle;
		window.addEventListener(
			"pagehide",
			e => {
				if (!e.persisted) lifecycle.abort();
			},
			{ signal }
		);
		facts("metrics", { signal })
			.then(workspace => {
				if (!signal.aborted)
					renderWorkspace({
						workspace,
						container,
						root,
						host,
						ui,
						params,
						dialog,
						signal,
						onSaved,
						load,
						setDirty: v => {
							dirty = v;
						}
					});
			})
			.catch(err => {
				if (signal.aborted) return;
				console.error(err);
				ui.textContent = "指标加载失败。" + err.message;
				const retry = document.createElement("button");
				retry.textContent = "重试";
				retry.onclick = load;
				ui.append(retry);
			});
	}
	load();
	return {
		dirty: () => dirty,
		destroy() {
			lifecycle.abort();
			resize.disconnect();
			theme.disconnect();
			root.replaceChildren();
		}
	};
}

export function openMetricDialog(params, onSaved, afterClose) {
	const dialog = document.createElement("dialog");
	dialog.className = "metric-dialog";
	const container = document.createElement("div");
	container.className = "metric-viewport";
	dialog.append(container);
	document.body.append(dialog);
	const session = mountMetrics(container, params, onSaved, dialog);
	dialog.onclose = () => {
		session.destroy();
		dialog.remove();
		afterClose?.();
	};
	dialog.showModal();
	return dialog;
}

function renderWorkspace({ workspace, container, root, host, ui, params, dialog, signal, onSaved, load, setDirty }) {
	const view = params.get("view");
	const $ = s => host.querySelector(s);
	const listen = (target, type, handler, capture = false) => target.addEventListener(type, handler, { capture, signal });
	const {
		schema: dataset,
		links: associations,
		pending,
		allVersions,
		records,
		temporal,
		entries,
		plansByName,
		timeFields,
		typeIds,
		typeNames,
		seriesByType,
		objects,
		documents,
		relationRecords,
		historyByOwner,
		byOwner,
		relationTimes
	} = buildSources(workspace);
	const { scope, types, rels, plans, domains, entities, fields } = dataset;

	const esc = x =>
		String(x ?? "").replace(/[&<>"']/g, k => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[k]);
	const icons = {
		moon: "M21 13a9 9 0 1 1-10-10 7 7 0 0 0 10 10Z",
		sun: "M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19m0-14-1.5 1.5m-11 11L5 19",
		help: "M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0 M9 9a3 3 0 1 1 5 2c-1.5 1.3-2 1.7-2 3.2m0 3v.2",
		layers: "M2 7l10-5 10 5-10 5L2 7M2 12l10 5 10-5M2 17l10 5 10-5",
		sliders:
			"M3 5h4m4 0h10M3 12h10m4 0h4M3 19h4m4 0h10M11 5a2 2 0 1 1-4 0 2 2 0 1 1 4 0M17 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0M11 19a2 2 0 1 1-4 0 2 2 0 1 1 4 0",
		play: "M8 5v14l11-7L8 5Z",
		note: "M6 3h9l4 4v14H5V3h1M14 3v5h5M8 12h8M8 16h5",
		reset: "M3 4v6h6M3 10a9 9 0 1 1 1 7",
		more: "M4 12h.1M12 12h.1M20 12h.1",
		find: "M18 10a8 8 0 1 1-16 0 8 8 0 1 1 16 0m-2 6 6 6",
		tree: "M3 3h6v6H3zM15 8h6v5h-6zM15 17h6v5h-6zM6 9v10.5h9M6 10.5h9",
		filter: "M3 4h18l-7 8v6l-4 2v-8z",
		down: "M5.25 8.625 12 15.375 18.75 8.625",
		info: "M5 20h15M6 16v-5m6 5V5m6 11V8",
		plus: "M12 5v14M5 12h14",
		next: "M9 5l7 7-7 7",
		back: "M15 5l-7 7 7 7",
		arrow: "M3 12h17m-6-6 6 6-6 6",
		search: "M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0m-2.3 5.8L22 22",
		direct: "M15 5l4 4M4 20l5-1L21 7l-4-4L5 15z",
		calc: "M15 4q-5-3-6 5l-2 9q-.5 4-5 2m2-11h9m0 4 7 7m0-7-7 7",
		ref: "M10 14a4.5 4.5 0 0 0 6.4 0l4-4a4.5 4.5 0 0 0-6.4-6.4L12 6m0 12-2 2a4.5 4.5 0 0 1-6.4-6.4l4-4a4.5 4.5 0 0 1 6.4 0",
		copy: "M9 9h12v12H9zM15 6V3H3v12h3",
		remove: "M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15m-8 3v8m4-8v8",
		box: "M3 7l9-5 9 5v10l-9 5-9-5zM3 7l9 5 9-5M12 12v10",
		list: "M4 6h1m4 0h11M4 12h1m4 0h11M4 18h1m4 0h11",
		clock: "M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M12 6v6l4 2",
		complete: "M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0 M7.5 12l3 3 6-6",
		warning: "M12 3L2 20h20ZM12 9v4m0 3v.2",
		tick: "M4 13l5 5L20 6",
		close: "M5 5l14 14m0-14L5 19",
		data: "M3 4h18v16H3zM3 9h18M3 14h18M9 9v11"
	};
	const ic = k => (icons[k] ? `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${icons[k]}"/></svg>` : "");
	const btn = (a, label, cls = "", icon = "", extra = "") =>
		`<button type="button" class="${cls}" data-do="${esc(a)}" ${extra}>${icon === "next" ? esc(label) + ic(icon) : ic(icon) + esc(label)}</button>`;
	const opts = (a, v) =>
		a
			.map(x => {
				const [k, n] = Array.isArray(x) ? x : [x, x];
				return `<option value="${esc(k)}" ${String(v) === String(k) ? "selected" : ""}>${esc(n)}</option>`;
			})
			.join("");
	const uniq = a => [...new Set(a)],
		clone = o => JSON.parse(JSON.stringify(o));
	const { descriptionOf, mSummary, from, bindingInfo } = metricPresentation(dataset);
	const hints = { direct: "由实例填报或导入", ref: "从已有属性或记录中取值，无需重复填写", calc: "根据输入元素计算" };
	const { parseValue, evaluate } = createEvaluator({
		domains,
		optionsFor: p => optionsFor(p),
		descriptionOf: p => descriptionOf(p),
		numeric: p => numeric(p),
		textValue: (p, v) => textValue(p, v)
	});
	function nativeSlot(m, b) {
		if (m.v !== 1) return;
		return seriesByType.get(JSON.stringify([b.type, m.id]));
	}
	const dimensionsOf = x => x.dimensions || {};
	function timeKeys(m) {
		return m.timeFields || plansByName.get(m.plan)?.fields || [];
	}
	function clockValues(x) {
		return (x.timeRef ? entries.get(x.timeRef)?.times : x.times) || {};
	}
	function asRow(m, x) {
		const d = dimensionsOf(x),
			t = clockValues(x);
		return {
			keys: [
				...timeKeys(m).map(k => t[k] || ""),
				...m.dims.map(k => ({ 报表范围: d.scope, 业务分类: d.rawCategory })[k] || d[k] || "")
			],
			value: Number(x.value),
			proof: x.provenance?.locator || "",
			revision: x.revision || 1,
			entry: x.id,
			sourceIds: x.sourceIds || [],
			date: x.recordedAt || x.provenance?.recordedAt,
			series: x.series
		};
	}
	function nativeRows(m, b, index) {
		const s = nativeSlot(m, b);
		if (!s) return [];
		return (byOwner.get(subjectId(b.type, index) + "/" + s.id) || [])
			.map(x => asRow(m, x))
			.sort((a, b) => b.keys.join().localeCompare(a.keys.join()));
	}

	const relationDefs = new Map(Object.entries(dataset.relationDefs || {}));
	const relationOf = t => relationDefs.get(t);
	const recordsOf = t => relationOf(t)?.records || [];
	const entityItems = t => (Object.hasOwn(entities, t) ? entities[t] : []);
	const endpointName = (t, id) => dataset.endpointNames?.[id] || entityItems(t).find(a => a[0] === id)?.[1] || id;
	const pathOf = t => {
		const r = relationOf(t);
		return r ? r.source + " → " + r.target : "";
	};
	const recordPath = (t, r) => {
		const d = relationOf(t);
		return r && d ? endpointName(d.source, r.source) + " → " + endpointName(d.target, r.target) : "";
	};
	const subjectId = (t, i) => recordsOf(t)[i]?.id ?? entityItems(t)[i]?.[0] ?? i;
	const typeText = t => [t, relationOf(t)?.code, pathOf(t)].filter(Boolean).join(" ");
	function contextLine(t) {
		const r = relationOf(t);
		if (!r) return "";
		return `<div class="rel-context"><span class="rel-flow">${ic("box")}${esc(r.source)}${ic("arrow")}<b>${esc(t)}</b>${ic("arrow")}${esc(r.target)}</span><span class="sub">每条关系记录单独取值</span></div>`;
	}
	function fieldSample(t, f, i) {
		if (!f) return;
		if (f.projection)
			return projectRows(f, i).map(row =>
				f.projection.field ? row.values[f.projection.field] : row[f.projection.at === "source" ? "target" : "source"]
			);
		if (!relationOf(t)) return dataset.objectValues?.[subjectId(t, i)]?.[f.id];
		const row = recordsOf(t)[i];
		if (!row) return;
		return f.side ? dataset.objectValues?.[row[f.side]]?.[f.origin] : row.values?.[f.id];
	}
	function projectRows(f, i) {
		const { relation, at } = f.projection;
		return recordsOf(relation).filter(r => r[at] === subjectId(f.owner, i));
	}
	function extendSourcesFor(owner) {
		const def = relationOf(owner),
			base = fields;
		for (const side of ["source", "target"]) {
			const kind = side === "source" ? "源对象属性" : "目标对象属性";
			for (const field of base.filter(f => f.kind === "对象属性" && f.owner === def[side])) {
				fields.push({ ...field, owner, kind, side, id: side + "_" + field.id, origin: field.id, path: def[side] });
			}
		}
	}
	function extendSources() {
		for (const t of relationDefs.keys()) extendSourcesFor(t);
		const base = fields.slice();
		for (const projection of dataset.projections || []) {
			const { id, relation, at, field } = projection,
				r = relationOf(relation);
			if (!r) continue;
			const other = at === "source" ? r.target : r.source;
			const attr = field
				? base.find(f => f.owner === relation && f.id === field)
				: { name: projection.name || other, target: other, unit: "", type: "实例引用" };
			if (!attr || attr.many) continue;
			const f = {
				...attr,
				id,
				owner: r[at],
				kind: "关系属性",
				many: true,
				path: at === "target" ? other + " → " + relation + " → 本对象" : "本对象 → " + relation + " → " + other,
				set: relation + "/" + at,
				projection
			};
			f.rowIds = projectRows(f, 0).map(row => row.id);
			fields.push(f);
		}
	}
	extendSources();
	const refKinds = ["对象属性", "关系属性", "时序记录"];
	const results = ["数值", "布尔值", "枚举"];
	const inputTypes = [...results, "日期和时间", "文本", "实例引用"];

	const optionsFor = p =>
		p.type === "枚举"
			? domains[p.domain]?.items || []
			: p.type === "实例引用"
				? entities[p.target] || []
				: [
						["true", "是"],
						["false", "否"]
					];

	function textValue(p, v) {
		if (v == null || v === "") return "—";
		if (p.type === "布尔值") return v === true || v === "true" ? "是" : "否";
		if (["枚举", "实例引用"].includes(p.type)) {
			const item = optionsFor(p).find(x => x[0] === v);
			return item ? item[1] + (p.type === "实例引用" ? " · " + item[0] : "") : v;
		}
		return numeric(p) && Number.isFinite(+v) ? (+v).toLocaleString("zh-CN", { maximumFractionDigits: 12 }) : String(v);
	}
	const signature = p => [p.type, p.unit || "", p.domain || "", p.grain || "", p.target || "", !!p.many].join("|");
	const element = (key, name = "", unit = "", type = "数值", many = false) => ({ key, name, unit, type, many });
	function newMetric() {
		return {
			id: "",
			name: "",
			desc: "",
			unit: "",
			prec: 2,
			type: "数值",
			dims: [],
			mode: "direct",
			els: [],
			formula: "",
			plan: "",
			v: 1,
			original: false
		};
	}
	const sourceKinds = [...refKinds, "已有指标", "固定参数"];
	const kindsFor = t =>
		relationOf(t) ? ["关系属性", "源对象属性", "目标对象属性", "时序记录", "已有指标", "固定参数"] : sourceKinds;
	let catalog = dataset.catalog;
	const versions = new Map(allVersions.map(m => [m.id + "@" + m.v, m]));
	const pendingKey = (t, id) => JSON.stringify([t, id]);
	const pendingFor = t => [...pending.values()].filter(b => b.type === t);
	function release(m) {
		const definition = { ...m };
		delete definition.bindings;
		versions.set(m.id + "@" + m.v, clone(definition));
		Object.defineProperty(m, "bindings", {
			configurable: true,
			enumerable: false,
			get() {
				return [...associations.values()].flat().filter(b => b.metric === m.id);
			}
		});
	}
	function applied(b) {
		return versions.get(b.metric + "@" + b.version);
	}
	function assignedTo(type) {
		return associations.get(type) || [];
	}
	function linked(id, type) {
		return assignedTo(type).find(b => b.metric === id);
	}
	catalog.forEach(release);
	const lookup = id => catalog.find(x => x.id === id);
	function sourceOf(b, p) {
		return b?.sources?.[p.key] || {};
	}
	function metricRefs(m) {
		return m.bindings.flatMap(b =>
			Object.values(b.sources || {})
				.filter(s => s.kind === "已有指标" && s.id)
				.map(s => s.id)
		);
	}
	const usedBy = id => catalog.filter(x => metricRefs(x).includes(id));
	const title = (t, i) => `<h3>${ic(i)}${esc(t)}</h3>`;
	const tag = (t, cls = "") => `<span class="tag ${cls}">${esc(t)}</span>`;
	const symbol = m => `<span class="symbol ${m}">${ic(m)}</span>`;
	const srcInfo = m => m.bindings.map(b => b.type).join("、") || "未关联";
	function fmt(m, x) {
		if (x == null || x === "") return "—";
		if (["布尔值", "枚举"].includes(m.type)) return textValue(m, x);
		if (!["数值", "整数"].includes(m.type)) return String(x);
		const p = m.type === "整数" ? 0 : Number(m.prec);
		return (
			Number(x).toLocaleString("zh-CN", { minimumFractionDigits: p, maximumFractionDigits: p }) +
			(m.unit === "%" ? "%" : m.unit ? " " + m.unit : "")
		);
	}
	let selected = catalog[0]?.id,
		q = "",
		filter = "",
		draft = null,
		step = 1,
		mode = "browse",
		drawer = false,
		notifyTimer;
	let library = "",
		funcQuery = "",
		undoRule = null;
	let testing = false,
		testValues = {};
	const cur = () => lookup(selected);
	function notify(s) {
		const t = $(".mc-alert");
		clearTimeout(notifyTimer);
		t.textContent = s;
		t.hidden = false;
		notifyTimer = setTimeout(() => (t.hidden = true), 2800);
	}
	function head(t, buttons, sub = "", icon = "info") {
		return `<div class="head split"><div class="row"><span class="flag">${ic(icon)}</span><h1>${esc(t)}</h1>${sub ? `<span class="subtitle">${esc(sub)}</span>` : ""}</div>${buttons}</div>`;
	}
	const missingTerm = "~missing";
	function classDirectory(id, name, multi, leaf, items, summary = true, filter = true) {
		const terms = items.map(([id, name, code, parentId = ""]) => ({ id, name, code, parentId }));
		const byId = new Map(terms.map(t => [t.id, t])),
			parents = new Set(terms.map(t => t.parentId));
		for (const t of terms) {
			const lineage = [t];
			let parent = byId.get(t.parentId);
			while (parent && !lineage.includes(parent)) {
				lineage.unshift(parent);
				parent = byId.get(parent.parentId);
			}
			t.lineage = lineage.map(x => x.id);
			t.path = lineage.map(x => x.name).join(" / ");
			t.branch = parents.has(t.id);
		}
		return { id, name, multi, leaf, filter, summary, terms, byId };
	}
	const directories = workspace.classificationDimensions.map(d =>
		classDirectory(
			d.id,
			d.name,
			d.multi,
			d.leaf,
			d.terms.map(t => [t.id, t.name, t.code, t.parentId]),
			d.summary,
			d.filter
		)
	);
	const memberships = new Map(Object.entries(workspace.catalog.categories || {}));
	const assigned = m => memberships.get(m?.id) || {};
	let draftTags = {},
		classFilter = {},
		classPicker = null;
	function classTerms(sel, filtering = false) {
		return directories.flatMap(d =>
			(sel[d.id] || []).flatMap(id => {
				const t = filtering && id === missingTerm ? { id, name: "未归类", path: "未归类", code: "" } : d.byId.get(id);
				return t ? [{ d, t }] : [];
			})
		);
	}
	function validSelection(data, filtering = false) {
		const out = {};
		for (const d of directories) {
			if ((filtering && !d.filter) || !Array.isArray(data?.[d.id])) continue;
			const keep = uniq(data[d.id]).filter(id => {
				if (filtering && id === missingTerm) return true;
				const t = d.byId.get(id);
				return t && (filtering || !d.leaf || !t.branch);
			});
			if (keep.length) out[d.id] = filtering || d.multi ? keep : keep.slice(0, 1);
		}
		return out;
	}
	function unassign(sel, dim, id) {
		const terms = (sel[dim] || []).filter(x => x !== id);
		if (terms.length) sel[dim] = terms;
		else delete sel[dim];
	}
	const searchKey = s =>
		String(s)
			.toLowerCase()
			.replace(/[\\/＞>›\s]+/g, "");
	function inClass(m, d, id) {
		const ids = assigned(m)[d.id] || [];
		if (id === missingTerm) return !ids.length;
		return ids.some(key => d.byId.get(key)?.lineage.includes(id));
	}
	function matches(m, sel = classFilter, skip = "", method = filter) {
		if (method && m.mode !== method) return false;
		if (q.trim()) {
			const keys = [
				m.name,
				m.id,
				m.code || "",
				srcInfo(m),
				...classTerms(assigned(m)).map(({ d, t }) => [d.name, t.path, t.code].join(" "))
			];
			if (!keys.some(k => searchKey(k).includes(searchKey(q)))) return false;
		}
		return directories.every(d => !d.filter || d.id === skip || !sel[d.id]?.length || sel[d.id].some(id => inClass(m, d, id)));
	}
	function badges(sel, remove = "", compact = false) {
		const pairs = classTerms(sel, remove === "unfilter" || classPicker?.filtering);
		return pairs
			.map(
				({ d, t }) =>
					`<span class="cat-chip"><span title="${esc(d.name + " · " + t.path)}">${esc(compact ? d.name + " · " + t.name : t.path)}</span>${remove ? btn(remove + ":" + d.id + ":" + t.id, "", "plain cat-x", "close", `aria-label="移除${esc(d.name + " · " + t.path)}"`) : ""}</span>`
			)
			.join("");
	}
	function classSummary(sel, editable = false) {
		const used = directories.filter(d => sel[d.id]?.length);
		if (!used.length) return "";
		return `<div class="cat-summary">${used.map(d => `<div class="cat-pair"><span class="sub">${esc(d.name)}</span><div class="cat-chips">${badges({ [d.id]: sel[d.id] }, editable ? "untag" : "")}</div></div>`).join("")}</div>`;
	}
	function classField() {
		const terms = classTerms(draftTags),
			n = terms.length,
			one = n === 1 ? terms[0] : null;
		const summary = one
			? one.d.name + " · " + one.t.path
			: n
				? "已选 " + Object.keys(draftTags).length + " 个维度 · " + n + " 项"
				: "从多维分类中选择";
		return `<div class="half"><span class="lab">指标分类<small class="optional">选填</small></span>
 <div class="category-control">
 <button type="button" class="cat-open ${one ? "single" : ""} ${n ? "" : "empty-field"}" data-do="categories" aria-haspopup="dialog" aria-label="选择指标分类" aria-description="${esc(summary)}" title="${esc(summary)}">${ic("tree")}<span>${one ? `<span class="class-prefix">${esc(one.d.name)} · </span>${esc(one.t.path)}` : esc(summary)}</span>${ic("down")}</button>
 ${one ? btn("untag:" + one.d.id + ":" + one.t.id, "", "plain clear-one", "close", `aria-label="移除${esc(one.t.path)}" title="移除分类"`) : ""}
 </div></div>
 ${n > 1 ? `<div class="full cat-form-summary">${classSummary(draftTags, true)}</div>` : ""}`;
	}
	function methodChip(method, action) {
		return method
			? `<span class="cat-chip"><span>${esc(modes[method])}</span>${btn(action, "", "plain cat-x", "close", 'aria-label="移除取值方式筛选"')}</span>`
			: "";
	}
	function resetFilters() {
		q = "";
		filter = "";
		classFilter = {};
	}
	let listOffset = 0,
		inlineTest = false;
	function updateList() {
		const visible = catalog.filter(m => matches(m));
		if (visible.length && !visible.some(x => x.id === selected)) {
			selected = visible[0].id;
		}
		const items = $(".items"),
			old = items.scrollTop;
		items.innerHTML =
			visible
				.map(m => {
					const terms = classTerms(assigned(m)),
						primary = terms.find(({ d }) => d.summary) || terms[0];
					return `<button type="button" class="pick" data-do="pick:${m.id}" title="${esc(m.name)}" aria-current="${selected === m.id}">${symbol(m.mode)}<span><b>${esc(m.name)}</b><small>${modes[m.mode]}<i>·</i>${esc(primary?.t.name || "未归类")}</small></span>${selected === m.id ? ic("next") : ""}</button>`;
				})
				.join("") || `<div class="empty">未找到指标<br>${btn("resetFilters", "重置筛选", "link")}</div>`;
		$(".count").textContent = visible.length;
		items.scrollTop = old || listOffset;
		listOffset = 0;
		const active = items.querySelector("[aria-current=true]");
		if (active && items.offsetParent) {
			const view = items.getBoundingClientRect(),
				rect = active.getBoundingClientRect();
			if (rect.top < view.top || rect.bottom > view.bottom) items.scrollTop += rect.top - view.top - 12;
		}
		if (visible.length) detail();
		else
			$(".detail").innerHTML =
				`<div class="no-result">${ic("find")}<h3>没有匹配的指标</h3><p>请尝试其他名称，或放宽筛选条件。</p>${btn("resetFilters", "清空筛选条件", "link")}</div>`;
	}
	function browse() {
		navigation("metrics");
		mode = "browse";
		draft = null;
		endTest();
		inlineTest = false;
		const n = classTerms(classFilter, true).length + Number(!!filter);
		ui.innerHTML = `<div class="compact-head split"><div class="row">${btn("drawer", drawer ? "返回详情" : "指标清单", "tiny", "list")}</div>${btn("new", "新建指标", "main", "plus")}</div>
 <div class="work ${drawer ? "all" : ""}"><aside class="catalog">
 <div class="catalog-top">
 <div class="split listbar"><h1>指标管理 <span class="count"></span></h1>${btn("new", "新建指标", "main", "plus")}</div>
 <div class="list-query"><div class="search">${ic("search")}<input type="search" id="mc-query" aria-label="搜索指标、编号、分类或类型" placeholder="名称、编号、分类或类型" value="${esc(q)}"></div>
 ${btn("filterCats", "", "filter-menu" + (n ? " active" : ""), "sliders", 'aria-label="筛选指标" title="按取值方式或分类筛选" aria-haspopup="dialog"')}</div>
 ${n ? `<div class="cat-chips cat-applied">${methodChip(filter, "clearMethod")}${badges(classFilter, "unfilter", true)}${n > 1 ? btn("clearCats", "清空", "link") : ""}</div>` : ""}
 </div><div class="items"></div></aside><article class="detail"></article></div>`;
		updateList();
	}
	function selectMetric(id) {
		if (!lookup(id)) return;
		selected = id;
		drawer = false;
		if (mode !== "browse") browse();
		else {
			$(".work").classList.remove("all");
			updateList();
			$(".tiny").innerHTML = ic("list") + "指标清单";
			$(".detail").scrollTop = 0;
			container.scrollTo(0, 0);
		}
	}
	const catDialog = $("#mc-categories");
	function openClasses(source) {
		const filtering = source === "filter",
			dirs = directories.filter(d => !filtering || d.filter);
		const model = source === "draft" ? draft : cur();
		const initial = filtering ? classFilter : source === "draft" ? draftTags : assigned(model);
		const label = filtering ? "筛选指标" : "选择指标分类";
		classPicker = {
			source,
			filtering,
			method: filtering ? filter : "",
			dirs,
			sel: clone(initial),
			dim: dirs.find(d => initial[d.id]?.length)?.id ?? dirs[0]?.id,
			query: "",
			closed: new Set(),
			anchor: root.activeElement
		};
		catDialog.innerHTML = `<div class="cat-window">
 <div class="split cat-head"><div class="row"><span class="flag">${ic(filtering ? "filter" : "tree")}</span><h2 id="mc-cat-title">${label}</h2>${!filtering && model.name ? `<span class="subtitle">${esc(model.name)}</span>` : ""}</div>${btn("dismiss", "", "plain", "close", 'aria-label="关闭分类选择"')}</div>
 ${filtering ? `<div class="filter-fields"><select id="cat-method" aria-label="取值方式">${opts([["", "全部取值方式"], ...Object.entries(modes)], filter)}</select>` : ""}
 <div class="cat-find search">${ic("search")}<input id="cat-query" type="search" aria-label="搜索分类名称、路径或编码" placeholder="搜索分类名称、路径或编码" autocomplete="off"></div>
 ${filtering ? "</div>" : ""}
 ${filtering ? '<p class="cat-logic">同一维度满足任一项，不同维度同时满足。选择上级分类包含其下级。</p>' : ""}
 <div class="cat-body">
 <div class="cat-rail"><div class="cat-cap">多维分类<span class="num"></span></div>
 <div class="cat-nav" aria-label="多维分类"></div></div>
 <div class="cat-pane"><div class="split cat-term-head"><select id="cat-dimension" aria-label="选择分类维度"></select><div class="row cat-term-title"></div><div class="row cat-term-tools"></div></div><div class="cat-items"></div></div>
 </div>
 <div id="cat-current"></div><div class="cat-footer split"><div>${btn("clear", filtering ? "重置筛选" : "清空已选", "link")}</div><div class="row">${btn("dismiss", "取消")}${btn("accept", "", "main")}</div></div></div>`;
		renderCategories();
		catDialog.showModal();
		revealDimension();
		if (window.matchMedia("(pointer:fine)").matches) $("#cat-query").focus({ preventScroll: true });
	}
	function dismissClasses() {
		const anchor = classPicker?.anchor;
		classPicker = null;
		catDialog.close();
		catDialog.innerHTML = "";
		if (anchor?.isConnected) anchor.focus({ preventScroll: true });
	}
	function termMatch(d, t, query) {
		return !query || searchKey([d.name, t.path, t.code].join(" ")).includes(query);
	}
	function revealDimension() {
		$('.cat-nav [aria-pressed="true"]')?.scrollIntoView({ block: "nearest" });
	}
	function renderCategories(focusKey) {
		const c = classPicker;
		if (!c) return;
		const query = searchKey(c.query);
		const matching = c.dirs.filter(
			d => d.terms.some(t => termMatch(d, t, query)) || (c.filtering && termMatch(d, { path: "未归类", code: "" }, query))
		);
		if (!matching.some(d => d.id === c.dim) && matching.length) c.dim = matching[0].id;
		const active = matching.find(d => d.id === c.dim);
		$(".cat-cap .num").textContent = matching.length;
		$("#cat-dimension").innerHTML = opts(
			matching.map(d => [d.id, d.name + (c.sel[d.id]?.length ? `（${c.sel[d.id].length}）` : "")]),
			c.dim
		);
		$(".cat-nav").innerHTML = matching
			.map(d => {
				const n = c.sel[d.id]?.length || 0;
				return `<button data-do="dim:${esc(d.id)}" data-ct="nav-${esc(d.id)}" aria-pressed="${c.dim === d.id}"><span>${esc(d.name)}</span>${n ? `<b>${n}</b>` : ""}${ic("next")}</button>`;
			})
			.join("");
		$(".cat-term-head").hidden = !active;
		$(".cat-rail").hidden = !active;
		const scroll = $(".cat-items"),
			oldTop = scroll.scrollTop;
		if (!active) scroll.innerHTML = `<div class="empty">没有匹配的分类项<br>${btn("resetQuery", "清除搜索", "link")}</div>`;
		else {
			const d = active,
				sel = c.sel[d.id] || [],
				many = c.filtering || d.multi;
			const candidates = c.filtering ? catalog.filter(m => matches(m, c.sel, d.id, c.method)) : [];
			const live = d.terms.filter(t => termMatch(d, t, query));
			const shown = new Set(live.flatMap(t => t.lineage));
			const node = t => {
				const chosen = sel.includes(t.id),
					folded = !query && c.closed.has(d.id + "/" + t.id);
				const count = candidates.filter(m => inClass(m, d, t.id)).length;
				const canChoose = c.filtering || !d.leaf || !t.branch;
				const key = "term-" + d.id + "-" + t.id;
				const toggle =
					t.branch && !query
						? btn(
								"fold:" + t.id,
								"",
								"plain cat-toggle",
								folded ? "next" : "down",
								`aria-expanded="${!folded}" aria-label="${folded ? "展开" : "收起"}${esc(t.name)}" data-ct="fold-${esc(t.id)}"`
							)
						: '<span class="cat-spacer"></span>';
				const text = `<span>${esc(t.name)}</span>${query && t.code ? `<small>${esc(t.code)}</small>` : ""}`;
				const control = canChoose
					? `<label><input data-ct="${esc(key)}" class="cat-choice" name="ct-${esc(d.id)}" type="${many ? "checkbox" : "radio"}" value="${esc(t.id)}" ${chosen ? "checked" : ""} aria-label="${esc(d.name + " · " + t.path)}">${text}${c.filtering ? `<small class="num">${count}</small>` : ""}</label>`
					: `<strong>${text}</strong>`;
				return `<div class="cat-node ${chosen ? "checked" : ""} ${t.branch ? "branch" : ""} ${t.id === missingTerm ? "cat-missing" : ""}" style="--indent:${Math.min(t.lineage.length - 1, 5) * 21}px">${toggle}${control}</div>`;
			};
			const rows = d.terms
				.filter(t => shown.has(t.id) && (query || !t.lineage.slice(0, -1).some(id => c.closed.has(d.id + "/" + id))))
				.map(node);
			if (c.filtering && termMatch(d, { path: "未归类", code: "" }, query))
				rows.push(node({ id: missingTerm, name: "未归类", path: "未归类", lineage: [missingTerm] }));
			$(".cat-term-title").innerHTML =
				`<b title="${esc(d.name)}">${esc(d.name)}</b>${tag(many ? "多选" : "单选", "neutral")}${!c.filtering && d.leaf ? tag("仅选末级", "neutral") : ""}`;
			$(".cat-term-tools").innerHTML =
				(sel.length ? btn("clearOne", "清除本维度", "link") : "") + (c.filtering ? '<span class="sub">指标数</span>' : "");
			scroll.innerHTML = `<div class="cat-tree">${rows.join("")}</div>`;
		}
		const n = classTerms(c.sel, c.filtering).length + Number(!!c.method);
		$("#cat-current").innerHTML =
			`<span class="sub">已选 ${n} 项</span><div class="cat-chips">${methodChip(c.method, "dropMethod")}${badges(c.sel, "drop", true)}</div>`;
		const commit = catDialog.querySelector('[data-do="accept"]');
		commit.textContent = c.filtering
			? "应用筛选（" + catalog.filter(m => matches(m, c.sel, "", c.method)).length + "）"
			: c.source === "detail"
				? "保存分类"
				: "确定";
		catDialog.querySelector('[data-do="clear"]').disabled = !n;
		scroll.scrollTop = focusKey ? oldTop : 0;
		if (!focusKey && catDialog.open) revealDimension();
		if (focusKey) {
			const focus = catDialog.querySelector('[data-ct="' + CSS.escape(focusKey) + '"]');
			focus?.focus({ preventScroll: true });
			if (focus?.matches(".cat-choice")) focus.scrollIntoView({ block: "nearest" });
		}
	}
	async function applyClasses() {
		const c = classPicker,
			sel = validSelection(c.sel, c.filtering);
		dismissClasses();
		if (c.source === "draft") {
			changed = true;
			draftTags = sel;
			form();
			$('[data-do="categories"]').focus({ preventScroll: true });
			return;
		}
		if (c.source === "filter") {
			filter = c.method;
			classFilter = sel;
			browse();
			return;
		}
		const item = cur();
		memberships.set(item.id, sel);
		const hidden = !matches(item);
		if (!(await persist())) return;
		browse();
		notify(hidden ? "分类已更新，原指标不再符合当前筛选条件" : "已更新「" + item.name + "」的分类");
	}
	catDialog.addEventListener("cancel", e => {
		e.preventDefault();
		dismissClasses();
	});
	catDialog.addEventListener("input", e => {
		if (e.target.id !== "cat-query" || !classPicker) return;
		classPicker.query = e.target.value;
		renderCategories();
	});
	catDialog.addEventListener("change", e => {
		const c = classPicker,
			input = e.target;
		if (c && input.id === "cat-dimension") {
			c.dim = input.value;
			renderCategories();
			return;
		}
		if (c?.filtering && input.id === "cat-method") {
			c.method = input.value;
			renderCategories();
			return;
		}
		if (!c || !input.matches(".cat-choice")) return;
		const d = c.dirs.find(d => d.id === c.dim);
		if (!input.checked) unassign(c.sel, d.id, input.value);
		else if (c.filtering || d.multi) c.sel[d.id] = uniq([...(c.sel[d.id] || []), input.value]);
		else c.sel[d.id] = [input.value];
		renderCategories(input.dataset.ct);
	});
	catDialog.addEventListener("click", e => {
		const c = classPicker,
			control = e.target.closest("button[data-do]");
		if (!c || !control) return;
		const [action, k, id] = control.dataset.do.split(":");
		switch (action) {
			case "dismiss":
				dismissClasses();
				return;
			case "accept":
				applyClasses();
				return;
			case "resetQuery":
				c.query = "";
				$("#cat-query").value = "";
				break;
			case "dim":
				c.dim = k;
				break;
			case "fold": {
				const key = c.dim + "/" + k;
				if (c.closed.has(key)) c.closed.delete(key);
				else c.closed.add(key);
				break;
			}
			case "clearOne":
				delete c.sel[c.dim];
				break;
			case "clear":
				c.sel = {};
				c.query = "";
				$("#cat-query").value = "";
				c.closed.clear();
				if (c.filtering) $("#cat-method").value = c.method = "";
				break;
			case "dropMethod":
				$("#cat-method").value = c.method = "";
				break;
			case "drop":
				unassign(c.sel, k, id);
				break;
			default:
				return;
		}
		renderCategories(action === "dim" ? null : control.dataset.ct);
		if (action === "dim") catDialog.querySelector('[data-ct="nav-' + c.dim + '"]')?.focus({ preventScroll: true });
	});
	function formulaCard(m) {
		return `<div class="expr"><span class="sub">计算公式</span><strong>${esc(m.name)} = ${esc(pretty(m.formula))}</strong></div>`;
	}
	function usageLine(m, b, waiting = false) {
		const t = b.type,
			r = relationOf(t),
			id = ownerIndex(t),
			metric = applied(b) || m;
		const sources =
			metric.mode === "calc"
				? uniq(metric.els.map(p => sourceOf(b, p).kind).filter(Boolean)).join("、")
				: metric.mode === "ref"
					? refField(metric, b)?.kind
					: metric.plan || "实例填写";
		const text = waiting ? "待配置来源" : sources || "已配置";
		return `<div class="usage-row"><div class="usage-subject"><span class="usage-icon ${r ? "rel" : ""}">${ic(r ? "ref" : "box")}</span><div><b>${esc(t)}</b>${r ? `<small>${esc(pathOf(t))}</small>` : ""}</div></div>
 <span class="usage-kind">${r ? "关系类型" : "对象类型"}</span>
 <span class="usage-state ${waiting ? "pending-state" : ""}">${ic(waiting ? "clock" : "complete")}${esc(text)}${!waiting && b.version !== m.v ? " · v" + b.version : ""}</span>
 <div class="actions">${btn("viewLink:" + id, waiting ? "继续配置" : "查看关联", "link")}${waiting ? "" : btn("viewInstance:" + id, "查看实例", "link", "next")}</div></div>`;
	}
	function detail() {
		inlineTest = false;
		endTest();
		draft = null;
		const m = cur(),
			d = $(".detail");
		if (!m) {
			d.innerHTML = '<div class="empty">暂无指标</div>';
			return;
		}
		const number = numeric(m),
			uses = usedBy(m.id),
			waiting = [...pending.values()].filter(b => b.metric === m.id);
		const spec = number
			? [
					["结果类型", "数值"],
					["计量单位", m.unit || "无"],
					["显示精度", m.type === "整数" ? "仅整数" : m.prec + " 位小数"]
				]
			: m.type === "枚举"
				? [
						["结果类型", "枚举"],
						["值域", domains[m.domain].name],
						[domains[m.domain].ordered ? "从低到高" : "可选项", domains[m.domain].items.map(x => x[1]).join("、")]
					]
				: [
						["结果类型", "布尔值"],
						["结果选项", "是 / 否"]
					];
		spec.push(["取值区分维度", m.dims.length ? m.dims.join("、") : m.mode === "calc" ? "随输入范围" : "无"]);
		const bindings = [...m.bindings, ...waiting];
		d.innerHTML = `<div class="dtop split"><div class="row hero-title"><h2>${esc(m.name)}</h2>${tag(modes[m.mode], m.mode)}<span class="version">v${m.v}</span></div>
 <div class="actions">${btn("copy", "复制并修改", "plain", "copy")}${btn("edit", "编辑", "edit-metric", "direct")}${btn("delete", "", "plain danger", "remove", 'aria-label="删除指标" title="删除指标"')}</div></div>
 <p class="desc">${esc(m.desc)}</p>
 ${m.code ? `<p class="sub">业务编号 · ${esc(m.code)}　指标编号 · ${esc(m.id)}</p>` : ""}
 ${m.frequency || m.conversion ? `<p class="sub">${[m.frequency, m.conversion].filter(Boolean).map(esc).join(" · ")}</p>` : ""}
 <div class="specs" style="--spec-count:${spec.length}">${spec.map(([k, v]) => `<div><span>${k}</span><b>${esc(v)}</b></div>`).join("")}</div>
 <section class="block rule-block"><div class="split">${title("取值规则", "calc")}<div class="actions">
 ${m.mode === "calc" ? btn("quickTrial", "试算公式", "link", "play", 'aria-expanded="false"') : ""}${btn("rules", "编辑规则", "link", "direct")}</div></div>
 ${
		m.mode === "calc"
			? `<div class="equation"><div class="eq-cap">${ic("calc")}计算公式</div>${formulaCard(m)}</div>
 <div class="arg-table"><div class="arg-head"><span>输入元素</span><span>数据类型</span><span>单位</span><span>输入形式</span></div>
 ${m.els.map(p => `<div class="arg-line"><span><span class="letter">${p.key}</span>${esc(p.name)}</span><span>${esc(p.type === "整数" ? "数值 · 仅整数" : p.type)}</span><span>${esc(p.unit || "—")}</span><span>${p.many ? "多条明细" : "单值"}</span></div>`).join("")}</div>
 <div id="quick-box"></div>`
			: m.mode === "ref"
				? `<div class="reference-line">${ic("ref")}<b>${esc(m.els[0].name)}</b><span class="sub">沿用来源记录的值、时间和依据</span></div>`
				: schema(m)
 }
 ${uses.length ? `<div class="level"><span class="sub">用于计算</span>${uses.map(x => btn("related:" + x.id, x.name, "link")).join("")}</div>` : ""}</section>
 <section class="block usage"><div class="split"><h3>${ic("ref")}使用位置 <span class="mini-count">${bindings.length}</span></h3>${btn("association", "管理关联", "link", "ref")}</div>
 ${bindings.length ? `<div class="usage-list">${m.bindings.map(b => usageLine(m, b)).join("")}${waiting.map(b => usageLine(m, b, true)).join("")}</div>` : `<div class="empty-link">尚未关联类型，完成关联后即可在实例中使用。${btn("association", "关联类型", "link", "plus")}</div>`}</section>
 <section class="block classifications"><div class="split">${title("指标分类", "tree")}${btn("classify", classTerms(assigned(m)).length ? "调整分类" : "选择分类", "link", "tree", 'aria-haspopup="dialog"')}</div>
 ${classSummary(assigned(m)) || '<span class="mut">未归类</span>'}</section>
`;
	}
	function quickTrial() {
		const box = $("#quick-box");
		if (!box) return;
		const button = $('[data-do="quickTrial"]');
		button.setAttribute("aria-expanded", String(inlineTest));
		button.innerHTML = ic(inlineTest ? "down" : "play") + (inlineTest ? "收起试算" : "试算公式");
		if (!inlineTest) {
			box.innerHTML = "";
			endTest();
			draft = null;
			return;
		}
		if (!testing) {
			draft = clone(cur());
			testing = true;
			fillTrials();
		}
		box.innerHTML = `<div id="fx-status" hidden></div>${trialPanel(draft)}`;
		trial();
	}
	function start(what) {
		listOffset = $(".items")?.scrollTop || 0;
		inlineTest = false;
		navigation("metrics");
		showValues = false;
		const empty = what === "new",
			copy = what === "copy";
		draft = empty ? newMetric() : clone(cur());
		if (copy) {
			delete draft.native;
			delete draft.snapshot;
			delete draft.code;
			delete draft.frequency;
			delete draft.conversion;
			draft.id = "";
			draft.v = 1;
			draft.name += " · 副本";
			draft.original = false;
		}
		draftTags = empty ? {} : clone(assigned(cur()));
		endTest();
		draft.timed = !!draft.plan;
		draft.proof ??= "选填";
		draft.plan ??= "";
		initLinks(draft.id);
		linkPage = 1;
		draft.variations = {};
		mode = "form";
		step = what === "rules" ? 2 : 1;
		form();
	}
	const label = (name, control, cls = "full", req = false) =>
		`<label class="${cls}"><span class="lab">${esc(name)}${req ? '<span class="req">*</span>' : ""}</span>${control}</label>`;
	const input = (k, ph = "", extra = "") => `<input data-key="${k}" value="${esc(draft[k])}" placeholder="${esc(ph)}" ${extra}>`;

	const check = (group, s, v) =>
		`<label><input type="checkbox" data-group="${group}" value="${esc(s)}" ${v ? "checked" : ""}>${esc(s)}</label>`;
	function integerFlag(m, i = "result") {
		return `<label class="whole"><input type="checkbox" data-whole="${i}" aria-label="${m.key || "结果"} 仅整数" ${m.type === "整数" ? "checked" : ""}>仅整数</label>`;
	}
	function enumEditor(m) {
		const d = domains[m.domain];
		return `<div class="half">${label("结果选项", `<input id="result-options" value="${esc(m.enumText ?? d?.items.map(x => x[1]).join("、"))}" placeholder="用顿号分隔多个选项">`, "", true)}
 <label class="whole"><input type="checkbox" id="result-order" ${(m.sortEnum ?? d?.ordered) ? "checked" : ""}>按填写顺序从低到高排列</label></div>`;
	}
	function outputOptions(m) {
		const prior = domains[m.domain];
		if (prior && m.enumText === undefined && m.sortEnum === undefined) return true;
		const list = (m.enumText ?? prior?.items.map(x => x[1]).join("、") ?? "").split(/[、,，]/).map(x => x.trim());
		if (list.length < 2 || list.some(x => !x) || uniq(list).length !== list.length) return false;
		const ordered = m.sortEnum ?? !!prior?.ordered;
		if (!prior || !!prior.ordered !== ordered || JSON.stringify(prior.items.map(x => x[1])) !== JSON.stringify(list)) {
			m.domain = "result-" + crypto.randomUUID();
			domains[m.domain] = { name: m.name + "选项", ordered, items: list.map((name, i) => ["opt" + (i + 1), name]) };
		}
		delete m.enumText;
		delete m.sortEnum;
		return true;
	}
	// 可输入的计量单位与目录筛选共用一套建议列表。保留输入框的原始事件，业务校验仍由原表单负责。
	function suggestControl(id, name, options, value, placeholder, attrs) {
		const menu = id + "-list";
		return `<div class="suggest-control">
 <input ${attrs} id="${id}" autocomplete="off" role="combobox" aria-autocomplete="list" aria-label="${esc(name)}" aria-controls="${menu}" aria-expanded="false" placeholder="${esc(placeholder)}" value="${esc(value)}">
 <button type="button" class="suggest-toggle" tabindex="-1" aria-controls="${menu}" aria-label="展开${esc(name)}选项">${ic("down")}</button>
 <div role="listbox" popover="manual" class="suggest-list" id="${menu}" aria-label="${esc(name)}">
 ${options.map((v, i) => `<div role="option" data-value="${esc(v)}" id="${menu}-${i}"><span>${esc(v)}</span>${ic("tick")}</div>`).join("")}
 </div></div>`;
	}
	let suggestion = null;
	function closeSuggestion() {
		const c = suggestion;
		if (!c) return;
		suggestion = null;
		c.field.setAttribute("aria-expanded", "false");
		c.field.removeAttribute("aria-activedescendant");
		if (c.menu.matches(":popover-open")) c.menu.hidePopover();
	}
	function highlightChoice(c, index) {
		c.rows[c.index]?.classList.remove("highlight");
		c.index = index;
		const row = c.rows[index];
		if (!row) {
			c.field.removeAttribute("aria-activedescendant");
			return;
		}
		row.classList.add("highlight");
		c.field.setAttribute("aria-activedescendant", row.id);
		if (row.offsetTop < c.menu.scrollTop) c.menu.scrollTop = row.offsetTop - 4;
		else if (row.offsetTop + row.offsetHeight > c.menu.scrollTop + c.menu.clientHeight)
			c.menu.scrollTop = row.offsetTop + row.offsetHeight - c.menu.clientHeight + 4;
	}
	function showSuggestions(field, typing = false) {
		if (suggestion?.field !== field) closeSuggestion();
		const menu = field.parentNode.querySelector(".suggest-list"),
			q = typing ? searchKey(field.value) : "";
		const rows = Array.from(menu.children).filter(row => {
			row.classList.remove("highlight");
			row.hidden = !!q && !searchKey(row.dataset.value).includes(q);
			row.setAttribute("aria-selected", String(row.dataset.value === field.value));
			return !row.hidden;
		});
		if (!rows.length || (typing && rows.length === 1 && rows[0].dataset.value === field.value)) {
			closeSuggestion();
			return;
		}
		const r = field.getBoundingClientRect(),
			below = window.innerHeight - r.bottom - 14,
			above = r.top - 14;
		const total = Math.min(9, rows.length) * 34 + 12,
			up = below < total && above > below;
		const width = Math.min(window.innerWidth - 24, Math.max(r.width, 154));
		Object.assign(menu.style, {
			width: width + "px",
			left: Math.max(12, Math.min(window.innerWidth - width - 12, r.left)) + "px",
			top: up ? "auto" : r.bottom + 5 + "px",
			bottom: up ? window.innerHeight - r.top + 5 + "px" : "auto",
			maxHeight: Math.min(total, 12 + 34 * Math.max(1, Math.floor(((up ? above : below) - 12) / 34))) + "px"
		});
		if (!menu.matches(":popover-open")) menu.showPopover();
		field.setAttribute("aria-expanded", "true");
		suggestion = { field, menu, rows, index: -1 };
		menu.scrollTop = 0;
		highlightChoice(
			suggestion,
			rows.findIndex(row => row.dataset.value === field.value)
		);
	}
	function chooseSuggestion(row) {
		if (!suggestion || !row) return;
		const { field } = suggestion;
		closeSuggestion();
		field.focus({ preventScroll: true });
		if (field.value === row.dataset.value) return;
		field.value = row.dataset.value;
		field.dispatchEvent(new Event("input", { bubbles: true }));
		field.dispatchEvent(new Event("change", { bubbles: true }));
	}
	listen(
		root,
		"pointerdown",
		e => {
			const target = e.target.closest(".suggest-control");
			if (suggestion && target !== suggestion.field.parentNode) closeSuggestion();
			if (target && e.target.closest(".suggest-toggle,[role=option]") && e.pointerType === "mouse") e.preventDefault();
		},
		true
	);
	host.addEventListener("click", e => {
		const target = e.target.closest(".suggest-control");
		if (!target) return;
		const row = e.target.closest("[role=option]");
		if (row) return chooseSuggestion(row);
		const field = target.querySelector("input");
		if (e.target.closest(".suggest-toggle") && suggestion?.field === field) return closeSuggestion();
		field.focus({ preventScroll: true });
		showSuggestions(field);
	});
	host.addEventListener("input", e => {
		if (e.target.matches(".suggest-control input") && e instanceof InputEvent && !e.isComposing) showSuggestions(e.target, true);
	});
	host.addEventListener("keydown", e => {
		const field = e.target;
		if (e.isComposing || !field.matches(".suggest-control input")) return;
		const k = e.key;
		if (k === "ArrowDown" || k === "ArrowUp") {
			e.preventDefault();
			if (!suggestion) {
				showSuggestions(field);
				if (!suggestion || suggestion.index >= 0) return;
			}
			const c = suggestion,
				n = c.rows.length;
			highlightChoice(c, k === "ArrowDown" ? (c.index + 1) % n : c.index <= 0 ? n - 1 : c.index - 1);
		} else if (suggestion?.field === field) {
			if (k === "Escape") {
				e.preventDefault();
				e.stopPropagation();
				closeSuggestion();
			}
			if (k === "Tab") closeSuggestion();
			if (k === "Enter") {
				e.preventDefault();
				chooseSuggestion(suggestion.rows[suggestion.index]);
				closeSuggestion();
			}
		}
	});
	listen(root, "focusin", e => {
		if (suggestion && e.target.closest(".suggest-control") !== suggestion.field.parentNode) closeSuggestion();
	});
	listen(
		root,
		"scroll",
		e => {
			if (suggestion && e.target !== suggestion.menu) closeSuggestion();
		},
		true
	);
	listen(window, "resize", closeSuggestion);
	listen(window, "blur", closeSuggestion);
	host.addEventListener("close", closeSuggestion, true);

	function baseForm() {
		const m = draft,
			numeric = ["数值", "整数"].includes(m.type);
		return `<h2>指标信息</h2><div class="fields metric-fields">
 ${label("指标名称", input("name", "填写指标名称", 'maxlength="64"'), "half", true)}
${classField()}
 ${label("业务口径", `<textarea data-key="desc" placeholder="衡量什么，包含哪些范围，排除哪些内容" maxlength="380">${esc(m.desc)}</textarea>`, "full", true)}
 ${label("结果类型", `<select data-key="type">${opts(results, baseType(m))}</select>`, numeric ? "third" : "half", true)}
 ${
		numeric
			? `<div class="third"><label for="metric-unit" class="lab">计量单位</label>
 ${suggestControl("metric-unit", "计量单位", ["元", "万元", "件", "人", "%", "kW", "小时", "天", "次"], m.unit, "选择或输入单位", 'data-key="unit" maxlength="16"')} </div>
 <div class="third"><div class="precision-heading"><label for="metric-precision" class="lab">显示精度</label>${integerFlag(m)}</div>
 <select id="metric-precision" aria-label="显示精度" data-key="prec" ${m.type === "整数" ? "disabled" : ""}>${opts(
		Array.from({ length: 9 }, (_, i) => [i, i + " 位小数"]),
		m.type === "整数" ? 0 : m.prec
 )}</select></div>`
			: ""
 }
 ${m.type === "枚举" ? enumEditor(m) : ""}
 ${m.type === "布尔值" ? '<div class="half"><span class="lab">结果选项</span><div class="v2-static">是 / 否</div></div>' : ""}
<div class="full dimension-group"><div class="dimension-heading"><h3>取值区分维度<small class="optional">选填</small></h3>${btn("addDim", "添加维度", "link", "plus")}</div><div class="mut">同一实例的指标值，可按所选维度分别记录和比较。</div>
 <div class="checks">${uniq([...scope, ...m.dims])
		.map(x => check("dims", x, m.dims.includes(x)))
		.join("")}</div>
 <div id="mc-add-dim" class="row" hidden><input id="mc-dim-name" style="max-width:165px" placeholder="维度名称" maxlength="24">${btn("keepDim", "添加") + btn("cancelDim", "取消", "plain")}</div>
 </div></div>`;
	}
	function depends(id, target, type, seen = new Set()) {
		if (!target || !id || seen.has(id)) return false;
		if (id === target) return true;
		seen.add(id);
		const m = lookup(id);
		const b = m?.bindings.find(x => x.type === type);
		return !!b && Object.values(b.sources || {}).some(s => s.kind === "已有指标" && depends(s.id, target, type, seen));
	}
	function keyOf(arr) {
		return [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"].find(k => !arr.some(p => p.key === k));
	}
	function shapeRow(label, content) {
		return `<div class="line"><span class="sub">${esc(label)}</span><div class="row">${content}</div></div>`;
	}
	function schema(m, editing = false) {
		const direct = m.mode === "direct",
			timed = direct && plans[m.plan];
		const by = m.dims.length ? "按" + m.dims.join("、") + "分别" : "";
		const unit = m.plan || "业务时间";
		const scope = direct
			? m.timed || timed
				? "同一实例按" + [unit, ...m.dims].join("、") + "分别记录"
				: "每个实例" + by + "维护一个当前值"
			: m.mode === "ref"
				? "原值、时间和依据沿用来源记录"
				: "按口径匹配输入，计算结果归属相应实例";
		return `<div class="structure"><h3><span>${direct ? "记录结构" : "结果结构"}</span>${editing ? btn("step:1", "修改基本定义", "link") : ""}</h3>
 ${shapeRow("结果字段", tag(m.name) + '<span class="sub">' + esc(mSummary(m)) + "</span>")}
 ${timed ? shapeRow("时间字段", timed.map(t => tag(t, "neutral")).join("")) : ""}
 ${m.dims.length ? shapeRow("区分维度", m.dims.map(t => tag(t, "neutral")).join("")) : ""}
 ${direct && !editing && m.proof ? shapeRow("记录依据", m.proof === "必填" ? "随记录提供来源依据" : "可在实例中后补来源依据") : ""}
 ${shapeRow(direct ? "记录规则" : "取值规则", esc(scope))}
 </div>`;
	}
	function directRule(m) {
		const radio = (key, t, v, checked) =>
			`<label><input type="radio" name="metric-${key}" data-choice="${key}" value="${v}" ${checked ? "checked" : ""}>${t}</label>`;
		return `<div class="recline"><span class="lab">记录方式</span>${radio("timing", "维护当前值", "now", !m.timed)}${radio("timing", "按时间记录", "series", m.timed)}</div>
 ${m.timed ? `<div class="recline"><label for="mc-plan" class="lab">时序方案</label><select id="mc-plan" data-key="plan">${opts([["", "选择已有方案"], ...Object.keys(plans)], m.plan)}</select></div>` : ""}
 <div class="recline"><span class="lab">来源依据</span>${radio("proof", "选填，可后补", "选填", m.proof !== "必填")}${radio("proof", "必填", "必填", m.proof === "必填")}</div>
 ${schema(m, true)}`;
	}
	function inputSummary(p) {
		return [baseType(p), descriptionOf(p), p.unit, p.many ? "多条明细" : "单值"].filter(Boolean).join(" · ");
	}

	function elemRow(p, i) {
		const attr = (k, name) => `data-el="${i}" data-p="${k}" aria-label="${p.key} ${name}"`;
		return `<div class="fx-row"><span class="letter">${p.key}</span>
 <input class="fx-name" ${attr("name", "元素名称")} value="${esc(p.name)}" placeholder="输入元素名称" maxlength="64">
 <select ${attr("type", "数据类型")}>${opts(inputTypes, baseType(p))}</select>

 <select ${attr("many", "输入形式")}>${opts(
		[
			["one", "单值"],
			["many", "多条明细"]
		],
		p.many ? "many" : "one"
 )}</select>
 ${btn("erase:" + i, "", "plain danger", "remove", `aria-label="移除元素 ${p.key}"`)}</div>`;
	}
	function sameInput(a, b) {
		return !!b && a.name === b.name && signature(a) === signature(b);
	}
	function trialLabel(m, p) {
		return [p.key, p.name, p.unit].filter(Boolean).join(" · ");
	}
	function splitSeries(v, p) {
		if (Array.isArray(v)) return v;
		return v == null || v === ""
			? []
			: numeric(p)
				? String(v)
						.split(/[,，;；\n]/)
						.map(x => x.trim())
				: [v];
	}
	const zoneOptions = Array.from({ length: 105 }, (_, i) => {
		const minutes = i * 15 - 720,
			time =
				(minutes < 0 ? "-" : "+") +
				String(Math.floor(Math.abs(minutes) / 60)).padStart(2, "0") +
				":" +
				String(Math.abs(minutes) % 60).padStart(2, "0");
		return [time, "UTC" + time];
	});
	function typedControl(p, v, attr) {
		if (p.type === "日期和时间" && !p.grain && draft)
			p = withFormat(p, evaluate(editingTypes() ? sourceMetric(currentBinding(draft)) : draft, {}, true).formats);
		if ((p.type === "枚举" && !p.domain) || (p.type === "实例引用" && !p.target))
			return `<input ${attr} value="${esc(v)}" placeholder="${p.type === "枚举" ? "枚举项名称" : "实例标识"}">`;
		const value = String(v ?? "");
		if (["布尔值", "枚举", "实例引用"].includes(p.type)) {
			const options = optionsFor(p).map(([code, name]) => [code, p.type === "实例引用" ? name + " · " + code : name]);
			return `<select ${attr}>${opts([["", "未填写"], ...options], value)}</select>`;
		}
		if (p.type === "日期和时间" && p.grain === "instant") {
			const parts = value.match(/^(.*?)([+-]\d\d:\d\d|Z)$/);
			return `<div class="moment"><input type="datetime-local" step="1" ${attr} value="${esc(parts?.[1] || "")}"><select data-zone="1" aria-label="${p.key} 时区偏移">${opts(zoneOptions, parts?.[2] === "Z" ? "+00:00" : parts?.[2] || "+08:00")}</select></div>`;
		}
		const type = numeric(p) ? "number" : p.type === "文本" ? "text" : "date";
		return `<input type="${type}" ${attr} step="${p.type === "整数" ? "1" : "any"}" value="${esc(value)}" placeholder="${p.type === "文本" ? "输入文本" : "输入数值"}" maxlength="200">`;
	}
	function valueOfControl(el) {
		if (el.type !== "datetime-local" || !el.value) return el.value;
		return el.value + el.parentNode.querySelector("[data-zone]").value;
	}
	function sampleRows(m) {
		const sets = [];
		const pairs = evaluate(m, {}, true).pairs || [];
		for (const p of m.els.filter(p => p.many)) {
			const keys = new Set([p.key]);
			for (let j = 0; j < pairs.length; j++) for (const vs of pairs) if (vs.some(k => keys.has(k))) vs.forEach(k => keys.add(k));
			if (!sets.some(set => set.includes(p))) sets.push(m.els.filter(item => keys.has(item.key)));
		}
		return sets;
	}
	function trialGroup(m, group) {
		const keys = group.map(p => p.key).join("");
		const n = Math.max(1, ...group.map(p => testValues[p.key]?.length || 0));
		const head = group.map(p => `<b data-trial-title="${p.key}">${esc(trialLabel(m, p))}</b>`).join("");
		return `<div class="trial-group ${group.length > 2 || group.some(p => p.grain === "instant") ? "vertical" : ""}" style="--cols:${group.length}">
 <div class="trial-grid trial-heading"><span>序号</span>${head}<span></span></div>
 ${Array.from({ length: n }, (_, i) => `<div class="trial-grid trial-line"><small>${i + 1}</small>${group.map(p => `<div class="trial-cell"><span data-trial-title="${p.key}">${esc(trialLabel(m, p))}</span>${typedControl(p, testValues[p.key]?.[i], `data-trial="${p.key}" data-index="${i}" aria-label="${p.key} 第 ${i + 1} 行"`)}</div>`).join("")}${btn("minusRow:" + keys + ":" + i, "", "plain danger", "remove", `aria-label="移除第 ${i + 1} 行"`)}</div>`).join("")}
 <div class="split"><span class="sub">${group.length > 1 ? "每行对应同一笔记录" : "共 " + n + " 行"}</span>${btn("plusRow:" + keys, "添加一行", "link", "plus")}</div></div>`;
	}
	function fillTrials() {
		testValues = Object.fromEntries(
			draft.els.map((p, i) => {
				const v = "";
				const a = splitSeries(v, p);
				return [p.key, p.many ? (a.length ? [...a] : [""]) : v];
			})
		);
	}
	function refreshGrouping() {
		const area = $(".trial-sets");
		if (!area) return;
		const groups = sampleRows(draft),
			key = groups.map(g => g.map(p => p.key).join("")).join("/");
		if (key !== area.dataset.rows) {
			area.dataset.rows = key;
			area.innerHTML = groups.map(ps => trialGroup(draft, ps)).join("");
		}
	}
	function trialPanel(m) {
		if (!testing) return "";
		const singles = m.els.filter(p => !p.many);
		return `<div class="testbox">
 <div class="split"><div class="row">${title("临时试算", "calc")}<span class="mut">数据不随定义保存</span></div>${btn("resetTest", "清空数据", "link")}</div>
 ${singles.length ? `<div class="tests">${singles.map(p => `<div><span class="lab" data-trial-title="${p.key}">${esc(trialLabel(m, p))}</span>${typedControl(p, testValues[p.key], `data-trial="${p.key}" aria-label="${esc(trialLabel(m, p))}"`)}</div>`).join("")}</div>` : ""}
 <div class="trial-sets" data-rows="${sampleRows(m)
		.map(g => g.map(p => p.key).join(""))
		.join("/")}">${sampleRows(m)
		.map(ps => trialGroup(m, ps))
		.join("")}</div>
 <div class="split trial-total"><div class="row"><span class="sub">试算结果</span><output id="mc-result" aria-live="polite" class="test"></output></div>
 <div id="fx-trace" class="sub num"></div></div></div>`;
	}
	function libContent() {
		if (!library) return "";
		const categories = ["常用公式", ...uniq(functions.map(f => f[0]))];
		return `<div class="fx-lib">
 <div class="split"><div class="actions">${categories.map(x => btn("category:" + x, x, "plain", "", `aria-pressed="${x === library}"`)).join("")}</div>
 <div class="row"><input id="fx-find" type="search" placeholder="查找函数或公式" aria-label="查找函数或公式" value="${esc(funcQuery)}">${btn("closeLib", "", "plain", "close", library === "常用公式" ? 'aria-label="收起常用公式"' : 'aria-label="收起函数库"')}</div></div>
 <div id="fx-choices"></div><span class="fieldhint">${library === "常用公式" ? "选择后替换当前公式，可撤销。" : "选中表达式后插入函数，或将光标放到需要插入的位置。"}</span></div>`;
	}
	function listLib() {
		const root = $("#fx-choices");
		if (!root) return;
		const q = funcQuery.trim().toLowerCase();
		let content = "";
		if (q || library === "常用公式")
			content += templates
				.map(([name, s, h], i) => {
					if (q && ![name, h, s].join(" ").toLowerCase().includes(q)) return "";
					return `<button data-do="apply:${i}" class="fx-item"><span>${q ? "公式 · " : ""}${name}</span><code>${esc(pretty(s))}</code><small>${h}</small></button>`;
				})
				.join("");
		content += functions
			.map(([g, k, h, s]) => {
				if (q ? ![g, k, h, s].join(" ").toLowerCase().includes(q) : g !== library) return "";
				return `<button data-do="insert:${k}" class="fx-item"><span>${h}</span><code>${esc(suggestedFn(k))}</code></button>`;
			})
			.join("");
		root.innerHTML = content || '<span class="mut">未找到匹配的函数或公式</span>';
	}
	function libraryBox() {
		const area = $("#fx-box");
		if (!area) return;
		area.hidden = !library;
		area.innerHTML = libContent();
		listLib();
		for (const op of ["functions", "templates"]) {
			const a = $('[data-do="' + op + '"]');
			a.setAttribute("aria-controls", "fx-box");
			a.setAttribute("aria-expanded", String(op === "templates" ? library === "常用公式" : !!library && library !== "常用公式"));
		}
	}
	function openLib(category) {
		funcQuery = "";
		library = category;
		libraryBox();
	}
	function put(text, selectFrom, selectSize) {
		const f = $('[data-key="formula"]');
		if (!f) return;
		const start = f.selectionStart;
		f.setRangeText(text, start, f.selectionEnd, "end");
		if (selectSize != null) f.setSelectionRange(start + selectFrom, start + selectFrom + selectSize);
		changed = true;
		draft.formula = f.value;
		f.focus({ preventScroll: true });
		undoRule = null;
		trial();
		if (testing) refreshGrouping();
	}
	function suggestedFn(k) {
		const p = draft.els[0],
			other = draft.els[1],
			defaultCode = byFn.get(k)[3];
		if (!p) return defaultCode;
		const cond = p => (p.type === "布尔值" ? "TRUE" : p.type === "枚举" || p.type === "文本" ? '"条件值"' : '">=90"');
		if (k === "COUNTIF") {
			const col = draft.els.find(x => x.many && ["枚举", "布尔值", "文本"].includes(x.type)) || p;
			return k + "(" + col.key + ", " + cond(col) + ")";
		}
		if (k === "DISTINCTCOUNTIF" && other) return k + "(" + p.key + ", " + other.key + ", " + cond(other) + ")";
		if (k === "IF" && p.type === "布尔值") return "IF(" + p.key + ", 1, 0)";
		if (k === "IF" && p.type === "枚举") return "IF(" + p.key + " = " + cond(p) + ", 1, 0)";
		if (["COUNT", "DISTINCTCOUNT", "ISBLANK"].includes(k)) return k + "(" + p.key + ")";
		return defaultCode;
	}
	function insertFn(k) {
		const f = $('[data-key="formula"]'),
			spec = byFn.get(k);
		if (!f.selectionEnd && f.value.trim() && spec[4] > 0) f.setSelectionRange(0, f.value.length);
		const sel = f.value.slice(f.selectionStart, f.selectionEnd);
		let text = suggestedFn(k),
			n = k.length + 1;
		if (sel) {
			if (spec[4] === 0) text = k + "()";
			else if (spec[4] === 1 && spec[5] === 26) text = k + "(" + sel + ")";
			else text = text.replace(/^\w+\(A/, () => k + "(" + sel);
		}
		put(text, sel ? text.length : n, sel ? 0 : spec[4] ? 1 : 0);
		openLib("");
	}
	function saveUndo() {
		return { formula: draft.formula, els: clone(draft.els) };
	}
	function applyTemplate(i) {
		const [, s, , spec] = templates[i];
		const keys = Array.from(new Set((s.match(/[A-Z]+/g) || []).filter(t => t.length === 1)));
		const extra = draft.els.filter(p => !keys.includes(p.key) && (p.name || p.unit || p.type !== "数值"));
		if (extra.length) {
			notify("该模板使用 " + keys.join("、") + "，请先处理多余元素 " + extra.map(p => p.key).join("、"));
			return;
		}
		const isList = [3, 4, 5].includes(i);

		endTest();
		undoRule = saveUndo();
		draft.els = draft.els.filter(p => keys.includes(p.key));

		keys.forEach(key => {
			let p = draft.els.find(e => e.key === key);
			if (!p) {
				p = element(key);
				draft.els.push(p);
			}
			const [t, many, extra] = spec?.[keys.indexOf(key)] || ["数值", isList];
			if (!p.name && !p.unit && p.type === "数值") {
				p.type = t;
			}
			p.many = many;
		});
		draft.formula = s;
		library = "";
		form();
	}
	const operators = {
		"+": ["加法", "将两个数相加。", "8 + 2 = 10"],
		"−": ["减法", "从左侧数值中减去右侧数值。", "8 − 2 = 6"],
		"×": ["乘法", "将两个数相乘。", "8 × 2 = 16"],
		"÷": ["除法", "左侧除以右侧。除数为零时会报错，可用 DIVIDE 处理。", "8 ÷ 2 = 4"],
		"^": ["乘方", "以左边的数为底数，右边的数为指数。", "2 ^ 3 = 8"],
		"(": ["左括号", "开始一组优先计算的表达式，或开始填写函数参数。", "(2 + 3) × 4 = 20"],
		")": ["右括号", "结束一组表达式或函数参数，与左括号配对。", "(2 + 3) × 4 = 20"],
		",": ["分隔参数", "在函数中分隔不同的参数。", "ROUND(3.146, 2) → 3.15"],
		">": ["大于", "判断左侧的值是否大于右侧。", "5 > 3 → 是"],
		"≥": ["大于或等于", "左侧更大或两侧相等时成立。", "5 ≥ 5 → 是"],
		"=": ["等于", "判断两边的值是否相等。", "5 = 3 → 否"],
		"≤": ["小于或等于", "左侧更小或两侧相等时成立。", "3 ≤ 3 → 是"],
		"<": ["小于", "判断左侧的值是否小于右侧。", "3 < 5 → 是"],
		"≠": ["不等于", "判断两边的值是否不同。", "3 ≠ 5 → 是"]
	};
	const functionHelp = {
		DAYS: ["按结束日期减开始日期，返回自然日差。多行时可用 AVG 汇总。", "AVG(DAYS(A, B))"],
		HOURS: ["按两个含时区的时刻计算实际经过小时数。", "HOURS(A, B)"],
		CONTAINS: ["判断文本是否包含指定内容，区分大小写。", 'CONTAINS(A, "批次")'],
		DISTINCTCOUNTIF: ["对 B 满足条件的行，统计 A 中不同的非空值。实例按标识去重。", 'DISTINCTCOUNTIF(A, B, "条件值")'],
		SUM: ["把多条明细或多个数值相加，跳过空值。", "SUM(96, 396) → 492"],
		AVG: ["求有效数值的平均数，空值不计入个数。", "AVG(2, 4, 9) → 5"],
		MIN: ["取所有有效数值中的最小值。", "MIN(3, 7) → 3"],
		MAX: ["取所有有效数值中的最大值。", "MAX(3, 7) → 7"],
		COUNT: ["统计非空值的个数，零和“否”也计入。", "COUNT(0, BLANK(), 3) → 2"],
		DISTINCTCOUNT: ["相同内容只计一次。实例按标识区分，忽略空值。", "DISTINCTCOUNT(2, 2, 5) → 2"],
		MEDIAN: ["按大小排序后取中间值，偶数个值取中间两项的平均数。", "MEDIAN(9, 2, 5) → 5"],
		WEIGHTEDAVG: ["A 为数值明细，B 为对应权重。两组须逐行对应，权重之和不能为零。", "WEIGHTEDAVG(A, B)"],
		STDDEV: ["衡量整组数值相对平均数的离散程度。", "STDDEV(1, 3) → 1"],
		IF: ["条件成立时返回第二个参数，否则返回第三个参数。", "IF(96 ≥ 90, 1, 0) → 1"],
		COUNTIF: ["统计符合条件的明细数。可以匹配布尔值、文本或枚举项。", "COUNTIF(A, TRUE)"],
		SUMIF: ["对 A 中满足条件的行，累加 B 的对应值。省略 B 时累加 A。", 'SUMIF(A, ">0", B)'],
		AND: ["所有条件都成立时返回“是”。", "AND(3 > 0, 4 > 0) → 是"],
		OR: ["至少一个条件成立时返回“是”。", "OR(3 > 5, 4 > 0) → 是"],
		NOT: ["将条件的判断结果取反。", "NOT(3 = 0) → 是"],
		ROUND: ["第二个参数指定保留的小数位数，省略时取整。", "ROUND(3.146, 2) → 3.15"],
		ABS: ["返回数值与零之间的距离。", "ABS(−8) → 8"],
		SQRT: ["求非负数的平方根。", "SQRT(25) → 5"],
		POWER: ["第一个参数为底数，第二个参数为指数。", "POWER(2, 3) → 8"],
		CEIL: ["取大于或等于该数的最小整数。", "CEIL(3.2) → 4"],
		FLOOR: ["取小于或等于该数的最大整数。", "FLOOR(3.8) → 3"],
		MOD: ["返回第一个数除以第二个数后的余数。", "MOD(17, 5) → 2"],
		LN: ["求正数以自然常数 e 为底的对数。", "LN(1) → 0"],
		LOG: ["第二个参数指定底数，省略时以 10 为底。", "LOG(100, 10) → 2"],
		DIVIDE: ["分子除以分母。分母为零时返回空值，也可用第三个参数指定备用值。", "DIVIDE(492, 500) → 0.984"],
		ISBLANK: ["判断输入是否为空值，零是有效数值。", "ISBLANK(0) → 否"],
		COALESCE: ["依次查找并返回第一个非空值。", "COALESCE(BLANK(), 0, 8) → 0"],
		BLANK: ["返回空值，表示没有可用的结果。", "BLANK() → 空值"],
		IFERROR: ["第一个表达式出错时返回第二个参数。", "IFERROR(8 / 0, 0) → 0"]
	};
	function helpFor(button) {
		if (button.classList.contains("link-progress")) return [button.getAttribute("aria-label"), button.dataset.detail];
		const [action, key] = button.dataset.do.split(":");
		if (action === "insert") {
			const spec = byFn.get(key);
			return [key + " · " + spec[2].split("，")[0], ...functionHelp[key]];
		}
		if (action === "apply") {
			const [name, formula, hint] = templates[Number(key)];
			return [name, hint + "。套用后可撤销。", pretty(formula)];
		}
		if (operators[key]) return [key + " · " + operators[key][0], ...operators[key].slice(1)];
		const p = draft.els.find(x => x.key === key);
		if (!p) return;
		const label = key + " · " + (p.name || "未命名元素");
		return [label, inputSummary(p), p.many ? "COUNT(" + key + ") 统计非空项" : null];
	}
	const tip = $("#mc-fx-help");
	const triggerOf = node => node?.closest?.(".fx-toolbar button, .fx-item, .link-progress");
	let tipAnchor = null,
		tipTimer;
	function closeHelp() {
		clearTimeout(tipTimer);
		tipAnchor?.removeAttribute("aria-describedby");
		tipAnchor = null;
		tip.hidden = true;
	}
	function positionHelp() {
		if (!tipAnchor?.isConnected) {
			closeHelp();
			return;
		}
		const box = host.getBoundingClientRect(),
			target = tipAnchor.getBoundingClientRect();
		const center = target.left - box.left + target.width / 2;
		const left = Math.max(8, Math.min(center - tip.offsetWidth / 2, box.width - tip.offsetWidth - 8));
		const above = target.top - tip.offsetHeight - 11;
		const bar = tipAnchor.closest(".fx-toolbar")?.getBoundingClientRect();
		const lastRow = !!bar && target.top > bar.top + 20 && target.bottom > bar.bottom - 18;
		const below =
			(above < Math.max(box.top, 0) + 4 || lastRow) &&
			target.bottom + tip.offsetHeight + 11 <= Math.min(box.bottom, window.innerHeight);
		tip.classList.toggle("below", below);
		tip.style.left = left + "px";
		tip.style.top = (below ? target.bottom + 11 : above) - box.top + "px";
		tip.style.setProperty("--tip-x", Math.max(15, Math.min(tip.offsetWidth - 15, center - left)) + "px");
	}
	function showHelp(button) {
		closeHelp();
		if (!button.isConnected || !draft) return;
		const info = helpFor(button);
		if (!info) return;
		const [heading, desc, example] = info;
		tip.innerHTML = `<strong>${esc(heading)}</strong><div>${esc(desc)}</div>${example ? `<code>${esc(example)}</code>` : ""}`;
		tipAnchor = button;
		tip.hidden = false;
		positionHelp();
		button.setAttribute("aria-describedby", tip.id);
	}
	host.addEventListener("pointerover", e => {
		if (e.pointerType === "touch") return;
		const b = triggerOf(e.target);
		if (!b || b.contains(e.relatedTarget)) return;
		clearTimeout(tipTimer);
		if (b !== tipAnchor) tipTimer = setTimeout(() => showHelp(b), tipAnchor ? 45 : 170);
	});
	host.addEventListener("pointerout", e => {
		const b = triggerOf(e.target);
		if (!b || b.contains(e.relatedTarget)) return;
		clearTimeout(tipTimer);
		tipTimer = setTimeout(closeHelp, 110);
	});
	host.addEventListener("focusin", e => {
		const b = triggerOf(e.target);
		if (b?.matches(":focus-visible")) showHelp(b);
	});
	host.addEventListener("focusout", e => {
		if (triggerOf(e.target)) closeHelp();
	});
	host.addEventListener("pointerdown", closeHelp);
	host.addEventListener("click", closeHelp, true);
	listen(root, "keydown", e => {
		if (e.key === "Escape") closeHelp();
	});
	listen(window, "resize", () => {
		if (tipAnchor) positionHelp();
	});
	listen(window, "blur", closeHelp);
	function shortcuts(m) {
		const fns = [];
		if (m.els.some(p => p.type === "实例引用" || p.type === "文本")) fns.push("DISTINCTCOUNT");
		if (m.els.some(p => p.type === "实例引用" && p.many) && m.els.length > 1) fns.unshift("DISTINCTCOUNTIF");
		if (m.els.some(p => p.type === "布尔值"))
			fns.push(...(m.els.some(p => p.many) ? ["COUNTIF", "COUNT", "DIVIDE"] : ["IF", "AND", "OR"]));
		if (m.els.some(p => p.type === "日期和时间")) fns.push("DAYS", "HOURS", "AVG");
		if (m.els.some(p => p.type === "文本")) fns.push("CONTAINS");
		if (m.els.some(p => p.type === "枚举")) fns.push("IF", m.els.some(p => p.many) ? "COUNTIF" : "OR");
		if (!m.els.some(numeric)) fns.push("COUNT", "IF", "ISBLANK");
		return uniq([...fns, "SUM", "IF", "ROUND", "DIVIDE"]).slice(0, 4);
	}
	function valueTokens(m) {
		const sets = uniq([m, ...m.els].filter(p => p.type === "枚举" && domains[p.domain]).map(p => p.domain));
		return (
			sets
				.map(
					id =>
						`<div class="vocab"><span>${esc(domains[id].name)}${domains[id].ordered ? " · 从低到高" : ""}</span>${domains[id].items.map(([code, name]) => btn("literal:" + id + ":" + code, name, "plain")).join("")}</div>`
				)
				.join("") +
			([m, ...m.els].some(p => p.type === "布尔值")
				? `<div class="vocab"><span>布尔值</span>${btn("literal:true", "是 · TRUE", "plain")}${btn("literal:false", "否 · FALSE", "plain")}</div>`
				: "")
		);
	}
	function quickOps(m) {
		const ts = m.els.map(p => p.key);
		return `<div class="fx-toolbar"><div class="actions">${ts.map(k => btn("token:" + k, k, "plain fx-var")).join("")}</div>
 <div class="actions">${["+", "−", "×", "÷", "^", "(", ")", ","].map(x => btn("token:" + x, x, "plain")).join("")}</div>
 <div class="actions">${[">", "≥", "=", "≤", "<", "≠"].map(x => btn("token:" + x, x, "plain")).join("")}</div>
 <div class="actions">${shortcuts(m)
		.map(x => btn("insert:" + x, x, "plain fx-fn"))
		.join("")}</div></div>`;
	}
	function ruleForm() {
		const m = draft;
		let block = "";
		if (m.mode === "calc") {
			block = `<div class="split">${title("输入元素", "data")}${btn("addEl", "添加元素", "link", "plus")}</div>
<div class="fx-grid"><div class="fx-row fx-labels sub"><span>代号</span><span>元素名称</span><span>数据类型</span><span>输入形式</span></div>${m.els.map(elemRow).join("")}</div>

 <div class="split fx-label"><h3><label for="fx-formula">计算公式<span class="req">*</span></label></h3><div class="actions">
 ${btn("undoRule", "撤销套用", "plain", "", undoRule ? "" : "hidden")}${btn("templates", "常用公式", "plain", "list")}${btn("functions", "函数库", "plain", "calc")}</div></div>
 <div class="fx-editor">${quickOps(m)}
 <textarea spellcheck="false" maxlength="640" data-key="formula" id="fx-formula" rows="2" placeholder="输入公式，或从常用公式中选取">${esc(m.formula)}</textarea></div>
 ${valueTokens(m)}<div id="fx-box"></div>
 <div class="eqbar"><div class="row" id="fx-status" role="status"></div>${btn("trial", testing ? "结束试算" : "试算公式", "fx-run", "calc")}</div>
 ${trialPanel(m)}`;
		} else if (m.mode === "ref") {
			block = `<div class="fields">
 ${label("引用内容", `<input data-el="0" data-p="name" placeholder="填写要引用的属性或记录名称" value="${esc(m.els[0].name)}" maxlength="70">`, "full", true)}</div>${schema(m, true)}`;
		} else block = directRule(m);
		return `<h2>选择取值方式</h2><div class="choices">${Object.keys(modes)
			.map(
				k =>
					`<button type="button" data-do="method:${k}" aria-pressed="${m.mode === k}">${symbol(k)}<span><b>${modes[k]}</b><small>${hints[k]}</small></span></button>`
			)
			.join("")}</div>${block}`;
	}
	function inputs(m) {
		return m.els;
	}
	let showValues = false,
		testRecord = 0;
	function refField(m, b) {
		return fields.find(x => x.owner === b.type && x.id === b.field);
	}
	function typeBinding(type) {
		return { type, path: rels.includes(type) ? "当前关系" : "本实例", sources: {} };
	}
	function candidateList(m, b, k) {
		if (k !== "已有指标") return fields.filter(x => x.owner === b.type && x.kind === k);
		return assignedTo(b.type)
			.filter(z => z.metric !== m.id)
			.map(applied)
			.map(x => ({
				id: x.id,
				name: x.name,
				type: x.type,
				domain: x.domain,
				unit: x.unit,
				path: rels.includes(b.type) ? "当前关系" : "本实例",
				many: false,
				circular: depends(x.id, m.id, b.type)
			}));
	}
	function mismatch(p, x) {
		if (!x) return "请指定取数内容";
		if (x.circular) return "会造成循环引用";
		if (baseType(x) !== baseType(p)) return "来源为" + baseType(x) + "，需要" + baseType(p);
		if (p.type === "整数" && x.type !== "整数") return "需要仅整数的数值";
		if (p.type === "枚举" && p.domain && x.domain !== p.domain) {
			const names = t => optionsFor(t).map(a => a[1]);
			if (p.mode !== "ref" || names(x).some(name => !names(p).includes(name))) return "枚举选项与结果不匹配";
		}
		if (p.type === "日期和时间" && p.grain && x.grain !== p.grain) return "需要" + descriptionOf(p);
		if (p.type === "实例引用" && p.target && x.target !== p.target) return "需要引用“" + p.target + "”";
		if (p.unit.trim() && p.unit.trim() !== x.unit.trim()) return "需要单位“" + p.unit.trim() + "”";
		if (p.mode !== "ref" && !!p.many !== !!x.many) return p.many ? "需要多条明细" : "需要单值";
		return "";
	}
	function mappedField(m, b, p) {
		const s = sourceOf(b, p);
		return candidateList(m, b, s.kind).find(x => x.id === s.id);
	}
	function repeated(m, b, p) {
		const s = sourceOf(b, p);
		return (
			s.id &&
			m.els.some(other => {
				const t = sourceOf(b, other);
				return p.key !== other.key && t.kind === s.kind && t.id === s.id;
			})
		);
	}
	function sourceError(m, b, p) {
		const s = sourceOf(b, p);
		if (!s.kind) return "请选择来源";
		if (s.kind === "固定参数") {
			if (p.many || p.type === "实例引用" || p.type === "枚举") return "请选用已建模的来源";
			try {
				return parseValue(s.value, withFormat(p, evaluate(m, {}, true).formats)) == null ? "请填写固定参数" : "";
			} catch (e) {
				return e.message;
			}
		}
		const x = mappedField(m, b, p);
		if (!s.id) return s.kind === "已有指标" ? "请选择指标" : "请选择字段";
		if (!x) return "来源已不适用，请重新选择";
		const err = mismatch(p, x);
		if (err) return err;
		const group = p.many ? sampleRows(m).find(g => g.includes(p)) : [];
		for (const other of group || []) {
			if (other === p) continue;
			const f = mappedField(m, b, other);
			if (f && (!x.set || x.set !== f.set || JSON.stringify(f.rowIds) !== JSON.stringify(x.rowIds)))
				return "与 " + other.key + " 缺少共同的明细标识，请选同一组记录";
		}
		if (repeated(m, b, p) || s.condition?.trim()) {
			const match = sourceFilter(b, s);
			if (match.error) return match.error;
			if (!s.condition?.trim()) return "同一来源用于多个元素，请按“字段=值”区分取值";
			if (
				m.els.some(o => {
					const t = sourceOf(b, o);
					return o.key !== p.key && s.id === t.id && s.kind === t.kind && match.key === sourceFilter(b, t).key;
				})
			)
				return "同一来源的取数条件重复";
		}
		return "";
	}
	function resolveInputs(m, b) {
		const formats = evaluate(m, {}, true).formats;
		return {
			...m,
			els: m.els.map(p => {
				const x = mappedField(m, b, p),
					s = sourceOf(b, p);
				return x
					? { ...p, type: x.type, domain: x.domain, target: x.target, grain: x.grain, unit: x.unit, mapping: s.mapping }
					: withFormat(p, formats);
			})
		};
	}
	function checks(m, b) {
		if (m.mode === "direct") return "";
		if (m.mode === "ref") return mismatch(m, refField(m, b));
		for (const p of m.els) {
			const problem = sourceError(m, b, p);
			if (problem) return p.key + " · " + p.name + "，" + problem;
		}
		return evaluate(resolveInputs(m, b), {}, true).err || "";
	}
	function fieldNote(m, b, p) {
		const f = mappedField(m, b, p);
		if (!f) return "";
		const info = [
			f.type === "实例引用" ? "引用对象 · " + f.target : descriptionOf(f),
			f.unit ? "单位 · " + f.unit : "",
			f.type === "枚举"
				? optionsFor(f)
						.map(t => t[1])
						.join("、")
				: ""
		].filter(Boolean);
		const conditions = [...(evaluate(m, {}, true).conditions?.[p.key] || [])];
		const enums =
			f.type === "枚举"
				? conditions
						.map((literal, i) => {
							const list = optionsFor(f),
								match = list.find(([id, n]) => n === literal || id === literal);
							const picked = sourceOf(b, p).mapping?.find(x => x[0] === literal)?.[1] || match?.[0] || "";
							return `<label class="match">公式中的「${esc(literal)}」对应<select data-match="${p.key}" data-i="${i}">${opts([["", "选择来源选项"], ...list], picked)}</select></label>`;
						})
						.join("")
				: "";
		return (info.length ? `<small class="facts">${esc(info.join(" · "))}</small>` : "") + enums;
	}
	function sourceRow(m, b, p) {
		const s = sourceOf(b, p),
			list = candidateList(m, b, s.kind),
			fixed = s.kind === "固定参数",
			metric = s.kind === "已有指标";
		const eligible = list.filter(x => !mismatch(p, x)),
			err = sourceError(m, b, p);
		const attr = (code, name) =>
			`data-bind="${code}" data-letter="${p.key}" aria-label="${esc(b.type + " · " + p.key + " " + name)}"`;
		const kinds = kindsFor(b.type)
			.map(k => {
				const possible =
					k === "固定参数"
						? !p.many && !["枚举", "实例引用"].includes(p.type)
						: candidateList(m, b, k).some(x => !mismatch(p, x));
				return `<option value="${k}" ${s.kind === k ? "selected" : ""} ${possible ? "" : "disabled"}>${k}${possible ? "" : k === "固定参数" ? "（不适用）" : "（无匹配）"}</option>`;
			})
			.join("");
		const choose = `<select ${attr("kind", "来源")}><option value="">选择来源</option>${kinds}</select>`;
		const note = metric ? "选择已有指标" : "选择字段";
		const target = fixed
			? `<div class="src-param">${typedControl(p, s.value, attr("value", "参数值"))}${esc(p.unit)}</div>`
			: `<select ${attr("id", "取数内容")} ${s.kind ? "" : "disabled"}>
 <option value="">${!s.kind ? "请先选择来源" : eligible.length ? note : "暂无符合要求的" + (metric ? "指标" : "字段")}</option>
 ${list
		.map(x => {
			const problem = mismatch(p, x);
			return `<option value="${esc(x.id)}" ${s.id === x.id ? "selected" : ""} ${problem ? "disabled" : ""}>${esc((metric ? "" : x.path + " · ") + x.name + (problem ? "（" + problem + "）" : ""))}</option>`;
		})
		.join("")}</select>`;
		const extra = repeated(m, b, p) || s.condition;
		const filterHint = extra ? sourceFilter(b, s).hint : "";
		const noSource = p.many && !kindsFor(b.type).some(k => candidateList(m, b, k).some(x => !mismatch(p, x)));
		return `<div class="src-item"><div class="src-el"><span class="letter">${p.key}</span><div><b>${esc(p.name)}</b><small>${esc(inputSummary(p))}</small></div></div>
 ${choose}<div class="src-detail">${target}${fieldNote(m, b, p)}${filterHint ? `<label class="src-condition">取数条件<input ${attr("condition", "取数条件")} placeholder="${esc(filterHint)}" title="${esc(filterHint)}" value="${esc(s.condition)}" maxlength="256"></label>` : ""}</div>
 ${noSource ? `<small class="src-warn">当前类型缺少与该元素匹配的明细来源。</small>` : s.id && err && !extra ? `<small class="src-warn">${esc(err)}</small>` : ""}</div>`;
	}
	function currentBinding(m) {
		return editingTypes() && m === draft ? chosenLinks.get(activeLink) : m.bindings[0];
	}
	function bindingPanel(m) {
		const b = currentBinding(m),
			issue = checks(m, b);
		return `<div class="section src-section"><div class="split">${title(editingTypes() && chosenLinks.size > 1 ? b.type + " · 绑定输入来源" : "绑定输入来源", "ref")}<code>${esc(m.name)} = ${esc(pretty(m.formula))}</code></div>
 <div class="src-head sub"><span>输入元素</span><span>来源</span><span>取数内容</span></div>
 ${m.els.map(p => sourceRow(m, b, p)).join("")}
 <div class="split src-testbar"><span id="source-check" class="${issue ? "sub" : "ready"}">${esc(issue || "来源校验通过")}</span>${btn("sourceTest", showValues ? "收起试算" : "用来源样例试算", "link", "calc", issue ? "disabled" : "")}</div>
 <div id="mc-src-test">${showValues && !issue ? testEvidence(m, b) : ""}</div></div>`;
	}
	function testEvidence(m, b) {
		return trialSources(m, b);
	}
	function bindingRows(m) {
		return m.bindings
			.map((b, i) => {
				if (m.mode !== "ref")
					return `<div class="mapping"><div>${tag(b.type)}</div><div>${esc(m.name)}</div><span>实例填写或导入</span></div>`;
				const available = fields.filter(x => x.owner === b.type);
				const ok = available.some(x => !mismatch(m, x)),
					f = refField(m, b);
				const msg = f ? mismatch(m, f) : b.field ? "原来源不匹配，请重新选择" : "";
				return `<div class="mapping"><div>${tag(b.type)}</div><span>${esc(m.els[0].name)}</span><div>
   <select data-ref="${i}" aria-label="${esc(b.type)} 引用字段"><option value="">${ok ? "选择引用字段" : "当前类型暂无兼容字段"}</option>
   ${available
			.map(x => {
				const problem = mismatch(m, x);
				return `<option value="${esc(x.id)}" ${b.field === x.id ? "selected" : ""} ${problem ? "disabled" : ""}>${esc(x.kind + " · " + x.path + " · " + x.name + (problem ? "（" + problem + "）" : ""))}</option>`;
			})
			.join("")}</select>
   ${msg ? `<div class="issue">${esc(msg)}</div>` : f ? `<div class="mut">${esc(inputSummary(f))}</div>` : ""}
   </div></div>`;
			})
			.join("");
	}
	function form() {
		if (mode === "browse" && inlineTest) return quickTrial();
		if (mode === "use") return renderUse();
		const name = draft.id ? "编辑指标" : "新建指标";
		ui.innerHTML =
			head(name, btn("cancel", "返回清单", "plain", "back"), draft.name || "", "info") +
			`<div class="steps" aria-label="指标编辑步骤">${["基本定义", "取值规则", "类型关联（选填）"].map((t, i) => `<button data-do="step:${i + 1}" aria-current="${i + 1 === step ? "step" : "false"}" class="${i + 1 < step ? "complete" : ""}"><span>${i + 1 < step ? ic("tick") : i + 1}</span>${t}</button>`).join('<i aria-hidden="true"></i>')}</div>
 <div class="edit"><div class="form">${[baseForm, ruleForm, optionalTypes][step - 1]()}<div role="alert" class="issue" id="mc-error" style="margin-top:12px"></div></div></div>
 <div class="foot split">${btn("cancel", "取消", "plain")}<div class="row">${step > 1 ? btn("prev", "上一步") : ""}${step === 2 ? btn("save", removedLinks().length || [...chosenLinks.values()].some(linkUpdated) ? "仅保存定义" : draft.id ? "保存修改" : "保存指标", "main", "tick") + btn("next", "下一步 · 类型关联", "", "next") : step === 3 ? btn("save", draft.id ? "保存修改" : "保存指标", "main", "tick") : btn("next", "下一步", "main", "next")}</div></div>`;
		libraryBox();
		trial();
	}
	function trial() {
		const status = $("#fx-status");
		if (!status) return;
		const result = evaluate(draft, {}, true);
		const empty = !draft.formula.trim(),
			undo = $('[data-do="undoRule"]');
		if (undo) undo.hidden = !undoRule;
		status.className = "row" + (result.err && !empty ? " issue" : "");
		status.innerHTML = empty
			? "选用常用公式，或插入元素和函数"
			: result.err
				? esc(result.err)
				: `<span class="ready">${ic("tick")}公式结构通过</span><span>· ${inputs(draft).length} 个输入 · ${esc(mSummary(draft))}</span>`;
		const o = $("#mc-result");
		if (!o) return;
		const r = evaluate(draft, testValues);
		o.textContent = r.err || (r.v == null ? "空值" : fmt(draft, r.v));
		o.className = r.err ? "issue" : "test";
		$("#fx-trace").innerHTML = r.trace?.length ? r.trace.map(x => tag(x, "neutral")).join("") : "";
	}
	function endTest() {
		testing = false;
		testValues = {};
		library = "";
		funcQuery = "";
		undoRule = null;
	}
	function changeMethod(k) {
		if (draft.mode === k) return;
		endTest();
		draft.variations[draft.mode] = { els: draft.els };
		const local = draft.variations[k];
		draft.mode = k;
		draft.els = local?.els || (k === "calc" ? [element("A"), element("B")] : k === "ref" ? [element("A")] : []);

		form();
	}
	function valid(i) {
		const m = draft,
			err = s => {
				if (i !== step) {
					step = i;
					form();
				}
				$("#mc-error").textContent = s;
				$("#mc-error").scrollIntoView({ block: "nearest" });
				return false;
			};
		if (i === 1) {
			if (!m.name.trim() || !m.desc.trim()) return err("请填写指标名称和业务口径。");
			if (m.type === "枚举" && !outputOptions(m)) return err("请填写至少两个不同的结果选项。");
			if (catalog.some(x => x.name === m.name.trim() && x.id !== m.id)) return err("已有同名指标，请修改名称。");
		}
		if (i === 2) {
			if (m.mode === "direct" && m.timed && !plans[m.plan]) return err("请选用已有时序方案。");
			if (m.mode === "ref" && !m.els[0].name.trim()) return err("请指定引用的属性或记录。");
			if (m.mode === "calc") {
				if (m.els.some(p => !p.name.trim())) return err("请填写每个输入元素的名称。");
				if (uniq(m.els.map(p => p.name.trim())).length !== m.els.length) return err("请为输入元素填写不同的名称。");
				const r = evaluate(m, {}, true);
				if (r.err) return err(r.err);
			}
		}

		return true;
	}
	function jump(n) {
		if (n > step) for (let i = step; i < n; i++) if (!valid(i)) return;
		endTest();
		showValues = false;
		step = n;
		form();
		container.scrollTo(0, 0);
	}
	// 可选的第三步只在保存时提交，目录中的筛选、翻页不改变已选集合。
	const typeDialog = $("#type-directory"),
		typePageSize = 8;
	let typePickerState = null,
		chosenLinks = new Map(),
		initialLinks = new Map(),
		activeLink = "",
		linkSearch = "";

	const unpicked = new Map();
	function initLinks(id) {
		unpicked.clear();
		const saved = id ? [...lookup(id).bindings, ...[...pending.values()].filter(b => b.metric === id)] : [];
		initialLinks = new Map(saved.map(b => [b.type, b]));
		chosenLinks = new Map(saved.map(b => [b.type, clone(b)]));
		activeLink = saved[0]?.type || "";
		linkSearch = "";
	}
	function pickerPage(query, items, page) {
		const keys = query.trim().split(/\s+/).filter(Boolean).map(searchKey);
		const filtered = keys.length ? items.filter(t => keys.every(key => searchKey(typeText(t)).includes(key))) : items;
		const pages = Math.max(1, Math.ceil(filtered.length / typePageSize)),
			current = Math.min(Math.max(1, page), pages);
		return {
			total: filtered.length,
			pages,
			current,
			items: filtered.slice((current - 1) * typePageSize, current * typePageSize)
		};
	}
	function openTypeDirectory(kind = "objects") {
		const all = owners();
		typePickerState = {
			kind,
			source: "",
			target: "",
			queries: { objects: "", relations: "" },
			all,
			index: new Map(all.map((t, i) => [t, i])),
			picked: new Set(chosenLinks.keys()),
			q: "",
			page: 1,
			chosenPage: 1,
			find: ""
		};
		typeDialog.innerHTML = `<div class="split td-title"><div class="row"><span class="flag">${ic("ref")}</span><h2 id="td-title">选择关联类型</h2></div>${btn("tdCancel", "×", "plain td-close", "", 'aria-label="关闭"')}</div>
 <div class="td-columns"><div class="td-left"><div class="td-tools"><div class="td-kinds">
 ${btn("objects", "对象类型 " + types.length, "plain") + btn("relations", "关系类型 " + rels.length, "plain")}</div>
 <div class="search">${ic("search")}<input type="search" id="td-search" aria-label="搜索类型" placeholder="搜索对象类型" autocomplete="off"></div></div><div id="td-ends" hidden>
   ${["source", "target"]
			.map((k, i) => {
				const name = (i ? "目标" : "源") + "对象类型";
				return (
					(i ? ic("arrow") : "") +
					suggestControl("td-" + k, "筛选" + name, uniq([...relationDefs.values()].map(r => r[k])), "", name, 'type="search"')
				);
			})
			.join("")}
   ${btn("tdReset", "重置", "link")}
  </div><div class="td-results" id="td-options"></div></div>
 <div class="td-right"><div class="td-tools"><div class="split td-count"><b id="td-total" aria-live="polite"></b>${btn("tdClear", "清空已选", "link")}</div>
 <div class="search">${ic("search")}<input type="search" id="td-find" aria-label="搜索已选类型" placeholder="搜索已选类型" autocomplete="off"></div></div>
 <div class="td-results" id="td-basket"></div></div></div>
 <div class="foot split"><span class="mut" id="td-summary"></span><div class="row">${btn("tdCancel", "取消")}${btn("tdApply", "确定", "main")}</div></div>`;
		drawTypes();
		typeDialog.showModal();
		$("#td-search").focus();
	}
	function typePages(data, kind) {
		return `<div class="split td-pages"><span>共 ${data.total.toLocaleString("zh-CN")} 项</span>${data.pages > 1 ? `<div class="actions">${btn(kind + "Prev", "", "plain", "back", 'aria-label="上一页" ' + (data.current === 1 ? "disabled" : ""))}${data.current} / ${data.pages}${btn(kind + "Next", "", "plain", "next", 'aria-label="下一页" ' + (data.current === data.pages ? "disabled" : ""))}</div>` : ""}</div>`;
	}
	function typeResult(t, chosen) {
		const r = relationOf(t),
			rel = !!r || rels.includes(t);
		if (chosen)
			return `<span>${tag(rel ? "关系" : "对象", rel ? "rel-mark" : "neutral")}<span class="td-identity">${esc(t)}${r ? `<small>${esc(pathOf(t))}</small>` : ""}</span></span>`;
		if (!r) return `<span>${ic(rel ? "ref" : "box")}${esc(t)}</span>`;
		return `<span class="td-path"><span class="td-identity"><b>${esc(t)}</b><small>${esc(r.code)}${""}</small></span><span class="td-route"><span>${esc(r.source)}</span>${ic("arrow")}<span>${esc(r.target)}</span></span></span>`;
	}
	function drawTypes() {
		const c = typePickerState,
			relations = c.kind === "relations",
			selected = [...c.picked],
			relationSet = new Set(rels);
		const allowed = relations
			? rels.filter(t =>
					["source", "target"].every(k => !c[k].trim() || searchKey(relationOf(t)?.[k] || "").includes(searchKey(c[k])))
				)
			: types;
		const page = pickerPage(c.q, allowed, c.page),
			right = pickerPage(c.find, selected, c.chosenPage);
		c.page = page.current;
		c.chosenPage = right.current;
		for (const el of typeDialog.querySelectorAll(".td-kinds button"))
			el.setAttribute("aria-pressed", String(el.dataset.do === c.kind));
		$("#td-search").placeholder = relations ? "搜索关系名称、编码或两端对象类型" : "搜索对象类型";
		$("#td-ends").hidden = !relations;
		$('[data-do="tdReset"]').disabled = !(c.q || c.source || c.target);
		const left = $("#td-options"),
			basket = $("#td-basket");
		const scroll = left.querySelector(".td-list")?.scrollTop || 0;
		const scrollRight = basket.querySelector(".td-list")?.scrollTop || 0;
		left.innerHTML = `<div class="td-list">${
			page.items
				.map(t => {
					const picked = c.picked.has(t);
					return `<button type="button" data-do="tdToggle:${c.index.get(t)}" class="td-item" aria-pressed="${picked}">${typeResult(t, false)}<span>${picked ? ic("tick") + "已选" : ic("plus") + "添加"}</span></button>`;
				})
				.join("") || `<div class="empty">${relations ? "没有符合条件的关系类型" : "没有匹配的类型"}</div>`
		}</div>${typePages(page, "td")}`;
		$("#td-total").textContent = "已选 " + selected.length + " 项";
		typeDialog.querySelector('[data-do="tdClear"]').disabled = !selected.length;
		basket.innerHTML = `<div class="td-list">${right.items.map(t => `<div class="td-item">${typeResult(t, true)}${btn("tdDrop:" + c.index.get(t), "×", "plain td-close", "", 'aria-label="移除' + esc(t) + '"')}</div>`).join("") || `<div class="empty">${selected.length ? "没有匹配的已选类型" : "尚未选择类型"}</div>`}</div>${typePages(right, "basket")}`;
		const n = selected.filter(t => relationSet.has(t)).length;
		$("#td-summary").textContent = "对象类型 " + (selected.length - n) + " 项 · 关系类型 " + n + " 项";
		const key = JSON.stringify([c.kind, c.page, c.q, c.source, c.target]);
		if (key === c.last) left.querySelector(".td-list").scrollTop = scroll;
		c.last = key;
		if (c.reveal) basket.querySelector(".td-list").scrollTop = basket.querySelector(".td-list").scrollHeight;
		else if (c.lastBasket === c.chosenPage + "|" + c.find) basket.querySelector(".td-list").scrollTop = scrollRight;
		c.reveal = false;
		c.lastBasket = c.chosenPage + "|" + c.find;
	}
	function closeTypeDirectory() {
		typeDialog.close();
		typePickerState = null;
		typeDialog.innerHTML = "";
	}
	typeDialog.addEventListener("cancel", e => {
		e.preventDefault();
		closeTypeDirectory();
	});
	typeDialog.addEventListener("input", e => {
		const c = typePickerState;
		if (e.target.id === "td-search") {
			c.queries[c.kind] = c.q = e.target.value;
			c.page = 1;
		} else if (e.target.id === "td-find") {
			c.find = e.target.value;
			c.chosenPage = 1;
		} else if (["td-source", "td-target"].includes(e.target.id)) {
			c[e.target.id.slice(3)] = e.target.value;
			c.page = 1;
		} else return;
		drawTypes();
	});
	typeDialog.addEventListener("click", e => {
		const control = e.target.closest("button[data-do]");
		if (!control) return;
		const [a, i] = control.dataset.do.split(":"),
			c = typePickerState,
			t = c.all[+i];
		switch (a) {
			case "tdCancel":
				return closeTypeDirectory();
			case "objects":
			case "relations":
				if (a !== c.kind) {
					c.kind = a;
					c.page = 1;
					$("#td-search").value = c.q = c.queries[a];
				}
				break;
			case "tdReset":
				c.page = 1;
				c.source = c.target = c.q = c.queries[c.kind] = "";
				for (const k of ["search", "source", "target"]) $("#td-" + k).value = "";
				$("#td-search").focus();
				break;
			case "tdToggle":
			case "tdDrop":
				if (c.picked.has(t)) c.picked.delete(t);
				else {
					c.picked.add(t);
					c.reveal = true;
					c.find = "";
					$("#td-find").value = "";
					c.chosenPage = Math.ceil(c.picked.size / typePageSize);
				}
				break;
			case "tdPrev":
				c.page--;
				break;
			case "tdNext":
				c.page++;
				break;
			case "basketPrev":
				c.chosenPage--;
				break;
			case "basketNext":
				c.chosenPage++;
				break;
			case "tdClear":
				c.picked.clear();
				c.find = "";
				$("#td-find").value = "";
				break;
			case "tdApply": {
				const first = [...c.picked].find(type => !chosenLinks.has(type));
				for (const [type, link] of chosenLinks) if (!c.picked.has(type)) unpicked.set(type, link);
				const next = new Map(
					[...c.picked].map(type => [
						type,
						chosenLinks.get(type) || clone(unpicked.get(type) || initialLinks.get(type) || typeBinding(type))
					])
				);
				if (first || next.size !== chosenLinks.size) changed = true;
				chosenLinks = next;
				activeLink = first || (next.has(activeLink) ? activeLink : next.keys().next().value) || "";
				linkSearch = "";
				linkPage = 1;
				showValues = false;
				closeTypeDirectory();
				form();
				return;
			}
		}
		drawTypes();
		if (a === "tdToggle") typeDialog.querySelector('[data-do="tdToggle:' + i + '"]')?.focus({ preventScroll: true });
	});

	let linkPage = 1;
	const editingTypes = () => mode === "form" && step === 3;
	const removedLinks = () => [...initialLinks.keys()].filter(t => !chosenLinks.has(t));
	const linkUpdated = b => JSON.stringify(initialLinks.get(b.type)) !== JSON.stringify(b);
	function sourceMetric(b) {
		return b?.metric ? applied(b) : draft;
	}
	function typeProgress(m, b) {
		if (m.mode === "direct") return "";
		const issue = checks(m, b),
			details = [];
		let missing = 0;
		if (m.mode === "ref") {
			if (!b.field) missing++;
			details.push(issue || [refField(m, b)?.kind, from(b)].filter(Boolean).join(" · "));
		} else {
			for (const p of m.els) {
				const s = sourceOf(b, p),
					problem = sourceError(m, b, p),
					f = mappedField(m, b, p);
				if (!s.kind || (s.kind === "固定参数" ? s.value == null || s.value === "" : !s.id)) missing++;
				const source = problem || [s.kind, f?.name, s.condition].filter(Boolean).join(" · ");
				details.push(p.key + " " + p.name + "　" + source);
			}
			if (issue && !missing && !m.els.some(p => sourceError(m, b, p))) details.push(issue);
		}
		const label = missing
			? "待绑定 " + missing + " 项来源"
			: issue
				? "请检查来源"
				: m.mode === "calc"
					? "已绑定 " + m.els.length + " 项来源"
					: "已绑定来源";
		const state = missing ? "incomplete" : issue ? "invalid" : "complete";
		return btn(
			"sourceStatus",
			"",
			"link-progress " + state,
			missing ? "clock" : issue ? "warning" : "complete",
			`aria-label="${esc(b.type + " · " + label)}" data-detail="${esc(details.join("\n"))}"`
		);
	}
	function linkTabs() {
		const names = [...chosenLinks.keys()],
			page = pickerPage(linkSearch, names, linkPage);
		linkPage = page.current;
		if (!page.items.includes(activeLink)) activeLink = page.items[0] || "";
		const multiple = names.length > 1;
		const items = page.items
			.map(t => {
				const b = chosenLinks.get(t),
					m = sourceMetric(b),
					idx = names.indexOf(t),
					relation = rels.includes(t);
				const label = `<span class="link-name">${ic(relation ? "ref" : "box")}<b>${esc(t)}</b></span>`;
				const caption = esc((relation ? "关系类型" : "对象类型") + " · " + typeText(t));
				const tab = multiple
					? `<button type="button" class="src-tab" data-do="linkTab:${idx}" aria-pressed="${t === activeLink}" title="${caption}">${label}</button>`
					: `<span class="src-tab" title="${caption}">${label}</span>`;
				return `<div class="linked-type ${multiple && t === activeLink ? "current" : ""}">${tab}${typeProgress(m, b)}${btn("dropType:" + idx, "", "plain remove-link", "close", `aria-label="移除${esc(t)}" title="移除${esc(t)}"`)}</div>`;
			})
			.join("");
		return `<div class="src-tabs" role="group" aria-label="关联类型"><h3>关联类型</h3>${items || '<span class="mut">没有匹配的已选类型</span>'}${addTypeAction()}</div>${page.pages > 1 ? typePages(page, "link") : ""}`;
	}
	function addTypeAction() {
		return btn("selectTypes", "添加类型", "add-link", "plus", 'aria-haspopup="dialog" aria-controls="type-directory"');
	}
	function removeLinkAt(index) {
		const names = [...chosenLinks.keys()],
			t = names[index];
		if (!chosenLinks.has(t)) return;
		unpicked.set(t, chosenLinks.get(t));
		chosenLinks.delete(t);
		if (activeLink === t) activeLink = names[index + 1] || names[index - 1] || "";
		if (chosenLinks.size <= typePageSize) linkSearch = "";
		changed = true;
		showValues = false;
		form();
	}
	function showLink() {
		const b = chosenLinks.get(activeLink);
		if (!b) return "";
		const m = sourceMetric(b),
			previous = b.metric && b.version !== metricToSave().v;
		const body =
			m.mode === "calc"
				? bindingPanel({ ...m, bindings: [b] })
				: m.mode === "ref"
					? `<div class="section">${title("选择引用字段", "ref")}${bindingRows({ ...m, bindings: [b] })}</div>`
					: schema(m);
		return `${contextLine(b.type)}${previous ? `<div class="mut">${esc(b.type)}沿用 v${b.version}，可在对象建模中切换版本。</div>` : ""}${body}`;
	}
	function redrawLinks() {
		showValues = false;
		$("#link-list").innerHTML = linkTabs();
		$("#link-body").innerHTML = showLink();
		$("#mc-error").textContent = "";
	}
	function optionalTypes() {
		const count = chosenLinks.size,
			removed = removedLinks();
		const first = [...chosenLinks.keys()].indexOf(activeLink);
		if (first >= 0 && !linkSearch) linkPage = Math.floor(first / typePageSize) + 1;
		const undo = removed.length
			? `<div class="split removal"><span>保存后将移除 ${removed.length} 项关联，已有记录保留。</span>${btn("restoreTypes", "撤销移除", "link")}</div>`
			: "";
		if (!count)
			return `${undo}<div class="unbound">${ic("ref")}<strong>暂未关联对象或关系类型</strong><span>可直接保存指标，稍后在对象建模中关联。</span>${addTypeAction()}</div>`;
		return `${count > typePageSize ? `<div class="search link-query">${ic("search")}<input id="link-query" type="search" placeholder="搜索已关联的 ${count} 个类型" aria-label="搜索已关联类型" value="${esc(linkSearch)}"></div>` : ""}
 <div id="link-list">${linkTabs()}</div>${undo}<div id="link-body">${showLink()}</div>`;
	}
	function metricToSave() {
		const m = clone(draft);
		delete m.variations;
		if (m.mode === "ref") {
			const p = m.els[0];
			p.type = m.type;
			p.unit = m.unit;
			if (m.domain) p.domain = m.domain;
			else delete p.domain;
		}
		if (m.mode === "direct" && m.timed && m.plan) {
			const plan = plansByName.get(m.plan);
			if (plan) {
				m.planId = plan.id;
				m.timeFields = plan.fields;
			}
		} else {
			delete m.timeFields;
			delete m.planId;
		}
		if (m.mode !== "direct" || !m.timed) delete m.plan;
		if (m.mode !== "direct") delete m.proof;
		delete m.timed;
		delete m.lastPlan;
		for (const p of m.els) {
			p.name = p.name.trim();
			p.unit = p.unit.trim();
		}
		m.unit = m.unit.trim();
		m.name = m.name.trim();
		m.original = false;
		if (!numeric(m)) m.unit = "";
		if (m.mode !== "calc") m.formula = "";
		const before = lookup(m.id);
		if (before && definitionKey(before) !== definitionKey(m)) m.v++;
		return m;
	}
	async function save() {
		if (![1, 2].every(valid)) return;
		const m = metricToSave(),
			before = lookup(m.id),
			publish = !before || m.v !== before.v;
		const remove = removedLinks(),
			updates = [...chosenLinks.values()].filter(linkUpdated);
		const error = s => ($("#mc-error").textContent = s);
		if (
			step === 2 &&
			(remove.length || updates.length) &&
			!(await ask("仅保存指标定义？", "本次对类型关联的修改将不保存。如需保留，请在第三步保存。", "仅保存定义"))
		)
			return;
		let staged = 0;
		if (step === 3) {
			for (const t of remove) {
				const use = dependents(m.id, t)[0];
				if (use) return error(t + "的「" + applied(use).name + "」仍引用本指标，请先调整来源或撤销移除。");
			}
			for (const b of updates) {
				const metric = b.metric ? applied(b) : m,
					problem = checks(metric, b);
				if (problem && linked(m.id, b.type)) {
					activeLink = b.type;
					linkSearch = "";
					form();
					return error(b.type + " · " + problem + "。原关联仍有效，可返回上一步仅保存定义。");
				}
			}
			if (
				remove.length &&
				!(await ask("移除 " + remove.length + " 项类型关联？", "对应实例将不再显示该指标，已保存的值会保留。", "移除关联", true))
			)
				return;
		}
		endTest();
		if (publish) {
			if (before) catalog[catalog.indexOf(before)] = m;
			else {
				m.id = "m-" + crypto.randomUUID();
				catalog.unshift(m);
			}
			release(m);
		}
		if (step === 3) {
			if (activeLink && chosenLinks.has(activeLink)) goType(activeLink);
			for (const t of remove) {
				associations.set(
					t,
					assignedTo(t).filter(x => x.metric !== m.id)
				);
				pending.delete(pendingKey(t, m.id));
			}
			for (const b of updates) {
				const metric = b.metric ? applied(b) : m;
				const link = { ...b, metric: m.id, version: metric.v };
				if (checks(metric, link)) {
					pending.set(pendingKey(b.type, m.id), clone(link));
					staged++;
				} else storeLink(metric, link);
			}
		}
		memberships.set(m.id, clone(draftTags));
		selected = m.id;
		drawer = false;
		if (!matches(lookup(m.id))) resetFilters();
		if (!(await persist())) return;
		browse();
		notify(
			staged
				? "指标已保存，" + staged + " 项关联待配置来源"
				: before && publish && before.bindings.length
					? "已保存 v" + m.v + "，原有类型继续使用已选版本。"
					: "已保存「" + m.name + "」"
		);
	}
	function valueTable(m, b, values, index = 0) {
		const groups = sampleRows(m);
		return groups
			.map(group => {
				const field = mappedField(m, b, group[0]),
					ids = field?.projection ? projectRows(field, index).map(row => row.id) : field?.rowIds;
				const cols = group.map(p => splitSeries(values[p.key], p));
				const n = Math.max(...cols.map(c => c.length));
				return `<div class="src-table"><table><thead><tr><th>${ids ? "记录" : "序号"}</th>${group.map(p => `<th>${p.key} · ${esc(p.name)}</th>`).join("")}</tr></thead>
   <tbody>${Array.from({ length: n }, (_, i) => `<tr><td>${esc(ids?.[i] || i + 1)}</td>${group.map((p, j) => `<td>${esc(textValue(p, cols[j][i]))}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
			})
			.join("");
	}
	let changed = false;
	const markDirty = () => setDirty(changed);
	listen(root, "input", markDirty);
	listen(root, "change", markDirty);
	listen(root, "click", markDirty);
	ui.addEventListener("input", e => {
		if (
			e.target.matches(
				"[data-key],[data-el],[data-choice],[data-whole],[data-group],[data-col],[data-match],[data-ref],[data-bind],#entry-value,#entry-proof,#owner-name,#result-options,#result-order"
			)
		)
			changed = true;
	});
	let owner = types[0],
		instance = 0,
		pickQuery = "",
		pickFilter = "",
		opened = "",
		editIndex = -1;
	const owners = () => [...types, ...rels],
		ownerIndex = t => owners().indexOf(t);
	function navigation(area) {
		changed = false;
		setDirty(false);
		closeHelp();
		host.dataset.area = area;
		container.scrollTo(0, 0);
	}
	function goType(t) {
		if (t !== owner) {
			owner = t;
			instance = 0;
		}
		opened = "";
		editIndex = -1;
	}
	const requested = params.get("metric");
	const metricId = requested
		? lookup(requested)?.id || lookup("series-" + requested)?.id || catalog.find(m => m.code === requested)?.id || requested
		: requested;
	let queryText = "",
		rangeKey = "",
		addingValue = false;
	function bodyHeader(title, sub, tools = "") {
		return `<div class="p-title"><div><h2>${esc(title)}</h2><small>${esc(sub)}</small></div><div class="row">${tools}${dialog ? btn("pClose", "", "plain", "close", 'aria-label="关闭"') : ""}</div></div>`;
	}
	function searchInput(text) {
		return `<div class="p-search">${ic("search")}<input type="search" id="p-filter" placeholder="${text}" value="${esc(queryText)}"></div>`;
	}
	function matchesSearch(a) {
		return searchKey(a.join(" ")).includes(searchKey(queryText));
	}
	function goWorkbench(t, id = "", metric = "") {
		const rel = relationOf(t);
		const href = new URL(id ? "/object-instance-modeling" : "/object-model", location.origin);
		let arg = { metricType: typeIds.get(t), kind: rel ? "relation" : "object" };
		if (id)
			arg = { from: "temporal", focus: rel ? relationRecords.get(id).sourceKey : id, show: id, ...(rel ? { record: id } : {}) };
		if (metric) arg.metric = metric;
		href.search = new URLSearchParams(arg);
		window.location.assign(href);
	}
	function metricPopup(view, metric) {
		const modal = openMetricDialog(new URLSearchParams({ view, type: typeIds.get(owner), metric: metric || "" }), onSaved, () => {
			if (!signal.aborted && params.get("view") === "type") load();
		});
		signal.addEventListener("abort", () => modal.close(), { once: true });
	}
	function model() {
		if (["bind", "detach"].includes(view) && dialog) {
			dialog.close();
			return;
		}
		if (view === "manage") return goWorkbench(activeLink || owner, "", selected);
		navigation("model");
		mode = "model";
		draft = null;
		const list = assignedTo(owner),
			waiting = pendingFor(owner);
		ui.innerHTML = `<div class="p-type">${bodyHeader("已关联指标 · " + list.length, owner + (relationOf(owner) ? " · " + pathOf(owner) : " · 对象类型"), btn("pChoose", "关联指标", "main", "plus"))}
 ${searchInput("搜索指标名称或取值方式")}<div id="pRows"></div></div>`;
		renderType();
	}
	function renderType() {
		const list = [...pendingFor(owner), ...assignedTo(owner)].filter(b =>
			matchesSearch([applied(b).name, modes[applied(b).mode], applied(b).desc, b.metric, applied(b).code])
		);
		$("#pRows").innerHTML =
			list
				.map(b => {
					const m = applied(b),
						wait = pending.has(pendingKey(owner, m.id)),
						upgrade = lookup(m.id).v !== m.v;
					const info = wait ? checks(m, b) || "待保存关联" : bindingInfo(m, b);
					return `<section class="p-item"><div class="p-line"><b>${esc(m.name)}</b>${tag("v" + m.v, "neutral")}${wait ? tag("待配置") : tag(modes[m.mode], m.mode)}${upgrade ? tag("有新版本") : ""}</div>
  <p>${esc([info, mSummary(m)].filter(Boolean).join(" · "))}</p>
  ${
		!wait && m.mode === "calc"
			? `<div class="p-mappings">${m.els
					.map(p => {
						const source = sourceOf(b, p),
							f = mappedField(m, b, p);
						return (
							"<span><em>" +
							esc(p.key) +
							"</em>" +
							esc([source.kind, f?.name || source.value].filter(Boolean).join(" · ")) +
							"</span>"
						);
					})
					.join("")}</div>`
			: ""
	}
  <div class="p-line">${btn("pUse:" + m.id, wait ? "继续配置" : m.mode === "direct" ? "查看关联" : "配置来源", "link")}${!wait ? btn("pPick:" + m.id, "查看实例", "link") : ""}
  ${btn((wait ? "forget:" : "pDetach:") + m.id, wait ? "移除" : "解除关联", "plain danger")}</div></section>`;
				})
				.join("") || `<div class="p-wait">${queryText ? "未找到匹配的指标" : "尚未关联指标"}</div>`;
	}
	function browseSubjects() {
		mode = "select";
		ui.innerHTML = `<div class="p-type">${bodyHeader(relationOf(owner) ? "选择关系明细" : "选择对象实例", [owner, lookup(metricId)?.name].filter(Boolean).join(" · "))}${searchInput("按名称、编号或关系两端搜索")}<div id="pRows"></div></div>`;
		renderPick();
	}
	function renderPick() {
		const list = relationOf(owner)
			? recordsOf(owner).map(r => [r.id, r.label + " · " + recordPath(owner, r)])
			: entityItems(owner);
		const arr = list.filter(x => matchesSearch(x));
		$("#pRows").innerHTML =
			`<div class="p-total">共 ${arr.length} 条${arr.length > 100 ? "，显示前 100 条，请搜索定位" : ""}</div>` +
			arr
				.slice(0, 100)
				.map(
					([id, n]) =>
						`<button class="p-pick plain" data-id="${esc(id)}"><span>${esc(n)}<small>${esc(id)}</small></span>${ic("next")}</button>`
				)
				.join("");
	}
	const scopeKey = (m, row) => rowScope(m, row).key;
	const scopeLabel = (m, row) => rowScope(m, row).label;
	function sourceFilter(b, s) {
		const link = s.kind === "已有指标" && linked(s.id, b.type);
		const source = link && applied(link);
		return parseFilter(source?.mode === "direct" ? columns(source) : [], s.condition);
	}
	function scopedRows(m, b, index, range, match) {
		return selectRows(m, readRecords(m, b, index), range, match);
	}
	function rangesFor(b, seen = new Set(), all = new Map(), index = instance, match) {
		if (!b || seen.has(b.metric)) return all;
		const next = new Set(seen).add(b.metric);
		const m = applied(b);
		if (m?.mode === "direct" && columns(m).length) {
			for (const { key, label } of scopedRows(m, b, index, "", match)) if (key) all.set(key, label);
		} else
			for (const s of Object.values(b.sources || {}))
				if (s.kind === "已有指标")
					rangesFor(linked(s.id, b.type), next, all, index, s.condition ? sourceFilter(b, s).match : undefined);
		return all;
	}
	let sampleRange = "";
	function trialSources(m, b) {
		const rel = relationOf(b.type);
		const list = rel
			? recordsOf(b.type).map((r, i) => [i, r.label + " · " + recordPath(b.type, r)])
			: entityItems(b.type).map(([id, n], i) => [i, n + " · " + id]);
		if (!list.length) return '<p class="desc">当前类型还没有可供试算的记录</p>';
		const group = i => rangesFor(b, new Set(), new Map(), i);
		if (testRecord < 0) testRecord = list.find(([i]) => group(i).size)?.[0] ?? 0;
		const id = list[testRecord] ? testRecord : 0;
		const ranges = [...group(id)];
		if (!ranges.some(([k]) => k === sampleRange)) sampleRange = ranges[0]?.[0] || "";
		const choose = (label, id, values, v) =>
			`<label class="test-record">${label}<select id="${id}">${opts(values, v)}</select></label>`;
		return (
			choose(rel ? "试算记录" : "试算实例", "test-record", list, id) +
			(ranges.length ? choose("取值范围", "pTrialRange", ranges, sampleRange) : "") +
			evidence(m, b, id, sampleRange)
		);
	}
	function inputInfo(m, b, p, index, range) {
		const source = sourceOf(b, p);
		if (source.kind !== "已有指标") return "";
		const link = linked(source.id, b.type),
			metric = link && applied(link);
		if (!metric || metric.mode !== "direct") return "";
		const records = scopedRows(metric, link, index, range, source.condition ? sourceFilter(b, source).match : undefined).map(
			item => item.row
		);
		if (records.length !== 1) return "";
		return `<details class="p-trace"><summary>查看取值依据 · 版本 ${esc(records[0].revision || 1)}</summary>${versionDetails(metric, records[0])}</details>`;
	}
	function referenceDetails(m, b, r) {
		const field = refField(m, b);
		const history = historyByOwner.get(subjectId(owner, instance) + "/" + field?.id) || [];
		return (
			`<div class="p-line">${tag(field?.kind || "引用取值", "ref")}${esc(from(b))} <b>${esc(r.err || fmt(m, r.v))}</b></div>` +
			(history.length
				? history
						.map(
							row =>
								`<div class="p-proof">${esc(Object.values(row.times || {}).join(" · "))}　<b>${esc(fmt(m, row.value))}</b><small>${esc(row.provenance?.locator || row.id)}</small></div>`
						)
						.join("")
				: (r.list || []).map(v => tag(fmt(m, v))).join(" "))
		);
	}
	function formulaDetails(m, b) {
		if (checks(m, b)) return `<p>${esc(checks(m, b))}</p>`;
		const arr = [...rangesFor(b)].sort((a, b) => b[1].localeCompare(a[1]));
		if (!arr.some(x => x[0] === rangeKey)) rangeKey = arr[0]?.[0] || "";
		return (
			(arr.length ? `<label class="p-range">取值范围<select id="pRange">${opts(arr, rangeKey)}</select></label>` : "") +
			evidence(m, b, instance, rangeKey)
		);
	}
	function instances(keep = false) {
		const top = container.scrollTop;
		navigation("instances");
		mode = "instances";
		draft = null;
		const r = recordsOf(owner)[instance],
			id = subjectId(owner, instance),
			list = assignedTo(owner);
		const title = (r ? owner + " · " + r.label : entityItems(owner)[instance]?.[1]) + " · 指标";
		ui.innerHTML = `<div class="p-instance">${bodyHeader(title, (r ? recordPath(owner, r) : owner) + " · " + id, tag(list.length + " 项", "neutral"))}
 ${list.length > 5 ? searchInput("搜索指标或取值方式") : ""}<div id="pRows"></div></div>`;
		renderInst();
		if (keep) container.scrollTo(0, top);
		if (addingValue) $(".p-entry")?.scrollIntoView({ block: "center" });
	}
	function renderInst() {
		const matches = assignedTo(owner).filter(b =>
			matchesSearch([applied(b).name, modes[applied(b).mode], b.metric, applied(b).code])
		);
		$("#pRows").innerHTML =
			matches
				.map(b => {
					const m = applied(b),
						rows = readRecords(m, b, instance),
						direct = m.mode === "direct",
						open = opened === m.id,
						calc = m.mode === "calc";
					const groups = calc ? rangesFor(b) : null,
						series = direct && (m.plan || m.dims.length);
					const r = (calc && groups.size) || series ? null : collect(m, b, instance);
					const brief = series
						? rows.length
							? rows.length + " 条时序记录"
							: "待填写"
						: calc && groups.size
							? groups.size + " 个取值范围"
							: r.err || fmt(m, r.v);
					let detail = "";
					if (open) {
						const html = direct ? recordPanel(m, b, rows) : calc ? formulaDetails(m, b) : referenceDetails(m, b, r);
						const saved = !direct ? nativeRows(m, b, instance) : [];
						let earlier = "";
						for (let v = m.v - 1; v > 0; v--) {
							const old = versions.get(m.id + "@" + v);
							if (old?.mode !== "direct") continue;
							const oldLink = { ...b, version: v };
							const prev = readRecords(old, oldLink, instance);
							if (prev.length)
								earlier += `<details><summary>指标 v${v} · 历史取值 ${prev.length} 条</summary>${history(old, prev, false)}</details>`;
						}
						detail = `<div class="p-content">${html}${earlier}${saved.length ? `<details><summary>原有记录 · ${saved.length} 个已保存结果</summary>${history(m, saved, false)}</details>` : ""}</div>`;
					}
					return `<div class="p-block ${open ? "is-open" : ""}" data-metric="${esc(m.id)}"><button class="plain p-display" data-do="openValue:${esc(m.id)}" aria-expanded="${open}">
  <span><b>${esc(m.name)}</b><small>${modes[m.mode]} · v${m.v}${m.plan ? " · " + esc(m.plan) : ""}</small></span>
  <strong class="${r?.err ? "soft" : ""}">${esc(brief)}</strong><span class="p-toggle">${open ? "收起" : direct ? "查看与填写" : calc ? "查看计算" : "查看来源"}${ic("next")}</span></button>${detail}</div>`;
				})
				.join("") || `<div class="p-wait">${queryText ? "未找到匹配的指标" : "所属类型尚未关联可用指标"}</div>`;
	}
	const traceRecord = target => facts("provenance/trace?target=" + encodeURIComponent(target), { signal });
	listen(ui, "click", async event => {
		const button = event.target.closest("[data-evidence]");
		if (!button || button.disabled) return;
		button.disabled = true;
		try {
			const data = await traceRecord(button.dataset.evidence);
			button.parentElement.innerHTML =
				data.links
					.map(
						link =>
							link.sources
								.map(id => data.documents[id])
								.filter(Boolean)
								.map(doc => `<a href="${esc(doc.url)}" target="_blank" rel="noopener noreferrer">${esc(doc.name)} ↗</a>`)
								.join(" · ") + `<small>${esc(link.loc)} ${esc(link.note)}</small>`
					)
					.join("") || "<small>暂无关联依据</small>";
		} catch {
			button.disabled = false;
			button.textContent = "重试追溯";
		}
	});
	function versionDetails(m, row) {
		const lines = [];
		let current = row;
		while (current && lines.length < 100) {
			const e = entries.get(current.entry);
			const target = current.entry ? "time:" + current.entry : current.valueId;
			const info = [
				current.entry,
				e?.legacyId && "原观测编号 · " + e.legacyId,
				...Object.entries(e?.calculation?.inputs || {}).map(([role, id]) => role + " · " + id),
				current.date?.slice(0, 19)?.replace("T", " "),
				current.proof,
				...(current.sourceIds || []).map(k => objects.get(k)?.displayName || k),
				...(e?.provenance?.evidence || [])
			].filter(Boolean);
			lines.push(
				`<div class="p-proof"><b>版本 ${esc(current.revision || 1)}　${esc(fmt(m, current.value))}</b>${info.map(t => `<small>${esc(t)}</small>`).join("")}${target ? `<div><button type="button" class="link" data-evidence="${esc(target)}">追溯事实</button></div>` : ""}</div>`
			);
			current = e?.previousId ? asRow(m, entries.get(e.previousId)) : current.previous;
		}
		return lines.join("");
	}
	function history(m, rows, can) {
		return rows
			.map(
				(row, i) =>
					`<div class="p-history"><details><summary><span>${esc(scopeLabel(m, row))}<small>${esc([row.keys[timeKeys(m).indexOf("published")] ? "公开 " + row.keys[timeKeys(m).indexOf("published")] : "", "版本 " + (row.revision || 1), "来源与历史"].filter(Boolean).join(" · "))}</small></span><b>${esc(fmt(m, row.value))}</b></summary>${versionDetails(m, row)}</details>${can ? btn("editRecord:" + i, "更正", "link") : ""}</div>`
			)
			.join("");
	}
	const canEdit = () => !params.get("role") || params.get("role") === "MODELER";
	function recordPanel(m, b, rows) {
		const multi = columns(m).length > 0,
			can = canEdit() && !m.snapshot;
		const form = can && (addingValue || editIndex >= 0);
		const header = `<div class="p-line p-hist-head"><b>${multi ? "时序记录" : "当前值"}</b>${m.plan ? tag(m.plan, "neutral") : ""}${can && !form ? btn("pAdd", multi ? "添加记录" : rows.length ? "修改当前值" : "录入当前值", "main", multi || !rows.length ? "plus" : "edit") : ""}</div>`;
		return (
			header +
			(form ? entryForm(m, b, rows) : "") +
			history(m, rows, can && multi && !form) +
			(!can && !rows.length ? "<p>暂无记录</p>" : "")
		);
	}
	async function loadRecordEvidence(p, rid, native) {
		const field = $("#entry-proof"),
			select = $("#pDoc");
		if (!field || (native && !select)) return;
		const shared = temporal.dateMappings?.[typeIds.get(owner)]?.sharedEvidence;
		const target = p.entry ? "time:" + p.entry : p.valueId || (shared ? "edge:" + rid : "");
		try {
			const [index, data] = await Promise.all([
				native ? facts("provenance/sources", { signal }) : null,
				target ? traceRecord(target) : null
			]);
			if (!field.isConnected) return;
			const link = data?.links.find(a => a.role === "primary");
			if (link && !field.value && (p.entry || p.valueId)) field.value = link.loc || "";
			if (index?.documents && select) {
				const own = objects.get(rid)?.displayName;
				const items = Object.entries(index.documents).sort(
					([, a], [, b]) => Number(b.name.includes(own)) - Number(a.name.includes(own))
				);
				select.innerHTML = opts([["", "选择来源资料"], ...items.map(([key, doc]) => [key, doc.name])], link?.sources[0] || "");
				select.dataset.original = JSON.stringify(link?.sources || []);
				select.disabled = !!shared && !!link?.sources.length;
			}
		} catch {
			if (select) select.innerHTML = '<option value="">来源资料加载失败，请重新打开</option>';
		}
	}
	function entryForm(m, b, rows) {
		const cols = columns(m),
			times = timeKeys(m),
			p = rows[cols.length ? editIndex : 0] || {},
			slot = nativeSlot(m, b);
		const clock = relationTimes.get(subjectId(owner, instance)),
			reuse = relationOf(owner) && clock && clock.planId === plansByName.get(m.plan)?.id;
		const required = !!slot || m.proof === "必填";
		const build = (n, key) => {
			const id = times[n],
				f = timeFields.get(id);
			const v = p.keys?.[n] || (reuse ? clock.times?.[id] : "") || "";
			const frozen = (editIndex >= 0 && id !== temporal.seriesRules?.published) || (reuse && id);
			const type = frozen
				? "text"
				: !id
					? "text"
					: f?.format === "datetime"
						? "datetime-local"
						: f?.format === "year"
							? "number"
							: f?.format === "month"
								? "month"
								: "date";
			return label(
				key,
				`<input type="${type}" ${frozen ? "readonly" : ""} data-col="${n}" value="${esc(v)}">`,
				"third",
				id !== "published" && id !== "stop"
			);
		};
		const rid = subjectId(owner, instance),
			docIds = relationRecords.get(rid)?.referenceLinks?.[temporal.dateMappings?.[typeIds.get(owner)]?.sourceField];
		if (slot || p.valueId) queueMicrotask(() => loadRecordEvidence(p, rid, !!slot));
		const own = objects.get(rid)?.displayName;
		const sourceList = documents
			.slice()
			.sort((a, b) => Number(b.displayName?.includes(own)) - Number(a.displayName?.includes(own)));
		const extra = slot
			? label(
					"来源资料",
					`<select id="pDoc" ${docIds?.length ? "disabled" : ""}>${opts([["", "选择来源资料"], ...sourceList.map(o => [o.instanceId, o.displayName || o.instanceId])], docIds?.[0] || p.sourceIds?.[0] || "")}</select>`,
					"half",
					true
				)
			: "";
		return `<div class="p-entry">${reuse ? "<small>沿用当前关系明细的业务时间</small>" : ""}<div class="fields">
 ${cols
		.slice(0, times.length)
		.map((key, n) => build(n, key))
		.join("")}${cols
		.slice(times.length)
		.map((key, n) => build(n + times.length, key).replace('class="third"', 'class="half"'))
		.join("")}
 ${label(m.name + (m.unit ? "（" + m.unit + "）" : ""), typedControl(m, p.value, 'id="entry-value"'), "half", true)}
 ${label("来源依据", `<input id="entry-proof" value="${esc(p.proof)}" placeholder="资料名称或原文位置">`, "half", required)}${extra}</div>
 <div class="split"><span role="alert" class="issue" id="mc-error"></span><div class="row">${rows.length ? btn("pCancel", "取消", "plain") : ""}${btn("record", p.value != null ? "保存新版本" : "保存取值", "main")}</div></div></div>`;
	}
	async function saveRecord() {
		const b = linked(opened, owner),
			m = applied(b),
			a = clone(readRecords(m, b, instance)),
			key = recordKey(m, b, instance);
		const keys = columns(m).map((_, n) => $('[data-col="' + n + '"]').value.trim()),
			proof = $("#entry-proof").value.trim(),
			times = timeKeys(m);
		const err = v => ($("#mc-error").textContent = v),
			submit = $('[data-do="record"]');
		if (!canEdit() || submit.disabled) return;
		try {
			const value = parseValue($("#entry-value").value, m),
				slot = nativeSlot(m, b);
			if (value == null) return err("请填写指标值");
			if ((m.proof === "必填" || slot) && !proof) return err("请填写来源依据");
			if (times.some((k, i) => !["published", "stop"].includes(k) && !keys[i])) return err("请填写业务时间");
			const plan = plansByName.get(m.plan);
			const start = keys[times.indexOf(plan?.start)],
				end = keys[times.indexOf(plan?.end)];
			if (start && end && start > end) return err("结束时间不能早于开始时间");
			if (keys.slice(times.length).some(s => !s)) return err("请填全区分维度");
			const idx = keys.length ? editIndex : 0,
				old = a[idx];
			if (keys.length && a.some((r, i) => i !== idx && scopeKey(m, r) === scopeKey(m, { keys })))
				return err("相同业务时间和维度已有记录，请更正原记录");
			if (slot) {
				const doc = $("#pDoc").value,
					ownerId = subjectId(owner, instance),
					r = relationRecords.get(ownerId);
				if (!doc) return err("请选择来源资料");
				const original = JSON.parse($("#pDoc").dataset.original || "null") || old?.sourceIds || [];
				const body = {
					kind: "series",
					action: old ? "revise" : "append",
					ownerId,
					bindingId: slot.id,
					value: String(value),
					sourceIds: original[0] === doc ? original : [doc],
					locator: proof
				};
				if (!r) body.times = Object.fromEntries(times.map((k, i) => [k, keys[i]]).filter(x => x[1]));
				if (old) body.entryId = old.entry;
				else {
					const dimension = k => (m.dims.includes(k) ? keys[times.length + m.dims.indexOf(k)] : "");
					const scope = dimension("报表范围"),
						rawCategory = dimension("业务分类");
					Object.assign(body, {
						dimensions: { scope, rawCategory },
						subjectId: r?.sourceKey || ownerId,
						series: [slot.id, scope, rawCategory].filter(Boolean).join("-")
					});
					if (r) {
						body.scopeIds = [r.targetKey];
						body.sourceIds = r.referenceLinks?.[temporal.dateMappings?.[typeIds.get(owner)]?.sourceField] || body.sourceIds;
					}
				}
				submit.disabled = true;
				await facts("temporal", {
					method: "POST",
					headers: { "Content-Type": "application/json", "X-Xiyuan-Role": "MODELER", "If-Match": String(workspace.revision) },
					body: JSON.stringify(body)
				});
				changed = false;
				params.set("metric", m.id);
				params.set("saved", "1");
				onSaved?.();
				load();
				return;
			}
			submit.disabled = true;
			const row = await write("metrics/values", "POST", {
				ownerId: subjectId(owner, instance),
				typeId: typeIds.get(owner),
				metric: m.id,
				version: m.v,
				keys,
				value,
				proof,
				previousRevision: old?.revision || 0
			});
			a[idx < 0 ? a.length : idx] = { ...row.row, previous: old };
			records.set(key, a);
			changed = false;
			editIndex = -1;
			addingValue = false;
			instances(true);
			notify("已保存指标值");
		} catch (e) {
			submit.disabled = false;
			err(e.message);
		}
	}
	function choose() {
		mode = "choose";
		pickQuery = "";
		pickFilter = "";
		draft = null;
		ui.innerHTML =
			head("关联指标", btn("model", "返回类型", "plain", "back"), owner, "ref") +
			`<div class="inside">
 ${contextLine(owner)}<div class="query"><div class="search">${ic("search")}<input type="search" id="pick-query" placeholder="搜索指标名称或业务口径"></div><select id="pick-filter" aria-label="取值方式">${opts([["", "全部取值方式"], ...Object.entries(modes)], "")}</select></div>
 <div class="vtable" id="pick-results"></div></div>`;
		pickRows();
	}
	function pickRows() {
		const rows = catalog
			.filter(m => (!pickFilter || m.mode === pickFilter) && searchKey(m.name + m.desc).includes(searchKey(pickQuery)))
			.sort((a, b) => Number(!!linked(a.id, owner)) - Number(!!linked(b.id, owner)));
		$("#pick-results").innerHTML =
			rows
				.map(m => {
					const b = linked(m.id, owner),
						unfinished = pending.has(pendingKey(owner, m.id));
					return `<div class="vrow pickrow"><div><b>${esc(m.name)}</b> <span class="mut">v${m.v}</span><small>${esc(m.desc)}</small></div>
 <div>${tag(modes[m.mode], m.mode)}<small>${esc(mSummary(m))}</small></div><div class="actions">${b ? tag("已关联 v" + b.version, "neutral") : btn("use:" + m.id, unfinished ? "继续配置" : "选用", "", unfinished ? "" : "plus")}</div></div>`;
				})
				.join("") || '<div class="empty">未找到符合条件的指标</div>';
	}
	function beginUse(id, upgrade = false) {
		const b = linked(id, owner) || pending.get(pendingKey(owner, id)),
			m = b && !upgrade ? applied(b) : lookup(id);
		draft = clone(m);
		const next = b ? clone(b) : typeBinding(owner);
		next.version = m.v;
		next.metric = m.id;
		if (upgrade) {
			const old = applied(b);
			next.sources = {};
			delete next.field;
			if (m.mode === old.mode && m.mode === "ref") next.field = b.field;
			if (m.mode === old.mode && m.mode === "calc")
				for (const p of m.els) {
					const before = old.els.find(o => o.key === p.key);
					if (before && sameInput(p, before)) next.sources[p.key] = clone(sourceOf(b, p));
				}
		}
		draft.bindings = [next];
		mode = "use";
		showValues = false;
		navigation("model");
		changed = upgrade;
		renderUse();
	}
	function renderUse() {
		const m = draft,
			b = currentBinding(m),
			old = linked(m.id, owner),
			latest = lookup(m.id);
		ui.innerHTML =
			head(old ? "指标关联" : "关联指标", btn("model", "返回类型", "plain", "back"), owner, "ref") +
			`<div class="inside">
 ${contextLine(owner)}<div class="split"><div class="row"><h2>${esc(m.name)}</h2>${tag("v" + m.v, "neutral")}${tag(modes[m.mode], m.mode)}</div>
 ${latest.v !== m.v ? btn("upgrade", "切换至 v" + latest.v, "link") : old && m.v !== old.version ? tag("当前使用 v" + old.version) : ""}</div>
 <p class="desc">${esc(m.desc)}</p>
 <div class="row sub">${esc(mSummary(m))}${m.dims.map(t => tag(t, "neutral")).join("")}</div>
 ${m.mode === "calc" ? bindingPanel(m) : m.mode === "ref" ? `<div class="section">${title("选择引用字段", "ref")}${bindingRows(m)}</div>` : schema(m)}
 <div id="mc-error" role="alert" class="issue"></div></div>
 <div class="foot split">${btn("model", "取消", "plain")}<div class="row">${!old && m.mode !== "direct" ? btn("park", "暂存") : ""}${btn("saveUse", "保存关联", "main", "tick")}</div></div>`;
	}
	function dependents(id, type = owner) {
		return assignedTo(type).filter(b => Object.values(b.sources || {}).some(s => s.kind === "已有指标" && s.id === id));
	}
	async function saveUse() {
		const m = draft,
			b = currentBinding(m),
			old = linked(m.id, owner),
			issue = checks(m, b);
		if (issue) return ($("#mc-error").textContent = issue);
		if (old && old.version !== m.v && dependents(m.id).length && signature(applied(old)) !== signature(m))
			return ($("#mc-error").textContent = "该指标用于「" + applied(dependents(m.id)[0]).name + "」，请先调整下游来源。");
		storeLink(m, b);
		if (!(await persist())) return;
		model();
		notify("已保存「" + owner + "」的指标关联");
	}
	function storeLink(m, b) {
		const type = b.type,
			old = linked(m.id, type);
		if (m.mode === "calc") {
			const required = evaluate(m, {}, true).conditions;
			for (const p of m.els.filter(p => p.type === "枚举")) {
				const s = sourceOf(b, p),
					options = optionsFor(mappedField(m, b, p));
				s.mapping = [...(required?.[p.key] || [])].map(k => [
					k,
					s.mapping?.find(x => x[0] === k)?.[1] || options.find(x => x.includes(k))?.[0]
				]);
			}
		}
		pending.delete(pendingKey(type, m.id));
		const next = assignedTo(type).slice();
		if (old) next[next.indexOf(old)] = clone(b);
		else next.push(clone(b));
		associations.set(type, next);
	}
	async function detach(id, ok = false) {
		const b = linked(id, owner),
			m = applied(b),
			uses = dependents(id);
		if (uses.length) return notify("请先调整「" + applied(uses[0]).name + "」的输入来源");
		if (ok) {
			associations.set(
				owner,
				assignedTo(owner).filter(x => x !== b)
			);
			if (!(await persist())) return;
			model();
			notify("已解除关联");
			return;
		}
		mode = "detach";
		ui.innerHTML =
			head("解除关联", "", "", "ref") +
			`<div class="notice"><h2>解除「${esc(owner)}」与「${esc(m.name)}」的关联？</h2><p>该类型的实例将不再显示此指标。已保存的记录和其他类型的关联会保留。</p><div class="row">${btn("model", "取消")}${btn("detachOK:" + id, "解除关联", "fill-danger")}</div></div>`;
	}
	// 单一实例的取值环境，时序与维度有多组时保留明细。
	const recordKey = (m, b, index) => JSON.stringify([typeIds.get(b.type), subjectId(b.type, index), m.id, m.v]);
	function readRecords(m, b, index) {
		const key = recordKey(m, b, index);
		if (records.has(key)) return records.get(key);
		return nativeRows(m, b, index);
	}
	function collect(m, b, index, seen = new Set(), range = "", match) {
		if (seen.has(m.id)) return { err: "存在循环引用" };
		const next = new Set(seen).add(m.id);
		if (m.mode === "direct") {
			const rows = scopedRows(m, b, index, range, match).map(item => item.row);
			return rows.length === 1
				? { v: rows[0].value }
				: rows.length
					? { err: rows.length + " 条记录，需指定取值范围" }
					: { err: range ? "该范围缺少记录" : "待填写" };
		}
		const err = checks(m, b);
		if (err) return { err };
		if (m.mode === "ref") {
			const f = refField(m, b),
				v = fieldSample(b.type, f, index);
			let values = f.many ? splitSeries(v, f) : v == null ? [] : [v];
			if (m.type === "枚举" && m.domain !== f.domain) {
				const pairs = optionsFor(m);
				values = values.map(code => pairs.find(([, label]) => label === textValue(f, code))?.[0]);
				if (values.some(code => code == null)) return { err: "存在未匹配的枚举项" };
			}
			return values.length === 1
				? { v: values[0] }
				: values.length
					? { err: values.length + " 条来源记录", list: values }
					: { err: "暂无来源记录" };
		}
		const values = {},
			resolved = resolveInputs(m, b);
		let issue = "";
		for (const p of resolved.els) {
			const s = sourceOf(b, p),
				f = mappedField(m, b, p);
			let v;
			if (s.kind === "固定参数") v = s.value;
			else if (s.kind === "已有指标") {
				const link = linked(s.id, b.type),
					r = collect(applied(link), link, index, next, range, s.condition ? sourceFilter(b, s).match : undefined);
				v = r.v;
				if (r.err) issue ||= p.key + " · " + r.err;
			} else v = fieldSample(b.type, f, index);
			if (v == null || v === "" || (Array.isArray(v) && !v.length)) issue ||= p.key + " · 暂无来源数据";
			values[p.key] = v;
		}
		return { values, ...(issue ? { err: issue } : evaluate(resolved, values)) };
	}
	function evidence(m, b, index, range = "") {
		const r = collect(m, b, index, new Set(), range),
			values = r.values || {},
			actual = resolveInputs(m, b);
		const lines = actual.els
			.map(p => {
				const s = sourceOf(b, p),
					f = mappedField(m, b, p);
				const path = [s.kind, f?.path, f?.name, s.condition].filter(Boolean).join(" · ");
				const details = inputInfo(m, b, p, index, range);
				const tied = s.kind === "已有指标" ? linked(s.id, b.type) : null;
				const val = p.many
					? ""
					: tied
						? fmt(applied(tied), values[p.key])
						: [textValue(p, values[p.key]), p.unit].filter(Boolean).join(" ");
				return `<div class="split case"><span><b>${p.key} · ${esc(p.name)}</b><small class="facts">${esc(path)}${(p.mapping || []).map(([k, v]) => " · " + esc(k) + " → " + esc(textValue(p, v))).join("")}</small>${details}</span><b class="num">${esc(val)}</b></div>`;
			})
			.join("");
		return `<div class="src-test">${lines}${valueTable(actual, b, values, index)}<div class="split"><code>${esc(m.name)} = ${esc(pretty(m.formula))}</code><strong>${esc(r.err || fmt(m, r.v))}</strong></div></div>`;
	}
	function columns(m) {
		return [...(plans[m.plan] || []), ...m.dims];
	}
	function deletion() {
		const m = cur(),
			uses = usedBy(m.id),
			held = [...pending.values()].find(b => b.metric === m.id);
		const stored =
			temporal.seriesBindings?.some(slot => "series-" + slot.metricId === m.id) ||
			[...records.keys()].some(k => JSON.parse(k)[2] === m.id);
		const reason = held
			? "「" + esc(held.type) + "」有暂存的关联，请先在对象建模中移除。"
			: uses.length
				? "以下指标正在使用该指标，请先调整相关计算。"
				: stored
					? "该指标已有取值，需保留定义供历史记录追溯。"
					: m.bindings.length
						? "该指标已关联类型，请先在对象建模中解除关联。"
						: "删除后将从指标清单中移除。";
		const blocked = held || uses.length || stored || m.bindings.length;
		mode = "confirm";
		ui.innerHTML =
			head("指标管理", btn("cancel", "返回指标", "plain", "back")) +
			`<div class="notice">
 <h2>${blocked ? "暂不能删除" : "确认删除"}「${esc(m.name)}」${blocked ? "" : "？"}</h2><p>${reason}</p>
 <div class="row">${uses.map(x => btn("related:" + x.id, x.name, "link")).join("")}</div>
 <div class="row" style="margin-top:20px">${btn("cancel", blocked ? "返回" : "取消")}${!blocked ? btn("yes", "确认删除", "fill-danger") : m.bindings.length && !stored && !uses.length ? btn("model", "前往对象建模", "main") : ""}</div></div>`;
	}
	function switchArea(id) {
		if ((id === "model" || id === "instances") && editingTypes() && activeLink && initialLinks.has(activeLink))
			goType(activeLink);
		if (id === "model") model();
		if (id === "metrics") browse();
		if (id === "instances") {
			opened = "";
			editIndex = -1;
			instances();
		}
	}
	ui.addEventListener("click", async e => {
		const button = e.target.closest("[data-do]");
		if (!button) return;
		const [a, p] = button.dataset.do.split(":");
		$(".mc-alert").hidden = true;
		if (
			changed &&
			(["cancel", "model", "instances", "metrics"].includes(a) ||
				(mode === "instances" && ["openValue", "editRecord"].includes(a)))
		) {
			if (!(await discard())) return;
		}
		if (["erase", "addEl", "keepDim", "apply", "untag"].includes(a) || (a === "method" && p !== draft?.mode)) changed = true;
		switch (a) {
			case "model":
			case "instances":
			case "metrics":
				switchArea(a);
				break;
			case "inspect":
				selected = p;
				resetFilters();
				drawer = false;
				browse();
				break;
			case "viewLink":
				goWorkbench(owners()[+p], "", selected);
				break;
			case "viewInstance":
				goType(owners()[+p]);
				metricPopup("pick", selected);
				break;
			case "choose":
				choose();
				break;
			case "use":
				beginUse(p);
				break;
			case "upgrade":
				beginUse(draft.id, true);
				break;
			case "park":
				pending.set(pendingKey(owner, draft.id), clone(currentBinding(draft)));
				if (!(await persist())) return;
				model();
				notify("已暂存，实例暂不可见");
				break;
			case "forget":
				if (await ask("移除待配置的关联？", "已选择的输入来源会一并移除。", "移除", true)) {
					pending.delete(pendingKey(owner, p));
					if (await persist()) model();
				}
				break;
			case "saveUse":
				saveUse();
				break;
			case "detach":
			case "detachOK":
				detach(p, a === "detachOK");
				break;
			case "openValue":
				opened = opened === p ? "" : p;
				editIndex = -1;
				addingValue = false;
				rangeKey = "";
				instances(true);
				if (opened) $(".p-block.is-open")?.scrollIntoView({ block: "start" });
				break;
			case "pClose":
				if (!changed || (await discard())) dialog.close();
				break;
			case "pUse":
				metricPopup("bind", p);
				break;
			case "pDetach":
				metricPopup("detach", p);
				break;
			case "pChoose":
				metricPopup("bind");
				break;
			case "pPick":
				metricPopup("pick", p);
				break;
			case "pAdd":
				addingValue = true;
				editIndex = -1;
				instances(true);
				break;
			case "pCancel":
				addingValue = false;
				editIndex = -1;
				instances(true);
				break;
			case "editRecord":
				editIndex = +p;
				instances(true);
				$(".p-entry")?.scrollIntoView({ block: "center" });
				break;
			case "record":
				saveRecord();
				break;
			case "new":
			case "copy":
			case "edit":
			case "rules":
				start(a);
				break;
			case "drawer":
				drawer = !drawer;
				browse();
				break;
			case "association":
				start("rules");
				jump(3);
				break;
			case "quickTrial":
				inlineTest = !inlineTest;
				quickTrial();
				if (inlineTest) $("#quick-box").scrollIntoView({ block: "nearest" });
				break;
			case "clearMethod":
				filter = "";
				browse();
				break;
			case "categories":
				openClasses("draft");
				break;
			case "classify":
				openClasses("detail");
				break;
			case "filterCats":
				openClasses("filter");
				break;
			case "clearCats":
				classFilter = {};
				filter = "";
				browse();
				break;
			case "resetFilters":
				resetFilters();
				browse();
				break;
			case "untag":
				unassign(draftTags, p, button.dataset.do.split(":")[2]);
				form();
				break;
			case "unfilter":
				unassign(classFilter, p, button.dataset.do.split(":")[2]);
				browse();
				break;
			case "related":
				resetFilters();
				mode = "linked";
				selectMetric(p);
				break;
			case "pick":
				selectMetric(p);
				break;
			case "cancel":
				drawer = false;
				browse();
				break;
			case "step":
				jump(Number(p));
				break;

			case "sourceStatus":
				showHelp(button);
				break;
			case "selectTypes":
				openTypeDirectory(relationOf(activeLink) ? "relations" : "objects");
				break;
			case "dropType":
				removeLinkAt(+p);
				break;
			case "restoreTypes":
				for (const t of removedLinks()) chosenLinks.set(t, clone(unpicked.get(t) || initialLinks.get(t)));
				linkSearch = "";
				showValues = false;
				form();
				break;
			case "linkTab":
				activeLink = [...chosenLinks.keys()][+p];
				redrawLinks();
				$('[data-do="linkTab:' + p + '"]')?.focus({ preventScroll: true });
				break;
			case "linkPrev":
			case "linkNext":
				linkPage += a === "linkPrev" ? -1 : 1;
				redrawLinks();
				break;
			case "sourceTest":
				testRecord = -1;
				sampleRange = "";
				showValues = !showValues;
				form();
				if (showValues) $("#mc-src-test").scrollIntoView({ block: "nearest" });
				break;
			case "next":
				jump(step + 1);
				break;
			case "prev":
				jump(step - 1);
				break;
			case "method":
				changeMethod(p);
				break;
			case "addDim":
				$("#mc-add-dim").hidden = false;
				$("#mc-dim-name").focus();
				break;
			case "keepDim": {
				const x = $("#mc-dim-name").value.trim();
				if (!x) return;
				draft.dims = uniq([...draft.dims, x]);
				form();
				break;
			}
			case "cancelDim":
				$("#mc-add-dim").hidden = true;
				break;
			case "erase": {
				endTest();
				draft.els.splice(Number(p), 1);
				form();
				break;
			}
			case "addEl": {
				endTest();
				const key = keyOf(draft.els);
				if (key) {
					draft.els.push(element(key));
					form();
				} else notify("已使用全部字母代号");
				break;
			}
			case "literal": {
				const item = domains[p]?.items.find(x => x[0] === button.dataset.do.split(":")[2]);
				put(item ? JSON.stringify(item[1]) : p.toUpperCase());
				break;
			}
			case "token":
				put(p);
				break;
			case "templates":
				openLib(library === "常用公式" ? "" : "常用公式");
				break;
			case "functions":
				openLib(library && library !== "常用公式" ? "" : "汇总统计");
				break;
			case "category":
				openLib(p);
				break;
			case "closeLib": {
				const trigger = library === "常用公式" ? "templates" : "functions";
				openLib("");
				$('[data-do="' + trigger + '"]').focus({ preventScroll: true });
				break;
			}
			case "insert":
				insertFn(p);
				break;
			case "apply":
				applyTemplate(+p);
				break;
			case "undoRule":
				if (undoRule) {
					Object.assign(draft, undoRule);
					endTest();
					form();
				}
				break;
			case "save":
				await save();
				break;
			case "trial": {
				if (testing) {
					endTest();
					form();
					break;
				}
				if (!valid(2)) break;
				library = "";
				funcQuery = "";
				testing = true;
				fillTrials();
				form();
				$(".testbox")?.scrollIntoView({ block: "nearest" });
				break;
			}
			case "resetTest":
				fillTrials();
				form();
				break;
			case "plusRow":
			case "minusRow": {
				const n = Number(button.dataset.do.split(":")[2]);
				for (const key of p) {
					const arr = testValues[key];
					if (a === "plusRow") {
						if (!arr.length) arr.push("");
						arr.push("");
					} else arr.splice(n, 1);
				}
				form();
				break;
			}

			case "delete":
				deletion();
				break;
			case "yes":
				if (mode === "confirm") {
					memberships.delete(selected);
					catalog = catalog.filter(x => x.id !== selected);
					selected = catalog[0]?.id;
					resetFilters();
					if (!(await persist())) return;
					browse();
					notify("已删除指标");
				}
				break;
		}
	});
	ui.addEventListener("input", e => {
		const el = e.target,
			d = el.dataset;
		if (el.id === "result-options") {
			draft.enumText = el.value;
			return;
		}
		if (el.id === "result-order") {
			draft.sortEnum = el.checked;
			return;
		}
		if (el.id === "mc-query") {
			q = el.value;
			updateList();
			return;
		}
		if (el.id === "link-query") {
			linkSearch = el.value;
			linkPage = 1;
			redrawLinks();
			return;
		}
		if (el.id === "pick-query") {
			pickQuery = el.value;
			pickRows();
			return;
		}
		if (el.id === "fx-find") {
			funcQuery = el.value;
			listLib();
			return;
		}
		if (d.zone) {
			el.parentNode.querySelector("input").dispatchEvent(new Event("input", { bubbles: true }));
			return;
		}
		if (d.trial) {
			const v = valueOfControl(el);
			if (d.index === undefined) testValues[d.trial] = v;
			else testValues[d.trial][Number(d.index)] = v;
			trial();
			return;
		}
		if (!draft) return;
		if ($("#mc-error")) $("#mc-error").textContent = "";
		if (d.bind && (el.tagName === "INPUT" || d.bind === "value")) {
			const b = currentBinding(draft),
				s = b.sources[d.letter];
			s[d.bind] = valueOfControl(el);
			showValues = false;
			$("#mc-src-test").innerHTML = "";
			const test = $('[data-do="sourceTest"]'),
				issue = checks(editingTypes() ? sourceMetric(b) : draft, b);
			test.disabled = !!issue;
			test.lastChild.textContent = "用来源样例试算";
			if (editingTypes()) $("#link-list").innerHTML = linkTabs();
			$("#source-check").textContent = issue || "来源校验通过";
			$("#source-check").className = issue ? "sub" : "ready";
			return;
		}
		if (d.key !== undefined && el.tagName !== "SELECT") {
			draft[d.key] = el.value;
			if (d.key === "formula") {
				undoRule = null;
				trial();
				if (testing) refreshGrouping();
			}
			if (d.key === "name" && $(".subtitle")) $(".subtitle").textContent = el.value;
		}

		if (d.el !== undefined && el.tagName === "INPUT") {
			draft.els[d.el][d.p] = el.value;
			undoRule = null;
			if (testing && (d.p === "name" || d.p === "unit")) {
				const p = draft.els[d.el];
				ui.querySelectorAll('[data-trial-title="' + p.key + '"]').forEach(title => (title.textContent = trialLabel(draft, p)));
			}
			trial();
		}
	});
	ui.addEventListener("change", e => {
		const el = e.target,
			d = el.dataset;
		if (el.id === "pTrialRange") {
			sampleRange = el.value;
			const b = currentBinding(draft);
			$("#mc-src-test").innerHTML = testEvidence(editingTypes() ? sourceMetric(b) : draft, b);
			$("#pTrialRange").focus();
			return;
		}
		if (el.id === "test-record") {
			testRecord = +el.value;
			const b = currentBinding(draft);
			$("#mc-src-test").innerHTML = testEvidence(editingTypes() ? sourceMetric(b) : draft, b);
			$("#test-record").focus({ preventScroll: true });
			return;
		}
		if (el.id === "pick-filter") {
			pickFilter = el.value;
			pickRows();
			return;
		}

		if (!draft) return;
		if (d.match) {
			const b = currentBinding(draft),
				s = b.sources[d.match],
				literal = [...evaluate(editingTypes() ? sourceMetric(b) : draft, {}, true).conditions[d.match]][+d.i];
			s.mapping = (s.mapping || []).filter(pair => pair[0] !== literal);
			if (el.value) s.mapping.push([literal, el.value]);
			showValues = false;
			form();
			return;
		}
		if (d.ref !== undefined) {
			currentBinding(draft).field = el.value;
			form();
			return;
		}
		if (d.bind === "value") return;
		if (d.bind && el.tagName === "SELECT") {
			const b = currentBinding(draft),
				key = d.letter;
			b.sources ??= {};
			const kind = d.bind === "kind" ? el.value : b.sources[key].kind;
			b.sources[key] = { kind, id: d.bind === "id" ? el.value : "", condition: "", value: "" };
			showValues = false;
			form();
			return;
		}
		if (d.choice === "timing") {
			draft.timed = el.value === "series";
			if (!draft.timed) {
				draft.lastPlan = draft.plan;
				draft.plan = "";
			} else draft.plan = draft.lastPlan || "";
			form();
			return;
		}
		if (d.choice === "proof") {
			draft.proof = el.value;
			return;
		}
		if (d.whole !== undefined) {
			const item = d.whole === "result" ? draft : draft.els[Number(d.whole)];
			item.type = el.checked ? "整数" : "数值";
			endTest();
			form();
			return;
		}
		if (d.key !== undefined && el.tagName === "SELECT") {
			draft[d.key] = d.key === "prec" ? Number(el.value) : el.value;

			if (d.key === "type") {
				if (!numeric(draft)) draft.unit = "";
				if (draft.type !== "枚举") {
					delete draft.domain;
					delete draft.enumText;
					delete draft.sortEnum;
				}
			}
			if (d.key !== "prec") form();
			return;
		}
		if (d.group === "dims") draft.dims = el.checked ? uniq([...draft.dims, el.value]) : draft.dims.filter(x => x !== el.value);

		if (d.el !== undefined && el.tagName === "SELECT") {
			const p = draft.els[d.el];
			if (d.p === "type") {
				for (const k of ["domain", "grain", "target"]) delete p[k];
				p.unit = "";
				p.type = el.value;
			} else if (d.p === "many") p.many = el.value === "many";
			else p[d.p] = el.value;

			endTest();
			form();
		}
	});
	ui.addEventListener("keydown", e => {
		if (e.key === "Enter" && e.target.id === "mc-dim-name") $('[data-do="keepDim"]').click();
	});
	function ask(question, copy, action, danger = false) {
		const el = $("#confirm-dialog");
		return new Promise(resolve => {
			el.innerHTML = `<div class="guide-body"><h2 id="question-title">${esc(question)}</h2><p>${esc(copy)}</p></div><form method="dialog" class="foot actions"><button value="cancel" autofocus>取消</button><button value="yes" class="${danger ? "fill-danger" : "main"}">${esc(action)}</button></form>`;
			el.returnValue = "";
			el.addEventListener("close", () => resolve(el.returnValue === "yes"), { once: true });
			el.showModal();
		});
	}
	const discard = () => ask("离开当前页面？", "还有修改未保存，离开后将丢失这些修改。", "放弃修改", true);
	listen(root, "keydown", e => {
		if (e.key.toLowerCase() === "k" && (e.ctrlKey || e.metaKey) && !host.querySelector("dialog[open]")) {
			const field = $("#mc-query") || $("#pick-query");
			if (field) {
				e.preventDefault();
				if (!field.getClientRects().length) $('[data-do="drawer"]')?.click();
				const active = $("#" + field.id);
				active?.focus();
				active?.select();
			}
		}
	});
	ui.addEventListener("input", e => {
		if (e.target.id !== "p-filter") return;
		queryText = e.target.value;
		if (mode === "select") renderPick();
		if (mode === "model") renderType();
		if (mode === "instances") renderInst();
	});
	ui.addEventListener("change", e => {
		if (e.target.id === "pDoc") {
			changed = true;
		}
		if (e.target.id === "pRange") {
			rangeKey = e.target.value;
			instances(true);
		}
	});
	ui.addEventListener("click", e => {
		const a = e.target.closest("[data-id].p-pick");
		if (a) goWorkbench(owner, a.dataset.id, metricId);
	});

	async function write(path, method, payload) {
		const saved = await facts(path, {
			method,
			signal,
			headers: { "Content-Type": "application/json", "X-Xiyuan-Role": "MODELER", "If-Match": String(workspace.revision) },
			body: JSON.stringify(payload)
		});
		workspace.revision = saved.revision;
		onSaved?.();
		return saved;
	}

	async function persist() {
		if (ui.inert) return false;
		ui.inert = true;
		ui.setAttribute("aria-busy", "true");
		try {
			const definitions = catalog.flatMap(m =>
				Array.from({ length: m.v }, (_, i) => versions.get(m.id + "@" + (i + 1))).filter(d => d && !(d.native && d.v === 1))
			);
			const serialize = ({ type, ...link }, pending) => ({ ...link, typeId: typeIds.get(type), pending });
			const bindings = [
				...[...associations.values()].flat().map(b => serialize(b, false)),
				...[...pending.values()].map(b => serialize(b, true))
			];
			const categories = Object.fromEntries([...memberships].map(([key, tags]) => [key, validSelection(tags, false)]));
			const knownSeries = (temporal.seriesBindings || []).map(s => s.id);
			await write("metrics", "PUT", {
				modelVersion: workspace.modelVersion,
				catalog: { definitions, domains, bindings, categories, knownSeries }
			});
			changed = false;
			setDirty(false);
			return true;
		} catch (err) {
			if (!signal.aborted) {
				ui.replaceChildren();
				const msg = document.createElement("div");
				msg.className = "notice issue";
				msg.setAttribute("role", "alert");
				ui.append(msg);
				msg.hidden = false;
				msg.textContent = "未保存。" + err.message;
				const retry = document.createElement("button");
				retry.textContent = "重新加载";
				retry.onclick = load;
				msg.append(retry);
				clearTimeout(notifyTimer);
			}
			return false;
		} finally {
			ui.inert = false;
			ui.removeAttribute("aria-busy");
		}
	}

	signal.addEventListener("abort", () => clearTimeout(notifyTimer), { once: true });
	if (dialog)
		listen(dialog, "cancel", async e => {
			if (changed) {
				e.preventDefault();
				if (await discard()) dialog.close();
			}
		});

	if (view === "manage") {
		selected = lookup(metricId)?.id || selected;
		resetFilters();
		browse();
	} else {
		const type = typeNames.get(params.get("type"));
		if (!type) throw Error("请在建模工作台选择有效类型");
		goType(type);
		if (view === "type") {
			model();
			if (metricId) {
				const el = ui.querySelector('[data-do="pUse:' + CSS.escape(metricId) + '"]')?.closest("section");
				el?.classList.add("focused");
				el?.scrollIntoView({ block: "center" });
			}
		}
		if (view === "bind") metricId ? beginUse(metricId) : choose();
		if (view === "detach") detach(metricId);
		if (view === "pick") browseSubjects();
		if (view === "instance") {
			const id = params.get("id");
			instance = relationOf(type) ? recordsOf(type).findIndex(r => r.id === id) : entityItems(type).findIndex(o => o[0] === id);
			if (instance < 0) throw Error("未找到所选的实例或关系明细");
			opened = linked(metricId, type) ? metricId : "";
			instances();
			if (opened && $(".is-open").offsetTop > 300) $(".is-open").scrollIntoView({ block: "start" });
			if (params.get("saved")) notify("已保存时序记录");
		}
	}
}
