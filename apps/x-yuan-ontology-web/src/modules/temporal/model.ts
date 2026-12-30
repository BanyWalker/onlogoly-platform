import { computed, shallowRef, ref } from "vue";
import type { AttributeDef } from "../object-model/types";
import type { FactCatalog } from "../object-fact/types";
import { factApi } from "../object-fact/api";

export const formats = { date: "日期", datetime: "日期和时间", month: "年月", year: "年份" };
export type Format = keyof typeof formats;
interface Definition {
	id: string;
	family: string;
	version: number;
	name: string;
	description: string;
}
export interface TimeField extends Definition {
	format: Format;
}
export interface Plan extends Definition {
	supportsRelation: boolean;
	fields: string[];
	start: string;
	end: string;
}
export type Target = "object" | "relation";
export interface Location {
	target: Target;
	typeId: string;
	attributeId: string;
}
export interface Binding extends Location {
	id: string;
	planId: string;
	scope: string[];
}
export type Values = Record<string, string>;
export interface Entry {
	id: string;
	bindingId: string;
	planId: string;
	value?: unknown;
	times: Values;
	current: boolean;
}
export interface Change {
	action: "capture" | "append" | "times" | "select";
	bindingId: string;
	planId: string;
	entryId?: string;
	times?: Values;
	value?: unknown;
	makeCurrent?: boolean;
}
export interface Log {
	operationId: string;
	operatedBy: string;
	operatedAt: string;
	action?: string;
	area?: string;
	ownerId?: string;
	recordKind: string;
	before?: unknown;
	after?: unknown;
	entries?: unknown[];
}
export interface Library {
	timeZone?: string;
	revision: number;
	fields: TimeField[];
	plans: Plan[];
	bindings: Binding[];
	entries?: Entry[];
	values?: Record<string, unknown>;
	events?: Log[];
}
export const library = shallowRef<Library>({ revision: -1, fields: [], plans: [], bindings: [] });
export const timeError = ref("");
export function message(e: unknown) {
	return (e as Error)?.message || "读取时序配置失败";
}
export function update(data: Library) {
	if (data.revision >= library.value.revision)
		library.value = {
			timeZone: data.timeZone,
			revision: data.revision,
			fields: data.fields,
			plans: data.plans,
			bindings: data.bindings
		};
	timeError.value = "";
}
let loading: Promise<void> | undefined;
export function loadLibrary() {
	if (!loading)
		loading = factApi
			.temporal()
			.then(update)
			.catch(e => {
				timeError.value = message(e);
			})
			.finally(() => {
				loading = undefined;
			});
	return loading;
}
export function latest<T extends Definition>(versions: T[]) {
	const map = new Map<string, T>();
	for (const v of versions) map.set(v.family, v);
	return [...map.values()];
}
export const plans = computed(() => latest(library.value.plans));
export const fields = computed(() => latest(library.value.fields));
export function plan(id?: string) {
	return library.value.plans.find(p => p.id === id);
}
export function field(id: string) {
	return library.value.fields.find(p => p.id === id);
}
export function definitions(id: string) {
	return (plan(id)?.fields || []).map(field).filter((f): f is TimeField => !!f);
}
export function matches(a: Location, b: Location) {
	return a.target === b.target && a.typeId === b.typeId && a.attributeId === b.attributeId;
}
export function binding(a: Location) {
	return library.value.bindings.find(v => matches(v, a));
}
export function enabled(a: AttributeDef, identity?: string[]) {
	return (
		!a.inherited &&
		!a.readOnlyNature &&
		a.dataType !== "Reference" &&
		!a.fieldReference &&
		!identity?.includes(a.id) &&
		!identity?.includes(a.name)
	);
}
export function links(catalog: FactCatalog, target: Target, typeId: string) {
	const type = catalog.types.find(t => t.id === typeId);
	return library.value.bindings.filter(b => {
		if (b.target !== target) return false;
		if (target === "relation") return b.typeId === typeId;
		if (!type || (b.scope.length && !b.scope.includes(typeId))) return false;
		return type.attributes.some(a => a.id === b.attributeId && (a.originTypeId || type.id) === b.typeId);
	});
}
export function fieldFor(catalog: FactCatalog, b: Location) {
	return (
		b.target === "object"
			? catalog.types.find(t => t.id === b.typeId)?.attributes
			: catalog.relations.find(t => t.id === b.typeId)?.recordSchema?.attributes
	)?.find(a => a.id === b.attributeId);
}
export function caption(catalog: FactCatalog, b: Location) {
	const owner = (b.target === "object" ? catalog.types : catalog.relations).find(t => t.id === b.typeId);
	return (owner?.name || b.typeId) + " · " + (b.attributeId ? fieldFor(catalog, b)?.name || b.attributeId : "关系明细");
}
export function changes(drafts: Record<string, Values>): Change[] {
	return Object.entries(drafts).map(([bindingId, times]) => ({
		action: "capture",
		bindingId,
		planId: library.value.bindings.find(b => b.id === bindingId)?.planId || "",
		times
	}));
}

export function cap(d: Plan | TimeField) {
	return d.name + (d.version > 1 ? " · v" + d.version : "");
}
export function mark(p: Plan, id: string) {
	return p.start === id ? "开始时间" : p.end === id ? "结束时间" : "";
}
export function formatName(t: TimeField) {
	return formats[t.format];
}
export function group(l: Location) {
	return l.target === "object" ? "对象属性" : l.attributeId ? "关系属性" : "关系明细";
}
export function timeType(a: AttributeDef) {
	const labels: Record<string, string> = {
		String: "文本",
		Integer: "整数",
		Decimal: "小数",
		Boolean: "布尔",
		Enumeration: "枚举",
		DateTime: "日期和时间",
		Date: "日期",
		Reference: "引用"
	};
	return labels[a.dataType] || a.dataType;
}
export function multi(a: AttributeDef) {
	return a.cardinality?.max !== 1;
}
