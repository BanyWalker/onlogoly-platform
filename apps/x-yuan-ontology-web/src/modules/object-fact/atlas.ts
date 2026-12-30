import type { FactRelationGroup, FactSummary } from "./types";
import { countRecords, type Neighborhood } from "./network.ts";
import { subset } from "./network-explore.ts";

export function atlasSubset(full: Neighborhood, relation: string) {
	const edges = relation ? full.edges.filter(e => e.relationName === relation) : full.edges;
	const ids = new Set<string>();
	for (const e of edges) {
		ids.add(e.sourceInstanceId);
		ids.add(e.targetInstanceId);
	}
	return subset(
		full.nodes.filter(n => ids.has(n.instanceId)),
		edges
	);
}

export function atlasSelection(edges: FactRelationGroup[], ids: Set<string>) {
	const inner: FactRelationGroup[] = [],
		outer: FactRelationGroup[] = [];
	for (const edge of edges) {
		const a = ids.has(edge.sourceInstanceId),
			b = ids.has(edge.targetInstanceId);
		if (a && b) inner.push(edge);
		else if (a || b) outer.push(edge);
	}
	return { inner, outer, inside: countRecords(inner), outside: countRecords(outer) };
}

type Vertex = {
	node: FactSummary;
	id: string;
	near: Set<Vertex>;
	x: number;
	y: number;
	dx: number;
	dy: number;
};
type Rect = { x: number; y: number; width: number; height: number };
type Component = { vertices: Vertex[]; weight: number };
export const pairKey = (a: string, b: string) => JSON.stringify([a, b]);

// Lay out components separately. Seed deterministically so zoom, selection and
// inspector changes never reshuffle the graph. Coordinates are viewport fractions.
export function atlasLayout(net: Neighborhood) {
	const vertices = net.nodes.map<Vertex>(node => ({
		node,
		id: node.instanceId,
		near: new Set(),
		x: 0,
		y: 0,
		dx: 0,
		dy: 0
	}));
	const byId = new Map(vertices.map(v => [v.id, v]));
	const grouped = new Map<string, FactRelationGroup[]>();
	for (const edge of net.edges) {
		const a = byId.get(edge.sourceInstanceId)!,
			b = byId.get(edge.targetInstanceId)!;
		const key = pairKey(a.id, b.id);
		if (a !== b) {
			a.near.add(b);
			b.near.add(a);
		}
		const group = grouped.get(key);
		if (group) group.push(edge);
		else grouped.set(key, [edge]);
	}
	const wires = Array.from(grouped, ([key, groups]) => {
		const { sourceInstanceId: source, targetInstanceId: target } = groups[0]!;
		return { key, source, target, groups, count: countRecords(groups), reverse: grouped.has(pairKey(target, source)) };
	});
	const seen = new Set<Vertex>(),
		parts: Component[] = [];
	for (const v of vertices) {
		if (seen.has(v)) continue;
		const component = [v];
		seen.add(v);
		for (const p of component)
			for (const q of p.near)
				if (!seen.has(q)) {
					seen.add(q);
					component.push(q);
				}
		parts.push({ vertices: component, weight: Math.max(2, component.length) });
	}
	parts.sort((a, b) => b.vertices.length - a.vertices.length);
	const islands: Rect[] = [];
	function pack(list: Component[], box: Rect) {
		if (!list.length) return;
		if (list.length === 1) {
			const part = list[0]!;
			if (part !== parts[0] || (parts.length > 1 && part.weight === parts[1]?.weight)) islands.push(box);
			spread(part.vertices, box);
			return;
		}
		const total = list.reduce((s, p) => s + p.weight, 0);
		let n = 1,
			weight = list[0]!.weight;
		while (n < list.length - 1 && weight + list[n]!.weight / 2 < total / 2) weight += list[n++]!.weight;
		const ratio = Math.min(0.9, weight / total);
		if (box.width > box.height) {
			const width = box.width * ratio;
			pack(list.slice(0, n), { ...box, width });
			pack(list.slice(n), { ...box, x: box.x + width, width: box.width - width });
		} else {
			const height = box.height * ratio;
			pack(list.slice(0, n), { ...box, height });
			pack(list.slice(n), { ...box, y: box.y + height, height: box.height - height });
		}
	}
	const width = 1500,
		height = 840;
	if (parts.length === 2 && parts[1]!.weight <= 3 && parts[0]!.weight > 20) {
		const island = { x: width - 295, y: height - 140, width: 295, height: 140 };
		spread(parts[0]!.vertices, { x: 0, y: 0, width, height }, island);
		pack(parts.slice(1), island);
	} else pack(parts, { x: 0, y: 0, width, height });
	return {
		points: vertices.map(p => ({ node: p.node, id: p.id, x: p.x / width, y: p.y / height, degree: p.near.size })),
		wires,
		islands: islands.map(b => ({ x: b.x / width, y: b.y / height, width: b.width / width, height: b.height / height }))
	};
}

