import type { Branch, Point } from "./topology";
import type { DomainDef, GraphObject, GraphPackage } from "./types";

// The directory includes domains before their first object type is created.
export function groupDomains(directory: DomainDef[], objects: GraphObject[], bindings?: GraphPackage["domains"]) {
	const included = bindings && new Set(bindings.map(binding => binding.domainId));
	const groups = new Map<string, GraphObject[]>();
	for (const { domainId } of directory) {
		if (!included || included.has(domainId)) groups.set(domainId, []);
	}
	for (const object of objects) {
		const group = groups.get(object.domainId);
		if (group) group.push(object);
		else groups.set(object.domainId, [object]);
	}
	return Array.from(groups, ([id, objects]) => ({ id, objects }));
}

// A reverse traversal never changes the predicate's declared direction.
export function routeSteps(start: string, path: Branch[]) {
	let current = start;
	return path.map(edge => {
		const from = current;
		const reverse = edge.source !== from;
		current = reverse ? edge.source : edge.target;
		return { edge, from, to: current, reverse };
	});
}

export function lineage(object: GraphObject | undefined, objects: Map<string, GraphObject>) {
	const seen = new Set<string>();
	const result: GraphObject[] = [];
	while (object && !seen.has(object.id)) {
		result.push(object);
		seen.add(object.id);
		object = object.parentTypeId ? objects.get(object.parentTypeId) : undefined;
	}
	// The graph API includes inherited names on every level. Only show each name at its declaring type.
	return result.map((owner, index) => {
		const inherited = new Set(result[index + 1]?.attributeNames);
		return {
			...owner,
			declaredNames: owner.attributeNames?.filter(name => !inherited.has(name)) ?? [],
			missingParent: !!owner.parentTypeId && !result[index + 1]
		};
	});
}

export interface Neighbor {
	id: string;
	edges: Branch[];
	incoming: boolean;
	outgoing: boolean;
	strong: boolean;
}
export function neighbors(
	center: string,
	ids: string[],
	edges: Branch[],
	domainOf?: (id: string) => string,
	isKey: (edge: Branch) => boolean = () => false,
	pins = new Set<string>()
) {
	const groups = new Map<string, Neighbor>();
	for (const id of ids) if (id !== center) groups.set(id, { id, edges: [], incoming: false, outgoing: false, strong: false });
	const loops: Branch[] = [];
	for (const e of edges) {
		const from = domainOf ? domainOf(e.source) : e.source,
			to = domainOf ? domainOf(e.target) : e.target;
		if (from === center && to === center) {
			if (!domainOf) loops.push(e);
			continue;
		}
		if (from !== center && to !== center) continue;
		const group = groups.get(from === center ? to : from);
		if (!group) continue;
		group.edges.push(e);
		group.incoming ||= to === center;
		group.outgoing ||= from === center;
		group.strong ||= !domainOf && isKey(e);
	}
	const list = Array.from(groups.values()).filter(g => domainOf || g.edges.length);
	function score(g: Neighbor) {
		return (g.strong ? 1e6 : 0) + (!domainOf && pins.has(g.id) ? 1e4 : 0) + g.edges.length;
	}
	list.sort((a, b) => score(b) - score(a));
	if (domainOf) for (const g of list) g.strong = g.edges.length > 0 && g.edges.length === list[0].edges.length;
	return { list, loops };
}

type Card = Point & { id: string; hero: boolean; weak: boolean; width?: number; height?: number; branchRoot?: boolean };
type TreeCard = Card & { width: number; height: number };
type Family = { parent: TreeCard; members: TreeCard[]; columns: number };
export type TreeLevel = { top: number; y: number; number: number };
export const treeInsets = { left: 86, right: 12 };
interface ExplorePlan {
	cards: Card[];
	links: Link[];
	width: number;
	height: number;
	levels?: TreeLevel[];
	frames?: (Point & { width: number; height: number; parent: string })[];
}

