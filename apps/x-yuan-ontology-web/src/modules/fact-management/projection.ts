import { computed } from "vue";
import { cfg, view, clock, objects, rels, papers, subjects, person, display, actions } from "./store";
import type { Fact, Group, Attr, Cell, Values, Check, Entry } from "./types";
export const kinds: Record<string, string> = {
	对象实例: "基本信息",
	对象属性: "实例属性",
	时序取值: "时序记录",
	关系明细: "关系明细",
	历史复算: "计算结果"
};
export const valueText = (r: Fact) => r.cells[0]?.value || "";
export const summarize = (r: Fact) => (r.target ? r.caption : r.title + (r.project ? "　" + valueText(r) : ""));
export const references = (r: Fact, id: string) => (view().evidenceLinks?.[r.id] || []).filter(link => link.sources.includes(id));
export const place = (r: Fact, id: string) => {
	const links = references(r, id);
	return links.length ? unique(links.map(a => a.loc || "")).join("、") : r.material.includes(id) ? r.source : "";
};
export const checksFor = (g: Group) => g.items.flatMap(record => record.cells.map(c => ({ ...c, record })));
export const checkLog = computed(() => {
	const out = new Map<string, Check[]>();
	for (const c of view().provenance.checks || [])
		for (const id of new Set([c.id, c.target])) {
			const list = out.get(id) || [];
			list.unshift(c);
			out.set(id, list);
		}
	return out;
});
export const logFor = (id: string) =>
	(checkLog.value.get(id) || []).map(c => {
		const cell = byRecord.value.get(id)?.cells.find(k => k.field === c.field) || byRecord.value.get(id)?.cells[0];
		return {
			...c,
			doc: c.sources[0],
			key: cell?.key || "核验",
			before:
				cell && !cell.editable && cell.raw === (c.before ?? c.after)
					? cell.value
					: display(c.before ?? c.after, cell?.attr?.unit),
			after: cell && !cell.editable && cell.raw === c.after ? cell.value : display(c.after, cell?.attr?.unit)
		};
	});
export function checkLabel(g: Group) {
	const rows = checksFor(g);
	let count = 0;
	for (const r of rows) {
		const a = checkLog.value.get(r.record.id)?.find(c => !c.field || r.record.series || c.field === r.field);
		if (a?.outcome === "暂无法确认") return "待核实";
		if (a && r.field && a.after !== undefined && JSON.stringify(a.after) !== JSON.stringify(r.raw)) return "需复核";
		if (a) count++;
	}
	return g.stale ? "需复核" : count ? "已核验 " + count + "/" + rows.length : "";
}
const unique = (a: string[]) => [...new Set(a.filter(Boolean))];
const extract = (v: unknown): string[] =>
	Array.isArray(v)
		? v.flatMap(extract)
		: typeof v === "object" && v
			? Object.values(v).flatMap(extract)
			: typeof v === "string"
				? [v]
				: [];
