import { computed, type Ref } from "vue";
import {
	cfg,
	clock,
	objects,
	rels,
	nodes,
	view,
	who,
	papers,
	dcode,
	display,
	inputValue,
	typed,
	ratio,
	uid,
	seriesValue
} from "./store";
import { records, byRecord, history, timesOf } from "./projection";
import type { Attr, Lead, Item, Values, Strings, Fact } from "./types";
export const modes = ["关联已有记录", "实例属性", "实例时序", "新增关系", "关系明细", "暂未匹配"];
export const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));
export const citation = (ids: string[], loc: string) => [ids.map(dcode).join("、"), loc].filter(Boolean).join(" · ");
export const business = (r: Fact) => [r.start, r.end].filter(Boolean).join(" 至 ");
export const unmapped = (i: { kind?: string; mode?: string }) => i.kind === "unmatched" || i.mode === modes[5];
export const unit = (a?: Attr) => (ratio(a?.unit) ? "%" : a?.unit);
export function blank(l: Lead) {
	return {
		id: uid(),
		loc: l.loc || "",
		text: "",
		sources: l.sources.length === 1 ? [...l.sources] : [],
		mode: "",
		rel: "",
		subject: "",
		other: "",
		field: "",
		op: "关联依据",
		val: "",
		record: "",
		project: "",
		values: {} as Strings,
		basis: "",
		date: "",
		times: {} as Strings,
		report: "",
		category: "",
		scope: ""
	};
}
export function metadata(attrs: Attr[], map: Strings = {}, sources: string[], loc: string, edge: boolean) {
	const values: Values = {};
	for (const a of attrs) {
		const def = map[a.id];
		if (!def) continue;
		const value =
			def === "@now"
				? new Date().toISOString()
				: def === "@location"
					? loc
					: def === "@evidence"
						? sources.map(id => papers.value.get(id)?.name || id)
						: def;
		if (value && (!Array.isArray(value) || value.length)) values[edge ? a.id : a.name] = value;
	}
	return values;
}
export const ordered = <T extends { id: string }>(arr: T[], priority: string[] = []) =>
	arr.sort(
		(a, b) =>
			Number(!priority.includes(a.id)) - Number(!priority.includes(b.id)) || priority.indexOf(a.id) - priority.indexOf(b.id)
	);
