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

// Prefer a well-connected starting point when there is no explicit focus or history.
export function initialFocus({ nodes, adjacent }: FactIndex) {
	let id = "",
		diversity = -1,
		degree = -1;
	for (const key of nodes.keys()) {
		const edges = adjacent.get(key) ?? [];
		const kinds = new Set(edges.map(e => e.relationTypeRef || e.relationName)).size;
		if (kinds > diversity || (kinds === diversity && edges.length > degree)) {
			id = key;
			diversity = kinds;
			degree = edges.length;
		}
	}
	return id;
}

// A shared node may be several hops from both the focus and a peer. Measure
// distance from all peers in one traversal, never passing through the focus.
function peerDistances({ nodes, adjacent }: FactIndex, root: FactSummary) {
	const queue: string[] = [];
	const distances = new Map<string, number>();
	for (const n of nodes.values()) {
		if (n.objectTypeRef !== root.objectTypeRef || n.instanceId === root.instanceId) continue;
		distances.set(n.instanceId, 0);
		queue.push(n.instanceId);
	}
	for (const id of queue) {
		for (const edge of adjacent.get(id) ?? []) {
			const next = otherEnd(edge, id);
			if (next === root.instanceId || distances.has(next) || !nodes.has(next)) continue;
			distances.set(next, distances.get(id)! + 1);
			queue.push(next);
		}
	}
	return distances;
}

