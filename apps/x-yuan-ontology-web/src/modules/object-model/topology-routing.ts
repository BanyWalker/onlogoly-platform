import { nodeHeight, nodeWidth, type Point, type Region, type Branch, type BranchBundle } from "./topology";

const hw = nodeWidth / 2,
	hh = nodeHeight / 2;
type Plan = { positions: Map<string, Point>; regions: Region[]; classificationBoxes?: Box[] };
type Port = { cell: number; axis: number; point: Point };
type Box = { left: number; right: number; top: number; bottom: number };
type Entry = { key: number; score: number; cost: number };

// Sparse visibility grid. Neighbouring tracks let parallel arrows land at different ports.
function axis(values: number[], half: number, lanes: number[] = []) {
	const coords = new Set(lanes);
	for (const c of values) {
		for (const offset of [0, Math.min(half - 7, 22), half + 10, half + 16]) {
			coords.add(c - offset);
			coords.add(c + offset);
		}
	}
	return [...coords].sort((a, b) => a - b);
}

function push(heap: Entry[], value: Entry) {
	let i = heap.length;
	while (i > 0) {
		const parent = (i - 1) >> 1;
		if (heap[parent].score <= value.score) break;
		heap[i] = heap[parent];
		i = parent;
	}
	heap[i] = value;
}
function pop(heap: Entry[]) {
	const value = heap[0],
		last = heap.pop()!;
	if (heap.length) {
		let i = 0;
		while (i * 2 + 1 < heap.length) {
			let child = i * 2 + 1;
			if (child + 1 < heap.length && heap[child + 1].score < heap[child].score) child++;
			if (heap[child].score >= last.score) break;
			heap[i] = heap[child];
			i = child;
		}
		heap[i] = last;
	}
	return value;
}

function simplify(points: Point[]) {
	const out: Point[] = [];
	for (const p of points) {
		const a = out.at(-2),
			b = out.at(-1);
		if (b && b.x === p.x && b.y === p.y) continue;
		if (a && ((a.x === b!.x && a.x === p.x) || (a.y === b!.y && a.y === p.y))) out.pop();
		out.push(p);
	}
	return out;
}
export function roundedPath(points: Point[], radiusLimit = 14) {
	let d = "M" + points[0].x + " " + points[0].y;
	for (let i = 1; i < points.length - 1; i++) {
		const p = points[i],
			a = points[i - 1],
			b = points[i + 1];
		const before = Math.hypot(a.x - p.x, a.y - p.y),
			after = Math.hypot(b.x - p.x, b.y - p.y);
		const radius = Math.min(radiusLimit, before / 2, after / 2);
		if (!radius) continue;
		const near = (q: Point, length: number) =>
			p.x + ((q.x - p.x) / length) * radius + " " + (p.y + ((q.y - p.y) / length) * radius);
		d += " L" + near(a, before) + " Q" + p.x + " " + p.y + " " + near(b, after);
	}
	const end = points.at(-1)!;
	return d + " L" + end.x + " " + end.y;
}

// Replace right angles with 45° runs. The triangle removed at a turn must
// stay clear of every node and header. Leave a short straight run at each port.
function diagonalTurns(points: Point[], obstacles: Box[]) {
	if (points.length < 3) return points;
	const result = [points[0]];
	for (let i = 1; i < points.length - 1; i++) {
		const a = result.at(-1)!,
			p = points[i],
			b = points[i + 1];
		const ax = Math.sign(a.x - p.x),
			ay = Math.sign(a.y - p.y);
		const bx = Math.sign(b.x - p.x),
			by = Math.sign(b.y - p.y);
		const dx = ax + bx,
			dy = ay + by;
		let cut = Math.min(
			Math.hypot(p.x - a.x, p.y - a.y) - (i === 1 ? 10 : 0),
			Math.hypot(b.x - p.x, b.y - p.y) - (i === points.length - 2 ? 10 : 0)
		);
		if (Math.abs(dx) !== 1 || Math.abs(dy) !== 1) cut = 0;
		for (const box of obstacles) {
			if (cut < 8) break;
			if ((dx < 0 ? box.left > p.x : box.right < p.x) || (dy < 0 ? box.top > p.y : box.bottom < p.y)) continue;
			// In the inside quadrant the bevel is a line of constant Manhattan distance.
			const clearance = Math.max(0, box.left - p.x, p.x - box.right) + Math.max(0, box.top - p.y, p.y - box.bottom);
			cut = Math.min(cut, clearance - 1);
		}
		if (cut < 8) {
			if (p.x !== a.x || p.y !== a.y) result.push(p);
			continue;
		}
		const start = { x: p.x + ax * cut, y: p.y + ay * cut };
		if (start.x !== a.x || start.y !== a.y) result.push(start);
		result.push({ x: p.x + bx * cut, y: p.y + by * cut });
	}
	result.push(points.at(-1)!);
	return result;
}

