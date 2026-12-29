import type { ClassItem, Stack } from "./classification-nodes";
import { nodeHeight, type Point, type Region } from "./topology";
import type { GraphObject } from "./types";

export type Expansion = { dynamic: Set<string>; full: Set<string> };
export interface ClassLeaf extends Point {
	key: string;
	item: ClassItem;
	w: number;
	cx: number;
	cy: number;
}
interface Section {
	id: string;
	name: string;
	top: number;
	roads: string[];
	nodes: ClassLeaf[];
}
export interface ClassBlock extends Stack, Point {
	ownerName: string;
	anchor: Point;
	w: number;
	h: number;
	firstRow: boolean;
	port: number;
	route: string;
	groups: Section[];
	nodes: ClassLeaf[];
	expanded: boolean;
	full: boolean;
	overflow: boolean;
}
type Domain = { id: string; items: GraphObject[] };
type Viewport = { w: number; h: number; paneWidth?: number };
const header = 40,
	shelfGap = 22,
	cardGap = 20,
	blockGap = 22,
	previewHeight = 82,
	topInset = 16,
	clearance = 64;
const sideInset = (w: number) => Math.min(24, Math.max(12, w * 0.015));
// The initial view prioritizes readable objects. Only an explicit fit includes
// every row of classifications, even when this requires a much smaller scale.
export const minOverviewZoom = 0.76;
export const maxOverviewZoom = 1;
function compactScale(w: number, width: number) {
	const fit = Math.round((100 * (w - 2 * sideInset(w))) / width) / 100;
	// When the overview would be too small, center the graph and allow panning.
	return fit < minOverviewZoom ? 0.82 : Math.min(maxOverviewZoom, fit);
}

export function compactFrame(w: number, h: number, width: number, height: number, entire: boolean) {
	const zoom = entire ? Math.max(0.03, Math.min(1.2, (w - 2 * sideInset(w)) / width, (h - 44) / height)) : compactScale(w, width);
	return {
		zoom,
		pan: { x: (w - width * zoom) / 2, y: entire ? (h - height * zoom) / 2 : topInset }
	};
}

// One contiguous canvas. Object routes are computed by the original workbench.
// No term participates in object layout, relationship counts or inheritance.
export const classNodeHeight = 26;
const title = 9,
	rowPitch = classNodeHeight + 9;
