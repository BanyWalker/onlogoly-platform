import { rowScope } from "./ranges.js";
// One snapshot per panel. Type labels are used only in the view, ids on the wire.
export async function facts(path, init) {
	const response = await fetch("/api/v1/facts/" + path, { cache: "no-store", ...init });
	const body = await response.json();
	if (!response.ok || body.data == null) throw Error(body.error?.message || body.message || "指标工作台读取失败");
	return body.data;
}
// Imported definitions can have empty time fields that the editor omits.
// Saving a binding alone must not publish a new metric version.
export function definitionKey(metric) {
	const definition = { ...metric };
	delete definition.original;
	if (metric.mode !== "direct") {
		delete definition.plan;
		delete definition.planId;
		delete definition.timeFields;
		delete definition.proof;
	}
	return JSON.stringify(definition);
}
export function buildSources(workspace) {
	const schema = { domains: Object.assign(Object.create(null), workspace.catalog.domains) };

	const temporal = workspace.temporal,
		entries = new Map(workspace.temporalEntries.map(t => [t.id, t]));
	const superseded = new Set(workspace.temporalEntries.map(t => t.previousId).filter(Boolean));
	const plansByName = new Map(temporal.plans.map(p => [p.name, p])),
		timeFields = new Map(temporal.fields.map(f => [f.id, f]));
	const planById = id => temporal.plans.find(p => p.id === id);
	const typeIds = new Map(),
		typeNames = new Map(),
		schemaFields = new Map(),
		seriesByType = new Map();
	const objects = new Map(workspace.instances.map(o => [o.instanceId, o]));
	const documents = workspace.instances.filter(o => temporal.seriesRules?.types?.sourceIds?.includes(o.objectTypeRef));
	const relationRecords = new Map(workspace.records.map(r => [r.recordId, r]));
	const allFields = [],
		objectValues = Object.create(null),
		relation = Object.create(null),
		entity = Object.create(null);
	function register(t, edge) {
		let n = t.name;
		while (typeIds.has(n)) n += " · " + t.id;
		typeIds.set(n, t.id);
		typeNames.set(t.id, n);
		const attrs = (edge ? t.recordSchema?.attributes : t.attributes) || [];
		const ff = attrs.map(a => ({
			id: a.id,
			name: a.name,
			owner: n,
			kind: edge ? "关系属性" : "对象属性",
			path: edge ? "当前关系" : "本实例",
			type:
				{
					Decimal: "数值",
					Number: "数值",
					Integer: "整数",
					Boolean: "布尔值",
					Date: "日期和时间",
					DateTime: "日期和时间",
					Reference: "实例引用"
				}[a.dataType] || "文本",
			grain: a.dataType === "Date" ? "day" : "instant",
			unit: a.unit || "",
			many: a.cardinality?.max !== 1 && !!a.cardinality,
			target: typeNames.get(a.targetType) || ""
		}));
		allFields.push(...ff);
		schemaFields.set(t.id, ff);
		if (edge) {
			const targets = [t.targetType].flat().map(k => typeNames.get(k) || k);
			relation[n] = { code: t.id, source: typeNames.get(t.sourceType) || t.sourceType, target: targets.join(" / "), records: [] };
		} else entity[n] = [];
		return n;
	}
	schema.types = workspace.types.map(t => register(t, false));
	schema.rels = workspace.relations.map(t => register(t, true));
	function property(t, r) {
		const o = Object.create(null);
		for (const a of schemaFields.get(t) || []) {
			const x = r.propertyValues?.[a.id] ?? r.propertyValues?.[a.name] ?? r.referenceLinks?.[a.id];
			if (x != null) o[a.id] = Array.isArray(x) && !a.many ? x[0] : x;
		}
		return o;
	}
	for (const o of workspace.instances) {
		entity[typeNames.get(o.objectTypeRef)]?.push([o.instanceId, o.displayName || o.instanceId]);
		objectValues[o.instanceId] = property(o.objectTypeRef, o);
	}
	for (const r of workspace.records) {
		const t = r.relationTypeRef,
			values = property(t, r);
		relation[typeNames.get(t)]?.records.push({
			id: r.recordId,
			source: r.sourceKey,
			target: r.targetKey,
			label: r.recordId,
			values
		});
	}
	Object.assign(schema, {
		fields: allFields,
		entities: entity,
		relationDefs: relation,
		endpointNames: Object.fromEntries(workspace.instances.map(o => [o.instanceId, o.displayName])),
		objectValues: objectValues,
		plans: Object.fromEntries(temporal.plans.map(p => [p.name, p.fields.map(k => timeFields.get(k)?.name || k)])),
		projections: []
	});
	// 对象可以用相关的关系明细作为多行数据，关系本身也可以独立关联。
	for (const [relation, r] of Object.entries(schema.relationDefs)) {
		for (const at of ["source", "target"]) {
			if (!typeIds.has(r[at])) continue;
			const id = "edge_" + r.code + "_" + at;
			schema.projections.push({ id, relation, at });
			for (const f of schemaFields.get(r.code))
				if (!f.many) schema.projections.push({ id: id + "_" + f.id, relation, at, field: f.id });
		}
	}
	// 将已关联时序方案的属性历史提供给引用与多条明细计算，保留原记录顺序。
	const historyByOwner = new Map();
	for (const link of temporal.bindings.filter(l => l.attributeId)) {
		const sample = schemaFields.get(link.typeId)?.find(f => f.id === link.attributeId);
		if (!sample) continue;
		const applicable = link.scope?.length ? link.scope : [link.typeId];
		for (const t of applicable) {
			const n = typeNames.get(t);
			if (!n) continue;
			const id = "time_" + link.id;
			allFields.push({
				...sample,
				id,
				kind: "时序记录",
				owner: n,
				path: planById(link.planId)?.name || "时序记录",
				many: true,
				set: id,
				timeSource: true
			});
			for (const row of workspace.temporalEntries) {
				if (row.bindingId !== link.id || row.current || superseded.has(row.id) || row.value == null) continue;
				const subject = objects.get(row.ownerId) || relationRecords.get(row.ownerId);
				if (t !== (subject?.objectTypeRef || subject?.relationTypeRef)) continue;
				const value = objectValues[row.ownerId] || relation[n]?.records.find(r => r.id === row.ownerId)?.values;
				if (!value) continue;
				(value[id] ??= []).push(row.value);
				const k = row.ownerId + "/" + id;
				if (!historyByOwner.has(k)) historyByOwner.set(k, []);
				historyByOwner.get(k).push(row);
			}
		}
	}
	const byOwner = new Map(),
		relationTimes = new Map();
	for (const x of workspace.temporalEntries) {
		if (!x.metricId) {
			if (temporal.bindings.some(l => l.id === x.bindingId && l.target === "relation" && !l.attributeId))
				relationTimes.set(x.ownerId, x);
			continue;
		}
		if (superseded.has(x.id)) continue;
		const k = x.ownerId + "/" + x.bindingId;
		if (!byOwner.has(k)) byOwner.set(k, []);
		byOwner.get(k).push(x);
	}
	// An explicit catalog version owns its metadata. Only pre-migration workspaces
	// need a synthetic v1. Both still resolve their original time series by slot.
	const published = workspace.catalog.definitions || [];
	const explicit = new Set(published.filter(m => m.v === 1).map(m => m.id));
	const native = new Map(),
		defaults = [];
	for (const s of temporal.seriesBindings || []) {
		const t = typeNames.get(s.typeId),
			pp = planById(s.planId);
		if (!t || !pp) continue;
		const id = "series-" + s.metricId;
		if (!explicit.has(id) && !native.has(id)) {
			const dims = workspace.seriesShapes[s.metricId].dims.map(k => ({ rawCategory: "业务分类", scope: "报表范围" })[k] || k);
			native.set(id, {
				id,
				native: s.metricId,
				name: s.name,
				unit: s.unit || "",
				type: "数值",
				prec: 2,
				desc: objects.get(s.metricId)?.displayName || s.name,
				mode: "direct",
				proof: "必填",
				dims,
				els: [],
				formula: "",
				v: 1,
				plan: pp.name,
				planId: pp.id,
				timeFields: pp.fields,
				snapshot: !!s.readOnly
			});
		}
		seriesByType.set(JSON.stringify([t, id]), s);
		if (
			!workspace.catalog.knownSeries?.includes(s.id) &&
			!workspace.catalog.bindings?.some(b => b.typeId === s.typeId && b.metric === id)
		)
			defaults.push({ metric: id, typeId: s.typeId, version: 1, path: s.target === "object" ? "本实例" : "当前关系" });
	}
	const allVersions = [...native.values(), ...published];
	const latest = new Map();
	for (const m of allVersions) if (!latest.has(m.id) || latest.get(m.id).v < m.v) latest.set(m.id, m);
	schema.catalog = [...latest.values()].sort((a, b) => Number(!!a.native) - Number(!!b.native));
	schema.scope = [...new Set(schema.catalog.flatMap(m => m.dims))];
	const links = new Map(),
		pending = new Map();
	for (const { typeId, pending: parked, ...b } of [...(workspace.catalog.bindings || []), ...defaults]) {
		const t = typeNames.get(typeId);
		if (!t || !latest.has(b.metric)) continue;
		b.type = t;
		if (parked) pending.set(JSON.stringify([t, b.metric]), b);
		else {
			if (!links.has(t)) links.set(t, []);
			links.get(t).push(b);
		}
	}
	const records = new Map();
	const definitions = new Map(allVersions.map(m => [m.id + "@" + m.v, m]));
	const positions = new Map();
	for (const row of workspace.values) {
		const key = JSON.stringify([row.typeId, row.ownerId, row.metric, row.version]);
		const definition = definitions.get(row.metric + "@" + row.version);
		if (!definition) continue;
		if (!records.has(key)) records.set(key, []);
		const list = records.get(key);
		const scope = key + rowScope(definition, row).key;
		const i = positions.get(scope);
		if (i === undefined) {
			positions.set(scope, list.length);
			list.push(row);
		} else list[i] = { ...row, previous: list[i] };
	}
	return {
		schema,
		links,
		pending,
		allVersions,
		records,
		temporal,
		entries,
		plansByName,
		timeFields,
		planById,
		typeIds,
		typeNames,
		seriesByType,
		objects,
		documents,
		relationRecords,
		historyByOwner,
		byOwner,
		relationTimes
	};
}
