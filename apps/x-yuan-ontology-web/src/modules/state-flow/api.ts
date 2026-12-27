import axios from "axios";
import { request } from "../event-modeling/api";
import type { Catalog, Entry, Values, Flow, Input, Model, Report, Run } from "./model";
const http = axios.create({ baseURL: "/api/v1/event-model/flows", timeout: 20000 });
const match = (item: Flow | Run) => ({ headers: { "If-Match": item.revision } });
export const flowApi = {
	preview: (run: Run, input: Input) => request<Entry>(() => http.post("/runs/" + run.id + "/preview", input, match(run))),
	simulate: (model: Model, state: string, values: Values, input: Input) =>
		request<Entry>(() => http.post("/simulate", { model, state, values, input })),
	catalog: () => request<Catalog>(() => http.get("")),
	check: (draft: Model) => request<Report>(() => http.post("/check", draft)),
	save: (draft: Model, flow?: Flow) =>
		request<Flow>(() => (flow ? http.put("/" + flow.id, draft, match(flow)) : http.post("", draft))),
	approve: (flow: Flow, publish: boolean) =>
		request<Flow>(() => http.post("/" + flow.id + (publish ? "/publications" : "/reviews"), {}, match(flow))),
	remove: (flow: Flow) => request(() => http.delete("/" + flow.id, match(flow))),
	start: (input: Partial<Run>) => request<Run>(() => http.post("/runs", input)),
	register: (run: Run, input: Input, previewToken?: string) =>
		request<{ run: Run; outcome: string; message: string }>(() =>
			http.post("/runs/" + run.id + "/entries", { ...input, previewToken }, match(run))
		),
	resolve: (run: Run, seq: number, note: string) =>
		request<Run>(() => http.post("/runs/" + run.id + "/entries/" + seq + "/resolution", { note }, match(run)))
};