// Equal strength per adjacent instance, independent of repeated records and
// reciprocal arrows. Bound the repulsion work on large connected components.
function spread(vs: Vertex[], box: Rect, corner?: Rect) {
	const { x, y, width: w, height: h } = box;
	const n = vs.length;
	if (n <= 2) {
		vs.forEach((v, i) => {
			const offset = n === 1 ? 0 : i === 0 ? -1 : 1;
			v.x = x + w / 2 + (w >= h ? offset * w * 0.24 : 0);
			v.y = y + h / 2 + (w < h ? offset * h * 0.22 : 0);
		});
		return;
	}
	const unit = Math.sqrt((w * h) / n),
		steps = n > 1000 ? 32 : n > 320 ? 64 : 160;
	const marginX = Math.min(w * 0.16, unit * 0.7, 72),
		marginY = Math.min(h * 0.18, unit * 0.48, 44);
	vs.sort((a, b) => b.near.size - a.near.size);
	vs.forEach((v, i) => {
		const r = 0.44 * Math.sqrt((i + 0.5) / n);
		v.x = x + w * (0.5 + r * Math.cos(i * 2.39996));
		v.y = y + h * (0.5 + r * Math.sin(i * 2.39996));
	});
	const earlier = new Set<Vertex>();
	for (let step = 0; step < steps; step++) {
		const temp = unit * (0.34 * (1 - step / steps) ** 1.35 + 0.003);
		earlier.clear();
		const stride = Math.ceil(n / 360);
		for (let i = 0; i < n; i++) {
			const v = vs[i]!;
			for (let j = step % stride; j < i; j += stride) {
				const p = vs[j]!,
					dx = v.x - p.x,
					dy = v.y - p.y;
				const k = (unit * unit * 0.48 * stride) / Math.max(0.01, dx * dx + dy * dy);
				v.dx += dx * k;
				v.dy += dy * k;
				p.dx -= dx * k;
				p.dy -= dy * k;
			}
			for (const p of v.near) {
				if (!earlier.has(p)) continue;
				const dx = v.x - p.x,
					dy = v.y - p.y;
				const k = Math.sqrt(dx * dx + dy * dy) / unit;
				v.dx -= dx * k;
				v.dy -= dy * k;
				p.dx += dx * k;
				p.dy += dy * k;
			}
			earlier.add(v);
		}
		for (const v of vs) {
			v.dx -= 0.25 * (v.x - x - w / 2);
			v.dy -= 0.25 * (v.y - y - h / 2);
			const factor = Math.min(0.3, temp / (Math.hypot(v.dx, v.dy) || 1));
			v.x += v.dx * factor;
			v.y += v.dy * factor;
			v.dx = v.dy = 0;
		}
	}
	// Rotate the long axis into the longer side of the component's rectangle.
	let xx = 0,
		xy = 0,
		yy = 0;
	const mx = vs.reduce((s, p) => s + p.x, 0) / n,
		my = vs.reduce((s, p) => s + p.y, 0) / n;
	for (const p of vs) {
		xx += (p.x - mx) ** 2;
		xy += (p.x - mx) * (p.y - my);
		yy += (p.y - my) ** 2;
	}
	const angle = Math.atan2(2 * xy, xx - yy) / 2 + (w < h ? Math.PI / 2 : 0);
	let left = Infinity,
		top = Infinity,
		right = -Infinity,
		bottom = -Infinity;
	for (const p of vs) {
		const a = p.x * Math.cos(angle) + p.y * Math.sin(angle),
			b = p.y * Math.cos(angle) - p.x * Math.sin(angle);
		p.x = a;
		p.y = b;
		left = Math.min(left, a);
		right = Math.max(right, a);
		top = Math.min(top, b);
		bottom = Math.max(bottom, b);
	}
	for (const p of vs) {
		p.x = x + w / 2 + ((p.x - (left + right) / 2) * (w - 2 * marginX)) / Math.max(right - left, unit * 0.6);
		p.y = y + h / 2 + ((p.y - (top + bottom) / 2) * (h - 2 * marginY)) / Math.max(bottom - top, unit * 0.6);
	}
	// A long thin branch can otherwise squeeze most labels into one corner.
	if (n > 24) {
		for (const axis of ["x", "y"] as const) {
			const start = axis === "x" ? x + marginX : y + marginY;
			const span = axis === "x" ? w - 2 * marginX : h - 2 * marginY;
			vs.toSorted((a, b) => a[axis] - b[axis]).forEach((p, i) => {
				p[axis] = p[axis] * 0.36 + (start + (span * i) / (n - 1)) * 0.64;
			});
		}
	}
	// Resolve short-range collisions after fitting, including the reserved inset.
	const cell = Math.min(unit * 0.86, 116);
	for (let step = 0; step < 24; step++) {
		const grid = new Map<number, Vertex[]>(),
			cols = Math.ceil(w / cell) + 4;
		for (const p of vs) {
			const key = Math.floor((p.x - x) / cell) + cols * Math.floor((p.y - y) / cell);
			for (let r = -1; r <= 1; r++)
				for (let c = -1; c <= 1; c++) {
					const bucket = grid.get(key + r * cols + c);
					if (!bucket) continue;
					for (const q of bucket) {
						const dx = p.x - q.x,
							dy = p.y - q.y,
							dist = Math.hypot(dx, dy);
						const min = cell * (0.59 + Math.min(0.41, (p.near.size + q.near.size) * 0.026));
						if (dist >= min) continue;
						const k = ((min - dist) * 0.49) / (dist || 1);
						p.x += dx * k;
						p.y += dy * k;
						q.x -= dx * k;
						q.y -= dy * k;
					}
				}
			const bucket = grid.get(key);
			if (bucket) bucket.push(p);
			else grid.set(key, [p]);
		}
		for (const p of vs) {
			p.x = Math.min(x + w - marginX, Math.max(x + marginX, p.x));
			p.y = Math.min(y + h - marginY, Math.max(y + marginY, p.y));
			if (corner && p.x > corner.x - 30 && p.y > corner.y - 30) {
				if (p.x - corner.x < p.y - corner.y) p.x = corner.x - 30;
				else p.y = corner.y - 30;
			}
		}
	}
}
