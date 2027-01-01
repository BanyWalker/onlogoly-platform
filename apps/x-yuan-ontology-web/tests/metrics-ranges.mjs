import { test } from "node:test";
import assert from "node:assert/strict";
import { rowScope, parseFilter, selectRows } from "../src/modules/metrics/ranges.js";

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
