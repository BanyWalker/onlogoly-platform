import axios, { type AxiosError } from "axios";
import type {
	FactCatalog,
	FactViolation,
	FactCheck,
	FactCreate,
	FactDetail,
	FactEdit,
	FactError,
	FactGraph,
	FactImport,
	FactList,
	FactRecord,
	FactRole
} from "./types";
import type { RelationRecordContext, RelationRecordDetail } from "./types";
import type { Activity, ActivitySummary } from "../fact-events/activity";

const http = axios.create({ baseURL: "/api/v1/facts", timeout: 30000 });

async function request<T>(call: () => Promise<{ data: { data: T } }>): Promise<T> {
	try {
		return (await call()).data.data;
	} catch (error) {
		const response = (error as AxiosError<FactError>).response?.data;
		throw response?.code
			? response
			: ({
					code: "NETWORK_ERROR",
					message: "对象事实服务暂时无法访问，请检查后端服务后重试",
					details: [],
					retryable: true
				} satisfies FactError);
	}
}
const headers = (role: FactRole, revision?: number) => ({
	"X-Xiyuan-Role": role,
	...(revision === undefined ? {} : { "If-Match": revision })
});

export const factApi = {
	series: () => request<import("../temporal/series").SeriesDirectory>(() => http.get("/temporal", { params: { series: true } })),
	temporal: (ownerId = "", audit = false) =>
		request<import("../temporal/model").Library>(() => http.get("/temporal", {params:{ownerId,audit}})),
	configureTime: (body: unknown, role: FactRole, revision: number) =>
		request<{id: string;revision:number}>(() => http.post("/temporal",body,{headers:headers(role,revision)})),
	activities: (instanceId = "") => request<{revision:number; items: ActivitySummary[]}>(() => http.get("/activities", {params:{instanceId}})),
	activity: (id: string) => request<Activity>(() => http.get("/activities/" + encodeURIComponent(id))),
	startActivity: (body: unknown, role: FactRole, revision: number) =>
		request<Activity>(() => http.post("/activities", body, { headers: headers(role, revision) })),
	registerEvent: (id: string, body: unknown, role: FactRole, revision: number) =>
		request<Activity>(() => http.post("/activities/" + encodeURIComponent(id) + "/events", body, {headers: headers(role, revision)})),
	classify: (body: import("../classification/model").Change, role: FactRole, revision: number) =>
		request<{ revision: number; classificationNodeStats?: import("../classification/model").ClassificationStat[]; classificationDimensions: import("../classification/model").Dimension[] }>(() =>
			http.post("/classifications", body, { headers: headers(role, revision) })
		),
	promote: (id: string, relationTypeRef: string, role: FactRole, revision: number) =>
		request<RelationRecordDetail>(() => http.post('/relation-records/' + encodeURIComponent(id) + '/promote', { relationTypeRef }, { headers: headers(role, revision) })),
	export: () => request<Record<string, unknown>>(() => http.get("/export")),
	relationRecords: (groupId: string, page = 1) => request<{ items: RelationRecordDetail[]; total: number; revision: number }>(() => http.get(`/relation-groups/${encodeURIComponent(groupId)}/records`, { params: { page, pageSize: 50 } })),
	relationRecordHistory: (id: string) => request<{ items: { operatedAt: string; operatedBy: string; recordKind: string; before?: { propertyValues?: Record<string, unknown> }; after?: { propertyValues?: Record<string, unknown> } }[] }>(() => http.get(`/relation-records/${encodeURIComponent(id)}/history`)),
	createRelationRecord: (body: RelationRecordContext & { propertyValues?: Record<string, unknown>; referenceLinks?: Record<string, string[]> }, role: FactRole, revision: number, key: string) =>
		request<RelationRecordDetail>(() => http.post("/relation-records", body, { headers: { ...headers(role, revision), "Idempotency-Key": key } })),
	updateRelationRecord: (id: string, body: { propertyValues?: Record<string, unknown>; referenceLinks?: Record<string, string[]>; unsetProperties?: string[]; temporalChanges?: import("../temporal/model").Change[] }, role: FactRole, revision: number) =>
		request<RelationRecordDetail>(() => http.patch(`/relation-records/${encodeURIComponent(id)}`, body, { headers: headers(role, revision) })),
	deleteRelationRecord: (id: string, role: FactRole, revision: number) => request<{ revision: number; warnings?: FactViolation[] }>(() => http.delete(`/relation-records/${encodeURIComponent(id)}`, { headers: headers(role, revision) })),
	catalog: () => request<FactCatalog>(() => http.get("/object-types")),
	graphIndex: () => request<FactGraph | null>(async () => {
		try {
			return await http.get("/graph/index", { timeout: 60000 });
		} catch (error) {
			if (axios.isAxiosError(error) && error.response?.status === 404) return { data: { data: null } };
			throw error;
		}
	}),
	list: (params: { type?: string; domain?: string; q?: string; mark?: string; dimensionId?: string; termId?: string; page?: number; pageSize?: number; includeSubtypes?: boolean } = {}) =>
		request<FactList>(() => http.get("/instances", { params })),
	graph: (
		params: { types?: string; domains?: string; q?: string; mark?: string; focus?: string; hops?: number; limit?: number; includeSubtypes?: boolean } = {}
	) => request<FactGraph>(() => http.get("/graph", { params })),
	detail: (id: string) => request<FactDetail>(() => http.get(`/instances/${encodeURIComponent(id)}`)),
	create: (body: FactCreate, role: FactRole, revision: number) =>
		request<FactDetail>(() => http.post("/instances", body, { headers: headers(role, revision) })),
	edit: (id: string, body: FactEdit, role: FactRole, revision: number) =>
		request<{ revision: number; warnings?: FactViolation[] }>(() =>
			http.patch(`/instances/${encodeURIComponent(id)}`, body, { headers: headers(role, revision) })
		),
	delete: (id: string, role: FactRole, revision: number) =>
		request<{ revision: number; warnings?: FactViolation[] }>(() =>
			http.delete(`/instances/${encodeURIComponent(id)}`, { headers: headers(role, revision) })
		),
	import: (body: unknown, role: FactRole, revision: number) =>
		request<FactImport>(() => http.post("/import", body, { headers: headers(role, revision) })),
	replace: (body: unknown, role: FactRole, revision: number) =>
		request<FactImport>(() => http.put("/import", body, { headers: headers(role, revision), timeout: 60000 })),
	check: (role: FactRole, revision: number) =>
		request<FactCheck>(() => http.post("/check", {}, { headers: headers(role, revision) })),
	purge: (role: FactRole, revision: number) =>
		request<{ revision: number; warnings?: FactViolation[] }>(() => http.delete("/data", { data: { confirm: true }, headers: headers(role, revision) })),
	batches: (page = 1, dimensionId?: string) =>
		request<{ items: FactRecord[]; total: number }>(() => http.get("/batches", { params: { page, pageSize: 30, dimensionId } }))
};
