export interface MetricSummary {
	id: string;
	name: string;
	version: number;
	method: string;
	summary: string;
}
export function loadMetricIndex(signal: AbortSignal): Promise<Map<string, MetricSummary[]>>;
export function mountMetrics(
	container: HTMLElement,
	params: URLSearchParams,
	saved: () => void
): {
	dirty: () => boolean;
	destroy: () => void;
};
export function openMetricDialog(params: URLSearchParams, saved: () => void, afterClose?: () => void): HTMLDialogElement;