// Each depth owns a band. Inside a band, siblings share a grid and a
// connector, never an extra generation just because their row wrapped.
function inheritanceForest(
	center: string,
	groups: Neighbor[],
	ratio: number,
	viewportWidth: number,
	extra: ReadonlyMap<string, number>
): ExplorePlan {
	const children = new Map<string, string[]>(),
		incoming = new Map<string, Neighbor>();
	for (const group of groups) {
		const parent = group.edges[0].target;
		if (!children.has(parent)) children.set(parent, []);
		children.get(parent)!.push(group.id);
		incoming.set(group.id, group);
	}
	const roots = [...children.keys()].filter(id => !incoming.has(id));
	// Preserve the overview's order by leaf count, including deeper families.
	const sizes = new Map<string, number>();
	function leafCount(id: string): number {
		if (!sizes.has(id)) sizes.set(id, children.get(id)?.reduce((n, child) => n + leafCount(child), 0) || 1);
		return sizes.get(id)!;
	}
	roots.sort((a, b) => leafCount(b) - leafCount(a));
	const visited = new Set<string>();
	function node(id: string, hero = false): TreeCard {
		visited.add(id);
		return { id, x: 0, y: 0, hero, weak: false, width: hero ? 184 : 160, height: hero ? 76 : 52 };
	}
	const cards = roots.map(id => node(id, true));
	const standalone = [...extra.keys()].filter(id => !children.has(id) && !incoming.has(id) && (!center || center === id));
	const layers: Family[][] = [];
	let parents = cards;
	while (parents.length) {
		const layer: Family[] = [];
		for (const parent of parents) {
			// Keep types with descendants in the bottom row, so their outgoing
			// stems can leave the group without crossing any other card.
			const members = (children.get(parent.id) ?? [])
				.filter(id => !visited.has(id))
				.map(id => node(id))
				.sort(
					(a, b) => Number(children.has(a.id)) - Number(children.has(b.id)) || Number(extra.has(b.id)) - Number(extra.has(a.id))
				);
			if (!members.length) continue;
			const columns = Math.max(1, members.filter(m => children.has(m.id)).length);
			layer.push({ parent, members, columns });
		}
		if (!layer.length) break;
		layers.push(layer);
		parents = layer.flatMap(f => f.members);
		cards.push(...parents);
	}

	const { left: gutter, right } = treeInsets;
	const gap = 24,
		pitch = 196,
		rowStep = 66;
	const budget = Math.max(1360, Math.min(viewportWidth - 36, ratio * 1080));
	const rows = (f: Family) => Math.ceil(f.members.length / f.columns);
	const slotOf = (f: Family, index: number) =>
		children.has(f.members[index].id) ? rows(f) * f.columns - (f.members.length - index) : index;
	const pads = (f: Family) => {
		const heights: number[] = Array(rows(f)).fill(0);
		if (extra.size)
			f.members.forEach((child, i) => {
				const row = Math.floor(slotOf(f, i) / f.columns);
				heights[row] = Math.max(heights[row], extra.get(child.id) ?? 0);
			});
		return heights;
	};
	const blockHeight = (f: Family) => rows(f) * rowStep + (rows(f) > 1 ? 22 : 12) + pads(f).reduce((a, b) => a + b, 0);
	const blockWidth = (f: Family) => pitch * f.columns;
	const span = (layer: Family[]) => layer.reduce((sum, f) => sum + blockWidth(f) + gap, -gap);
	for (const layer of layers) {
		// Give the next column to the family that can save the most rows.
		for (let used = span(layer) + gutter + right; ; used += pitch) {
			// Prefer an extra column over a tall, narrow stack when it fits
			// better than shrinking the entire view to match its height.
			const tallest = Math.max(...layer.map(blockHeight));
			if (used + pitch > Math.max(budget, (tallest + 180) * ratio)) break;
			let next: Family | undefined,
				saved = 0;
			for (const family of layer) {
				const gain = rows(family) - Math.ceil(family.members.length / (family.columns + 1));
				if (gain > saved || (gain === saved && gain > 0 && family.members.length <= 3)) {
					saved = gain;
					next = family;
				}
			}
			if (!next) break;
			next.columns++;
		}
	}
	// A focused family can use the width previously shared with sibling families.
	if (center && extra.size) {
		const family = layers.flat().find(f => f.parent.id === center);
		if (family && family.members.some(member => extra.has(member.id))) {
			const available = Math.max(1, Math.round((viewportWidth - gutter - right) / pitch));
			family.columns = Math.max(family.columns, Math.min(family.members.length, available));
		}
	}
	// Keep isolated owners visible without inventing parent/child edges. Reserve
	// the rightmost columns for them so the real families keep their layout.
	const forestWidth = Math.max(0, ...layers.map(layer => span(layer)));
	const columns = Math.min(standalone.length, Math.max(1, Math.floor((budget - gutter - right - forestWidth) / pitch)));
	const width = Math.max(360, forestWidth + gutter + right + columns * pitch);
	const heights = layers.map(layer => Math.max(...layer.map(blockHeight)));
	const freeSpace = width / ratio - 110 - heights.reduce((a, b) => a + b, 0);
	const interval = Math.max(84, Math.min(160, freeSpace / Math.max(1, layers.length)));
	// Size the bands and columns once for the whole forest. A branch uses the
	// same grid and card sizes, even when it contains just one child.
	const visible = new Set<string>();
	if (center) {
		visible.add(center);
		for (const id of visible) for (const child of children.get(id) ?? []) visible.add(child);
	}
	const levels: TreeLevel[] = [],
		frames: NonNullable<ExplorePlan["frames"]> = [];
	const links: Link[] = [];
	let parentLevel = { top: 0, y: 52, number: 1 };
	let bottom = 90 + Math.max(0, ...cards.filter(c => c.hero).map(c => extra.get(c.id) ?? 0));
	for (const [depth, families] of layers.entries()) {
		const top = bottom + interval;
		const y = top + heights[depth] / 2;
		const level = { top: bottom + interval / 2, y, number: depth + 2 };
		const layer = center ? families.filter(f => visible.has(f.parent.id)) : families;
		if (!layer.length) {
			parentLevel = level;
			bottom = top + heights[depth];
			continue;
		}
		const first = !levels.length;
		if (first) levels.push(parentLevel);
		levels.push(level);
		const mid = first
			? (width - columns * pitch + gutter - right) / 2
			: layer.reduce((sum, f) => sum + f.parent.x, 0) / layer.length;
		let left = Math.max(gutter, Math.min(width - columns * pitch - right - span(layer), mid - span(layer) / 2));
		for (const family of layer) {
			const { parent, members, columns } = family;
			const h = blockHeight(family),
				w = blockWidth(family),
				x = left + w / 2;
			const multi = rows(family) > 1,
				frameTop = y - h / 2;
			if (first) {
				parent.x = x;
				parent.y = parentLevel.y;
				if (!parent.hero) parent.branchRoot = true;
			}
			if (members.length > 1) frames.push({ x: left, y: frameTop, width: w, height: h, parent: parent.id });
			const clearance = extra.get(parent.id) ?? 0;
			const start = parent.y + parent.height / 2 + clearance;
			const offsets = pads(family);
			const bar = multi ? frameTop + 14 : frameTop - 24;
			const end = top - 36;
			const shift = (bottom + end) / 2;
			const stem =
				parent.x === x ? `M${x} ${start}` : `M${parent.x} ${start} V${bottom} C${parent.x} ${shift} ${x} ${shift} ${x} ${end}`;
			for (const [index, child] of members.entries()) {
				const slot = slotOf(family, index);
				const row = Math.floor(slot / columns),
					col = slot % columns;
				child.x = left + (col + 0.5) * pitch + (multi ? 10 : 0);
				child.y = multi
					? frameTop + 24 + row * rowStep + child.height / 2 + offsets.slice(0, row).reduce((a, b) => a + b, 0)
					: y - offsets[0] / 2;
				// One-row groups fan out above the cards. Multi-row groups run a
				// vertical rail beside each column with a separate arrow per child.
				const rail = multi ? child.x - child.width / 2 - 19 : child.x;
				const s = Math.sign(rail - x),
					r = Math.min(9, Math.abs(rail - x) / 2);
				let d = clearance ? `M${parent.x} ${start - clearance} h89 V${start} h-89 ${stem}` : stem;
				if (r) d += ` V${bar - r} Q${x} ${bar} ${x + s * r} ${bar} H${rail - s * r} Q${rail} ${bar} ${rail} ${bar + r}`;
				d += multi
					? ` V${child.y - 8} Q${rail} ${child.y} ${rail + 8} ${child.y} H${child.x - child.width / 2 - 1}`
					: ` V${child.y - child.height / 2 - 1}`;
				links.push({ ...incoming.get(child.id)!, name: "", d, x: rail, y: bar });
			}
			left += w + gap;
		}
		parentLevel = level;
		bottom = top + heights[depth];
	}
	if (standalone.length) {
		if (!levels.length) levels.push({ top: 0, y: 52, number: 1 });
		const offsets = Array<number>(columns).fill(0);
		for (const id of standalone) {
			const col = offsets.indexOf(Math.min(...offsets));
			const card = node(id, true);
			card.x = gutter + forestWidth + (col + 0.5) * pitch;
			card.y = offsets[col] + 52;
			offsets[col] = card.y + card.height / 2 + (extra.get(id) ?? 0) + 16;
			bottom = Math.max(bottom, offsets[col]);
			cards.push(card);
		}
	}
	const shown = center ? cards.filter(card => visible.has(card.id)) : cards;
	return { cards: shown, links, width, height: bottom + 14, levels, frames };
}

