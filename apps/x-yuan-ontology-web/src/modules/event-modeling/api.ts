import axios, { AxiosError } from "axios";
import type {
	BusinessCase,
	Capabilities,
	Definition,
	EventResource,
	ModelObject,
	Report,
	SandboxResult,
	SandboxSession
} from "./types";

const http = axios.create({ baseURL: "/api/v1/event-model", timeout: 15000 });
export class EventApiError extends Error {
	constructor(
		message: string,
		public status?: number
	) {
		super(message);
	}
}
export async function request<T>(call: () => Promise<{ data: { data: T } }>): Promise<T> {
	try {
		return (await call()).data.data;
	} catch (error) {
		const failure = error as AxiosError<{ message?: string; code?: string }>;
		throw new EventApiError(
			failure.response?.data?.message ??
				(failure.response?.status === 404 ? "后端尚未加载事件接口，请重启后端后刷新。" : failure.message),
			failure.response?.status
		);
	}
}
const resourcePath = (key: string) => `/resources/${encodeURIComponent(key)}`;
export const newOperationKey = () => `evt-${crypto.randomUUID()}`;
export const eventApi = {
	capabilities: () => request<Capabilities>(() => http.get("/capabilities")),
	catalog: () => request<{ objects: ModelObject[] }>(() => http.get("/catalog")),
	list: () => request<{ items: EventResource[] }>(() => http.get("/resources")),
	check: (resource: EventResource) =>
		request<Report>(() =>
			http.get(resourcePath(resource.resourceKey) + "/check", { headers: { "If-Match": resource.revision } })
		),
	bundle: (key: string) => request<EventResource>(() => http.get(resourcePath(key))),
	create: (kind: string, payload: Definition, key: string) =>
		request<EventResource>(() => http.post("/resources", { kind, payload }, { headers: { "Idempotency-Key": key } })),
	save: (resource: EventResource, payload: Definition, cases: BusinessCase[]) =>
		request<EventResource>(() =>
			http.put(`${resourcePath(resource.resourceKey)}/draft`, { payload, cases }, { headers: { "If-Match": resource.revision } })
		),
	review: (resource: EventResource) =>
		request<EventResource>(() =>
			http.post(
				`${resourcePath(resource.resourceKey)}/reviews`,
				{ token: resource.reviewToken },
				{ headers: { "If-Match": resource.revision } }
			)
		),
	publish: (resource: EventResource, key: string) =>
		request<{ state: string; report: Report }>(() =>
			http.post(
				`${resourcePath(resource.resourceKey)}/publications`,
				{},
				{ headers: { "If-Match": resource.revision, "Idempotency-Key": key } }
			)
		),
	operation: (key: string) =>
		request<{ state: string; report: Report }>(() => http.get(`/operations/${encodeURIComponent(key)}`)),
	remove: (resource: EventResource) =>
		request(() => http.delete(resourcePath(resource.resourceKey), { headers: { "If-Match": resource.revision } })),
	createSandbox: (scenario: string) => request<SandboxSession>(() => http.post("/sandboxes", { scenario })),
	sandbox: (id: string) => request<SandboxSession>(() => http.get(`/sandboxes/${encodeURIComponent(id)}`)),
	command: (session: SandboxSession, body: Record<string, unknown>, key: string) =>
		request<SandboxResult>(() =>
			http.post(`/sandboxes/${encodeURIComponent(session.id)}/commands`, body, {
				headers: { "If-Match": session.revision, "Idempotency-Key": key }
			})
		)
};