// Each route may share one directed tree, rooted at either its source or its
// target. Never join both ends of a route to unrelated trees at a crossing.
type Fork = { key: number; point: Point; cost: number; parent?: Fork };
type Tree = { incoming: boolean; forks: Map<number, Fork> };

function routingTrees(edges: BranchBundle[], preferred: ReadonlySet<Branch>) {
	const fans = new Map<string, { incoming: boolean; edges: BranchBundle[]; priority: number }>();
	for (const edge of edges) {
		if (edge.source === edge.target) continue;
		for (const incoming of [false, true]) {
			const key = incoming ? "in/" + edge.target : "out/" + edge.source;
			let fan = fans.get(key);
			if (!fan) {
				fan = { incoming, edges: [], priority: 0 };
				fans.set(key, fan);
			}
			fan.edges.push(edge);
			if (edge.members.some(e => preferred.has(e))) fan.priority++;
		}
	}
	const trees = new Map<BranchBundle, Tree>();
	for (const fan of [...fans.values()].sort((a, b) => b.priority - a.priority || b.edges.length - a.edges.length)) {
		const free = fan.edges.filter(e => !trees.has(e));
		if (free.length < 2) continue;
		const tree: Tree = { incoming: fan.incoming, forks: new Map() };
		for (const e of free) trees.set(e, tree);
	}
	return trees;
}