interface Link extends Point {
	id: string;
	d: string;
	edges: Branch[];
	strong: boolean;
	name: string;
	incoming: boolean;
	outgoing: boolean;
}
export function exploreLayout(
	mode: string,
	center: string,
	list: Neighbor[],
	path: Branch[],
	ratio: number,
	viewportWidth = ratio * 800,
	classificationHeights: ReadonlyMap<string, number> = new Map()
): ExplorePlan {
	if (mode === "hierarchy") return inheritanceForest(center, list, ratio, viewportWidth, classificationHeights);
	const cards: Card[] = [],
		links: Link[] = [];
	const card = (id: string, x: number, y: number, hero = false, weak = false) => {
		const c = { id, x, y, hero, weak };
		cards.push(c);
		return c;
	};
	const compact = ratio < 1.15;
	let width = Math.min(1180, Math.max(840, ratio * 595)),
		height = Math.min(740, Math.max(435, width / ratio));
	function connect(a: Card, b: Card, g: Neighbor, name: string) {
		const vertical = a.x === b.x;
		const sign = vertical ? Math.sign(b.y - a.y) : Math.sign(b.x - a.x);
		const delta = mode === "path" ? 0 : Math.round(((b.y - a.y) * 58) / height);
		let x = a.x,
			y = a.y,
			X = b.x,
			Y = b.y;
		if (vertical) {
			y += sign * (a.hero ? 44 : 35);
			Y -= sign * (b.hero ? 44 : 35);
		} else {
			x += sign * (a.hero ? 99 : 89);
			X -= sign * (b.hero ? 99 : 89);
			y += delta;
		}
		const mx = (x + X) / 2,
			my = (y + Y) / 2;
		const d = vertical
			? "M" + x + " " + y + " C" + x + " " + my + " " + X + " " + my + " " + X + " " + Y
			: "M" + x + " " + y + " C" + mx + " " + y + " " + mx + " " + Y + " " + X + " " + Y;
		links.push({ ...g, name, d, x: mx, y: my });
	}
	if (mode === "path") {
		if (!path.length) return { cards, links, width, height };
		const steps = routeSteps(center, path);
		const ids = [center, ...steps.map(s => s.to)];
		const cols = compact || ids.length < 4 ? 1 : 2,
			rows = Math.ceil(ids.length / cols);
		width = cols === 1 ? 460 : 870;
		const step = rows === 2 ? 245 : 174;
		height = (rows - 1) * step + 116;
		ids.forEach((id, i) => {
			const row = Math.floor(i / cols);
			const next = card(id, cols === 1 ? width / 2 : i % 2 === row % 2 ? 208 : width - 208, 58 + row * step, i === 0);
			const edge = path[i - 1];
			if (edge)
				connect(
					cards[i - 1],
					next,
					{ id, edges: [edge], incoming: steps[i - 1].reverse, outgoing: !steps[i - 1].reverse, strong: true },
					edge.name
				);
		});
	} else {
		const n = list.length,
			vertical = n >= 6 ? 2 : n > 2 ? n % 2 : 0;
		const left = Math.ceil((n - vertical) / 2),
			right = n - vertical - left;
		height = Math.max(height, Math.max(left, right) * 110 + 14);
		const gapX = width / 2 - 114,
			gapY = height / 2 - 48;
		const root = card(center, n === 1 ? width * 0.28 : width / 2, height / 2, true);
		const slots: Point[] = [];
		for (const count of [left, right]) {
			const side = slots.length ? 1 : -1;
			for (let i = 0; i < count; i++) {
				const frac = count === 1 ? 0 : (i * 2) / (count - 1) - 1;
				slots.push({
					x: n === 1 ? width * 0.72 : width / 2 + side * (gapX - Math.abs(frac) * 28),
					y: height / 2 + frac * gapY * (count > 3 ? 0.96 : 0.82)
				});
			}
		}
		// The most connected neighbours are nearest the horizontal axis.
		slots.sort((a, b) => Math.abs(a.y - height / 2) - Math.abs(b.y - height / 2));
		if (vertical) slots.push({ x: width / 2, y: 48 });
		if (vertical === 2) slots.push({ x: width / 2, y: height - 48 });
		list.forEach((group, i) => {
			const p = slots[i],
				count = group.edges.length;
			const next = card(group.id, p.x, p.y, false, !count);
			if (count) connect(root, next, group, mode === "domains" || count > 1 ? count + " 条" : group.edges[0].name);
		});
	}
	return { width, height, cards, links };
}
