import axios, { AxiosError } from "axios";

import type {
	ScenarioBundle,
	ScenarioDefinition,
	ScenarioListResponse,
	ScenarioRelease,
	ScenarioRun,
	ScenarioTrialResult,
	ScenarioValidationReport
} from "./types";

const http = axios.create({ baseURL: "/api/v1/scenarios", timeout: 15000 });

export interface ScenarioApiError {
	code: string;
	message: string;
	status?: number;
}

function unwrap<T>(response: { data: { data: T } }) {
	return response.data.data;
}

function toError(error: unknown): ScenarioApiError {
	const failure = error as AxiosError<{ code?: string; message?: string }>;
	return {
		code: failure.response?.data?.code ?? (failure.response ? `HTTP_${failure.response.status}` : "NETWORK_ERROR"),
		message: failure.response?.data?.message ?? failure.message ?? "场景请求失败",
		status: failure.response?.status
	};
}

async function request<T>(call: () => Promise<{ data: { data: T } }>) {
	try {
		return unwrap(await call());
	} catch (error) {
		throw toError(error);
	}
}

const resource = (id: string) => `/${encodeURIComponent(id)}`;

export const scenarioApi = {
	list(params?: { q?: string; status?: string; launchType?: string }) {
		return request<ScenarioListResponse>(() => http.get("", { params }));
	},
	bundle(id: string) {
		return request<ScenarioBundle>(() => http.get(`${resource(id)}/edit-bundle`));
	},
	create(body: { scenarioId?: string; name: string; definition: ScenarioDefinition; launchers?: unknown[] }) {
		return request<ScenarioBundle>(() =>
			http.post("", body, { headers: { "Idempotency-Key": `sc-create-${crypto.randomUUID()}` } })
		);
	},
	save(id: string, generation: number, name: string, definition: ScenarioDefinition, launchers: unknown[]) {
		return request<ScenarioBundle>(() =>
			http.put(`${resource(id)}/draft`, { name, definition, launchers }, { headers: { "If-Match": generation } })
		);
	},
	validate(id: string, generation: number) {
		return request<ScenarioValidationReport>(() =>
			http.post(`${resource(id)}/validate`, {}, { headers: { "If-Match": generation } })
		);
	},
	publish(id: string, generation: number, reportId: string) {
		return request<ScenarioRelease>(() =>
			http.post(
				`${resource(id)}/releases`,
				{ reportId },
				{ headers: { "If-Match": generation, "Idempotency-Key": `sc-release-${id}-${Date.now()}` } }
			)
		);
	},
	runs(id: string) {
		return request<ScenarioRun[]>(() => http.get(`${resource(id)}/runs`));
	},
	trial(id: string, generation: number, input: Record<string, unknown>, options?: { operationKey?: string; mode?: string }) {
		return request<ScenarioTrialResult>(() =>
			http.post(`${resource(id)}/trial-runs`, { input, ...options }, { headers: { "If-Match": generation } })
		);
	}
};
