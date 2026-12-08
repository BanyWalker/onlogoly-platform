import { NODE_HEIGHT, NODE_WIDTH, type Point, type Positions } from "./canvas-layout";

export type RouteRequest = { id: string; source: Point; target: Point; sourceSide: string; targetSide: string };
export type PortAlignmentRequest = RouteRequest & { sourceId: string; targetId: string };
export type ConnectionSidesRequest = Pick<PortAlignmentRequest, "id" | "sourceId" | "targetId" | "sourceSide" | "targetSide">;
export type ConnectionRoute = { vertices: Point[]; points: Point[]; label?: { distance: number; offset: number; center?: Point } };
type Rect = { x: number; y: number; width: number; height: number };
const CLEARANCE = 24;
const PORT_GAP = 12;
const BEND_COST = 36;
const CROSSING_COST = 72;
export const RELATION_LABEL_FONT_SIZE = 10;
export const RELATION_LABEL_LINE_HEIGHT = 12;
const labelCharacterWidth = (char: string) => char.charCodeAt(0) > 255 ? RELATION_LABEL_FONT_SIZE : RELATION_LABEL_FONT_SIZE * 0.6;

/** Distinct objects use straight links. Self relationships return to a second
 * real boundary port through a compact outside loop, never a floating endpoint. */
export function directConnectionRoutes(requests: PortAlignmentRequest[]): Map<string, ConnectionRoute> {
	return new Map(requests.map(request => {
		if (request.sourceId !== request.targetId) return [request.id, { vertices: [], points: [request.source, request.target] }];
		const { source, target, targetSide } = request;
		const outside = stub(target, targetSide);
		const vertical = targetSide === "p-left" || targetSide === "p-right";
		const vertices = vertical
			? [{ x: outside.x, y: source.y }, { x: outside.x, y: target.y }]
			: [{ x: source.x, y: outside.y }, { x: target.x, y: outside.y }];
		return [request.id, { vertices, points: [source, ...vertices, target] }];
	}));
}

/** Wrap the displayed name without changing its authoritative relation name. */
export function routeLabelText(text: string, points: Point[]) {
	const a = points[0], b = points[points.length - 1];
	const length = a && b ? Math.hypot(b.x - a.x, b.y - a.y) : 132;
	const width = points.length <= 2 && a && b && Math.abs(b.x - a.x) >= Math.abs(b.y - a.y) ? Math.max(40, Math.min(132, length - 24)) : 132;
	return text.split("\n").flatMap(line => {
		const lines: string[] = [];
		let part = "", used = 0;
		for (const char of line) {
			const size = labelCharacterWidth(char);
			if (part && used + size > width) { lines.push(part); part = ""; used = 0; }
			part += char; used += size;
		}
		lines.push(part);
		return lines;
	}).join("\n");
}

/** Keep distinct relationship ports far enough apart by using another card side
 * when a crowded side cannot hold them. Prefer the side facing the other node. */
export function balanceConnectionSides(positions: Positions, requests: ConnectionSidesRequest[]): ConnectionSidesRequest[] {
	const result = requests.map(request => ({ ...request }));
	const endpoints = result.flatMap(request => [
		{ request, key: "sourceSide" as const, objectId: request.sourceId, otherId: request.targetId },
		{ request, key: "targetSide" as const, objectId: request.targetId, otherId: request.sourceId }
	]);
	const sides = ["p-left", "p-right", "p-top", "p-bottom"];
	const capacity = (side: string) => Math.floor(((side === "p-left" || side === "p-right" ? NODE_HEIGHT : NODE_WIDTH) - 40) / PORT_GAP) + 1;
	const anchor = (position: Point, side: string) => ({
		x: position.x + (side === "p-left" ? 0 : side === "p-right" ? NODE_WIDTH : NODE_WIDTH / 2),
		y: position.y + (side === "p-top" ? 0 : side === "p-bottom" ? NODE_HEIGHT : NODE_HEIGHT / 2)
	});
	for (const objectId of Object.keys(positions).sort()) {
		const local = endpoints.filter(endpoint => endpoint.objectId === objectId);
		const load = (side: string) => local.filter(endpoint => endpoint.request[endpoint.key] === side).length;
		for (let attempt = 0; attempt < local.length; attempt++) {
			const crowded = sides.filter(side => load(side) > capacity(side));
			if (!crowded.length) break;
			const candidates = local.flatMap(endpoint => {
				const currentSide = endpoint.request[endpoint.key];
				const other = positions[endpoint.otherId];
				if (!crowded.includes(currentSide) || !other || endpoint.objectId === endpoint.otherId) return [];
				const otherCenter = { x: other.x + NODE_WIDTH / 2, y: other.y + NODE_HEIGHT / 2 };
				const current = anchor(positions[objectId], currentSide);
				const distance = (point: Point) => Math.abs(point.x - otherCenter.x) + Math.abs(point.y - otherCenter.y);
				return sides.filter(side => side !== currentSide && load(side) < capacity(side)).map(side => {
					const point = anchor(positions[objectId], side);
					const away = side === "p-left" ? otherCenter.x > point.x : side === "p-right" ? otherCenter.x < point.x : side === "p-top" ? otherCenter.y > point.y : otherCenter.y < point.y;
					return { endpoint, side, score: distance(point) - distance(current) + (away ? 120 : 0) + (load(side) / capacity(side)) ** 2 * 120 };
				});
			}).sort((a, b) => a.score - b.score || a.endpoint.request.id.localeCompare(b.endpoint.request.id) || a.side.localeCompare(b.side));
			const best = candidates[0];
			if (!best) break;
			best.endpoint.request[best.endpoint.key] = best.side;
		}
	}
	return result;
}

