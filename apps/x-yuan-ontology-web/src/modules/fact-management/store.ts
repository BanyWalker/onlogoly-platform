import { shallowRef, ref, computed } from "vue";
import { defineStore } from "pinia";
import axios from "axios";
import { ElMessage } from "element-plus";
import { useObjectFactStore } from "@/modules/object-fact/store";
import type { Snapshot, Result, Lead, Doc, Values, Attr, Operation } from "./types";

export const endpoint = "/api/v1/facts/provenance";
export const actions: Record<string, string> = {
	manual: "手工录入",
	receive: "自动接收",
	source: "接收资料",
	register: "登记为线索",
	reject: "不予登记",
	restore: "恢复待处理",
	reason: "修改原因",
	commit: "核实提交",
	draft: "暂存草稿",
	check: "重新核验"
};
export const useDesk = defineStore("fact-management", () => {
	const facts = useObjectFactStore();
	const snapshot = shallowRef<Snapshot>();
	const saving = ref(false);
	const writable = computed(() => facts.writable);
	const headers = () => ({ "X-Xiyuan-Role": facts.role });
	async function load() {
		const { data } = await axios.get<{ data: Snapshot }>(endpoint, { headers: headers(), timeout: 30000 });
		if (!data.data?.provenance) throw new Error("未能读取事实管理数据");
		snapshot.value = data.data;
	}
	async function submit(body: Values, preview = false, file?: File): Promise<Result | undefined> {
		if (saving.value || !snapshot.value || !writable.value) return;
		saving.value = true;
		try {
			const { revision, modelVersion } = snapshot.value;
			const form = new FormData();
			if (file) {
				form.append("file", file);
				form.append("title", String(body.title));
				form.append("text", String(body.text || ""));
			}
			const { data } = await axios.post<{ data: Result }>(
				endpoint + (file ? "/attachments" : ""),
				file ? form : { ...body, modelVersion },
				{ params: { preview }, headers: { ...headers(), "If-Match": String(revision) } }
			);
			if (!preview)
				try {
					await load();
				} catch {
					ElMessage.warning("已保存，列表更新失败，请刷新后查看");
				}
			return data.data;
		} catch (e) {
			const res = axios.isAxiosError(e) ? e.response?.data : undefined;
			ElMessage.error([res?.message, res?.details?.[0]?.message].filter(Boolean).join(" · ") || "提交失败，请检查服务连接后重试");
		} finally {
			saving.value = false;
		}
	}
	return { snapshot, load, submit, writable, saving };
});
export const view = () => useDesk().snapshot!;
export const cfg = () => view().profile;
export const clock = () => view().temporal;
export const objects = computed(() => new Map(view().types.map(a => [a.id, a])));
export const rels = computed(() => new Map(view().relationTypes.map(a => [a.id, a])));
export const nodes = computed(() => new Map(view().instances.map(a => [a.instanceId, a])));
export const person = (id: string) => nodes.value.get(id)?.displayName || id;
export const who = (lead: Lead, id: string) => lead.news.find(n => n.id === id)?.name || person(id);
export const inbox = computed(() =>
	Object.values(view().provenance.tasks).sort((a, b) => (b.at || "").localeCompare(a.at || ""))
);
export const state = (l: Lead) => (l.closed ? "已完成" : l.saved ? "处理中" : "待处理");
export const numPending = (l: Lead) => l.news.length + l.items.filter(i => !i.done && (i.skip || i.kind !== "unmatched")).length;
export const linkedTo = (id: string) => inbox.value.filter(l => l.sources.includes(id));
export const linkedFacts = (id: string) =>
	inbox.value.filter(l => l.items.some(i => i.target === id) || l.created.some(x => x.record === id));
export const eventsOf = (id: string): Operation[] =>
	(view().provenance.journal?.[id] || []).map(o => ({ ...o, action: actions[o.action] || o.action }));