// Use both directions for reachability. Always return the induced graph, including
// cross-links, asymmetric pairs, loops and every observation of a grouped edge.
export function neighborhood(index: FactIndex, focus: string, scope: Scope) {
	const { nodes, adjacent } = index;
	const root = nodes.get(focus);
	const queue: FactSummary[] = root ? [root] : [];
	const seen = new Map(queue.map(n => [n.instanceId, 0]));
	const peers = root && scope === "local" ? peerDistances(index, root) : undefined;
	const via = new Map<string, FactRelationGroup>();
	for (const node of queue) {
		const id = node.instanceId,
			edges = adjacent.get(id) ?? [];
		const depth = seen.get(id)!;
		if (depth >= (peers?.get(id) ?? Infinity)) continue;
		for (const edge of edges) {
			const next = otherEnd(edge, id),
				other = nodes.get(next);
			if (!other || seen.has(next)) continue;
			queue.push(other);
			seen.set(next, depth + 1);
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
	branch?: string;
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
export const MAX_CARDS = 2000;
export function groupGraph(net: Neighborhood, expanded: ReadonlySet<string>) {
	const clusters = new Map<string, Cluster>(),
		owners = new Map<string, Cluster>();
	for (const n of net.nodes) {
		const center = n.instanceId === net.focus;
		const key = center || expanded.has(typeKey(n.objectTypeRef)) ? "id:" + n.instanceId : typeKey(n.objectTypeRef);
		let c = clusters.get(key);
		if (!c) {
			const item = !center && expanded.has(typeKey(n.objectTypeRef));
			const title = net.focus && n.objectTypeRef === net.nodes[0]?.objectTypeRef ? "关联" + n.typeName : n.typeName;
			c = {
				key,
				title: center || item ? n.displayName : title,
				members: [],
				center,
				branch: item ? typeKey(n.objectTypeRef) : undefined,
				x: 0,
				y: 0,
				w: item ? 198 : 178,
				h: center ? 86 : item ? 45 : 70
			};
			clusters.set(key, c);
		}
		c.members.push(n);
		if (c.members.length > 1) c.h = 91;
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

// The prototype uses a grid of branches around a fixed focus. Choose the slots
// from the relationship graph so the same layout works with other models.
function placeBranches(parts: Cluster[], links: Wire[]) {
	const count = parts.length;
	if (count === 0) return;
	const cols = count < 3 ? count : count <= 9 ? 3 : Math.min(count, 2 * Math.ceil(Math.sqrt(count / 5)) + 1);
	const rows = Math.ceil(count / cols);
	const cx = Math.floor((cols - 1) / 2),
		cy = Math.floor((rows - 1) / 2);
	const slots = Array.from({ length: cols * rows }, (_, i) => ({ x: (i % cols) - cx, y: Math.floor(i / cols) - cy }));
	const length = (p: { x: number; y: number }) => p.x ** 2 + p.y ** 2;
	slots.sort((a, b) => length(a) - length(b));
	parts.forEach((p, i) => Object.assign(p, slots[i]));
	// Keep high-degree neighbours close. Bound the search for large schema inventories.
	if (count <= 40) {
		const neighbors = new Map(parts.map(p => [p, new Set<Cluster>()]));
		for (const { source, target } of links) {
			if (source === target) continue;
			neighbors.get(source)!.add(target);
			neighbors.get(target)!.add(source);
		}
		function cost() {
			let sum = 0;
			for (const [p, peers] of neighbors) {
				for (const q of peers) {
					const dx = Math.abs(p.x - q.x),
						dy = Math.abs(p.y - q.y);
					sum += (dx * dx + dy * dy + (dx && dy ? 0.7 : 0)) * (p.center || q.center ? 1.65 : 1);
				}
			}
			return sum;
		}
		// Include vacant positions in the search. The first slot belongs to the focus.
		const positions = [...parts, ...slots.slice(count)];
		function swap(i: number, j: number) {
			const a = positions[i]!,
				b = positions[j]!;
			[a.x, b.x] = [b.x, a.x];
			[a.y, b.y] = [b.y, a.y];
		}
		let best = cost();
		for (let pass = 0; pass < 5; pass++) {
			let improved = false;
			for (let i = 1; i < count; i++) {
				for (let j = i + 1; j < positions.length; j++) {
					swap(i, j);
					const next = cost();
					if (next < best - 0.01) {
						best = next;
						improved = true;
					} else swap(i, j);
				}
			}
			if (!improved) break;
		}
	}
	// Grow only the lanes occupied by expanded groups.
	for (const axis of ["x", "y"] as const) {
		const dimension = axis === "x" ? "w" : "h";
		const lanes = new Map<number, number>();
		for (const p of parts) lanes.set(p[axis], Math.max(lanes.get(p[axis]) ?? (axis === "x" ? 178 : 91), p[dimension]));
		let cursor = 0;
		for (const key of [...lanes.keys()].sort((a, b) => a - b)) {
			const size = lanes.get(key)!;
			lanes.set(key, cursor + size / 2);
			cursor += size + (axis === "x" ? 88 : rows === 3 ? 122 : 86);
		}
		const origin = lanes.get(0) ?? 0;
		for (const p of parts) p[axis] = lanes.get(p[axis])! - origin;
	}
}

export function layoutNetwork(net: Neighborhood, expanded: ReadonlySet<string>) {
	const base = groupGraph(net, new Set());
	const parts = base.cards;
	const blocks = parts.filter(p => p.members.length > 1 && expanded.has(p.key));
	const graph = blocks.length ? groupGraph(net, new Set(blocks.map(p => p.key))) : base;
	for (const p of blocks) {
		const cols = Math.ceil(Math.sqrt(p.members.length / 3.5));
		p.w = cols * 206 + 12;
		p.h = Math.ceil(p.members.length / cols) * 52 + 50;
	}
	placeBranches(parts, base.links);
	if (blocks.length) {
		for (const p of parts) {
			const rows = (p.h - 50) / 52;
			p.members.forEach((member, i) => {
				const card = graph.owners.get(member.instanceId)!;
				card.x = card.branch ? p.x - p.w / 2 + 109 + Math.floor(i / rows) * 206 : p.x;
				card.y = card.branch ? p.y - p.h / 2 + 65 + (i % rows) * 52 : p.y;
			});
		}
	}
	const root = graph.cards.find(c => c.center);
	const left = Math.min(0, ...parts.map(c => c.x - c.w / 2)) - 24;
	const right = Math.max(0, ...parts.map(c => c.x + c.w / 2)) + 24;
	const top = Math.min(0, ...parts.map(c => c.y - c.h / 2)) - 52;
	const bottom = Math.max(0, ...parts.map(c => c.y + c.h / 2)) + 52;
	return { ...graph, parts, blocks, root, left, top, width: right - left, height: bottom - top };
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
