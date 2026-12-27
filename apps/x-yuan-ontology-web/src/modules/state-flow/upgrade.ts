import type { Model, Expression, Path, Field } from "./model";

// Expand the original progress template into ordinary fields, predicates and updates.
// Only creates an unsaved copy. Historic publications and live activities remain unchanged.
export function expandTemplate(source: Model): Model {
	if (source.formatVersion) throw Error("仅旧版方案需要转换");
	const m: Model = JSON.parse(JSON.stringify(source));
	const unit = m.unit ?? "";
	const measured = m.triggers.some(t => t.quantityField);
	const variable = (binding: string): Expression => ({ kind: "VAR", binding });
	const total = variable("activity.completed"),
		cap = variable("activity.target");
	const num = (name: string, label: string, extra: Partial<Field>): Field => ({
		name,
		label,
		type: "Number",
		unit,
		required: true,
		...extra
	});
	const cmp = (left: Expression, op: string, right: Expression): Expression => ({ kind: "COMPARE", op, left, right });
	const zero: Expression = { kind: "LITERAL", value: 0, dataType: "Number", unit };
	m.formatVersion = 2;
	m.dimension = m.name;
	m.variables = measured ? [num("target", "目标量", { locked: true }), num("completed", "已完成量", { initial: 0 })] : [];
	m.calculations = [];
	delete m.unit;
	const old = m.transitions;
	const paths: Path[] = [];
	for (const t of m.triggers)
		if (t.quantityField) {
			const f = t.fields.find(a => a.name === t.quantityField);
			if (!f) throw Error("请先核对增量字段");
			f.unit = unit;
			m.calculations.push({
				name: "after",
				label: "本次后累计量",
				type: "Number",
				unit,
				trigger: t.code,
				value: { kind: "ADD", left: total, right: variable("event." + t.quantityField) }
			});
		}
	const after = variable("calc.after");
	for (const [i, p] of old.entries()) {
		if (Object.keys(p).some(k => !["guard", "from", "to", "effect", "trigger"].includes(k)))
			throw Error("有无法自动转换的旧版路径字段");
		const t = m.triggers.find(x => x.code === p.trigger);
		const next: Path = { ...p, id: "P" + (i + 1), assign: [], result: "APPLIED", when: { kind: "ALWAYS" } };
		delete next.guard;
		if (p.guard !== "NONE") {
			if (!t?.quantityField || !["BELOW_TARGET", "TARGET_REACHED"].includes(p.guard!)) throw Error("无法转换未识别的旧条件");
			const positive = cmp(variable("event." + t.quantityField), "GT", zero);
			next.when = { kind: "LOGICAL", op: "AND", args: [positive, cmp(after, p.guard === "BELOW_TARGET" ? "LT" : "EQ", cap)] };
			next.assign = [{ field: "completed", value: after }];
		}
		paths.push(next);
	}
	for (const t of m.triggers) delete t.quantityField;
	for (const c of m.cases) {
		if (measured) c.values = { target: c.target };
		let state = m.states.find(s => s.initial)?.code;
		delete c.target;
		for (const step of c.steps) {
			if (step.expected === "APPLIED") {
				const path = paths.find(p => p.trigger === step.trigger && p.from === state && p.to === step.state);
				step.pathId = path?.id;
			}
			if (["EXCESS", "QUANTITY"].includes(step.expected)) step.expected = "UNMATCHED";
			if (measured) step.expectedValues = { completed: step.completed };
			delete step.completed;
			state = step.state;
		}
	}
	m.transitions = paths;
	return JSON.parse(JSON.stringify(m));
}
