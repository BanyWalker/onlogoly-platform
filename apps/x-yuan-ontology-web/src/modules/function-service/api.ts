import axios, { AxiosError } from "axios";
import type {
	Candidate,
	FunctionApiError,
	FunctionBundle,
	FunctionCase,
	FunctionDraft,
	FunctionSession,
	FunctionSummary,
	Revision
} from "./types";

const http = axios.create({ timeout: 15000 });
let workspaceId = "";
const base = () => `/api/v1/workspaces/${encodeURIComponent(workspaceId)}/functions`;
const path = (id: string) => `${base()}/${encodeURIComponent(id)}`;
async function request<T>(call: () => Promise<{ data: { data: T } }>): Promise<T> {
	try {
		return (await call()).data.data;
	} catch (error) {
		const e = error as AxiosError<FunctionApiError>;
		throw {
			code: e.response?.data?.code ?? "FS_NETWORK_ERROR",
			status: e.response?.status,
			message:
				e.response?.data?.message ?? (e.response?.status === 404 ? "当前后端未加载函数服务接口，请重启后端后刷新" : e.message),
			details: e.response?.data?.details
		} satisfies FunctionApiError;
	}
}
export const functionApi = {
	async session() {
		const value = await request<FunctionSession>(() => http.get("/api/v1/function-service/session"));
		workspaceId = value.workspaceId;
		return value;
	},
	list: (params: Record<string, string | number>) =>
		request<{ total: number; items: FunctionSummary[] }>(() => http.get(base(), { params })),
	get: (id: string) => request<FunctionBundle>(() => http.get(path(id))),
	create: () => request<FunctionBundle>(() => http.post(base(), {})),
	save: (id: string, revision: number, draft: FunctionDraft) =>
		request<FunctionBundle>(() => http.put(`${path(id)}/draft`, draft, { headers: { "If-Match": revision } })),
	copy: (id: string, revision: number) =>
		request<FunctionBundle>(() => http.post(`${path(id)}/copies`, {}, { headers: { "If-Match": revision } })),
	revisions: (id: string) => request<Revision[]>(() => http.get(`${path(id)}/revisions`)),
	candidate: (id: string, draftRevision: number) =>
		request<Candidate>(() => http.post(`${path(id)}/candidates`, { draftRevision })),
	check: (id: string, candidateId: string) =>
		request<Candidate>(() => http.post(`${path(id)}/candidates/${encodeURIComponent(candidateId)}/checks`)),
	saveCase: (id: string, body: Omit<FunctionCase, "id" | "functionId" | "revision" | "createdAt">, item?: FunctionCase) =>
		request<FunctionCase>(() =>
			item
				? http.put(`${path(id)}/cases/${encodeURIComponent(item.id)}`, body, { headers: { "If-Match": item.revision } })
				: http.post(`${path(id)}/cases`, body)
		),
	deleteCase: (id: string, item: FunctionCase) =>
		request(() => http.delete(`${path(id)}/cases/${encodeURIComponent(item.id)}`, { headers: { "If-Match": item.revision } })),
	archive: (id: string, revision: number) =>
		request(() => http.post(`${path(id)}/archive`, {}, { headers: { "If-Match": revision } })),
	remove: (id: string, revision: number) => request(() => http.delete(path(id), { headers: { "If-Match": revision } })),
	references: (id: string) => request<{ id: string; name: string; type: string }[]>(() => http.get(`${path(id)}/references`))
};
