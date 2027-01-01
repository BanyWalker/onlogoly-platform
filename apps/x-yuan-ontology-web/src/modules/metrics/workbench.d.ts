export function mountMetrics(
	container: HTMLElement,
	params: URLSearchParams,
	saved: () => void
): {
	dirty: () => boolean;
	destroy: () => void;
};
export function openMetricDialog(params: URLSearchParams, saved: () => void, afterClose?: () => void): HTMLDialogElement;