/** Align facing ports only when a straight corridor is clear. Keep separate
 * ports for distinct relationships, including links in opposite directions. */
export function alignConnectionPorts(positions: Positions, requests: PortAlignmentRequest[]): PortAlignmentRequest[] {
	const aligned = requests.map(request => ({ ...request, source: { ...request.source }, target: { ...request.target } }));
	const endpoints = aligned.flatMap(request => [
		{ requestId: request.id, objectId: request.sourceId, side: request.sourceSide, point: request.source },
		{ requestId: request.id, objectId: request.targetId, side: request.targetSide, point: request.target }
	]);
	const ordered = [...aligned].sort((a, b) => Math.abs(a.source.x - a.target.x) + Math.abs(a.source.y - a.target.y) - Math.abs(b.source.x - b.target.x) - Math.abs(b.source.y - b.target.y) || a.id.localeCompare(b.id));
	for (const request of ordered) {
		if (request.sourceId === request.targetId) continue;
		const sourceNode = positions[request.sourceId], targetNode = positions[request.targetId];
		if (!sourceNode || !targetNode) continue;
		const horizontal = request.sourceSide === "p-left" || request.sourceSide === "p-right";
		const opposing = horizontal
			? request.sourceSide === "p-right" && request.targetSide === "p-left" && request.source.x < request.target.x || request.sourceSide === "p-left" && request.targetSide === "p-right" && request.source.x > request.target.x
			: request.sourceSide === "p-bottom" && request.targetSide === "p-top" && request.source.y < request.target.y || request.sourceSide === "p-top" && request.targetSide === "p-bottom" && request.source.y > request.target.y;
		if (!opposing) continue;
		const axis = horizontal ? "y" : "x";
		const size = horizontal ? NODE_HEIGHT : NODE_WIDTH;
		const min = Math.max(sourceNode[axis], targetNode[axis]) + 20;
		const max = Math.min(sourceNode[axis], targetNode[axis]) + size - 20;
		if (min > max) continue;
		const peers = endpoints.filter(endpoint => endpoint.requestId !== request.id && (
			endpoint.objectId === request.sourceId && endpoint.side === request.sourceSide ||
			endpoint.objectId === request.targetId && endpoint.side === request.targetSide
		));
		const middle = (request.source[axis] + request.target[axis]) / 2;
		const candidates = [...new Set([middle, request.source[axis], request.target[axis], min, max,
			...peers.flatMap(endpoint => [endpoint.point[axis] - PORT_GAP, endpoint.point[axis] + PORT_GAP])])]
			.filter(value => value >= min && value <= max)
			.sort((a, b) => Math.abs(a - middle) - Math.abs(b - middle) || a - b);
		for (const value of candidates) {
			if (peers.some(endpoint => Math.abs(endpoint.point[axis] - value) < PORT_GAP)) continue;
			const start = { ...request.source, [axis]: value }, end = { ...request.target, [axis]: value };
			const obstructed = Object.entries(positions).some(([id, point]) => {
				if (id === request.sourceId || id === request.targetId) return false;
				return horizontal
					? value > point.y - CLEARANCE && value < point.y + NODE_HEIGHT + CLEARANCE && Math.max(start.x, end.x) > point.x - CLEARANCE && Math.min(start.x, end.x) < point.x + NODE_WIDTH + CLEARANCE
					: value > point.x - CLEARANCE && value < point.x + NODE_WIDTH + CLEARANCE && Math.max(start.y, end.y) > point.y - CLEARANCE && Math.min(start.y, end.y) < point.y + NODE_HEIGHT + CLEARANCE;
			});
			if (obstructed) continue;
			request.source[axis] = value;
			request.target[axis] = value;
			break;
		}
	}
	return aligned;
}