export function routeTopology(
	plan: Plan,
	bundles: BranchBundle[],
	story: Branch[] = [],
	routing?: "diagonal" | ReadonlySet<Branch>
) {
	const bundlePriority = routing === "diagonal" ? undefined : routing;
	const points = Array.from(plan.positions.values());
	// Keep a lane in the gaps between domains and a grid row through each
	// header. Without the latter a long vertical step can jump over a title.
	const regions = routing ? plan.regions : [];
	const xs = axis(
			points.map(p => p.x),
			hw,
			regions.flatMap(r => [r.x + 3, r.x + r.width - 3])
		),
		ys = axis(
			points.map(p => p.y),
			hh,
			regions.flatMap(r => [r.y + 22, r.y + r.height - 3, r.y + r.height + 7])
		);
	const width = xs.length,
		size = width * ys.length;
	const xIndex = new Map(xs.map((x, i) => [x, i])),
		yIndex = new Map(ys.map((y, i) => [y, i]));
	const blocked = new Uint8Array(size);
	const obstacles: Box[] = points.map(p => ({
		left: p.x - hw - 6,
		right: p.x + hw + 6,
		top: p.y - hh - 6,
		bottom: p.y + hh + 6
	}));
	obstacles.push(...(plan.classificationBoxes ?? []));
	for (const region of plan.regions)
		obstacles.push({
			left: region.x + 8,
			right: region.x + Math.min(region.width - 10, 156),
			top: region.y + 4,
			bottom: region.y + 37
		});
	for (const region of regions) {
		const right = region.x + region.width;
		obstacles.push({ left: right - 132, right: right - 6, top: region.y + 4, bottom: region.y + 39 });
	}
	for (const box of obstacles) {
		const start = xs.findIndex(x => x >= box.left),
			end = xs.findLastIndex(x => x <= box.right);
		if (start < 0 || end < start) continue;
		for (let j = 0; j < ys.length; j++)
			if (ys[j] >= box.top && ys[j] <= box.bottom) blocked.fill(1, j * width + start, j * width + end + 1);
	}
	const gridPoint = (cell: number) => ({ x: xs[cell % width], y: ys[Math.floor(cell / width)] });
	const ports = new Map<string, Port[]>();
	for (const [id, p] of plan.positions) {
		const options: Port[] = [];
		function add(x: number, y: number, axis: number, point: Point) {
			const cell = yIndex.get(y)! * width + xIndex.get(x)!;
			if (!blocked[cell]) options.push({ cell, axis, point });
		}
		for (const s of [1, -1])
			for (const step of [0, 1, -1]) {
				const y = p.y + step * (hh - 7),
					x = p.x + step * 22;
				add(p.x + s * (hw + 10), y, 0, { x: p.x + s * (hw + 1), y });
				add(x, p.y + s * (hh + 10), 1, { x, y: p.y + s * (hh + 1) });
			}
		ports.set(id, options);
	}
	const usage = new Uint16Array(size * 2),
		ends = new Uint16Array(size);
	// Close parallel tracks can disappear under the neighbouring stroke's
	// clearance. Reserve space beside each run, but allow a perpendicular crossing.
	function reserve(key: number) {
		usage[key]++;
		if (!bundlePriority) return;
		const cell = key >> 1,
			vertical = key & 1;
		const coords = vertical ? xs : ys;
		const index = vertical ? cell % width : Math.floor(cell / width);
		for (const step of [-1, 1]) {
			for (let i = index + step; i >= 0 && i < coords.length && Math.abs(coords[i] - coords[index]) < 5; i += step) {
				usage[key + (i - index) * (vertical ? 2 : 2 * width)]++;
			}
		}
	}
	const costs = new Float64Array(size * 2),
		previous = new Int32Array(size * 2);
	const directions = [1, -1, width, -width];
	const routes = new Map<BranchBundle, Point[]>();
	const tips = new Map<BranchBundle, Fork>();
	// Reserve straight tracks for the story first, then shorter connections. Keep routes stable on hover.
	const distance = (e: BranchBundle) => {
		const a = plan.positions.get(e.source)!,
			b = plan.positions.get(e.target)!;
		return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
	};
	const pair = (e: Branch) => JSON.stringify([e.source, e.target]);
	const priority = new Set(story.map(pair));
	function rank(edge: BranchBundle) {
		if (!priority.has(pair(edge))) return 0;
		const a = plan.positions.get(edge.source)!,
			b = plan.positions.get(edge.target)!;
		// Keep the central ports for the forward arrow of a two-way mainline.
		return a.y === b.y && a.x < b.x ? 2 : 1;
	}
	const order = bundles
		.filter(e => ports.has(e.source) && ports.has(e.target))
		.map(e => ({ e, main: rank(e), preferred: e.members.some(m => bundlePriority?.has(m)) }))
		.sort((a, b) => b.main - a.main || Number(b.preferred) - Number(a.preferred) || distance(a.e) - distance(b.e))
		.map(item => item.e);
	const trees = bundlePriority && routingTrees(order, bundlePriority);
	for (const edge of order) {
		const tree = trees?.get(edge);
		const from = tree?.incoming ? edge.target : edge.source,
			to = tree?.incoming ? edge.source : edge.target;
		const a = plan.positions.get(from)!,
			b = plan.positions.get(to)!;
		if (edge.source === edge.target) {
			const y = a.y + hh + 1;
			routes.set(edge, [
				{ x: a.x - 14, y },
				{ x: a.x - 14, y: y + 20 },
				{ x: a.x + 14, y: y + 20 },
				{ x: a.x + 14, y }
			]);
			continue;
		}
		const sources = ports.get(from)!,
			goals = new Map(ports.get(to)!.map(port => [port.cell, port]));
		const heap: Entry[] = [];
		const extra = (port: Port, p: Point) =>
			Math.min(ends[port.cell], 6) * (trees ? 36 : 16) + (port.point.x === p.x || port.point.y === p.y ? 0 : 6);
		function visit(key: number, cost: number, parent: number) {
			if (cost >= costs[key]) return;
			costs[key] = cost;
			previous[key] = parent;
			const cell = key >> 1;
			const dx = Math.max(0, Math.abs(xs[cell % width] - b.x) - hw - 10),
				dy = Math.max(0, Math.abs(ys[Math.floor(cell / width)] - b.y) - hh - 10);
			push(heap, { key, cost, score: cost + dx + dy });
		}
		costs.fill(Infinity);
		// Multi-source A*: branching off an existing trunk is cheaper than
		// laying a parallel wire. A fresh port is still available for a detour.
		if (tree) for (const fork of tree.forks.values()) visit(fork.key, fork.cost, -2);
		sources.forEach(port => visit(port.cell * 2 + port.axis, extra(port, a), -1));
		let best = Infinity,
			final = -1;
		while (heap.length) {
			const { key, cost, score } = pop(heap);
			if (score >= best) break;
			if (cost > costs[key]) continue;
			const cell = key >> 1,
				axis = key & 1;
			const goal = goals.get(cell);
			if (goal) {
				const penalty = extra(goal, b) + (axis === goal.axis ? 0 : 22);
				if (cost + penalty < best) {
					best = cost + penalty;
					final = key;
				}
			}
			const x = cell % width,
				y = Math.floor(cell / width);
			for (let i = 0; i < 4; i++) {
				const next = cell + directions[i];
				if (next < 0 || next >= size || blocked[next] || (i === 0 && x === width - 1) || (i === 1 && x === 0)) continue;
				const dir = i >> 1;
				const length = dir === 0 ? Math.abs(xs[next % width] - xs[x]) : Math.abs(ys[Math.floor(next / width)] - ys[y]);
				const k = next * 2 + dir;
				const congestion = trees ? (usage[k] ? length * 1.4 : 0) + (usage[k ^ 1] ? 4 : 0) : Math.min(usage[k], 5) * 0.18 * length;
				visit(k, cost + length + congestion + (dir === axis ? 0 : 24), key);
			}
		}
		if (final < 0) {
			// Keep the branch discoverable even for a custom layout with no available corridor.
			const x = a.x + (b.x > a.x ? hw : -hw),
				y = b.y + (a.y < b.y ? -hh : hh);
			const fallback = [
				{ x, y: a.y },
				{ x: b.x, y: a.y },
				{ x: b.x, y }
			];
			routes.set(edge, tree?.incoming ? fallback.reverse() : fallback);
			continue;
		}
		const trail: number[] = [];
		ends[final >> 1]++;
		let key = final;
		while (previous[key] >= 0) {
			trail.push(key);
			key = previous[key];
		}
		const path: Point[] = [];
		let parent = previous[key] === -2 ? tree?.forks.get(key) : undefined;
		if (parent) {
			for (let p: Fork | undefined = parent; p; p = p.parent) path.push(p.point);
			path.reverse();
		} else {
			ends[key >> 1]++;
			const point = sources.find(p => p.cell === key >> 1)!.point;
			path.push(point);
			if (tree) parent = { key: -1, point, cost: 0 };
			trail.push(key);
		}
		for (const key of trail.reverse()) {
			reserve(key);
			const point = gridPoint(key >> 1);
			path.push(point);
			if (tree && parent) {
				const distance = Math.abs(point.x - parent.point.x) + Math.abs(point.y - parent.point.y);
				const cost = parent.cost + 0.24 * distance + (parent.key < 0 || (parent.key & 1) === (key & 1) ? 0 : 6);
				parent = { key, point, cost, parent };
				tree.forks.set(key, parent);
			}
		}
		if (parent) tips.set(edge, parent);
		path.push(goals.get(final >> 1)!.point);
		routes.set(edge, simplify(tree?.incoming ? path.reverse() : path));
	}
	return bundles.flatMap(edge => {
		const route = routes.get(edge);
		if (!route) return [];
		const diagonal = routing === "diagonal" && edge.source !== edge.target;
		const points = diagonal ? diagonalTurns(route, obstacles) : route;
		return [{ edge, points, d: roundedPath(points, diagonal ? 17 : 14), tip: tips.get(edge) }];
	});
}