function cell(key: string, field: string, raw: unknown, attr?: Attr, editable = true): Cell {
	return { key, field, raw, value: display(raw, attr?.unit), attr, editable };
}
export const history = computed(() => new Map((view().temporalEntries || []).map(e => [e.id, e])));
export const timesOf = (r: Entry) => r.times || history.value.get(r.timeRef || "")?.times || {};
export const operations = computed(() =>
	view()
		.events.slice()
		.reverse()
		.map(e => ({ ...e, label: actions[e.action] || e.action }))
);
export const records = computed(() => {
	const data = view(),
		profile = cfg(),
		common = profile.common || {},
		omit = new Set(profile.exclude || []);
	const time = clock(),
		rules = time?.seriesRules;
	const rank = new Map((profile.priority || []).map((id, n) => [id, n]));
	const codes = new Map([...papers.value.values()].map(d => [d.code, d.id]));
	const evidence = (v: unknown) =>
		unique(extract(v).map(s => (papers.value.has(s) ? s : codes.get(s.split(profile.sourceSeparator || " ")[0]) || "")));
	const direct = new Map<string, string[]>(),
		location = new Map<string, string>();
	for (const [target, links] of Object.entries(data.evidenceLinks || {})) {
		direct.set(target, unique(links.flatMap(link => link.sources)));
		for (const link of links) if (link.loc) location.set(target, link.loc);
	}
	if (!data.evidenceLinks)
		for (const event of data.events)
			for (const c of event.changes || []) {
				if (!c.target || c.kind === "暂无法确认") continue;
				direct.set(c.target, unique([...(direct.get(c.target) || []), ...(c.sources || [])]));
				if (c.loc) location.set(c.target, c.loc);
			}
	const out: Fact[] = [];
	function add(
		kind: string,
		id: string,
		subject: string,
		title: string,
		cells: Cell[],
		material: string[],
		source: string,
		options: Partial<Fact> = {}
	) {
		const m = unique([...material, ...(direct.get(id) || [])]);
		const f: Fact = {
			kind,
			type: kinds[kind],
			id,
			subject,
			title,
			cells,
			material: m,
			docCount: m.length,
			primaryDoc: m[0],
			day:
				m
					.map(a => papers.value.get(a)?.day || "")
					.filter(Boolean)
					.sort()[0] || "",
			source: location.get(id) || source || "",
			caption: title,
			note: "",
			search: "",
			start: "",
			end: "",
			status: "已记录",
			...options
		};
		f.search = [
			subject,
			person(subject),
			f.target && person(f.target),
			f.type,
			f.title,
			f.caption,
			f.source,
			f.note,
			f.category,
			f.scope,
			id,
			...m.map(d => papers.value.get(d)?.name),
			...cells.flatMap(k => [k.key, k.value])
		]
			.join(" ")
			.toLowerCase();
		out.push(f);
	}
	const included = new Set(subjects.value.map(s => s.id));
	for (const i of data.instances) {
		const sid = i.instanceId;
		if (!included.has(sid)) continue;
		const obj = objects.value.get(i.objectTypeRef),
			values = i.propertyValues || {};
		const docs = evidence(values[common.materials]),
			source = String(values[common.source] || i.sourceRef || "");
		const type = obj?.name || i.objectTypeRef,
			group = "obj:" + sid;
		add("对象实例", group, sid, type + "基本信息", [cell("实例名称", "", i.displayName, undefined, false)], docs, source, {
			group,
			priority: rank.get(sid)
		});
		for (const a of obj?.attributes || []) {
			if (values[a.name] == null || omit.has(a.name) || (a.dataType === "Reference" && !a.fieldReference)) continue;
			add(
				"对象属性",
				"attr:" + sid + ":" + a.name,
				sid,
				a.name,
				[cell(a.name, a.name, values[a.name], a, !a.readOnlyNature)],
				data.evidenceLinks ? [] : docs,
				data.evidenceLinks ? "" : source,
				{ group, priority: rank.get(sid + "/o/" + a.originTypeId + "/" + a.id) }
			);
		}
	}
	const entries = Array.from(history.value.values()),
		obsolete = new Set(entries.map(x => x.previousId).filter(Boolean));
	const edgeById = new Map(data.relations.map(e => [e.relationId, e]));
	const ownerClocks = new Map(entries.filter(t => !t.metricId).map(t => [t.ownerId, t]));
	const amountOwner = new Map<string, string>();
	const dates = (t: Entry) => {
		const ts = timesOf(t),
			selector = time?.plans.find(p => p.id === t.planId);
		const keys = rules?.timeKeys[t.planId] || selector?.fields.filter(k => k !== rules?.published) || Object.keys(ts);
		const a = ts[keys[0]] || "",
			b = ts[keys[1]] || "";
		return { start: a.slice(0, 10), end: b.slice(0, 10) };
	};
	for (const edge of data.relations) {
		const { relationId: id, relationTypeRef: key, sourceInstanceId: sid, targetInstanceId: other } = edge;
		const rel = rels.value.get(key),
			v: Values = edge.propertyValues || {};
		const fields = rel?.recordSchema?.attributes || [],
			meta = profile.relationMetadata || {};
		const label = rel?.name || key,
			caption = label + " · " + person(other),
			date = profile.relationClock?.[key];
		const cells = fields
			.filter(
				a => v[a.id] != null && !omit.has(a.name) && a.id !== date?.key && !profile.display?.hiddenRelationFields?.includes(a.id)
			)
			.map(a => cell(a.name, a.id, v[a.id], a, !a.readOnlyNature));
		const read = (token: string) => v[Object.keys(meta).find(k => meta[k] === token) || ""];
		const docIds = evidence([read("@evidence"), edge.referenceLinks]);
		const owner = ownerClocks.get(id);
		const start = date ? String(v[date.key] || "").match(/\d{4}-\d{2}-\d{2}/)?.[0] || "" : "";
		const group = "edge:" + id;
		// A business date encoded in an identity key is verifiable but cannot be edited as a scalar.
		if (date && start && v[date.key] != null) {
			cells.push({ ...cell(date.label, date.key, v[date.key], undefined, false), value: start });
		}
		for (const ref of extract(edge.recordRefs)) if (history.value.get(ref)?.ownerId === id) amountOwner.set(ref, group);
		add(
			"关系明细",
			group,
			sid,
			label,
			cells.length ? cells : [cell("关系对端", "", person(other), undefined, false)],
			docIds,
			String(read("@location") || edge.sourceRef || ""),
			{
				target: other,
				caption,
				pending: !!date && !start,
				status: date && !start ? "待核" : "已记录",
				note:
					cells
						.slice(0, 2)
						.map(x => x.key + " " + x.value)
						.join(" · ") || caption,
				group,
				priority: rank.get(id),
				...(owner ? { ...dates(owner), day: timesOf(owner)[rules?.published || ""] || "" } : { start })
			}
		);
	}
	for (const e of entries) {
		const sid = e.subjectId || e.ownerId,
			edge = edgeById.get(e.ownerId);
		const binding = (e.metricId ? time?.seriesBindings : time?.bindings)?.find(b => b.id === e.bindingId);
		if (!e.metricId && e.value == null) continue;
		const attr = binding?.valueSchema;
		const title = binding?.name || attr?.name || person(e.metricId || e.bindingId);
		const dim = e.dimensions || {},
			input = e.calculation ? Object.values(e.calculation.inputs || {}) : undefined;
		const stale = input?.some(k => obsolete.has(k)),
			dead = obsolete.has(e.id) || e.withdrawn;
		const unit = e.unit?.name || binding?.unit;
		const materials = unique([
			...(e.sourceIds || []),
			...(input || []).flatMap(k => direct.get("time:" + k) || history.value.get(k)?.sourceIds || [])
		]);
		const group =
			amountOwner.get(e.id) ||
			(!dead && e.rowId && profile.display?.pair?.includes(e.metricId || "") ? "row:" + sid + ":" + e.rowId : undefined);
		const field = e.metricId || attr?.name || title;
		add(
			input ? "历史复算" : "时序取值",
			"time:" + e.id,
			edge?.sourceInstanceId || sid,
			title,
			[
				cell(
					title,
					field,
					e.value,
					attr || { id: field, name: title, dataType: "Decimal", unit },
					!!e.metricId && !input && !dead
				)
			],
			materials,
			e.provenance?.locator || "",
			{
				group,
				short: profile.display?.shortNames?.[field],
				priority: rank.get(e.legacyId || e.id),
				...dates(e),
				day: timesOf(e)[rules?.published || ""] || "",
				project: true,
				input,
				stale,
				dead,
				series: e,
				publishers: e.disclosedBy,
				report: dim.reportScope,
				scope: dim.scope,
				category: dim.rawCategory,
				categoryGroup: dim.scopeGroup,
				note: dim.scope || "",
				status: e.withdrawn
					? "已撤回"
					: dead
						? "已更正"
						: stale
							? "需复核"
							: input
								? "已复算"
								: e.previousId
									? "已更正"
									: e.assessment === "待核"
										? "待核"
										: "已记录"
			}
		);
	}
	return out.sort((a, b) => (a.priority ?? Infinity) - (b.priority ?? Infinity));
});
export const byRecord = computed(() => new Map(records.value.map(r => [r.id, r])));
export function grouped(rows: Fact[]) {
	const groups = new Map<string, Fact[]>();
	for (const row of rows) {
		const key = row.group || row.id;
		const items = groups.get(key) || [];
		if (row.id === key) items.unshift(row);
		else items.push(row);
		groups.set(key, items);
	}
	return Array.from(groups.values(), (items): Group => {
		const pair = cfg().display?.pair;
		if (pair && items[0].group?.startsWith("row:"))
			items.sort((a, b) => pair.indexOf(a.series!.metricId!) - pair.indexOf(b.series!.metricId!));
		const first = items[0];
		const docs = unique(items.flatMap(r => r.material));
		const group = { ...first, items, primaryDoc: docs[0], docCount: docs.length };
		if (items.some(i => !i.dead && i.status === "已更正")) group.status = "已更正";
		if (items.length > 1 && first.project)
			group.caption = [group.category, cfg().display?.pairLabel || items.map(r => r.title).join("、")]
				.filter(Boolean)
				.join(" · ");
		if (first.target && items.length > 1) group.note = items.slice(1).map(valueText).join(" · ");
		if (items.length > 1 && group.group?.startsWith("obj:")) {
			group.type = "基本信息";
			group.note = items
				.filter(r => r.kind === "对象属性")
				.map(r => r.title)
				.join("、");
			if (!first.id.startsWith("obj:")) group.caption = "实例属性 · " + items.length + " 项";
		}
		return group;
	});
}
export const allGroups = computed(() => grouped(records.value));
export const docIndex = computed(() => {
	const result = new Map<string, Record<string, Fact[]>>();
	for (const row of records.value)
		for (const id of row.material) {
			const m: Record<string, Fact[]> = result.get(id) || {
				直接依据: [],
				业务记录: [],
				相关对象: [],
				计算引用: [],
				说明及历史: []
			};
			if (
				row.kind === "对象属性" &&
				!view().evidenceLinks?.[row.id]?.some(a => a.sources.includes(id)) &&
				!operations.value.some(e => e.changes?.some(c => c.target === row.id && c.sources?.includes(id)))
			)
				continue;
			const key = row.input
				? "计算引用"
				: references(row, id).some(r => r.role === "support") && !row.target && row.kind !== "对象实例"
					? "说明及历史"
					: row.dead
						? "说明及历史"
						: row.target
							? "业务记录"
							: row.kind === "对象实例"
								? "相关对象"
								: "直接依据";
			m[key].push(row);
			result.set(id, m);
		}
	return result;
});
