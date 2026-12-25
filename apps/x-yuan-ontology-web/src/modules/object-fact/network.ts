import type { FactGraph, FactRelationGroup, FactSummary } from "./types";

export type Scope = "local" | "connected";
export const countRecords = (groups: FactRelationGroup[]) => groups.reduce((sum, edge) => sum + edge.recordCount, 0);
export const otherEnd = (edge: FactRelationGroup, id: string) =>
	edge.sourceInstanceId === id ? edge.targetInstanceId : edge.sourceInstanceId;
export const matchesNode = (n: FactSummary, q: string) =>
	!q ||
	[n.displayName, n.fullName, n.instanceKey, n.instanceId, n.businessIdentityText, n.typeName].some(s =>
		s?.toLowerCase().includes(q)
	);

export function indexFacts(graph: FactGraph) {
	const nodes = new Map(graph.nodes.map(n => [n.instanceId, n]));
	const adjacent = new Map<string, FactRelationGroup[]>();
	const attach = (id: string, e: FactRelationGroup) => {
		const list = adjacent.get(id);
		if (list) list.push(e);
		else adjacent.set(id, [e]);
	};
	for (const e of graph.edges) {
		attach(e.sourceInstanceId, e);
		if (e.sourceInstanceId !== e.targetInstanceId) attach(e.targetInstanceId, e);
	}
	return { nodes, adjacent };
}
export type FactIndex = ReturnType<typeof indexFacts>;

// Use both directions for reachability. Always return the induced graph, including
// cross-links, asymmetric pairs, loops and every observation of a grouped edge.
export function neighborhood(index: FactIndex, focus: string, scope: Scope) {
	const { nodes, adjacent } = index;
	const root = nodes.get(focus);
	const queue: FactSummary[] = root ? [root] : [];
	const seen = new Set(queue.map(n => n.instanceId));
	const via = new Map<string, FactRelationGroup>();
	for (const node of queue) {
		const id = node.instanceId,
			edges = adjacent.get(id) ?? [];
		if (scope === "local" && id !== focus && root) {
			// Other entities of the same type, and neighbors shared with them, are boundaries.
			if (
				node.objectTypeRef === root.objectTypeRef ||
				edges.some(e => {
					const peer = otherEnd(e, id);
					return peer !== focus && nodes.get(peer)?.objectTypeRef === root.objectTypeRef;
				})
			)
				continue;
		}
		for (const edge of edges) {
			const next = otherEnd(edge, id),
				other = nodes.get(next);
			if (!other || seen.has(next)) continue;
			queue.push(other);
			seen.add(next);
			via.set(next, edge);
		}
	}
	const edges: FactRelationGroup[] = [];
	let boundary = 0;
	for (const n of queue)
		for (const edge of adjacent.get(n.instanceId) ?? []) {
			if (!seen.has(otherEnd(edge, n.instanceId))) boundary += edge.recordCount;
			else if (edge.sourceInstanceId === n.instanceId) edges.push(edge);
		}
	return { focus, nodes: queue, edges, via, boundary, records: countRecords(edges) };
}
export type Neighborhood = ReturnType<typeof neighborhood>;
export function pathSteps(net: Neighborhood, target: string) {
	const steps: { id: string; edge: FactRelationGroup }[] = [];
	let id = target;
	while (net.via.has(id)) {
		const edge = net.via.get(id)!;
		steps.push({ id, edge });
		id = otherEnd(edge, id);
	}
	return steps.reverse();
}
export interface Cluster {
	key: string;
	title: string;
	members: FactSummary[];
	center: boolean;
	x: number;
	y: number;
	w: number;
	h: number;
}
export interface Wire {
	source: Cluster;
	target: Cluster;
	groups: FactRelationGroup[];
	name: string;
	count: number;
}
export const typeKey = (id: string) => "type:" + id;
export const MAX_CARDS = 1200;
export function groupGraph(net: Neighborhood, expanded: ReadonlySet<string>) {
	const clusters = new Map<string, Cluster>(),
		owners = new Map<string, Cluster>();
	for (const n of net.nodes) {
		const center = n.instanceId === net.focus;
		const key = center || expanded.has(typeKey(n.objectTypeRef)) ? "id:" + n.instanceId : typeKey(n.objectTypeRef);
		let c = clusters.get(key);
		if (!c) {
			c = { key, title: n.typeName, members: [], center, x: 0, y: 0, w: center ? 178 : 182, h: center ? 86 : 80 };
			clusters.set(key, c);
		}
		c.members.push(n);
		owners.set(n.instanceId, c);
	}
	const wires = new Map<string, Wire>();
	for (const e of net.edges) {
		const source = owners.get(e.sourceInstanceId)!,
			target = owners.get(e.targetInstanceId)!;
		const key = JSON.stringify([source.key, target.key]);
		let w = wires.get(key);
		if (!w) {
			w = { source, target, groups: [], name: e.relationName, count: 0 };
			wires.set(key, w);
		}
		w.groups.push(e);
		w.count += e.recordCount;
	}
	for (const w of wires.values()) {
		const labels = [...new Set(w.groups.map(e => e.relationName))];
		w.name =
			labels.length > 1
				? labels.length === 2 && labels.join("、").length <= 6
					? labels.join("、")
					: labels[0] + "等" + labels.length + "类"
				: labels[0]!;
	}
	const cards = [...clusters.values()],
		links = [...wires.values()];
	return { cards, links, owners };
}

