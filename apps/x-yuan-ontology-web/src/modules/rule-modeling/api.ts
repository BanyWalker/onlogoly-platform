import axios, { AxiosError } from "axios";
import type { Capabilities, Catalog, Operation, ResourceSummary, RuleBundle, RuleCase, Evidence } from "./types";

const http = axios.create({ baseURL: "/api/v1/rule-model", timeout: 15000 });
async function request<T>(call: () => Promise<{ data: { data: T } }>): Promise<T> {
	try {
		return (await call()).data.data;
	} catch (error) {
		throw toRuleApiError(error);
	}
}
export function toRuleApiError(error: unknown) {
	const failure = error as AxiosError<{ code?: string; message?: string }>;
	const status = failure.response?.status;
	if (
		status === 404 &&
		!failure.response?.data?.code &&
		["/capabilities", "/catalog", "/resources"].includes(failure.config?.url ?? "")
	) {
		return { code: "RULE_BACKEND_NOT_LOADED", message: "当前后端尚未加载规则建模接口，请重启后端后刷新页面。", status };
	}
	return {
		code: failure.response?.data?.code ?? (status ? `HTTP_${status}` : "NETWORK_ERROR"),
		message: failure.response?.data?.message ?? (status === 404 ? "请求的规则资源不存在，请刷新目录后重试。" : failure.message),
		status
	};
}
const path = (key: string) => `/resources/${encodeURIComponent(key)}`;
export const ruleApi = {
	capabilities: () => request<Capabilities>(() => http.get("/capabilities")),
	catalog: () => request<Catalog>(() => http.get("/catalog")),
	list: (params: Record<string, string | number>) =>
		request<{ total: number; items: ResourceSummary[] }>(() => http.get("/resources", { params })),
	create: (resourceKind: string, payload: unknown, requestKey: string) =>
		request<RuleBundle>(() => http.post("/resources", { resourceKind, payload }, { headers: { "Idempotency-Key": requestKey } })),
	bundle: (key: string) => request<RuleBundle>(() => http.get(`${path(key)}/edit-bundle`)),
	save: (key: string, revision: number, payload: unknown) =>
		request<RuleBundle>(() => http.put(`${path(key)}/draft`, { payload }, { headers: { "If-Match": revision } })),
	discard: (key: string, revision: number) =>
		request<RuleBundle>(() => http.delete(`${path(key)}/draft`, { headers: { "If-Match": revision } })),
	remove: (key: string, revision: number) => request(() => http.delete(path(key), { headers: { "If-Match": revision } })),
	saveCase: (key: string, payload: unknown, item?: RuleCase) =>
		request<RuleCase>(() =>
			item
				? http.put(`${path(key)}/cases/${item.caseKey}`, { payload }, { headers: { "If-Match": item.revision } })
				: http.post(`${path(key)}/cases`, { payload })
		),
	selectCase: (key: string, item: RuleCase, selected: boolean, reason: string) =>
		request<RuleCase>(() =>
			http.put(
				`${path(key)}/cases/${item.caseKey}/selection`,
				{ selected, reason },
				{ headers: { "If-Match": item.selectionRevision ?? 1 } }
			)
		),
	saveEvidence: (key: string, payload: unknown, item?: Evidence) =>
		request<Evidence>(() =>
			item
				? http.put(`${path(key)}/evidence/${item.evidenceKey}`, { payload }, { headers: { "If-Match": item.revision } })
				: http.post(`${path(key)}/evidence`, { payload })
		),
	review: (key: string, targetVersion: string, verdict: string, comment: string, caseKey?: string) =>
		request(() => http.post(`${path(key)}${caseKey ? `/cases/${caseKey}` : ""}/reviews`, { targetVersion, verdict, comment })),
	publish: (bundle: RuleBundle, requestKey: string) =>
		request<Operation>(() =>
			http.post(
				`${path(bundle.resourceKey)}/publications`,
				{ candidateToken: bundle.candidateToken },
				{ headers: { "If-Match": bundle.generation, "Idempotency-Key": requestKey }, timeout: 10000 }
			)
		),
	operation: (requestKey: string) =>
		request<Operation>(() => http.get(`/publication-requests/${encodeURIComponent(requestKey)}`, { timeout: 10000 }))
};
