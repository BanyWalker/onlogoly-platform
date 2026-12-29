import type { FactSummary } from "./types";
interface Zone {
	name: string;
	ns: FactSummary[];
	color: string;
}
export interface Point {
	n: FactSummary;
	x: number;
	y: number;
	px: number;
	py: number;
	main: boolean;
}
export function distribution(
	nodes: FactSummary[],
	appearance: (n: FactSummary) => { color: string },
	others: FactSummary[],
	isolated: FactSummary[]
) {
	const groups = new Map<string, Zone>();
	for (const n of nodes) {
		if (!groups.has(n.objectTypeRef)) groups.set(n.objectTypeRef, { name: n.typeName, ns: [], color: appearance(n).color });
		groups.get(n.objectTypeRef)!.ns.push(n);
	}
	const list = [...groups.values()];
	if (others.length) list.push({ name: "独立关系", ns: others, color: "#3281c0" });
	if (isolated.length) list.push({ name: "未关联实例", ns: isolated, color: "#7795b7" });
	const dots = new Map<FactSummary, Point & { r: number; t: string }>(),
		zones: (Zone & { left: number; top: number; w: number; h: number })[] = [];
	const biggest = list.reduce((a, b) => (a.ns.length > b.ns.length ? a : b));
	const large = biggest.ns.length > 90 && list.length > 1;
	const small = list.filter(d => !large || d !== biggest);
	const cols = small.length > 10 ? (large ? 3 : 5) : Math.min(4, Math.max(1, Math.ceil(Math.sqrt(small.length * 1.3))));
	const rows = Math.ceil(small.length / cols);
	const width = large ? 1360 : Math.max(590, cols * 235 + 26),
		height = large ? Math.max(695, rows * 124 + 24) : Math.max(280, rows * 144 + 26);
	const sw = large ? 630 : width - 24;
	function area(group: Zone, left: number, top: number, w: number, h: number) {
		const ratio = (w - 26) / (h - 46);
		let columns = Math.max(1, Math.ceil(Math.sqrt(group.ns.length * ratio)));
		const step = Math.min(
			(w - 27) / Math.max(1, columns - 1),
			(h - 53) / Math.max(1, Math.ceil(group.ns.length / columns) - 1),
			group === biggest && large ? 26 : 24
		);
		columns = Math.min(columns, group.ns.length);
		const cx = left + w / 2,
			cy = top + (h + 26) / 2;
		group.ns.forEach((n, i) => {
			const a = cx + ((i % columns) - (columns - 1) / 2) * step;
			const b = cy + (Math.floor(i / columns) - (Math.ceil(group.ns.length / columns) - 1) / 2) * step;
			dots.set(n, { px: 0, py: 0, n, main: false, x: a, y: b, r: Math.min(5, step * 0.28), t: group.color });
		});
		zones.push({ ...group, left, top, w, h });
	}
	small.forEach((g, i) => {
		const lastRow = Math.floor(i / cols) === rows - 1;
		const cw = sw / (lastRow ? small.length - cols * (rows - 1) : cols),
			ch = (height - 24) / rows;
		area(g, 18 + (i % cols) * cw, 18 + Math.floor(i / cols) * ch, cw - 12, ch - 12);
	});
	if (large) area(biggest, sw + 26, 18, width - sw - 44, height - 36);

	return { dots, zones, width, height, left: 0, top: 0 };
}