function stub(point: Point, side: string): Point {
	return { x: point.x + (side === "p-left" ? -CLEARANCE : side === "p-right" ? CLEARANCE : 0), y: point.y + (side === "p-top" ? -CLEARANCE : side === "p-bottom" ? CLEARANCE : 0) };
}

function trackCoordinates(values: number[]) {
	const boundaries = [...new Set(values)].sort((a, b) => a - b);
	// Reserve intermediate lanes as well as obstacle boundaries. Without them, several
	// relationships in a narrow corridor have only the same two tracks to use.
	const middle = boundaries.slice(1).flatMap((value, i) => value - boundaries[i] >= PORT_GAP ? [0.25, 0.5, 0.75].map(fraction => boundaries[i] + (value - boundaries[i]) * fraction) : []);
	return [...boundaries, ...middle].sort((a, b) => a - b);
}

function simplify(points: Point[]) {
	const result: Point[] = [];
	for (const point of points) {
		if (result.at(-1)?.x === point.x && result.at(-1)?.y === point.y) continue;
		while (result.length > 1) {
			const a = result[result.length - 2], b = result[result.length - 1];
			if (!((a.x === b.x && b.x === point.x) || (a.y === b.y && b.y === point.y))) break;
			result.pop();
		}
		result.push(point);
	}
	return result;
}

class MinHeap {
	items: { state: number; cost: number; estimate: number }[] = [];
	push(item: { state: number; cost: number; estimate: number }) {
		let i = this.items.length;
		this.items.push(item);
		while (i > 0) {
			const parent = (i - 1) >> 1;
			if (this.items[parent].estimate <= item.estimate) break;
			this.items[i] = this.items[parent]; i = parent;
		}
		this.items[i] = item;
	}
	pop() {
		const first = this.items[0];
		const last = this.items.pop()!;
		if (this.items.length) {
			let i = 0;
			while (i * 2 + 1 < this.items.length) {
				let child = i * 2 + 1;
				if (child + 1 < this.items.length && this.items[child + 1].estimate < this.items[child].estimate) child++;
				if (this.items[child].estimate >= last.estimate) break;
				this.items[i] = this.items[child]; i = child;
			}
			this.items[i] = last;
		}
		return first;
	}
}

/** Shared rectilinear visibility grid. A* treats every card as an obstacle,
 * separates occupied tracks, penalizes bends/crossings, and reserves routes in a
 * stable shortest-first order. No router fallback is allowed through a card.
 */
export function routeConnections(positions: Positions, requests: RouteRequest[]): Map<string, ConnectionRoute> {
	let best = new Map<string, ConnectionRoute>();
	let priority: string[] = [];
	for (let attempt = 0; attempt < Math.min(8, requests.length + 1); attempt++) {
		const { routes, failedId } = routeConnectionsAttempt(positions, requests, priority);
		if (routes.size > best.size) best = routes;
		if (!failedId) return routes;
		// Reroute the whole set with the blocked relationship first. Reusing a
		// partial plan would leave its port trapped by earlier track reservations.
		priority = [failedId, ...priority.filter(id => id !== failedId)];
	}
	return best;
}