type RoutedLine = { edge: BranchBundle; d: string; tip?: Fork };

// A compound stroke paints the shared geometry just once. Hit areas follow
// actual tree ancestry, so unrelated paths crossing at a grid cell stay separate.
export function groupWires<T extends RoutedLine>(lines: T[]) {
	const roots = new Map<Fork | RoutedLine, T[]>();
	const members = new Map<Fork, BranchBundle[]>();
	for (const line of lines) {
		let root: Fork | RoutedLine = line;
		for (let fork = line.tip; fork; fork = fork.parent) {
			root = fork;
			const edges = members.get(fork);
			if (edges) edges.push(line.edge);
			else members.set(fork, [line.edge]);
		}
		const group = roots.get(root);
		if (group) group.push(line);
		else roots.set(root, [line]);
	}
	const trunks: { d: string; edges: BranchBundle[] }[] = [];
	const visited = new Set<Fork>();
	// Descendants appear before their parents. Coalesce grid steps until
	// the next junction, even when filtering removes some of the branches.
	for (const [tip, edges] of members) {
		if (edges.length < 2 || visited.has(tip) || !tip.parent) continue;
		const points = [tip.point];
		let fork: Fork = tip;
		while (fork.parent && members.get(fork)?.length === edges.length) {
			visited.add(fork);
			fork = fork.parent;
			points.push(fork.point);
		}
		trunks.push({ d: roundedPath(simplify(points)), edges });
	}
	return { groups: [...roots.values()], trunks };
}