// Keep connected branches together. First-hop groups flank the center. More distant
// groups align with their nearest branch. Large expansions wrap into more columns.
export function layoutNetwork(net: Neighborhood, expanded: ReadonlySet<string>) {
	const graph = groupGraph(net, expanded);
	const { cards, links } = graph;
	const root = cards.find(c => c.center);
	const near = new Set<Cluster>(),
		neighbors = new Map(cards.map(c => [c, new Set<Cluster>()]));
	for (const w of links) {
		const { source: a, target: b } = w;
		if (a === b) continue;
		if (a.center || b.center) near.add(a.center ? b : a);
		else {
			neighbors.get(a)!.add(b);
			neighbors.get(b)!.add(a);
		}
	}
	const parts: Cluster[][] = [],
		seen = new Set<Cluster>();
	for (const c of near) {
		if (seen.has(c)) continue;
		const part = [c];
		seen.add(c);
		for (const v of part)
			for (const n of neighbors.get(v)!)
				if (!seen.has(n)) {
					seen.add(n);
					part.push(n);
				}
		parts.push(part);
	}
	parts.sort((a, b) => b.length - a.length);
	const rows = Math.max(5, Math.ceil(Math.sqrt(cards.length * 1.5)));
	const sides = [
		{ sign: -1, inner: [] as Cluster[], outer: [] as Cluster[] },
		{ sign: 1, inner: [] as Cluster[], outer: [] as Cluster[] }
	];
	const lighter = () => (sides[0]!.inner.length <= sides[1]!.inner.length ? sides[0]! : sides[1]!);
	for (const part of parts) {
		let side = lighter();
		for (const c of part.filter(c => near.has(c))) {
			if (side.inner.length >= Math.ceil(near.size / 2)) side = lighter();
			side.inner.push(c);
		}
		for (const c of part.filter(c => !near.has(c))) {
			const peers = neighbors.get(c)!;
			const weight = (s: typeof side) => s.inner.filter(v => peers.has(v)).length;
			side = weight(sides[0]!) === weight(sides[1]!) ? side : weight(sides[0]!) > weight(sides[1]!) ? sides[0]! : sides[1]!;
			side.outer.push(c);
		}
	}
	for (const side of sides) {
		const { inner, outer, sign } = side;
		const dense = cards.length > 26;
		const step = dense ? 101 : 117;
		const place = (col: Cluster[], pos: number) => {
			col.forEach((c, i) => {
				c.x = sign * ((dense ? 253 : 288) + pos * (dense ? 208 : 264));
				c.y = (i - (col.length - 1) / 2) * step;
			});
		};
		const size = dense ? rows : Math.max(7, inner.length);
		let column = 0;
		for (let j = 0; j < inner.length; j += size) place(inner.slice(j, j + size), column++);
		outer.sort((a, b) => inner.findIndex(c => neighbors.get(a)!.has(c)) - inner.findIndex(c => neighbors.get(b)!.has(c)));
		for (let j = 0; j < outer.length; j += size) {
			const col = outer.slice(j, j + size);
			place(col, column++);
			if (!dense) {
				let last = -Infinity;
				col.forEach((c, i) => {
					const peers = inner.filter(n => neighbors.get(c)!.has(n));
					const target = peers.length ? peers.reduce((s, n) => s + n.y, 0) / peers.length : c.y;
					c.y = Math.min(
						Math.max(last + step, target),
						((Math.max(inner.length, col.length) - 1) * step) / 2 - (col.length - i - 1) * step
					);
					last = c.y;
				});
			}
		}
	}
	const bend = links.some(e => e.source.x === e.target.x && (e.source === e.target || Math.abs(e.source.y - e.target.y) > 140))
		? 68
		: 24;
	const left = Math.min(0, ...cards.map(c => c.x - c.w / 2)) - bend,
		right = Math.max(0, ...cards.map(c => c.x + c.w / 2)) + bend;
	const top = Math.min(0, ...cards.map(c => c.y - c.h / 2)) - 25,
		bottom = Math.max(0, ...cards.map(c => c.y + c.h / 2)) + 25;
	return { ...graph, root, left, top, width: right - left, height: bottom - top };
}

export function wirePath({ source: a, target: b }: Wire, reverse: boolean) {
	if (a === b) {
		const x = a.x + a.w / 2,
			y = a.y;
		return { d: `M${x} ${y - 20}c52 -20 52 60 0 40`, x: x + 37, y };
	}
	if (a.x === b.x) {
		const sign = Math.sign(b.y - a.y),
			dy = Math.abs(b.y - a.y);
		if (dy < 140) {
			const x = a.x + (reverse ? sign * 21 : 0);
			return { d: `M${x} ${a.y + (sign * a.h) / 2}V${b.y - (sign * b.h) / 2}`, x, y: (a.y + b.y) / 2 };
		}
		const side = Math.sign(a.x) || 1,
			x = a.x + (side * a.w) / 2,
			bend = x + side * 68;
		return { d: `M${x} ${a.y}C${bend} ${a.y} ${bend} ${b.y} ${x} ${b.y}`, x: x + side * 51, y: (a.y + b.y) / 2 };
	}
	const sign = Math.sign(b.x - a.x),
		x1 = a.x + (sign * a.w) / 2,
		x2 = b.x - (sign * b.w) / 2;
	const off = reverse ? sign * 14 : 0;
	const y1 = a.y + (a.center ? Math.tanh(b.y / 230) * 32 : 0) + off,
		y2 = b.y + (b.center ? Math.tanh(a.y / 230) * 32 : 0) + off;
	const mid = (x1 + x2) / 2;
	const end = a.center ? x2 : x1;
	return {
		d: `M${x1} ${y1} C${mid} ${y1} ${mid} ${y2} ${x2} ${y2}`,
		x: a.center || b.center ? end + (mid - end) * 0.64 : mid,
		y: a.center ? y2 : b.center ? y1 : (y1 + y2) / 2
	};
}
