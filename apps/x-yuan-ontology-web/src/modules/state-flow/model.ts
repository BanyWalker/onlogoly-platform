export interface State {
	code: string;
	label: string;
	initial?: boolean;
	final?: boolean;
}
export type Scalar = number | boolean | string;
export type Values = Record<string, Scalar | undefined>;
export interface Expression {
	kind: string;
	op?: string;
	args?: Expression[];
	binding?: string;
	value?: Scalar;
	dataType?: string;
	unit?: string;
	left?: Expression;
	right?: Expression;
	ref?: string;
	result?: string;
	inputs?: Record<string, Expression>;
}
export interface Rule {
	ref: string;
	name: string;
	inputs: { inputKey: string; name: string; dataType: string; unit?: string }[];
	conclusions: { name: string; conclusionKey: string }[];
}
export interface Calculation {
	name: string;
	label: string;
	trigger: string;
	type: string;
	unit?: string;
	value: Expression;
}
export interface Field {
	unit?: string;
	locked?: boolean;
	initial?: Scalar;
	options?: string[];
	name: string;
	label?: string;
	type: string;
	required: boolean;
	equals?: string;
}
export interface Trigger {
	code: string;
	name: string;
	kind: "EVENT" | "REQUEST";
	source: string;
	quantityField?: string;
	recordOnly?: boolean;
	fields: Field[];
}
export interface Path {
	from: string;
	trigger: string;
	guard?: string;
	id?: string;
	when?: Expression;
	result?: string;
	assign?: { field: string; value: Expression }[];
	emit?: string;
	to: string;
	effect: string;
}
export interface Input {
	intakeOnly?: boolean;
	receiptSeq?: number;
	trigger: string;
	source?: string;
	eventId: string;
	occurredAt: string;
	knownAt?: string;
	evidence: string;
	payload: Record<string, string | number | boolean | undefined>;
}
export interface Step extends Input {
	expected: string;
	pathId?: string;
	expectedValues?: Values;
	state: string;
	completed?: number;
}
export interface Sample {
	values?: Values;
	name: string;
	target?: number;
	steps: Step[];
}
export interface Model {
	formatVersion?: number;
	dimension?: string;
	variables?: Field[];
	calculations?: Calculation[];
	name: string;
	code: string;
	scope: string;
	goal: string;
	owner: string;
	unit?: string;
	states: State[];
	triggers: Trigger[];
	transitions: Path[];
	cases: Sample[];
}
export interface Decision {
	pathId?: string;
	from?: string;
	to?: string;
	values?: Values;
	updates?: Values;
	emitted?: string;
	previewToken?: string;
	branches?: {
		id: string;
		effect: string;
		truth: string;
		tests?: {
			op: string;
			left?: string;
			right?: string;
			a?: Scalar;
			b?: Scalar;
			unit?: string;
			truth: string;
			rule?: string;
			name?: string;
			actual?: string;
		}[];
	}[];
}
export interface Check extends Decision {
	passed: boolean;
	outcome: string;
	message: string;
	state: string;
	completed: number;
}
export interface Report {
	coverage?: { total: number; hit: number; missed: string[]; missingNegative: string[] };
	passed: boolean;
	issues: string[];
	results: { name: string; passed: boolean; checks: Check[] }[];
}
interface Signature {
	actor: string;
	at: string;
	digest: string;
}
export interface Release extends Signature {
	definition: Model;
	revision: number;
	review: Signature;
	report: Report;
}
export interface Flow {
	id: string;
	draft: Model;
	revision: number;
	publications: Release[];
	review?: Signature;
	updatedBy: string;
	updatedAt: string;
}
export interface Entry extends Decision {
	appliesTo?: number;
	seq: number;
	input: Input;
	from: string;
	to: string;
	guard?: string;
	outcome: string;
	message: string;
	actor: string;
	recordedAt: string;
	completed: number;
	quantity?: number;
	resolution?: { note: string; actor: string; at: string };
}
export interface Run {
	values?: Values;
	id: string;
	revision: number;
	flowId: string;
	version: number;
	subject: string;
	participants: string;
	goal: string;
	state: string;
	terminal: boolean;
	target?: number;
	completed: number;
	startedAt: string;
	startedBy: string;
	createdAt: string;
	entries: Entry[];
}
export interface Catalog {
	rules?: Rule[];
	flows: Flow[];
	runs: Run[];
	examples: Model[];
	warnings: string[];
}
export const outcomes: Record<string, string> = {
	APPLIED: "已应用",
	RECEIVED: "已收件",
	RECORDED: "仅记录",
	REVIEW: "转人工复核",
	DENIED: "已拒绝",
	UNMATCHED: "条件不成立",
	UNKNOWN: "依据不足",
	AMBIGUOUS: "路径冲突",
	ERROR: "求值失败",
	DUPLICATE: "原文重发",
	CONFLICT: "同号冲突",
	SOURCE: "来源不符",
	EVIDENCE: "缺少依据",
	TIME: "时间无效",
	LATE: "迟到",
	TERMINAL: "终态拒绝",
	PATH: "路径无效",
	FIELD: "载荷不符",
	QUANTITY: "增量无效",
	EXCESS: "超出目标"
};
export const guards: Record<string, string> = { NONE: "不累计", BELOW_TARGET: "累计 < 目标", TARGET_REACHED: "累计 = 目标" };
export const clone = <T>(data: T): T => JSON.parse(JSON.stringify(data));
export const stateName = (model: Model, code: string) => model.states.find(s => s.code === code)?.label || code;
export const triggerOf = (model: Model, code: string) => model.triggers.find(t => t.code === code);
export const measured = (model: Model) => model.triggers.some(t => t.quantityField);
export const pending = (entry: Entry) =>
	!["APPLIED", "RECORDED", "DENIED", "RECEIVED", "DUPLICATE"].includes(entry.outcome) && !entry.resolution;
export const time = (value: string) => new Date(value).toLocaleString("zh-CN", { hour12: false });
export function download(data: unknown, name: string) {
	const link = document.createElement("a");
	link.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
	link.download = name + ".json";
	link.click();
	setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
export function emptyModel(): Model {
	return {
		name: "",
		code: "",
		scope: "",
		owner: "",
		goal: "",
		formatVersion: 2,
		dimension: "",
		variables: [],
		calculations: [],
		states: [
			{ code: "START", label: "开始", initial: true },
			{ code: "END", label: "结束", final: true }
		],
		triggers: [],
		transitions: [],
		cases: []
	};
}
export function newInput(t?: Trigger): Input {
	return {
		trigger: t?.code ?? "",
		source: t?.source ?? "",
		eventId: "",
		occurredAt: new Date().toISOString(),
		evidence: "",
		payload: {}
	};
}
export function asModel(value: Model) {
	const rows = (a: unknown[]) => Array.isArray(a) && a.every(x => x && typeof x === "object" && !Array.isArray(x));
	if (
		!value ||
		![value.states, value.triggers, value.transitions, value.cases].every(rows) ||
		(value.formatVersion !== undefined &&
			(value.formatVersion !== 2 ||
				!rows(value.variables!) ||
				!rows(value.calculations!) ||
				!value.transitions.every(p => p.when?.kind && rows(p.assign!)))) ||
		!value.triggers.every(t => rows(t.fields)) ||
		!value.cases.every(
			c => rows(c.steps) && c.steps.every(s => s.payload && typeof s.payload === "object" && !Array.isArray(s.payload))
		)
	)
		throw new Error("请使用流转定义 JSON，检查状态、触发字段、路径及案例步骤。");
	return value;
}
