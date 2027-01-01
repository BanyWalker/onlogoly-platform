import { test } from "node:test";
import assert from "node:assert/strict";
import { rowScope, parseFilter, selectRows } from "../src/modules/metrics/ranges.js";
import { buildSources, definitionKey } from "../src/modules/metrics/sources.js";

test("公开时间不区分业务范围，不同范围的数据不能串用", () => {
	const metric = { timeFields: ["start", "published"], dims: ["x"] };
	const a = { keys: ["2026-01-01", "2026-01-03", "a"] };
	const b = { keys: ["2026-01-01", "2026-01-04", "a"] };
	const c = { keys: ["2026-01-01", "2026-01-03", "b"] };
	assert.equal(rowScope(metric, a).key, rowScope(metric, b).key);
	assert.deepEqual(
		selectRows(metric, [a, c], rowScope(metric, b).key).map(x => x.row),
		[a]
	);
});
test("取数条件只允许已有字段，条件顺序不影响匹配", () => {
	const cols = ["t", "x", "y"];
	assert.equal(parseFilter(cols, "t=2026-01-01，x=1").key, parseFilter(cols, "x=1,t=2026-01-01").key);
	for (const value of ["bad=1", "x=", "x=1,x=2", "任意文字"]) assert.ok(parseFilter(cols, value).error);
	const metric = { timeFields: ["t"], dims: ["x", "y"] };
	const rows = [{ keys: ["2026-01-01", "1", "a"] }, { keys: ["2025-01-01", "1", "a"] }];
	const filtered = rows.map(r => selectRows(metric, rows, "", parseFilter(cols, "t=" + r.keys[0]).match));
	assert.equal(filtered[0][0].key, filtered[1][0].key);
	assert.deepEqual(
		filtered.map(a => a[0].row),
		rows
	);
});

test("计算指标只保存关联时不因移除空时序字段生成新版", () => {
	const saved = { id: "x", mode: "calc", formula: "A - B", plan: "", planId: "", timeFields: [] };
	const edited = { id: "x", mode: "calc", formula: "A - B", original: false };
	assert.equal(definitionKey(saved), definitionKey(edited));
	assert.notEqual(definitionKey(saved), definitionKey({ ...edited, formula: "A + B" }));
	assert.notEqual(definitionKey({ mode: "direct", plan: "p" }), definitionKey({ mode: "direct", plan: "q" }));
	assert.deepEqual(saved.timeFields, []);
});

test("存量指标显式入目录后可沿用旧版时序和新版取值规则，关联按位置选版", () => {
	const slot = { id: "a", typeId: "O", metricId: "x", name: "历史", target: "object", planId: "p" };
	const model = {
		instances: [],
		records: [],
		types: [{ id: "O", name: "对象" }],
		relations: [{ id: "R", name: "关系", sourceType: "O", targetType: ["O"] }],
		temporal: {
			plans: [{ id: "p", name: "时间", fields: [] }],
			fields: [],
			bindings: [],
			seriesBindings: [slot, { ...slot, id: "b", typeId: "R", target: "relation" }]
		},
		seriesShapes: { x: { dims: [] } },
		temporalEntries: [{ ownerId: "r", metricId: "x", id: "v1", bindingId: "b" }],
		catalog: {},
		values: []
	};
	const legacy = buildSources(model);
	assert.equal(legacy.allVersions.length, 1);
	assert.equal(legacy.schema.catalog[0].native, "x");
	assert.equal(legacy.links.size, 2);
	const first = { id: "series-x", v: 1, name: "口径", mode: "direct", dims: [] };
	const latest = { ...first, v: 2, mode: "calc" };
	model.catalog = {
		definitions: [first, latest],
		knownSeries: ["a", "b"],
		bindings: [
			{ typeId: "O", metric: first.id, version: 2 },
			{ typeId: "R", metric: first.id, version: 1 }
		]
	};
	const migrated = buildSources(model);
	assert.deepEqual(migrated.allVersions, [first, latest]);
	assert.deepEqual(migrated.schema.catalog, [latest]);
	assert.equal(migrated.links.get("对象")[0].version, 2);
	assert.equal(migrated.links.get("关系")[0].version, 1);
	assert.equal(migrated.seriesByType.get(JSON.stringify(["关系", first.id])).id, "b");
	assert.equal(migrated.byOwner.get("r/b")[0].id, "v1");
	assert.equal(migrated.schema.entities["对象"].length, 0);
	assert.ok(!Object.hasOwn(first, "native"));
});