function assign(t: string, parent: string) {
	return t === parent || objects.value.get(t)?.ancestorIds.includes(parent);
}
export function useReview(l: Ref<Lead>, form: Ref<ReturnType<typeof blank>>) {
	const personType = (id: string) => l.value.news.find(i => i.id === id)?.type || nodes.value.get(id)?.objectTypeRef || "";
	const subjectType = computed(() => personType(form.value.subject));
	const rel = computed(() => [modes[3], modes[4]].includes(form.value.mode)),
		creating = computed(() => form.value.mode === modes[3]);
	const specific = computed(() => form.value.mode === modes[0]),
		series = computed(() => form.value.mode === modes[2]),
		attribute = computed(() => form.value.mode === modes[1]);
	const relevant = computed(() =>
		ordered(
			[...rels.value.values()].filter(
				t => t.status === "active" && (!l.value.names.length || l.value.names.some(a => assign(personType(a), t.sourceType)))
			),
			cfg().preferredRelations
		)
	);
	const relation = computed(() => rels.value.get(form.value.rel)),
		date = computed(() => cfg().relationClock?.[form.value.rel]);
	const roles = computed(() => date.value || cfg().relationLabels?.[form.value.rel]);
	const sourceOK = (id: string) => !relation.value || assign(personType(id), relation.value.sourceType);
	const targetOK = (id: string) => !relation.value || relation.value.targetType.some(t => assign(personType(id), t));
	const pairExists = computed(() => {
		const x = form.value;
		return (
			view().relations.some(
				e => e.relationTypeRef === x.rel && e.sourceInstanceId === x.subject && e.targetInstanceId === x.other
			) ||
			l.value.items.some(
				i =>
					i.id !== x.id &&
					!i.skip &&
					!i.done &&
					i.kind === "relation" &&
					i.rel === x.rel &&
					i.subject === x.subject &&
					i.other === x.other
			)
		);
	});
	const recordsOf = computed(() =>
		records.value.filter(r => !r.dead && (r.subject === form.value.subject || r.target === form.value.subject))
	);
	const refRow = computed(() => (specific.value ? byRecord.value.get(form.value.record) : undefined));
	const fields = computed(() =>
		(objects.value.get(subjectType.value)?.attributes || []).filter(
			a => !cfg().objectMetadata?.[a.id] && !a.readOnlyNature && (a.dataType !== "Reference" || a.fieldReference)
		)
	);
	const selected = computed(() => fields.value.find(a => a.id === form.value.field));
	const edgeFields = computed(() =>
		(relation.value?.recordSchema?.attributes || []).filter(a => !cfg().relationMetadata?.[a.id] && a.id !== date.value?.key)
	);
	const edgeMain = computed(() => edgeFields.value.filter(a => a.required));
	const edgeMore = computed(() => edgeFields.value.filter(a => !a.required));
	const seriesChoices = computed(() =>
		[...(clock()?.seriesBindings || []), ...(clock()?.bindings || [])].filter(
			a =>
				a.target === "object" &&
				!a.readOnly &&
				assign(subjectType.value, a.typeId) &&
				(!a.scope?.length || a.scope.includes(subjectType.value))
		)
	);
	const project = computed(() => seriesChoices.value.find(a => a.id === form.value.project));
	const binding = computed(() => {
		if (series.value) return project.value;
		if (attribute.value) return seriesChoices.value.find(b => b.attributeId === form.value.field);
		if (rel.value) return clock()?.bindings.find(b => b.target === "relation" && b.typeId === form.value.rel && !b.attributeId);
		return undefined;
	});
	const timeFields = computed(() => {
		const plan = clock()?.plans.find(p => p.id === binding.value?.planId);
		return (plan?.fields || []).map(k => clock().fields.find(f => f.id === k)!).filter(Boolean);
	});
	const matchCell = computed(() => refRow.value?.cells.find(c => c.field === form.value.field));
	const attr = computed(() =>
		specific.value
			? matchCell.value?.attr
			: series.value
				? project.value?.valueSchema || { id: "", name: "", unit: project.value?.unit, dataType: "Decimal" }
				: selected.value
	);
	const similar = computed(() =>
		Array.from(history.value.values()).filter(
			e => e.ownerId === form.value.subject && e.bindingId === project.value?.id && !byRecord.value.get("time:" + e.id)?.dead
		)
	);
	const reports = computed(() => [...new Set(similar.value.map(e => e.dimensions?.reportScope).filter((s): s is string => !!s))]);
	const categoryNeeded = computed(() => similar.value.some(e => e.dimensions?.rawCategory));
	function setTimes() {
		const key = clock()?.seriesRules?.published;
		if (key && timeFields.value.some(f => f.id === key))
			form.value.times[key] = papers.value.get(form.value.sources[0])?.day || "";
	}
	function setMode() {
		const x = form.value;
		const subject = l.value.names.length === 1 ? l.value.names[0] : "";
		Object.assign(x, blank(l.value), { id: x.id, mode: x.mode, text: x.text, loc: x.loc, sources: x.sources, subject });
		if (rel.value) {
			x.rel = relevant.value[0]?.id || "";
			changeField("rel");
		}
	}
	function changeField(k: string) {
		const x = form.value;
		if (k === "rel") {
			x.other = "";
			x.values = {};
			x.basis = date.value?.choices[0]?.prefix || "";
			if (!sourceOK(x.subject)) x.subject = "";
		}
		if (k === "subject") {
			x.project = "";
			x.other = "";
			x.record = "";
			x.field = "";
			x.op = "关联依据";
		}
		if (k === "record") x.op = "关联依据";
		if (k === "op" || k === "record")
			x.field = refRow.value?.cells.filter(a => a.editable || x.op !== "修改取值")[0]?.field || "";
		if (k === "project") {
			x.report = reports.value[0] || "";
			x.scope = "";
			x.category = "";
		}
		if ((k === "field" && x.field === "__unmatched__") || (k === "project" && x.project === "__unmatched__")) {
			x.mode = modes[5];
			return;
		}
		x.val = specific.value && x.op === "修改取值" ? inputValue(matchCell.value?.raw, matchCell.value?.attr) : "";
		x.times = {};
		setTimes();
	}
	function build(): Item {
		const x = form.value;
		if (!x.text.trim()) throw new Error("请摘录原文或填写核实说明");
		const item: Item = {
			id: x.id,
			text: x.text.trim(),
			loc: x.loc,
			sources: x.sources,
			subject: x.subject,
			kind: "unmatched",
			form: clone(x)
		};
		if (unmapped(x)) return item;
		if (!x.mode) throw new Error("请选择关联方式");
		if (l.value.sources.length && !x.sources.length) throw new Error("请选择本项依据");
		if (!x.subject || !l.value.names.includes(x.subject)) throw new Error("请先在左侧关联实例，并选择本项涉及的实例");
		if (binding.value) {
			item.bindingId = binding.value.id;
			item.planId = binding.value.planId;
			item.times = Object.fromEntries(Object.entries(x.times).filter(([, v]) => v));
			if (
				series.value &&
				timeFields.value.some(a => !x.times[a.id] && (a.id !== clock().seriesRules?.published || project.value?.metricId))
			)
				throw new Error("请填写业务时间和资料公开时间");
		}
		if (rel.value) {
			if (!relation.value || !x.other) throw new Error("请选择关系类型和双方实例");
			if (pairExists.value === creating.value)
				throw new Error(creating.value ? "双方已有此关系，请改为关系明细" : "双方尚无此关系，请先新增关系");
			const attrs = relation.value.recordSchema?.attributes || [];
			const values = metadata(attrs, cfg().relationMetadata, x.sources, x.loc, true);
			if (date.value) {
				if (!x.date || !x.basis) throw new Error("请填写口径和基准日");
				values[date.value.key] = x.basis + x.date;
			}
			for (const a of edgeFields.value) {
				const s = x.values[a.id]?.trim();
				if (!s && a.required) throw new Error("请填写" + a.name);
				if (s && a.dataType === "Reference" && !a.fieldReference) {
					item.refs ??= {};
					item.refs[a.id] = s.split("、").filter(Boolean);
				} else if (s) values[a.id] = typed(s, a);
			}
			if (item.refs) for (const a of edgeFields.value) if (item.refs[a.id]) item.refs[a.id] = [...new Set(item.refs[a.id])];
			item.kind = creating.value ? "relation" : "detail";
			item.rel = x.rel;
			item.other = x.other;
			item.values = values;
			item.label = relation.value.name + " → " + who(l.value, x.other);
			item.summary = [
				x.date,
				...edgeFields.value.filter(a => values[a.id] != null).map(a => a.name + " " + display(values[a.id], a.unit))
			]
				.filter(Boolean)
				.join(" · ");
			return item;
		}
		if (specific.value) {
			const r = refRow.value;
			if (!r) throw new Error("请选择已有记录");
			item.record = r.id;
			item.kind = x.op === "关联依据" ? "link" : "edit";
			item.field = x.field;
			item.label = r.caption + " · " + (matchCell.value?.key || r.type);
			item.summary = [business(r), matchCell.value?.value].filter(Boolean).join(" · ");
			if (item.kind === "link") return item;
			if (!matchCell.value?.editable) throw new Error("请选择可修改字段");
			item.expected = matchCell.value.raw;
		} else if (attribute.value) {
			if (!selected.value) throw new Error("请选择实例属性");
			item.kind = "attribute";
			item.field = selected.value.name;
			item.label = item.field;
			item.expected =
				nodes.value.get(x.subject)?.propertyValues?.[item.field] ??
				l.value.news.find(p => p.id === x.subject)?.values[item.field];
		} else if (series.value) {
			const p = project.value;
			if (!p) throw new Error("请选择时序字段");
			item.kind = p.metricId ? "series" : "history";
			item.field = p.name || p.valueSchema?.name;
			item.label = item.field;
			if (p.metricId) {
				if (!x.sources.length) throw new Error("该时序字段必须有来源资料，请在来源资料中登记对应线索");
				if (categoryNeeded.value && !x.category.trim()) throw new Error("请填写分类");
				const existing = similar.value.filter(
					e =>
						(e.dimensions?.reportScope || "") === x.report &&
						(e.dimensions?.rawCategory || "") === x.category &&
						(!x.scope || x.scope === e.dimensions?.scope)
				);
				const match = existing.find(e =>
					Object.entries(x.times).every(([k, v]) => k === clock()?.seriesRules?.published || timesOf(e)[k] === v)
				);
				if (match) throw new Error("该时间和口径已有记录，请选择「关联已有记录」进行核对");
				item.dimensions = {
					...existing[0]?.dimensions,
					reportScope: x.report,
					rawCategory: x.category,
					scope: x.scope || existing[0]?.dimensions?.scope || x.report
				};
				item.series = existing[0]?.series || JSON.stringify([p.id, x.report, x.category, x.scope]);
				item.currency = existing[0]?.unit?.currency;
			}
		}
		if (!x.val.trim()) throw new Error("请填写取值");
		item.val = item.kind === "series" || refRow.value?.series ? seriesValue(x.val, attr.value) : typed(x.val, attr.value);
		if (item.expected !== undefined && JSON.stringify(item.expected) === JSON.stringify(item.val))
			throw new Error("与原值相同，请改为关联依据");
		item.summary = [
			Object.values(item.times || {}).join(" · "),
			x.report,
			x.category,
			item.expected != null ? display(item.expected, attr.value?.unit) + " → " : null,
			display(item.val, attr.value?.unit)
		]
			.filter(Boolean)
			.join(" ");
		return item;
	}
	return {
		rel,
		creating,
		specific,
		series,
		attribute,
		relevant,
		relation,
		date,
		roles,
		sourceOK,
		targetOK,
		pairExists,
		recordsOf,
		refRow,
		fields,
		edgeMain,
		edgeMore,
		seriesChoices,
		project,
		timeFields,
		matchCell,
		attr,
		reports,
		categoryNeeded,
		setTimes,
		setMode,
		changeField,
		build
	};
}
