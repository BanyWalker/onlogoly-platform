import { relationTargetIds, type GraphObject, type GraphRelation } from "./types";

export type Point = { x: number; y: number };
export type Positions = Record<string, Point>;
export type LayoutCommand = { before: Positions; after: Positions };
export type AlignAction = "left" | "center" | "right" | "top" | "middle" | "bottom" | "distribute-x" | "distribute-y";

export const NODE_WIDTH = 250;
export const NODE_HEIGHT = 112;
export type LayoutDirection = "horizontal" | "vertical";
export const LAYOUT_STEP_X = NODE_WIDTH + 80;
export const LAYOUT_STEP_Y = NODE_HEIGHT + 84;

// One undirected link per pair: repeated roles and union targets must not
// artificially pull a hub into the centre or inflate its layer's spacing.
function topology(objects: GraphObject[], relations: GraphRelation[]) {
	const nodes = [...new Map(objects.map(object => [object.id, object])).values()].sort((a, b) => a.id.localeCompare(b.id));
	const index = new Map(nodes.map((node, i) => [node.id, i]));
	const neighbors = nodes.map(() => new Set<number>());
	for (const relation of relations) {
		if (relation.status === "deprecated") continue;
		const source = index.get(relation.sourceType);
		if (source === undefined) continue;
		for (const targetId of relationTargetIds(relation)) {
			const target = index.get(targetId);
			if (target === undefined || target === source) continue;
			neighbors[source].add(target);
			neighbors[target].add(source);
		}
	}
	const components: number[][] = [];
	const visited = new Set<number>();
	for (let i = 0; i < nodes.length; i++) {
		if (visited.has(i)) continue;
		const members = [i];
		visited.add(i);
		for (let cursor = 0; cursor < members.length; cursor++) {
			for (const next of neighbors[members[cursor]]) {
				if (!visited.has(next)) { visited.add(next); members.push(next); }
			}
		}
		components.push(members);
	}
	return { nodes, neighbors: neighbors.map(links => new Set([...links].sort((a, b) => a - b))), components };
}

/** Shared relationship clustering. Optimize graph-distance stress on a collision-free
 * lattice; domain affinity is a soft constraint, never a hard disconnected row.
 * Fixed seeds and canonical IDs make retries and shuffled API responses stable.
 */
function clusteredComponent(nodes: GraphObject[], neighbors: Set<number>[]): Positions {
	const count = nodes.length;
	// Optimize once in logical coordinates. Neither viewport dimensions nor the
	// display direction can change the membership/order of a cluster.
	const columns = Math.max(1, Math.min(count, Math.ceil(Math.sqrt(count * 1.5))));
	const rows = Math.ceil(count / columns);
	const slots = Array.from({ length: columns * rows }, (_, i) => ({ x: i % columns, y: Math.floor(i / columns) }));
	const distances = nodes.map((_, source) => {
		const result = nodes.map(() => count);
		result[source] = 0;
		const queue = [source];
		for (let cursor = 0; cursor < queue.length; cursor++) {
			for (const next of neighbors[queue[cursor]]) {
				if (result[next] !== count) continue;
				result[next] = result[queue[cursor]] + 1;
				queue.push(next);
			}
		}
		return result;
	});
	const costs = nodes.map((a, i) => nodes.map((b, j) => {
		const distance = Math.max(1, distances[i][j]);
		return { ideal: distance * 1.12, weight: 1 / (distance * distance), affinity: a.domainId === b.domainId ? 0.28 : 0 };
	}));
	function pairCost(a: number, slotA: number, b: number, slotB: number) {
		const dx = slots[slotA].x - slots[slotB].x;
		const dy = (slots[slotA].y - slots[slotB].y) * 0.82;
		const distance = Math.hypot(dx, dy);
		const cost = costs[a][b];
		return cost.weight * (distance - cost.ideal) ** 2 + cost.affinity * distance * distance;
	}
	let best: number[] = [];
	let bestCost = Infinity;
	for (let seed = 1; seed <= 4; seed++) {
		let randomState = seed * 2654435761;
		const random = () => { randomState = (Math.imul(randomState, 1664525) + 1013904223) >>> 0; return randomState / 4294967296; };
		const assignment = nodes.map((_, i) => i);
		const occupants = slots.map((_, i) => i < count ? i : -1);
		const iterations = Math.min(36000, Math.max(2000, count * 600));
		for (let iteration = 0; iteration < iterations; iteration++) {
			const a = Math.floor(random() * count);
			const slotA = assignment[a];
			const slotB = Math.floor(random() * slots.length);
			const b = occupants[slotB];
			if (slotA === slotB) continue;
			let delta = 0;
			for (let other = 0; other < count; other++) {
				if (other === a || other === b) continue;
				delta += pairCost(a, slotB, other, assignment[other]) - pairCost(a, slotA, other, assignment[other]);
				if (b >= 0) delta += pairCost(b, slotA, other, assignment[other]) - pairCost(b, slotB, other, assignment[other]);
			}
			const temperature = 1.6 * (1 - iteration / iterations) ** 3;
			if (delta > 0 && random() >= Math.exp(-delta / Math.max(0.0001, temperature))) continue;
			assignment[a] = slotB;
			if (b >= 0) assignment[b] = slotA;
			occupants[slotA] = b;
			occupants[slotB] = a;
		}
		let total = 0;
		for (let a = 0; a < count; a++) for (let b = a + 1; b < count; b++) total += pairCost(a, assignment[a], b, assignment[b]);
		if (total < bestCost) { bestCost = total; best = [...assignment]; }
	}
	return Object.fromEntries(nodes.map((node, i) => [node.id, { x: slots[best[i]].x, y: slots[best[i]].y }]));
}

