import type { Expression, Model, Path, Rule, Field, Scalar } from "./model";
export const operators: Record<string, string> = {
	EQ: "等于",
	NE: "不等于",
	LT: "小于",
	LE: "小于等于",
	GT: "大于",
	GE: "大于等于"
};
export const actions: Record<string, string> = {
	APPLIED: "应用变更",
	RECORDED: "仅记录",
	REVIEW: "转人工复核",
	DENIED: "拒绝请求"
};
export const logic: Record<string, string> = { AND: "全部满足", OR: "任一满足", NOT: "取反" };
export const labels: Record<string, string> = { TRUE: "成立", FALSE: "不成立", UNKNOWN: "未知", SKIPPED: "未采用" };
export const scalar = (v: Scalar | undefined) => (v === undefined ? "未知" : v === true ? "是" : v === false ? "否" : String(v));
export const fieldTypes: Record<string, string> = { Number: "数值", String: "文本", Boolean: "布尔", DateTime: "日期时间" };
export const variable = (binding: string): Expression => ({ kind: "VAR", binding });
export const literal = (f?: Pick<Field, "type" | "unit">): Expression => ({
	kind: "LITERAL",
	dataType: f?.type || "String",
	unit: f?.unit || "",
	value: f?.type === "Boolean" ? true : f?.type === "Number" ? 0 : undefined
});
export function sources(m: Model, trigger: string, limit?: number): Field[] {
	const source = (
		kind: string,
		label: string,
		f: { name: string; label?: string; type: string; unit?: string; options?: string[] }
	): Field => ({
		name: kind + "." + f.name,
		label: label + " · " + (f.label || f.name),
		unit: f.unit,
		type: f.type,
		options: f.options,
		required: false
	});
	return [
		...(m.triggers.find(t => t.code === trigger)?.fields ?? []).map(f => source("event", "触发", f)),
		...(m.variables ?? []).map(f => source("activity", "活动", f)),
		...(m.calculations ?? [])
			.filter((f, i) => (limit === undefined || i < limit) && (!f.trigger || f.trigger === trigger))
			.map(f => source("calc", "计算", f)),
		source("time", "时间", { name: "occurredAt", label: "发生", type: "DateTime" }),
		source("time", "时间", { name: "knownAt", label: "可知", type: "DateTime" })
	];
}
export function comparison(fields: Field[]): Expression {
	return { kind: "COMPARE", left: variable(fields[0]?.name || ""), op: "EQ", right: literal(fields[0]) };
}
export function showExpr(x: Expression | undefined, fields: Field[], rules: Rule[] = []): string {
	if (!x) return "未配置";
	switch (x.kind) {
		case "ALWAYS":
			return "无附加条件";
		case "ELSE":
			return "其余已知情况";
		case "VAR":
			return fields.find(f => f.name === x.binding)?.label || x.binding || "未绑定";
		case "LITERAL":
			return scalar(x.value) + (x.unit || "");
		case "LOGICAL":
			return (
				(x.op === "NOT" ? "非" : "") +
				"(" +
				x.args?.map(a => showExpr(a, fields, rules)).join(x.op === "OR" ? " 或 " : " 且 ") +
				")"
			);
		case "RULE": {
			const r = rules.find(a => a.ref === x.ref);
			return (
				(r?.name || "规则") +
				" r" +
				(x.ref?.split("@")[1] || "?") +
				" = " +
				(r?.conclusions.find(c => c.conclusionKey === x.result)?.name || "未选择")
			);
		}
		case "COMPARE":
		case "ADD":
		case "SUBTRACT":
			return (
				showExpr(x.left, fields, rules) +
				" " +
				(x.kind === "ADD" ? "+" : x.kind === "SUBTRACT" ? "−" : operators[x.op || ""]) +
				" " +
				showExpr(x.right, fields, rules)
			);
		default:
			return "未支持的表达式";
	}
}
export const summary = (m: Model, p: Path, rules: Rule[] = []) => showExpr(p.when, sources(m, p.trigger), rules);
export const makeField = (): Field => ({ name: "", label: "", type: "String", required: true });
export const initValues = (m: Model) =>
	Object.fromEntries((m.variables ?? []).filter(f => f.initial != null).map(f => [f.name, f.initial]));
