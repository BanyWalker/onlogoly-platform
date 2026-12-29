import type { Cluster, Wire } from "./network";
import type { FactSummary, FactRelationGroup } from "./types";
import { overviewPaths, captionWidth } from "./network-routing";
import { unique } from "./network-explore";
type Card = Cluster & { n: FactSummary };
type Pair = [number, number];
type Box = { x: number; y: number; w: number; h: number };
const spaced = (n: number, step: number) => Array.from({ length: n }, (_, i) => (i - (n - 1) / 2) * step);
export function relationLayout(
	nodes: FactSummary[],
	edges: FactRelationGroup[],
	focusId: string,
	kind: string,
	narrow: boolean,
	labels: Map<string, string>
) {
	const cards: Card[] = nodes.map(n => ({
		n,
		key: n.instanceId,
		title: labels.get(n.instanceId) ?? n.displayName,
		members: [n],
		x: 0,
		y: 0,
		w: 216,
		h: 113,
		center: n.instanceId === focusId && kind !== "pairs"
	}));
	const positions = new Map(cards.map(c => [c.key, c]));
	const links = edges.map(e => ({
		e,
		source: positions.get(e.sourceInstanceId)!,
		target: positions.get(e.targetInstanceId)!,
		name: e.relationName,
		groups: [e],
		count: e.recordCount
	}));
	const place = (c: Card, x: number, y: number, w = 216, h = 113) => {
		Object.assign(c, { x, y, w, h });
	};
	const docs = cards.filter(c => links.some(l => !l.count && l.source === c));
	// A four-node directed diamond with a cross-link and optional evidence leaves.
	const facts = links.filter(l => l.count);
	const vertex = (inbound: number, outbound: number) =>
		facts.length === 5
			? cards.find(
					c => facts.filter(l => l.source === c).length === outbound && facts.filter(l => l.target === c).length === inbound
				)
			: undefined;
	const rule = vertex(0, 2),
		op = vertex(1, 2),
		venue = vertex(2, 1),
		sys = vertex(2, 0);
	const out = new Map<Wire, { d: string; x: number; y: number; visible: boolean }>();
	const bend = (points: Pair[]) => {
		const pos = (a: Pair, b: Pair, d: number) => {
			const k = Math.min(0.47, d / Math.max(1, Math.hypot(b[0] - a[0], b[1] - a[1])));
			return `${a[0] + k * (b[0] - a[0])} ${a[1] + k * (b[1] - a[1])}`;
		};
		let d = `M${points[0]!.join(" ")}`;
		for (let j = 1; j < points.length - 1; j++)
			d += ` L${pos(points[j]!, points[j - 1]!, 17)} Q${points[j]!.join(" ")} ${pos(points[j]!, points[j + 1]!, 17)}`;
		return d + " L" + points.at(-1)!.join(" ");
	};
	function route(a: Card, b: Card, points: Pair[], x: number, y: number) {
		const hit = links.find(l => l.source === a && l.target === b);
		if (hit) out.set(hit, { d: bend(points), x, y, visible: true });
	}
	if (
		op &&
		venue &&
		sys &&
		rule &&
		cards.length === 4 + docs.length &&
		kind === "node" &&
		docs.every(d => links.some(l => l.source === d && l.target === rule))
	) {
		if (!narrow) {
			place(rule, 450, 300, 226, 158);
			place(op, 798, 124, 218, 122);
			place(venue, 798, 476, 218, 122);
			place(sys, 1130, 300, 196, 118);
			route(
				rule,
				op,
				[
					[565, 271],
					[614, 271],
					[614, 124],
					[686, 124]
				],
				614,
				190
			);
			route(
				rule,
				venue,
				[
					[565, 329],
					[614, 329],
					[614, 476],
					[686, 476]
				],
				614,
				410
			);
			route(
				op,
				venue,
				[
					[798, 188],
					[798, 412]
				],
				798,
				300
			);
			route(
				op,
				sys,
				[
					[909, 124],
					[971, 124],
					[971, 276],
					[1030, 276]
				],
				971,
				190
			);
			route(
				venue,
				sys,
				[
					[909, 476],
					[971, 476],
					[971, 324],
					[1030, 324]
				],
				971,
				410
			);
			spaced(docs.length, 207).forEach((dy, i) => {
				place(docs[i]!, 113, 300 + dy, 228, 144);
				route(
					docs[i]!,
					rule,
					[
						[229, 300 + dy],
						[280, 300 + dy],
						[280, 300 + dy * 0.23],
						[335, 300 + dy * 0.23]
					],
					280,
					300 + dy * 0.6
				);
			});
		} else {
			place(rule, 360, 292, 246, 130);
			place(op, 90, 502, 213, 118);
			place(venue, 630, 502, 213, 118);
			place(sys, 360, 694, 215, 107);
			route(
				rule,
				op,
				[
					[235, 292],
					[90, 292],
					[90, 440]
				],
				90,
				364
			);
			route(
				rule,
				venue,
				[
					[485, 292],
					[630, 292],
					[630, 440]
				],
				630,
				364
			);
			route(
				op,
				venue,
				[
					[199, 502],
					[521, 502]
				],
				360,
				502
			);
			route(
				op,
				sys,
				[
					[90, 563],
					[90, 694],
					[250, 694]
				],
				171,
				694
			);
			route(
				venue,
				sys,
				[
					[630, 563],
					[630, 694],
					[470, 694]
				],
				550,
				694
			);
			spaced(docs.length, 260).forEach((dx, i) => {
				const tx = 360 + dx * 0.34;
				place(docs[i]!, 360 + dx, 37, 230, 144);
				route(
					docs[i]!,
					rule,
					[
						[360 + dx, 111],
						[360 + dx, 166],
						[tx, 166],
						[tx, 225]
					],
					360 + dx * 0.72,
					166
				);
			});
		}
	} else if (kind === "path") {
		const cols = narrow ? 2 : 3;
		cards.forEach((c, i) =>
			place(c, (Math.floor(i / cols) % 2 ? cols - 1 - (i % cols) : i % cols) * 354, Math.floor(i / cols) * 223)
		);
	} else if (
		kind === "pairs" &&
		links.length * 2 === cards.length &&
		unique(links.flatMap(l => [l.source, l.target])).length === cards.length
	) {
		links.forEach((l, i) => {
			place(l.source, 0, 190 * i, 240, 124);
			place(l.target, 488, 190 * i, 240, 124);
		});
	} else if (cards.length) {
		let focus = positions.get(focusId) || cards[0]!;
		if (kind === "pairs")
			focus = [...cards].sort(
				(a, b) =>
					links.filter(l => l.source === b || l.target === b).length - links.filter(l => l.source === a || l.target === a).length
			)[0]!;
		const leaves = cards.filter(c => c !== focus);
		const incoming = (c: Card) => links.some(l => l.source === c && l.target === focus);
		const outgoing = (c: Card) => links.some(l => l.target === c && l.source === focus);
		leaves.sort((a, b) => +outgoing(a) - +incoming(a) - (+outgoing(b) - +incoming(b)));
		const L = leaves.length;
		let slots: Pair[] =
			L === 1
				? [[incoming(leaves[0]!) ? -1 : 1, 0]]
				: L === 2
					? [
							[-1, 0],
							[1, 0]
						]
					: L <= 4
						? [
								[-1, -0.65],
								[-1, 0.65],
								[1, -0.65],
								[1, 0.65]
							]
						: L <= 6
							? [
									[-1, -1],
									[-1, 0],
									[-1, 1],
									[1, -1],
									[1, 0],
									[1, 1]
								]
							: [
									[-1, -1],
									[-1, 0],
									[-1, 1],
									[0, -1],
									[0, 1],
									[1, -1],
									[1, 0],
									[1, 1]
								];
		if (L === 3)
			slots = [
				[-1, 0],
				[1, -0.7],
				[1, 0.7]
			];
		if (L === 5)
			slots =
				docs.length === 2
					? [
							[-1, -1],
							[-1, 0],
							[0, 1],
							[1, -1],
							[1, 0]
						]
					: [
							[-1, -1],
							[-1, 0],
							[-1, 1],
							[1, -0.65],
							[1, 0.65]
						];
		for (let t = 2; slots.length < L; t++) slots.push([-1, t], [1, t]);
		place(focus, 0, 0, 222, 122);
		const crowded =
			links.length > cards.length + 3 || new Set(links.map(l => l.source.key + "-" + l.target.key)).size < links.length;
		leaves.forEach((c, i) => {
			const [cx, cy] = slots[i]!;
			place(c, cx * (crowded ? 420 : narrow ? 330 : 358), cy * (crowded ? 250 : narrow ? 240 : 211), 212, 123);
		});
		const score = () =>
			links.reduce((sum, l) => {
				const dx = l.target.x - l.source.x,
					dy = l.target.y - l.source.y;
				return (
					sum +
					Math.hypot(dx, dy) +
					(dx < 0 ? 95 : 0) +
					(dx && dy ? 65 : 0) +
					(Math.abs(dx) > 400 || Math.abs(dy) > 340 ? 370 : 0)
				);
			}, 0);
		const swap = (a: Card, b: Card) => {
			[a.x, b.x] = [b.x, a.x];
			[a.y, b.y] = [b.y, a.y];
		};
		for (let p = 0; p < 3; p++)
			for (let i = 0; i < L; i++)
				for (let j = i + 1; j < L; j++) {
					const a = leaves[i]!,
						b = leaves[j]!,
						prev = score();
					swap(a, b);
					if (score() >= prev) swap(a, b);
				}
	}
	for (const c of docs) {
		c.h = Math.max(c.h, 136);
		c.w = Math.max(c.w, 226);
	}

	const routes = out.size === links.length ? out : overviewPaths(cards, links);
	const lines = links.map(l => {
		const text = l.name + (l.count > 1 ? " ×" + l.count : "");
		return { ...(out.get(l) ?? routes.get(l))!, link: l, text, width: captionWidth(text) + 19 };
	});
	const left = Math.min(...cards.map(c => c.x - c.w / 2)) - 40,
		right = Math.max(...cards.map(c => c.x + c.w / 2)) + 40;
	const top = Math.min(...cards.map(c => c.y - c.h / 2)) - 42,
		bottom = Math.max(...cards.map(c => c.y + c.h / 2)) + 42;
	return { cards, lines, left, top, width: right - left, height: bottom - top, custom: !!out.size };
}
export function positionLabels(world: HTMLElement, diagram: ReturnType<typeof relationLayout>) {
	const occupied = diagram.cards.map(c => ({ x: c.x, y: c.y, w: c.w, h: c.h }));
	const lines = [...world.querySelectorAll<SVGGElement>(".rl[role]")].map(group => {
		const label = group.querySelector(".rt")!,
			line = group.querySelector<SVGPathElement>(".hit")!;
		const w = Number(label.querySelector("rect")!.getAttribute("width"));
		const len = line.getTotalLength();
		const points = Array.from({ length: 41 }, (_, i) => line.getPointAtLength((len * i) / 40));
		return { label, w, len, points };
	});
	const overlaps = (p: Box, q: Box, pad: number) =>
		Math.abs(p.x - q.x) < (p.w + q.w) / 2 + pad && Math.abs(p.y - q.y) < (p.h + q.h) / 2 + pad;
	for (const { label, w, points } of lines.sort((a, b) => a.len - a.w - (b.len - b.w))) {
		let best,
			low = Infinity;
		for (const j of [20, 18, 22, 16, 24, 14, 26, 12, 28, 10, 30, 8, 32, 6, 34]) {
			const m = points[j]!;
			for (const [dx, dy] of [
				[0, 0],
				[0, -15],
				[0, 15],
				[-w / 2 - 4, 0],
				[w / 2 + 4, 0],
				[0, 31],
				[0, -31]
			] as Pair[]) {
				const score = Math.abs(j - 20) + Math.abs(dx) * 0.35 + Math.abs(dy) * 0.5;
				if (score >= low) continue;
				const p = { x: m.x + dx, y: m.y + dy, w, h: 26 };
				if (occupied.some(q => overlaps(p, q, 6))) continue;
				if (
					p.x - w / 2 < diagram.left + 3 ||
					p.x + w / 2 > diagram.left + diagram.width - 3 ||
					p.y < diagram.top + 14 ||
					p.y > diagram.top + diagram.height - 14
				)
					continue;
				let penalty = 0;
				for (const l of lines)
					if (l.points !== points && l.points.some(pt => Math.abs(pt.x - p.x) < w / 2 + 4 && Math.abs(pt.y - p.y) < 17))
						penalty += 21;
				if (score + penalty < low) {
					low = score + penalty;
					best = p;
				}
			}
			if (low === 0) break;
		}
		label.classList.toggle("peek", !best);
		if (best) {
			label.setAttribute("transform", "translate(" + best.x + "," + best.y + ")");
			occupied.push(best);
		}
	}
}