type LabelLine = { points: Point[]; edge: BranchBundle };

// Keep all names on a directed pair. Break long lists between names where possible.
function labelSize(edge: BranchBundle, maxWidth: number) {
	const rows: string[] = [];
	let row = "",
		size = 0,
		width = 0;
	const measure = (text: string) => [...text].reduce((sum, c) => sum + (c.charCodeAt(0) > 255 ? 13 : 8), 0);
	function flush() {
		rows.push(row);
		width = Math.max(width, size);
		row = "";
		size = 0;
	}
	for (const member of edge.members) {
		if (row && size + 13 + measure(member.name) > maxWidth) flush();
		for (const char of (row ? "、" : "") + member.name) {
			const advance = measure(char);
			if (size + advance > maxWidth && row) flush();
			row += char;
			size += advance;
		}
	}
	flush();
	// Two rows still fit in the clear strip between consecutive object rows.
	return { rows, width: Math.max(40, width + 12), height: rows.length === 1 ? 22 : 2 + rows.length * 14 };
}

// Prefer the separate end of each branch over the common trunk near the focused object.
function labelAnchors(line: LabelLine, center: string) {
	const points = line.edge.source === center ? [...line.points].reverse() : line.points;
	const anchors: (Point & { distance: number })[] = [];
	let length = 0;
	for (let i = 1; i < points.length; i++) {
		const a = points[i - 1],
			dx = points[i].x - a.x,
			dy = points[i].y - a.y;
		const span = Math.hypot(dx, dy),
			steps = Math.max(1, Math.ceil(span / 16));
		for (let j = 0; j < steps; j++) {
			const t = (j + 0.5) / steps;
			anchors.push({ x: a.x + t * dx, y: a.y + t * dy, distance: length + t * span });
		}
		length += span;
	}
	const ideal = center && line.edge.source !== line.edge.target ? Math.min(115, length * 0.34) : length / 2;
	return { length, anchors: anchors.map(p => ({ ...p, score: Math.abs(p.distance - ideal) * 0.08 })) };
}

