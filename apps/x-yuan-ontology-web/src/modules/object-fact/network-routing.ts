import type { Cluster, Wire } from "./network";

type Point = { x: number; y: number };
type Box = Point & { w: number; h: number };
type Segment = { a: Point; b: Point };
const distance = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.y - a.y);
const xy = (p: Point) => p.x + " " + p.y;
function toward(a: Point, b: Point, t: number) {
	return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}
function border(card: Cluster, next: Point) {
	const scale = Math.max(Math.abs(next.x - card.x) / (card.w / 2 + 2), Math.abs(next.y - card.y) / (card.h / 2 + 2));
	return toward(card, next, 1 / (scale || 1));
}
function rounded(points: Point[]) {
	let path = "M" + xy(points[0]!);
	for (let i = 1; i < points.length - 1; i++) {
		const p = points[i]!;
		const near = (q: Point) => xy(toward(p, q, Math.min(0.45, 12 / (distance(p, q) || 1))));
		path += " L" + near(points[i - 1]!) + " Q" + xy(p) + " " + near(points[i + 1]!);
	}
	return path + " L" + xy(points.at(-1)!);
}

// Clip a segment against a padded rectangle. This also covers non-axis-aligned shortcuts.
function crosses({ a, b }: Segment, box: Box, pad = 4) {
	let start = 0,
		end = 1;
	for (const axis of ["x", "y"] as const) {
		const d = b[axis] - a[axis],
			half = (axis === "x" ? box.w : box.h) / 2 + pad,
			mid = box[axis] - a[axis];
		if (!d) {
			if (Math.abs(mid) > half) return false;
		} else {
			const p = (mid - half) / d,
				q = (mid + half) / d;
			start = Math.max(start, Math.min(p, q));
			end = Math.min(end, Math.max(p, q));
		}
	}
	return start <= end;
}
function overlaps(a: Box, b: Box) {
	return Math.abs(a.x - b.x) * 2 < a.w + b.w + 8 && Math.abs(a.y - b.y) * 2 < a.h + b.h + 6;
}
function sharedTrack(s: Segment, t: Segment) {
	for (const axis of ["x", "y"] as const) {
		if (s.a[axis] !== s.b[axis] || t.a[axis] !== t.b[axis] || Math.abs(s.a[axis] - t.a[axis]) > 7) continue;
		const along = axis === "x" ? "y" : "x";
		const lo = Math.max(Math.min(s.a[along], s.b[along]), Math.min(t.a[along], t.b[along]));
		const hi = Math.min(Math.max(s.a[along], s.b[along]), Math.max(t.a[along], t.b[along]));
		if (hi - lo > 4) return true;
	}
	return false;
}
function candidates(a: Cluster, b: Cluster, reverse: boolean) {
	const lines: Point[][] = [];
	if (a === b) {
		for (const side of [1, -1]) {
			const y = a.y + side * (a.h / 2 + 2);
			const far = y + side * 33;
			lines.push([
				{ x: a.x - 42, y },
				{ x: a.x - 42, y: far },
				{ x: a.x + 42, y: far },
				{ x: a.x + 42, y }
			]);
		}
		return lines;
	}
	const dx = b.x - a.x,
		dy = b.y - a.y;
	const off = reverse ? 16 : 0;
	if (!dx || !dy) {
		const x = a.x - Math.sign(dy) * off,
			y = a.y + Math.sign(dx) * off;
		lines.push([
			{ x: x + Math.sign(dx) * (a.w / 2 + 2), y: y + Math.sign(dy) * (a.h / 2 + 2) },
			{ x: x + dx - Math.sign(dx) * (b.w / 2 + 2), y: y + dy - Math.sign(dy) * (b.h / 2 + 2) }
		]);
	} else {
		if (!reverse) lines.push([border(a, b), border(b, a)]);
	}
	// Long connections use the space between rows or columns. Try parallel lanes
	// so two different pairs never have to share a single apparent endpoint.
	const sx = Math.sign(dx),
		sy = Math.sign(dy);
	if (dx) {
		for (const side of [-1, 1]) {
			for (const gap of [66, 92, 116]) {
				const y = a.y + side * gap;
				if (Math.abs(y - b.y) < b.h / 2 + 8) continue;
				for (const offset of [34, 65, -20]) {
					const x1 = a.x + sx * offset,
						x2 = b.x - sx * offset;
					lines.push([
						{ x: x1, y: a.y + side * (a.h / 2 + 2) },
						{ x: x1, y },
						{ x: x2, y },
						{ x: x2, y: b.y + Math.sign(y - b.y) * (b.h / 2 + 2) }
					]);
				}
			}
		}
	}
	if (dy) {
		for (const side of [-1, 1]) {
			for (const gap of [110, 130, 146]) {
				const x = a.x + side * gap;
				if (Math.abs(x - b.x) < b.w / 2 + 8) continue;
				for (const offset of [18, -18, 0]) {
					const y1 = a.y + sy * offset,
						y2 = b.y - sy * offset;
					lines.push([
						{ x: a.x + side * (a.w / 2 + 2), y: y1 },
						{ x, y: y1 },
						{ x, y: y2 },
						{ x: b.x + Math.sign(x - b.x) * (b.w / 2 + 2), y: y2 }
					]);
				}
			}
		}
	}
	return lines;
}