// Pack disconnected components in the same logical coordinate system before
// orienting the result. Vertical layout is a transpose of horizontal layout;
// spacing accounts for rectangular cards, whose text is never rotated.
export function relationshipLayout(objects: GraphObject[], relations: GraphRelation[], direction: LayoutDirection = "horizontal"): Positions {
	if (!objects.length) return {};
	const graph = topology(objects, relations);
	const originX = Math.min(...graph.nodes.map(object => object.layout.x));
	const originY = Math.min(...graph.nodes.map(object => object.layout.y));
	const result: Positions = {};
	let offsetX = 0, offsetY = 0, rowHeight = 0;
	const targetWidth = Math.ceil(Math.sqrt(graph.nodes.length * 1.5));
	for (const members of graph.components.sort((a, b) => b.length - a.length || a[0] - b[0])) {
		members.sort((a, b) => a - b);
		const localIndex = new Map(members.map((id, i) => [id, i]));
		const nodes = members.map(id => graph.nodes[id]);
		const neighbors = members.map(id => new Set([...graph.neighbors[id]].map(next => localIndex.get(next)!)));
		const local = clusteredComponent(nodes, neighbors);
		const points = Object.values(local);
		const width = Math.max(...points.map(point => point.x)) + 1;
		const height = Math.max(...points.map(point => point.y)) + 1;
		if (offsetX && offsetX + width > targetWidth) { offsetX = 0; offsetY += rowHeight + 0.5; rowHeight = 0; }
		for (const [id, point] of Object.entries(local)) {
			const x = offsetX + point.x, y = offsetY + point.y;
			result[id] = {
				x: Math.round(originX + (direction === "horizontal" ? x : y) * LAYOUT_STEP_X),
				y: Math.round(originY + (direction === "horizontal" ? y : x) * LAYOUT_STEP_Y)
			};
		}
		offsetX += width + 0.5;
		rowHeight = Math.max(rowHeight, height);
	}
	return result;
}

export function relationshipFocusId(objects: GraphObject[], relations: GraphRelation[], preferredIds: string[] = []): string | undefined {
	const graph = topology(objects, relations);
	const preferred = new Set(preferredIds);
	const candidates = graph.nodes.map((node, i) => ({ id: node.id, degree: graph.neighbors[i].size }));
	const filtered = candidates.filter(node => preferred.has(node.id));
	return (filtered.length ? filtered : candidates).sort((a, b) => b.degree - a.degree || a.id.localeCompare(b.id))[0]?.id;
}

export function alignedPositions(positions: Positions, action: AlignAction): Positions {
	const entries = Object.entries(positions);
	if (entries.length < 2) return {};
	const axis = ["left", "center", "right", "distribute-x"].includes(action) ? "x" : "y";
	const values = entries.map(([, point]) => point[axis]);
	const min = Math.min(...values);
	const max = Math.max(...values);
	const result: Positions = {};
	if (action.startsWith("distribute")) {
		if (entries.length < 3) return {};
		entries.sort((a, b) => a[1][axis] - b[1][axis]);
		entries.forEach(([id, point], order) => { result[id] = { ...point, [axis]: Math.round(min + (max - min) * order / (entries.length - 1)) }; });
	}
	else {
		const value = ["left", "top"].includes(action) ? min : ["right", "bottom"].includes(action) ? max : (min + max) / 2;
		for (const [id, point] of entries) result[id] = { ...point, [axis]: Math.round(value) };
	}
	return result;
}

export function changedPositions(before: Positions, after: Positions): LayoutCommand {
	const command: LayoutCommand = { before: {}, after: {} };
	for (const [id, point] of Object.entries(after)) {
		if (before[id] && (before[id].x !== point.x || before[id].y !== point.y)) {
			command.before[id] = { ...before[id] };
			command.after[id] = { x: Math.round(point.x), y: Math.round(point.y) };
		}
	}
	return command;
}

export function snapPosition(point: Point, stationary: Point[], tolerance: number, grid = false) {
	const result = grid ? { x: Math.round(point.x / 24) * 24, y: Math.round(point.y / 24) * 24 } : { ...point };
	const guides: { x?: number; y?: number } = {};
	for (const axis of ["x", "y"] as const) {
		const size = axis === "x" ? NODE_WIDTH : NODE_HEIGHT;
		let best = tolerance + 1;
		for (const other of stationary) {
			for (const offset of [0, size / 2, size]) {
				const distance = other[axis] - point[axis];
				if (Math.abs(distance) <= tolerance && Math.abs(distance) < best) {
					best = Math.abs(distance);
					result[axis] = other[axis];
					guides[axis] = other[axis] + offset;
				}
			}
		}
	}
	return { point: result, guides };
}