// A focused line must always be labelled. Place the shortest, most constrained
// routes first and use a short leader when there is no space on the line itself.
export function placeFocusLabels<T extends LabelLine>(lines: T[], plan: Plan & { width: number; height: number }, center = "") {
	const boxes: Box[] = Array.from(plan.positions.values(), p => ({
		left: p.x - hw - 3,
		right: p.x + hw + 3,
		top: p.y - hh - 3,
		bottom: p.y + hh + 3
	}));
	boxes.push(...(plan.classificationBoxes ?? []));
	for (const r of plan.regions) {
		boxes.push({ left: r.x + 5, right: r.x + Math.min(164, r.width), top: r.y, bottom: r.y + 44 });
		boxes.push({ left: r.x + r.width - 138, right: r.x + r.width - 4, top: r.y, bottom: r.y + 41 });
	}
	const ranked = lines.map(line => ({
		line,
		...labelSize(line.edge, Math.min(260, plan.width - 20)),
		...labelAnchors(line, center)
	}));
	// Shared tracks are a last resort. A label placed after a fork identifies
	// its own branch rather than suggesting the name applies to the whole trunk.
	const cell = (p: Point) => Math.round(p.x / 20) + "/" + Math.round(p.y / 20);
	const traffic = new Map<string, number>();
	for (const { anchors } of ranked) {
		for (const key of new Set(anchors.map(cell))) traffic.set(key, (traffic.get(key) ?? 0) + 1);
	}
	ranked.sort((a, b) => a.length / a.width - b.length / b.width);
	return ranked.map(({ line, anchors, width, height, rows }) => {
		const w = width / 2,
			h = height / 2;
		let best = Infinity,
			x = 0,
			y = 0,
			anchor = anchors[0];
		function tryAt(px: number, py: number, p: typeof anchor) {
			const cx = Math.max(w + 2, Math.min(plan.width - w - 2, px)),
				cy = Math.max(h + 2, Math.min(plan.height - h - 2, py));
			const dx = Math.abs(cx - p.x),
				dy = Math.abs(cy - p.y);
			const score = p.score + dx * 0.55 + dy + Math.max(0, dx - w, dy - h) * 2;
			if (score >= best || boxes.some(b => cx - w < b.right && cx + w > b.left && cy - h < b.bottom && cy + h > b.top)) return;
			x = cx;
			y = cy;
			anchor = p;
			best = score;
		}
		for (const p of anchors) {
			p.score += Math.min(4, traffic.get(cell(p))! - 1) * 8;
			if (p.score >= best) continue;
			tryAt(p.x, p.y, p);
			for (const shift of [-5, 5, -9, 9]) tryAt(p.x, p.y + shift, p);
		}
		// For short edges and self-loops, find the nearest free horizontal interval
		// between obstacles. An interval can start or end at any obstacle boundary.
		if (best > 26) {
			const ys = new Set([h + 2, plan.height - h - 2, ...boxes.flatMap(b => [b.bottom + h, b.top - h])]);
			for (const cy of ys) {
				if (cy - h < 0 || cy + h > plan.height || anchors.every(p => p.score + Math.abs(p.y - cy) >= best)) continue;
				const row = boxes.filter(b => cy - h < b.bottom && cy + h > b.top).sort((a, b) => a.left - b.left);
				let left = 2;
				for (let i = 0; i <= row.length; i++) {
					const right = row[i]?.left ?? plan.width - 2;
					if (right - left >= width) {
						for (const p of anchors) tryAt(Math.min(right - w, Math.max(left + w, p.x)), cy, p);
					}
					if (row[i]) left = Math.max(row[i].right, left);
				}
			}
		}
		if (!Number.isFinite(best)) {
			x = Math.max(w, Math.min(plan.width - w, anchor.x));
			y = Math.max(...boxes.map(b => b.bottom), plan.height) + h;
		}
		boxes.push({ left: x - w - 4, right: x + w + 4, top: y - h - 3, bottom: y + h + 3 });
		const leader = Math.abs(anchor.x - x) > w || Math.abs(anchor.y - y) > h ? { x: anchor.x - x, y: anchor.y - y } : undefined;
		return { ...line, x, y, width, height, rows, leader };
	});
}

// Label only a free section of the route. Hide collisions at overview scale.
export function placeLabels(lines: { name: string; points: Point[] }[], plan: Plan) {
	const boxes: Box[] = Array.from(plan.positions.values(), p => ({
		left: p.x - hw - 3,
		right: p.x + hw + 3,
		top: p.y - hh - 3,
		bottom: p.y + hh + 3
	}));
	boxes.push(...(plan.classificationBoxes ?? []));
	for (const r of plan.regions) boxes.push({ left: r.x + 8, right: r.x + 160, top: r.y, bottom: r.y + 36 });
	return lines.map(line => {
		const width = Math.max(
			42,
			[...line.name].reduce((n, c) => n + (c.charCodeAt(0) > 255 ? 13 : 7), 12)
		);
		const candidates = line.points
			.slice(1)
			.map((p, i) => {
				const a = line.points[i];
				return { p, a, rank: Math.abs(p.x - a.x) + Math.abs(p.y - a.y) * 0.45 };
			})
			.sort((a, b) => b.rank - a.rank);
		for (const { p, a } of candidates) {
			for (const offset of [0, -16, 16])
				for (const f of [0.5, 0.33, 0.67]) {
					const x = a.x + (p.x - a.x) * f,
						y = a.y + (p.y - a.y) * f + offset;
					const box = { left: x - width / 2 - 3, right: x + width / 2 + 3, top: y - 13, bottom: y + 13 };
					if (
						box.left < 0 ||
						box.top < 0 ||
						boxes.some(b => box.left < b.right && box.right > b.left && box.top < b.bottom && box.bottom > b.top)
					)
						continue;
					boxes.push(box);
					return { x, y, width };
				}
		}
		return undefined;
	});
}