export function captionWidth(text: string) {
	return Math.ceil([...text].reduce((w, c) => w + (c.charCodeAt(0) < 128 ? 7 : 12.5), 4));
}
export const wireCaption = (name: string) => (name.length > 9 ? name.slice(0, 7) + "…" : name);

// Route the small overview only. Expanded views can contain thousands of edges.
export function overviewPaths(cards: Cluster[], links: Wire[]) {
	const result = new Map<Wire, { d: string; x: number; y: number; visible: boolean }>();
	const labels: Box[] = [],
		occupied: Segment[] = [];
	const paired = new Set(links.map(l => JSON.stringify([l.source.key, l.target.key])));
	const priority = (e: Wire) => distance(e.source, e.target) - (e.source.center || e.target.center ? 100 : 0);
	const top = Math.min(...cards.map(n => n.y - n.h / 2)) - 40,
		bottom = Math.max(...cards.map(n => n.y + n.h / 2)) + 40;
	const left = Math.min(...cards.map(n => n.x - n.w / 2)) - 18,
		right = Math.max(...cards.map(n => n.x + n.w / 2)) + 18;
	for (const link of [...links].sort((a, b) => priority(a) - priority(b))) {
		const { source: a, target: b } = link;
		const width = captionWidth(wireCaption(link.name));
		const reverse = paired.has(JSON.stringify([b.key, a.key]));
		let best = Infinity,
			chosen: Point[] = [],
			label: Box | undefined;
		for (const points of candidates(a, b, reverse)) {
			const segments = points.slice(1).map((b, i) => ({ a: points[i]!, b }));
			let score = segments.length * 14;
			for (const s of segments) {
				score += distance(s.a, s.b);
				if (cards.some(c => c !== a && c !== b && crosses(s, c, 9))) score += 10000;
				if (occupied.some(t => sharedTrack(s, t))) score += 600;
				if (labels.some(box => crosses(s, box, 2))) score += 1200;
			}
			if (points.some(p => p.x < left || p.x > right || p.y < top || p.y > bottom)) score += 3000;
			if (score >= best) continue;
			let candidate: Box | undefined;
			for (const s of segments.sort((s, t) => distance(t.a, t.b) - distance(s.a, s.b))) {
				for (const f of [0.5, 0.34, 0.66, 0.22, 0.78]) {
					const mid = toward(s.a, s.b, f);
					for (const offset of s.a.y === s.b.y && a !== b ? [-13, 13, 0] : [0]) {
						const box = { x: mid.x, y: mid.y + offset, w: width, h: 22 };
						if (box.y < top || box.y > bottom || box.x - width / 2 < left || box.x + width / 2 > right) continue;
						if (cards.some(c => overlaps(c, box)) || labels.some(l => overlaps(l, box)) || occupied.some(t => crosses(t, box, 1)))
							continue;
						candidate = box;
						break;
					}
					if (candidate) break;
				}
				if (candidate) break;
			}
			if (!candidate) score += 90;
			if (score < best) {
				best = score;
				chosen = points;
				label = candidate;
			}
		}
		for (let i = 1; i < chosen.length; i++) occupied.push({ a: chosen[i - 1]!, b: chosen[i]! });
		if (label) labels.push(label);
		const middle = Math.floor(chosen.length / 2);
		const anchor = label ?? toward(chosen[middle - 1]!, chosen[middle]!, 0.5);
		result.set(link, { d: rounded(chosen), x: anchor.x, y: anchor.y, visible: !!label });
	}
	return result;
}
