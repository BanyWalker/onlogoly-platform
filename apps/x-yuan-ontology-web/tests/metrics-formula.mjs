import { test } from "node:test";
import assert from "node:assert/strict";
import { createEvaluator } from "../src/modules/metrics/formula.js";

const { evaluate } = createEvaluator({
	domains: {},
	optionsFor: () => [],
	descriptionOf: p => p.type,
	numeric: p => ["数值", "整数"].includes(p.type),
	textValue: (_, v) => String(v)
});
const run = (formula, values, fields = {}, options = {}) =>
	evaluate(
		{
			type: "数值",
			formula,
			...options,
			els: Object.keys(values).map(key => ({ key, name: key, type: "数值", many: Array.isArray(values[key]), ...fields[key] }))
		},
		values
	);

test("计算时保留精度，支持安全除法和零分母的显式回退值", () => {
	assert.equal(run("DIVIDE(A-B,A)*100", { A: 8, B: 7 }).v, 12.5);
	assert.equal(run("DIVIDE(A,B)", { A: 8, B: 0 }).v, null);
	assert.equal(run("DIVIDE(A,B,9)", { A: 8, B: 0 }).v, 9);
	assert.ok(run("A/B", { A: 8, B: 0 }).err);
});
test("明细先汇总，配对计算不截断多出的行", () => {
	assert.equal(run("DIVIDE(SUM(A),SUM(B))*100", { A: [2, 1], B: [2, 2] }).v, 75);
	assert.equal(run("WEIGHTEDAVG(A,B)", { A: [2, 8], B: [1, 2] }).v, 6);
	assert.ok(run("WEIGHTEDAVG(A,B)", { A: [2, 8], B: [1] }).err);
	assert.ok(run("A+1", { A: [1, 2] }).err);
});
test("约束结果类型和单位，禁止未知函数及非公式语句", () => {
	assert.ok(run("A/2", { A: 3 }, {}, { type: "整数" }).err);
	assert.ok(run("A+B", { A: 3, B: 2 }, { A: { unit: "米" }, B: { unit: "秒" } }).err);
	for (const s of ["Z+A", "A;return 1", "UNKNOWN(A)", "A.value", "A()"]) assert.ok(run(s, { A: 2 }).err, s);
});
test("支持条件判断、文本和日期", () => {
	assert.equal(run('IF(CONTAINS(A,"a"),1,0)', { A: "abc" }, { A: { type: "文本" } }).v, 1);
	const date = { type: "日期和时间", grain: "day" };
	assert.equal(run("DAYS(A,B)", { A: "2024-02-28", B: "2024-03-01" }, { A: date, B: date }).v, 2);
});
