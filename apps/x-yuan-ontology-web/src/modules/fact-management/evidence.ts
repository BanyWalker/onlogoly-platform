export type DocumentRef = { name: string; url: string };
export type EvidenceIndex = {
	documents?: Record<string, DocumentRef>;
	requirements?: Record<string, { min: number; max?: number }>;
};
export type Trace = EvidenceIndex & {
	target: string;
	links: Array<{ sources: string[]; role: string; loc?: string; field?: string; note?: string; lead?: string; at?: string }>;
};
async function get<T>(path: string): Promise<T> {
	const response = await fetch("/api/v1/facts/provenance/" + path, { cache: "no-store" });
	const body = await response.json();
	if (!response.ok || !body.data) throw Error("未能读取事实依据，请重试");
	return body.data;
}
export const trace = (target: string) => get<Trace>("trace?target=" + encodeURIComponent(target));
export const sources = () => get<EvidenceIndex>("sources");