const measure = (t: string) => Math.ceil([...t].reduce((n, c) => n + (c.charCodeAt(0) > 127 ? 14 : 8), 0));
const sum = (row: ClassLeaf[]) => row.reduce((n, t) => n + t.w, 0);
const key = (t: ClassItem) => JSON.stringify([t.owner, t.dimensionId, t.termId]);
function block(
	source: Stack,
	x: number,
	y: number,
	w: number,
	anchor: Point,
	full: boolean,
	open: Expansion,
	maxPreview: number,
	extraRows: number
): ClassBlock {
	const byDim = new Map<string, ClassItem[]>(),
		nodes: ClassLeaf[] = [],
		groups: Section[] = [];
	for (const t of source.items) {
		if (!byDim.has(t.dimensionId)) byDim.set(t.dimensionId, []);
		byDim.get(t.dimensionId)!.push(t);
	}
	// Edge density and category expansion are independent. Both modes share one preview layout.
	const expanded = (full ? open.full : open.dynamic).has(source.id);
	// A single-row preview stays within the leading dimension. Taller previews
	// use the same wrapping as an expanded block and show only complete rows.
	const height = previewHeight + extraRows * rowPitch;
	const inner = w - 38;
	const leafWidth = (item: ClassItem) => Math.min(inner, Math.max(77, measure(item.name) + 20));
	let preview = 0,
		used = 0;
	for (const item of byDim.values().next().value ?? []) {
		const width = leafWidth(item);
		if (preview >= maxPreview || used + width > inner) break;
		preview++;
		used += width + 9;
	}
	let remaining = expanded || extraRows ? Infinity : preview;
	let top = title;
	for (const [id, terms] of byDim) {
		if (!remaining) break;
		const available = terms.slice(0, remaining);
		remaining -= available.length;
		const section: Section = { id, name: terms[0].dimension, top, roads: [], nodes: [] };
		const rows: ClassLeaf[][] = [[]];
		for (const item of available) {
			const width = leafWidth(item);
			if (sum(rows.at(-1)!) + rows.at(-1)!.length * 9 + width > inner) rows.push([]);
			rows.at(-1)!.push({ item, key: key(item), w: width, x: 0, y: 0, cx: 0, cy: 0 });
		}
		// Keep adjacent labels together when a long name leaves an orphan.
		const tail = rows.at(-1)!,
			prev = rows.at(-2);
		if (prev && prev.length >= 3 && tail.length === 1 && tail[0].w + prev[prev.length - 1].w + 10 <= inner)
			tail.unshift(prev.pop()!);
		const firstRowY = top + 26;
		const stemX = 12;
		for (const [r, row] of rows.entries()) {
			const cy = firstRowY + r * rowPitch;
			if (!expanded && cy + 7 + classNodeHeight > height - title) break;
			const spare = Math.min(48, (inner - sum(row) - (row.length - 1) * 9) / row.length);
			const nodeGap = 9;
			let left = (w - sum(row) - spare * row.length - (row.length - 1) * nodeGap) / 2;
			for (const n of row) {
				n.w += spare;
				Object.assign(n, { x: left, y: cy + 7, cy, cx: left + n.w / 2 });
				nodes.push(n);
				section.nodes.push(n);
				left += n.w + nodeGap;
			}
			section.roads.push("M" + stemX + " " + cy + "H" + row.at(-1)!.cx);
		}
		if (!section.nodes.length) break;
		section.roads.push(
			"M" + stemX + " " + (top + 12) + "H20 M" + stemX + " " + (top + 12) + "V" + (firstRowY + rowPitch * (rows.length - 1))
		);
		groups.push(section);
		top += rows.length * rowPitch + 29;
	}
	return {
		...source,
		firstRow: false,
		port: 0,
		route: "",
		ownerName: source.items[0].ownerName,
		anchor,
		x,
		y,
		w,
		h: expanded ? top + 33 : Math.min(height, nodes.at(-1)!.y + 40),
		groups,
		nodes,
		expanded,
		full,
		overflow: expanded || source.items.length > nodes.length
	};
}

function elbow(points: number[][]) {
	const commands = ["M" + points[0].join(" ")];
	for (let i = 1; i < points.length - 1; i++) {
		const [x, y] = points[i],
			[a, b] = points[i - 1],
			[c, d] = points[i + 1];
		const r = Math.min(9, Math.hypot(a - x, b - y) / 2, Math.hypot(c - x, d - y) / 2);
		commands.push(
			"L" + (x + Math.sign(a - x) * r) + " " + (y + Math.sign(b - y) * r),
			"Q" + x + " " + y + " " + (x + Math.sign(c - x) * r) + " " + (y + Math.sign(d - y) * r)
		);
	}
	return commands.join(" ") + " L" + points.at(-1)!.join(" ");
}

// Size each domain by its objects. Short domains share one vertical slot.
// Build from the bottom up so the largest domains sit next to the type groups.
function domainRows(objects: GraphObject[], marked: ReadonlySet<string>) {
	const directory = new Map<string, Domain>();
	for (const o of objects) {
		const domain = directory.get(o.domainId) ?? { id: o.domainId, items: [] };
		domain.items.push(o);
		directory.set(o.domainId, domain);
	}
	const domains = [...directory.values()].sort((a, b) => b.items.length - a.items.length);
	const slots = [];
	while (domains.length) {
		const domain = domains.shift()!;
		const n = domain.items.length;
		const cols = n <= 4 ? 2 : n <= 6 || (n > 8 && n <= 12) ? 3 : 4;
		const stack = [domain];
		if (n <= 2 && domains.length) stack.push(domains.shift()!);
		slots.push({
			stack,
			cols,
			rows: Math.max(stack.length, Math.ceil(n / cols)),
			main: stack.some(d => d.items.some(o => marked.has(o.id)))
		});
	}
	const shelves = [];
	while (slots.length) {
		let cols = 0;
		const cells = [];
		for (let i = 0; i < slots.length; ) {
			if (cols + slots[i].cols > 10) {
				i++;
				continue;
			}
			cols += slots[i].cols;
			cells.push(...slots.splice(i, 1));
		}
		// Center the mainline (or the largest domain), keeping ties in model order.
		const center = Math.max(
			0,
			cells.findIndex(c => c.main)
		);
		cells.splice(Math.floor(cells.length / 2), 0, ...cells.splice(center, 1));
		shelves.push({ cells, cols, rows: Math.max(...cells.map(c => c.rows)) });
	}
	return shelves.reverse();
}