export const docState = (id: string) => (linkedTo(id).length ? "已登记" : eventsOf(id).at(-1)?.state || "待处理");
export const docReason = (id: string) => (docState(id) === "不予登记" ? eventsOf(id).at(-1)?.reason || "" : "");
export const docs = computed<Doc[]>(() => {
	const documents = view().documents;
	if (documents)
		return Object.entries(documents).map(([id, d]) => {
			// Imported display names may already have a short prefix. Never expose storage ids as document numbers.
			const prefix = d.name.match(/^([A-Za-z]+[A-Za-z0-9_-]*) · /)?.[1];
			return { ...d, id, code: prefix || "" };
		});
	const keys = cfg().sourceMap || {},
		rules = clock()?.seriesRules;
	const types = [...(rules?.types.sourceIds || []), cfg().sourceType];
	return view()
		.instances.filter(i => types.includes(i.objectTypeRef))
		.map(i => {
			const get = (key: string) => String(i.propertyValues?.[keys[key]] || "");
			return {
				id: i.instanceId,
				name: i.displayName,
				code: get("code") || i.instanceId,
				day: get("day") || String(i.propertyValues?.[rules?.sourceDate || ""] || ""),
				publisher: get("publisher"),
				url: get("url")
			};
		});
});
export const papers = computed(() => new Map(docs.value.map(d => [d.id, d])));
export const dname = (id: string) => papers.value.get(id)?.name || id;
export const dcode = (id: string) => papers.value.get(id)?.code || dname(id);
export const titleOf = (d: Doc) => (d.name.startsWith(d.code + " · ") ? d.name.slice(d.code.length + 3) : d.name);
export function domain(d?: Doc) {
	try {
		return new URL(d?.url || "").hostname;
	} catch {
		return "";
	}
}
export function docURL(d?: Doc, loc = "") {
	const page = loc.match(/第\s*(\d+)\s*页/)?.[1];
	return d && /^https?:\/\//i.test(d.url) ? d.url + (page && !d.url.includes("#") ? "#page=" + page : "") : "";
}
export const subjects = computed(() =>
	view()
		.instances.filter(i => !papers.value.has(i.instanceId) && i.objectTypeRef !== clock()?.seriesRules?.metricType)
		.map(i => ({
			id: i.instanceId,
			name: i.displayName,
			type: i.objectTypeRef,
			info: String(
				i.propertyValues?.[objects.value.get(i.objectTypeRef)?.attributes.find(a => a.id === cfg().primaryName)?.name || ""] || ""
			)
		}))
);
export const dateText = (s: string) => (s ? new Date(s).toLocaleString("zh-CN", { hour12: false }) : "");
export const uid = () =>
	crypto.randomUUID?.() || Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, "0")).join("");
export const ratio = (unit?: string) => !!unit && cfg().ratioUnits?.includes(unit);
export const multiple = (a?: Attr) => a?.multiple || (a?.cardinality && (a.cardinality.max === null || a.cardinality.max !== 1));
export const numeric = (a?: Attr) => /^(decimal|integer|double|number|float|long)$/i.test(a?.dataType || "");
export function display(raw: unknown, unit?: string): string {
	if (raw == null) return "—";
	if (Array.isArray(raw)) return raw.map(v => display(v)).join("、");
	if (typeof raw === "object")
		return Object.entries(raw)
			.map(([k, v]) => k + " " + display(v))
			.join(" · ");
	if (typeof raw === "boolean") return raw ? "是" : "否";
	if (ratio(unit) && Number.isFinite(Number(raw)))
		return (Number(raw) * 100).toLocaleString("zh-CN", { maximumFractionDigits: 10 }) + "%";
	const value =
		typeof raw === "number" || (unit && /^-?\d+(\.\d+)?$/.test(String(raw)))
			? String(raw).replace(/^-?\d+/, x => x.replace(/\B(?=(\d{3})+(?!\d))/g, ","))
			: String(raw);
	return value + (unit ? " " + unit : "");
}
export function inputValue(raw: unknown, a?: Attr) {
	return Array.isArray(raw)
		? raw.join("、")
		: raw == null
			? ""
			: ratio(a?.unit)
				? String(Number((Number(raw) * 100).toPrecision(14)))
				: String(raw);
}
// Series endpoints accept decimal strings. Do not round the source amount through a JS number.
export function seriesValue(s: string, a?: Attr): string {
	const raw = s.trim().replaceAll(",", "");
	if (!/^-?\d+(\.\d+)?$/.test(raw)) throw new Error("请填写有效数值");
	if (!ratio(a?.unit)) return raw;
	const [whole, fraction = ""] = raw.replace(/^-/, "").split(".");
	const padded = whole.padStart(3, "0");
	return (raw.startsWith("-") ? "-" : "") + padded.slice(0, -2) + "." + padded.slice(-2) + fraction;
}
export function typed(s: string, a?: Attr): unknown {
	const value = s.trim();
	if (multiple(a))
		return value
			.split(/[、\n]/)
			.map(x => x.trim())
			.filter(Boolean)
			.map(v => typed(v, { ...a!, multiple: false, cardinality: { max: 1 } }));
	if (numeric(a)) {
		const n = Number(value.replaceAll(",", ""));
		if (!Number.isFinite(n) || !value) throw new Error("请填写有效数值");
		return ratio(a?.unit) ? Number((n / 100).toPrecision(14)) : n;
	}
	if (a?.dataType === "Boolean") return value === "true";
	return value;
}
