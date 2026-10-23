import type { Expression, RulePayload, CasePayload } from "./types";
export const categories: Record<string, string> = {
	Constraint: "约束规则",
	Decision: "决策规则",
	Classification: "分类规则",
	Eligibility: "资格规则"
};
export const categoryHelp: Record<string, string> = {
	Constraint: "判断对象是否满足业务约束。",
	Decision: "按例外、普通分支的次序选择业务结论。",
	Classification: "根据条件分配一个或多个类别。",
	Eligibility: "通过准入与排除条件判断是否具备资格。"
};
export const uid = () => crypto.randomUUID();
export const group = (): Expression => ({ nodeId: uid(), kind: "LOGICAL", op: "AND", args: [] });
export const predicate = (): Expression => ({
	nodeId: uid(),
	kind: "COMPARE",
	op: "EQ",
	left: { nodeId: uid(), kind: "VAR", binding: "" },
	right: { nodeId: uid(), kind: "LITERAL", dataType: "String", value: "" }
});
export function blankConfig(category: string): RulePayload["categoryConfig"] {
	if (category === "Constraint") return { targetInputKey: "", location: "OBJECT", assertion: group(), violationDescription: "" };
	if (category === "Decision") return { steps: [], conclusions: [], defaultRef: "" };
	if (category === "Classification")
		return {
			steps: [],
			categorySource: { kind: "CUSTOM" },
			customCategories: [],
			policy: "SINGLE_FIRST",
			unmatchedOutcome: "UNCLASSIFIED"
		};
	return { activityRef: "", admission: group(), exclusions: [] };
}
export function blankRule(kind: string, category = "Decision"): RulePayload {
	return {
		meta: { id: "", name: "", domainId: "", description: "" },
		category,
		common: { inputs: [], parameters: [], unknownPolicy: "TRI_STATE_V1" },
		categoryConfig: blankConfig(category),
		...(kind === "RULESET" ? { compositionType: "UNORDERED", members: [], orderEdges: [] } : {})
	};
}
export function blankCase(rule: RulePayload, reviewer: string): CasePayload {
	const inputBindings: CasePayload["observations"]["inputBindings"] = {},
		inputKnowledge: Record<string, string> = {},
		inputCompleteness: Record<string, string> = {};
	for (const input of rule.common.inputs) {
		inputKnowledge[input.inputKey] = "NOT_PROVIDED";
		if (input.mode === "MANY") inputCompleteness[input.inputKey] = "UNKNOWN";
		inputBindings[input.inputKey] =
			input.kind === "OBJECT"
				? input.mode === "MANY"
					? []
					: {
							objectTypeRef: { ownerKey: input.typeRef?.ownerKey ?? "", ownerRevision: input.typeRef?.ownerRevision ?? 0 },
							properties: {}
						}
				: "";
	}
	return {
		title: "",
		kind: "BUSINESS",
		type: "POSITIVE",
		reviewerKey: reviewer,
		evidenceRefs: [],
		coverageTargets: [],
		observations: { inputBindings, inputKnowledge, inputCompleteness },
		expected: { inputStatus: "VALID", applicability: "APPLICABLE", judgmentStatus: "DETERMINED", outcome: "" }
	};
}
export function isRulePayload(value: unknown): value is RulePayload {
	if (!value || typeof value !== "object") return false;
	const candidate = value as Partial<RulePayload>;
	return (
		!!candidate.meta &&
		typeof candidate.meta === "object" &&
		!!candidate.common &&
		typeof candidate.common === "object" &&
		Array.isArray(candidate.common.inputs) &&
		candidate.common.inputs.every(i => !!i && typeof i === "object") &&
		Array.isArray(candidate.common.parameters) &&
		candidate.common.parameters.every(p => !!p && typeof p === "object" && Array.isArray(p.evidenceRefs)) &&
		!!candidate.categoryConfig &&
		typeof candidate.categoryConfig === "object" &&
		[
			candidate.categoryConfig.steps,
			candidate.categoryConfig.conclusions,
			candidate.categoryConfig.customCategories,
			candidate.categoryConfig.exclusions
		].every(v => v === undefined || Array.isArray(v)) &&
		(candidate.categoryConfig.steps ?? []).every(
			step => !!step && typeof step === "object" && !!step.when && typeof step.when === "object"
		) &&
		(candidate.categoryConfig.conclusions ?? []).every(result => !!result && typeof result === "object") &&
		(candidate.categoryConfig.customCategories ?? []).every(result => !!result && typeof result === "object") &&
		(candidate.categoryConfig.exclusions ?? []).every(expression => !!expression && typeof expression === "object") &&
		(candidate.members === undefined || Array.isArray(candidate.members))
	);
}
export function isCasePayload(value: unknown): value is CasePayload {
	if (!value || typeof value !== "object") return false;
	const p = value as Partial<CasePayload>;
	return (
		!!p.observations &&
		!!p.observations.inputBindings &&
		!!p.observations.inputKnowledge &&
		!!p.observations.inputCompleteness &&
		!!p.expected &&
		Array.isArray(p.evidenceRefs) &&
		p.evidenceRefs.every(ref => !!ref && typeof ref === "object") &&
		Array.isArray(p.coverageTargets) &&
		p.coverageTargets.every(ref => !!ref && typeof ref === "object")
	);
}
export function formatTime(value: string) {
	return value
		? new Intl.DateTimeFormat("zh-CN", { dateStyle: "short", timeStyle: "short", timeZone: "Asia/Shanghai" }).format(
				new Date(value)
			)
		: "";
}

export function expectedResultLabel(rule: RulePayload | undefined, payload: CasePayload | undefined): string {
	const expected = payload?.expected;
	if (!expected) return "待补充";
	if (expected.inputStatus === "INVALID") return "输入非法";
	if (expected.inputStatus === "INCOMPLETE") return "输入不完整";
	if (expected.applicability === "NOT_APPLICABLE" || expected.judgmentStatus === "NOT_APPLICABLE") return "不适用";
	if (expected.applicability === "UNKNOWN" || expected.judgmentStatus === "NEED_REVIEW") return "需复核";
	if (payload?.kind === "INPUT_VALIDATION") return expected.inputStatus === "VALID" ? "输入有效" : "待补充";
	const names: Record<string, string> = {
		SATISFIED: "满足约束",
		VIOLATED: "违反约束",
		ELIGIBLE: "具备资格",
		NOT_ELIGIBLE: "不具备资格",
		UNCLASSIFIED: "未分类"
	};
	const results = [...(rule?.categoryConfig.conclusions ?? []), ...(rule?.categoryConfig.customCategories ?? [])];
	const label = (key: string) =>
		results.find(result => (result.conclusionKey || result.categoryKey) === key)?.name || names[key] || key;
	if (Array.isArray(expected.outcome)) return expected.outcome.length ? expected.outcome.map(label).join("、") : "未分类";
	return typeof expected.outcome === "string" && expected.outcome ? label(expected.outcome) : "待补充";
}