function topology(objects: GraphObject[], stacks: Map<string, Stack>, marked: ReadonlySet<string>, viewport: Viewport) {
	const shelves = domainRows(objects, marked);
	const pane = viewport.paneWidth || viewport.w;
	const gutter = pane < 1300 ? 18 : 22;
	const pitchX = Math.max(132, Math.min(160, Math.floor((pane - 2 * sideInset(pane) - 2 * gutter) / 10)));
	const width = Math.max(450, ...shelves.map(s => s.cols * pitchX + (s.cells.length - 1) * gutter));
	const room = (viewport.h - topInset) / compactScale(pane, width);
	const fixed = (header + shelfGap) * shelves.length - shelfGap + clearance + previewHeight + 16;
	const rowTotal = shelves.reduce((n, s) => n + s.rows, 0);
	const pitchY = Math.max(70, Math.min(106, Math.floor((room - fixed) / rowTotal)));
	const positions = new Map<string, Point>(),
		regions: Region[] = [];
	const exits = new Map<string, number[][]>();
	const owners: string[][] = [];
	function place(d: Region, cols: number, stackedAbove: boolean, lane?: number) {
		const { x, y: top, width: w, height: h } = d;
		const stepX = w / cols;
		const linked = d.items
			.filter(o => stacks.has(o.id))
			.sort((a, b) => stacks.get(b.id)!.items.length - stacks.get(a.id)!.items.length);
		const rest = d.items.filter(o => !stacks.has(o.id));
		const items = rest.filter(o => !marked.has(o.id));
		const front = rest.filter(o => marked.has(o.id));
		if (linked.length) owners.push(linked.map(o => o.id));
		const lastRow = rest.length % cols || cols;
		items.splice(Math.max(0, rest.length - Math.ceil((lastRow + front.length) / 2)), 0, ...front);
		// Put incomplete rows at the top when routing owners down through
		// the gutters between the full rows below them.
		items.push(...linked.slice(cols), ...linked.slice(0, cols));
		const rowCount = Math.ceil(items.length / cols);
		const step = (h - header) / rowCount;
		let start = 0;
		for (let row = 0; row < rowCount; row++) {
			const n = !row && linked.length ? items.length - (rowCount - 1) * cols : Math.min(cols, items.length - start);
			for (const [i, o] of items.slice(start, start + n).entries()) {
				const cx = Math.round(x + ((i + 0.5) * w) / n);
				const cy = Math.round(top + header + step * (row + 0.5));
				positions.set(o.id, { x: cx, y: cy });
				if (!stacks.has(o.id)) continue;
				const path = [[cx, cy + nodeHeight / 2]];
				if (lane !== undefined || row < rowCount - 1 || stackedAbove) {
					const exit = x + Math.round((cx - x) / stepX) * stepX;
					path.push([cx, cy + step / 2], [exit, cy + step / 2]);
					if (lane !== undefined) {
						path.push([exit, lane], [cx < width / 2 ? 2 : width - 2, lane]);
					}
				}
				exits.set(o.id, path);
			}
			start += n;
		}
	}
	let y = 0;
	for (const [index, shelf] of shelves.entries()) {
		const last = index === shelves.length - 1;
		const gapWidth = (shelf.cells.length - 1) * gutter;
		const spare = width - gapWidth - shelf.cols * pitchX;
		const mainCols = shelf.cells.reduce((sum, cell) => sum + (cell.main ? cell.cols : 0), 0);
		// Spend unused columns on the mainline labels before widening ordinary gaps.
		const labelSpace = Math.min(spare, mainCols * (194 - pitchX));
		const pitch = Math.min(178, (width - gapWidth - labelSpace) / shelf.cols);
		const height = header + pitchY * shelf.rows;
		let x = (width - gapWidth - labelSpace - pitch * shelf.cols) / 2;
		for (const { stack, cols, rows, main } of shelf.cells) {
			const stepX = pitch + (main ? labelSpace / mainCols : 0);
			const w = stepX * cols;
			const h = (header + pitchY * rows - (stack.length - 1) * 12) / stack.length;
			let top = y + (shelf.rows - rows) * pitchY * (last ? 1 : 0.5);
			for (const d of stack) {
				const region = { ...d, x, y: top, width: w, height: h };
				regions.push(region);
				place(region, cols, d !== stack.at(-1), last ? undefined : y + height + shelfGap / 2);
				top += h + 12;
			}
			x += w + gutter;
		}
		y += height + shelfGap;
	}
	return { positions, regions, width, bottom: y - shelfGap, room, owners, exits };
}