function routeConnectionsAttempt(positions: Positions, requests: RouteRequest[], priority: string[]): { routes: Map<string, ConnectionRoute>; failedId?: string } {
	const routes = new Map<string, ConnectionRoute>();
	if (!requests.length) return { routes };
	const obstacles = Object.values(positions).map(point => ({ x: point.x - CLEARANCE, y: point.y - CLEARANCE, width: NODE_WIDTH + CLEARANCE * 2, height: NODE_HEIGHT + CLEARANCE * 2 }));
	const endpoints = requests.flatMap(request => [stub(request.source, request.sourceSide), stub(request.target, request.targetSide)]);
	const xs = trackCoordinates([...obstacles.flatMap(rect => [rect.x, rect.x + rect.width]), ...endpoints.map(point => point.x)]);
	const ys = trackCoordinates([...obstacles.flatMap(rect => [rect.y, rect.y + rect.height]), ...endpoints.map(point => point.y)]);
	xs.unshift(xs[0] - 48); xs.push(xs.at(-1)! + 48);
	ys.unshift(ys[0] - 48); ys.push(ys.at(-1)! + 48);
	const width = xs.length, size = width * ys.length;
	const xIndex = new Map(xs.map((x, i) => [x, i]));
	const yIndex = new Map(ys.map((y, i) => [y, i]));
	// Reserve every port's escape point before routing the first relationship.
	// Otherwise an earlier path can occupy all exits of a later port.
	const reserved = new Set(endpoints.map(point => yIndex.get(point.y)! * width + xIndex.get(point.x)!));
	const blockedH = new Uint8Array(size), blockedV = new Uint8Array(size);
	const usedH = new Uint16Array(size), usedV = new Uint16Array(size);
	const throughH = new Uint16Array(size), throughV = new Uint16Array(size);
	for (let y = 0; y < ys.length; y++) for (let x = 0; x < width; x++) {
		const id = y * width + x;
		for (const rect of obstacles) {
			if (ys[y] > rect.y && ys[y] < rect.y + rect.height && x + 1 < width && xs[x] < rect.x + rect.width && xs[x + 1] > rect.x) blockedH[id] = 1;
			if (xs[x] > rect.x && xs[x] < rect.x + rect.width && y + 1 < ys.length && ys[y] < rect.y + rect.height && ys[y + 1] > rect.y) blockedV[id] = 1;
		}
	}
	const rank = new Map(priority.map((id, index) => [id, index]));
	const ordered = [...requests].sort((a, b) => (rank.get(a.id) ?? requests.length) - (rank.get(b.id) ?? requests.length) || Math.abs(a.source.x - a.target.x) + Math.abs(a.source.y - a.target.y) - Math.abs(b.source.x - b.target.x) - Math.abs(b.source.y - b.target.y) || a.id.localeCompare(b.id));
	for (const request of ordered) {
		const from = stub(request.source, request.sourceSide), to = stub(request.target, request.targetSide);
		const source = yIndex.get(from.y)! * width + xIndex.get(from.x)!;
		const target = yIndex.get(to.y)! * width + xIndex.get(to.x)!;
		const sourceAxis = request.sourceSide === "p-left" || request.sourceSide === "p-right" ? 0 : 1;
		const targetAxis = request.targetSide === "p-left" || request.targetSide === "p-right" ? 0 : 1;
		const costs = new Float64Array(size * 2).fill(Infinity);
		const previous = new Int32Array(size * 2).fill(-1);
		const heap = new MinHeap();
		const start = source * 2 + sourceAxis;
		costs[start] = 0;
		heap.push({ state: start, cost: 0, estimate: Math.abs(from.x - to.x) + Math.abs(from.y - to.y) });
		let end = -1;
		while (heap.items.length) {
			const current = heap.pop();
			if (current.cost !== costs[current.state]) continue;
			const cell = current.state >> 1, axis = current.state % 2;
			if (cell === target) { end = current.state; break; }
			const x = cell % width, y = Math.floor(cell / width);
			const nextCells = [x > 0 ? cell - 1 : -1, x + 1 < width ? cell + 1 : -1, y > 0 ? cell - width : -1, y + 1 < ys.length ? cell + width : -1];
			for (let direction = 0; direction < 4; direction++) {
				const next = nextCells[direction];
				if (next < 0) continue;
				if (next !== source && next !== target && reserved.has(next)) continue;
				const nextAxis = direction < 2 ? 0 : 1;
				const track = Math.min(cell, next);
				if ((nextAxis === 0 ? blockedH : blockedV)[track]) continue;
				const nx = next % width, ny = Math.floor(next / width);
				const length = Math.abs(xs[x] - xs[nx]) + Math.abs(ys[y] - ys[ny]);
				if ((nextAxis === 0 ? usedH : usedV)[track] > 0) continue;
				const crossings = (nextAxis === 0 ? throughV : throughH)[next];
				const bend = axis !== nextAxis ? BEND_COST : 0;
				const terminalBend = next === target && nextAxis !== targetAxis ? BEND_COST : 0;
				const cost = current.cost + length + bend + terminalBend + crossings * CROSSING_COST;
				const state = next * 2 + nextAxis;
				if (cost >= costs[state]) continue;
				costs[state] = cost; previous[state] = current.state;
				heap.push({ state, cost, estimate: cost + Math.abs(xs[nx] - to.x) + Math.abs(ys[ny] - to.y) });
			}
		}
		// Overlapping manually positioned cards can enclose an endpoint. Let X6's
		// obstacle router handle that case rather than drawing a direct shortcut.
		if (end < 0) return { routes, failedId: request.id };
		const cells: number[] = [];
		for (let state = end; state >= 0; state = previous[state]) cells.push(state >> 1);
		cells.reverse();
		for (let i = 1; i < cells.length; i++) {
			const a = cells[i - 1], b = cells[i], horizontal = Math.floor(a / width) === Math.floor(b / width);
			(horizontal ? usedH : usedV)[Math.min(a, b)]++;
			(horizontal ? throughH : throughV)[a]++;
			(horizontal ? throughH : throughV)[b]++;
		}
		const points = simplify([request.source, ...cells.map(cell => ({ x: xs[cell % width], y: ys[Math.floor(cell / width)] })), request.target]);
		routes.set(request.id, { points, vertices: points.slice(1, -1) });
	}
	return { routes };
}

