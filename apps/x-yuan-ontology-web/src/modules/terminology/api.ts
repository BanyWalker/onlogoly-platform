import axios, { AxiosError } from "axios";
import type { ApiFailure, Catalog, DirectoryKind, Domain, Session } from "./types";

const http = axios.create({ timeout: 15000 });
async function request<T>(call: () => Promise<{ data: { data: T } }>): Promise<T> {
	try {
		return (await call()).data.data;
	} catch (error) {
		const e = error as AxiosError<ApiFailure>;
		throw {
			code: e.response?.data?.code ?? "TM_NETWORK_ERROR",
			message:
				e.response?.data?.message ??
				(e.response?.status === 404 ? "当前后端尚未加载术语管理接口，请重启后端后刷新" : "请求失败，请检查网络后重试"),
			field: e.response?.data?.field
		} satisfies ApiFailure;
	}
}
const base = (workspace: string) => `/api/v1/workspaces/${encodeURIComponent(workspace)}/terminology`;
export const terminologyApi = {
	domains: () => request<{ items: Domain[] }>(() => http.get("/api/v1/terminology/domains")),
	session: () => request<Session>(() => http.get("/api/v1/terminology/session")),
	read: (workspace: string) => request<Catalog>(() => http.get(base(workspace))),
	save: (workspace: string, kind: DirectoryKind, id: string, revision: number, body: object) =>
		request<Catalog>(() => {
			const path = `${base(workspace)}/${kind}`;
			const config = { headers: { "If-Match": `"${revision}"` } };
			return id ? http.put(`${path}/${encodeURIComponent(id)}`, body, config) : http.post(path, body, config);
		}),
	remove: (workspace: string, kind: DirectoryKind, id: string, revision: number) =>
		request<Catalog>(() =>
			http.delete(`${base(workspace)}/${kind}/${encodeURIComponent(id)}`, { headers: { "If-Match": `"${revision}"` } })
		)
};