// Give each domain a turn in the preview. Sort each tier in spatial order
// so the leftmost groups also belong to the leftmost domains.
function typeColumns(owners: string[][], count: number) {
	const columns = Array.from({ length: count }, () => [] as string[]);
	const order = owners.flatMap((ids, domain) => ids.map((id, rank) => ({ id, rank, domain }))).sort((a, b) => a.rank - b.rank);
	for (let i = 0; i < order.length; i += count) {
		const row = order.slice(i, i + count).sort((a, b) => a.domain - b.domain);
		row.forEach(({ id }, index) => columns[index].push(id));
	}
	return columns;
}

export function branchLayout(
	objects: GraphObject[],
	stacks: Map<string, Stack>,
	marked: ReadonlySet<string>,
	full: boolean,
	open: Expansion,
	viewport: Viewport
) {
	if (!objects.some(o => stacks.has(o.id))) return;
	const { positions, regions, width, bottom, room, owners, exits } = topology(objects, stacks, marked, viewport);
	const deck = bottom + clearance;
	const count = Math.min(exits.size, Math.max(1, Math.floor(width / (365 + cardGap))));
	const columns = typeColumns(owners, count);
	const w = Math.min(510, width / count - cardGap);
	const inset = (width - count * (w + cardGap) + cardGap) / 2;
	const maxPreview = viewport.w <= 600 ? 2 : 3;
	const spare = room - deck - Math.ceil(exits.size / count) * (previewHeight + blockGap);
	const extraRows = viewport.w <= 600 ? 0 : Math.min(2, Math.max(0, Math.floor(spare / rowPitch)));
	const forest: ClassBlock[] = [];
	for (const [i, column] of columns.entries()) {
		const x = inset + i * (w + cardGap);
		let top = deck;
		for (const [index, id] of column.entries()) {
			const anchor = positions.get(id)!;
			const tree = block(stacks.get(id)!, x, top, w, anchor, full, open, maxPreview, index ? 0 : extraRows);
			tree.firstRow = !index;
			tree.port = Math.round(w / 2);
			const cx = x + tree.port;
			const path = exits.get(id)!;
			const trackX = path.at(-1)![0];
			const targetX = index ? x - cardGap / 2 + (i ? 0 : 2) : cx;
			const lineY = bottom + 16 + Math.min(i, count - i - 1) * 12 + (index ? 15 : 0);
			path.push([trackX, lineY], [targetX, lineY]);
			if (index) path.push([targetX, top - blockGap / 2], [cx, top - blockGap / 2]);
			tree.route = elbow([...path, [cx, top]]);
			forest.push(tree);
			top += tree.h + blockGap;
		}
	}
	return {
		regions,
		positions,
		width,
		height: Math.max(...forest.map(g => g.y + g.h)) + 20,
		deck,
		forest,
		classificationBoxes: forest.map(g => ({ left: g.x, top: g.y, right: g.x + g.w, bottom: g.y + g.h }))
	};
}