function overlapArea(a: Rect, b: Rect) {
	return Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)) *
		Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));
}

/** Labels may move along their own path, never away from it. */
export function placeRouteLabels(routes: Map<string, ConnectionRoute>, positions: Positions, labels: Map<string, string>, fontScale = 1) {
	const cards: Rect[] = Object.values(positions).map(point => ({ x: point.x - 4, y: point.y - 4, width: NODE_WIDTH + 8, height: NODE_HEIGHT + 8 }));
	const occupied: Rect[] = [];
	const lengthOf = (route: ConnectionRoute) => route.points.slice(1).reduce((sum, point, i) => sum + Math.hypot(point.x - route.points[i].x, point.y - route.points[i].y), 0);
	// Short connections have few legal positions. Reserve their label space
	// first, then place long through-lines in another free part of their path.
	for (const [id, route] of [...routes].sort((a, b) => lengthOf(a[1]) - lengthOf(b[1]))) {
		const text = labels.get(id);
		if (!text) continue;
		const lines = text.split("\n");
		const width = Math.max(...lines.map(line => [...line].reduce((sum, char) => sum + labelCharacterWidth(char), 12))) * fontScale;
		const height = (lines.length * RELATION_LABEL_LINE_HEIGHT + 8) * fontScale;
		const lengths = route.points.slice(1).map((point, i) => Math.hypot(point.x - route.points[i].x, point.y - route.points[i].y));
		const total = lengths.reduce((sum, length) => sum + length, 0);
		const candidates: { distance: number; offset: number; rect: Rect; cardOverlap: number; labelOverlap: number; score: number }[] = [];
		let travelled = 0;
		lengths.forEach((length, i) => {
			const a = route.points[i], b = route.points[i + 1];
			const horizontal = a.y === b.y;
			if (length > 0) {
				// Resolve crowding along the segment. No callout offsets or leaders.
				const fractions = new Set([0.5, 0.3, 0.7, 0.15, 0.85]);
				for (let along = 24; along < length; along += 48) fractions.add(along / length);
				for (const fraction of fractions) {
					const offset = 0;
					const x = a.x + (b.x - a.x) * fraction;
					const y = a.y + (b.y - a.y) * fraction;
					const rect = { x: x - width / 2, y: y - height / 2, width, height };
					const cardOverlap = cards.reduce((sum, other) => sum + overlapArea(rect, other), 0);
					const labelOverlap = occupied.reduce((sum, other) => sum + overlapArea(rect, other), 0);
					const distance = total ? (travelled + length * fraction) / total : 0.5;
					candidates.push({ distance, offset, rect, cardOverlap, labelOverlap, score: (horizontal ? 0 : 100) + Math.abs(distance - 0.5) * 60 + Math.abs(offset) });
				}
			}
			travelled += length;
		});
		// If no collision-free space exists, keep the least overlapping on-line
		// placement. Count area rather than cards:
		// two tiny corner overlaps are preferable to burying text inside one card.
		const best = candidates.sort((a, b) => a.cardOverlap - b.cardOverlap || a.labelOverlap - b.labelOverlap || a.score - b.score)[0];
		if (best) { route.label = { distance: best.distance, offset: best.offset, center: { x: best.rect.x + width / 2, y: best.rect.y + height / 2 } }; occupied.push(best.rect); }
		else route.label = { distance: 0.5, offset: 0, center: route.points[0] };
	}
}
