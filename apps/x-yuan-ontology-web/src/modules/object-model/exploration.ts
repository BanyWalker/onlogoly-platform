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
	keys = new Set<string>(),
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
		group.strong ||= !domainOf && keys.has(e.id);
	}
	const list = Array.from(groups.values()).filter(g => domainOf || g.edges.length);
	function score(g: Neighbor) {
		return (g.strong ? 1e6 : 0) + (!domainOf && pins.has(g.id) ? 1e4 : 0) + g.edges.length;
	}
	list.sort((a, b) => score(b) - score(a));
	if (domainOf) for (const g of list) g.strong = g.edges.length > 0 && g.edges.length === list[0].edges.length;
	return { list, loops };
}

type Card = Point & { id: string; hero: boolean; weak: boolean };
interface Link extends Point {
	id: string;
	d: string;
	edges: Branch[];
	strong: boolean;
	name: string;
	incoming: boolean;
	outgoing: boolean;
}
export function exploreLayout(mode: string, center: string, list: Neighbor[], path: Branch[], ratio: number) {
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
	function connect(a: Card, b: Card, g: Neighbor, name: string, tree = false) {
		const vertical = a.x === b.x;
		const sign = vertical ? Math.sign(b.y - a.y) : Math.sign(b.x - a.x);
		const delta = mode === "path" || tree ? 0 : Math.round(((b.y - a.y) * 58) / height);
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
		let mx = (x + X) / 2,
			my = (y + Y) / 2;
		let d = vertical
			? "M" + x + " " + y + " C" + x + " " + my + " " + X + " " + my + " " + X + " " + Y
			: "M" + x + " " + y + " C" + mx + " " + y + " " + mx + " " + Y + " " + X + " " + Y;
		if (tree && y !== Y) {
			const t = x + (X - x) * 0.36,
				s = Math.sign(Y - y),
				r = Math.min(14, Math.abs(Y - y) / 2);
			d =
				"M" +
				x +
				" " +
				y +
				" H" +
				(t - r) +
				" Q" +
				t +
				" " +
				y +
				" " +
				t +
				" " +
				(y + s * r) +
				" V" +
				(Y - s * r) +
				" Q" +
				t +
				" " +
				Y +
				" " +
				(t + r) +
				" " +
				Y +
				" H" +
				X;
			mx = (t + X) / 2;
			my = Y;
		}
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
	} else if (mode === "hierarchy") {
		width = 800;
		height = Math.max(290, list.length * 98 + 12);
		const root = card(center, 192, height / 2, true);
		list.forEach((group, i) =>
			connect(root, card(group.id, 608, height / 2 + (i - (list.length - 1) / 2) * 98), group, "", true)
		);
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
