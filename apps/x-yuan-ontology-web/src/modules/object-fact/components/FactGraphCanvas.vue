<template>
	<canvas
		ref="canvas"
		:aria-label="dense ? '实例分布' : '按跳数排列的实例关系'"
		@pointermove="hover"
		@pointerleave="over = undefined"
		@click="click"
		@dblclick="doubleClick"
	/>
	<div v-if="over" class="canvas-hint" :style="{ left: hintX + 'px', top: hintY + 'px' }">
		<b>{{ over.displayName }}</b
		><br />{{ over.typeName }} · {{ over.instanceId }}
	</div>
</template>
<script setup lang="ts">
import { ref, shallowRef, watchPostEffect, computed, onBeforeUnmount } from "vue";
import { otherEnd, pathSteps, type FactIndex, type Neighborhood } from "../network";
import type { FactRelationGroup, FactSummary } from "../types";
import type { distribution, Point } from "../distribution";
const props = defineProps<{
	index: FactIndex;
	net: Neighborhood;
	layers: FactSummary[][];
	target: FactSummary;
	member: string;
	links: string;
	appearance: (n: FactSummary) => { color: string };
	x: number;
	y: number;
	z: number;
	width: number;
	height: number;
	dense?: ReturnType<typeof distribution>;
	loaded: Set<string>;
}>();
const emit = defineEmits<{ node: [id: string]; center: [id: string]; edges: [edges: FactRelationGroup[]]; close: [] }>();
const canvas = ref<HTMLCanvasElement>(),
	over = shallowRef<FactSummary>(),
	hintX = ref(0),
	hintY = ref(0);
let reachBoxes: { left: number; top: number; right: number; bottom: number; n: FactSummary }[] = [],
	lineHits: FactRelationGroup[] = [];
let reachPoints = new Map<FactSummary, Point>(),
	mapEdges: { e: FactRelationGroup; a: Point; b: Point }[] = [];
const layout = computed(() => {
	const { layers, net, index, dense } = props;
	const reachPoints = new Map<FactSummary, Point>();
	const middle = layers.length
		? [layers[0]![0]!, ...pathSteps(net, props.target.instanceId).map(s => index.nodes.get(s.id)!)]
		: [];
	if (dense) for (const [n, p] of dense.dots) reachPoints.set(n, p);
	layers.forEach((ns, i) => {
		const primary = middle[i] ?? ns[0]!;
		const list = [primary, ...ns.filter(n => n !== primary)];
		const size = list.length;
		const take = Math.min(size, size > 320 ? 5 : 7);
		const cx = 240 * i + 120;
		for (let j = 0; j < take; j++) {
			const n = list[j]!,
				h = j === 0 ? 0 : Math.ceil(j / 2) * (j % 2 ? -1 : 1);
			const step = 254 / Math.max(1, Math.ceil((take - 1) / 2));
			reachPoints.set(n, { n, px: 0, py: 0, x: cx + Math.sin(h * 1.75) * 16, y: 295 + h * step, main: true });
		}
		const left = size - take;
		for (let j = 0; j < left; j++) {
			const n = list[j + take]!,
				angle = (j + 0.5) * 2.399963229728653,
				rr = Math.sqrt((j + 0.45) / left);
			const dx = Math.cos(angle) * rr,
				dy = Math.sin(angle) * rr;
			const yy = dy * 235;
			const shift = Math.sign(yy) * (13 + Math.floor(Math.abs(yy) / 105) * 13);
			reachPoints.set(n, { n, px: 0, py: 0, x: cx + dx * (left > 120 ? 91 : 80), y: 295 + yy + shift, main: false });
		}
	});
	const pointOrder = [...reachPoints.values()].sort((a, b) => Number(b.main) - Number(a.main));

	const mapEdges = net.edges.map(e => ({
		e,
		a: reachPoints.get(index.nodes.get(e.sourceInstanceId)!)!,
		b: reachPoints.get(index.nodes.get(e.targetInstanceId)!)!
	}));
	return { reachPoints, pointOrder, mapEdges };
});
function drawMap() {
	const board = canvas.value;
	const { x, y, z, width: w, height: h, layers, target, net, index, dense, loaded, member, links } = props;
	const ctx = board?.getContext("2d"),
		pr = window.devicePixelRatio || 1;
	if (!board || !ctx || !w || !h) return;
	const reachOver = over.value;
	const { pointOrder } = layout.value;
	({ reachPoints, mapEdges } = layout.value);
	if (board.width !== Math.round(w * pr) || board.height !== Math.round(h * pr)) {
		board.width = Math.round(w * pr);
		board.height = Math.round(h * pr);
	}
	ctx.setTransform(pr, 0, 0, pr, 0, 0);
	ctx.clearRect(0, 0, w, h);
	if (dense) {
		reachBoxes = [];
		ctx.translate(x, y);
		ctx.scale(z, z);
		for (const g of dense.zones) {
			ctx.fillStyle = "#ffffffed";
			ctx.strokeStyle = "#cedef4";
			ctx.lineWidth = 1 / z;
			ctx.beginPath();
			ctx.roundRect(g.left, g.top, g.w, g.h, 9);
			ctx.fill();
			ctx.stroke();
			ctx.fillStyle = "#294464";
			ctx.font = "600 14px Microsoft YaHei UI";
			ctx.textAlign = "left";
			ctx.fillText(g.name, g.left + 12, g.top + 21, g.w - 58);
			ctx.textAlign = "right";
			ctx.fillStyle = g.color;
			ctx.fillText(g.ns.length.toLocaleString(), g.left + g.w - 12, g.top + 21);
		}
		const current = reachOver?.instanceId || member,
			neighbors = new Set<string>();
		for (const { a, b, e } of mapEdges) {
			const hot = a.n.instanceId === current || b.n.instanceId === current;
			if (!loaded.has(a.n.instanceId) || !loaded.has(b.n.instanceId)) continue;
			if (hot) neighbors.add(otherEnd(e, current));
			if (links === "none" || (!hot && links !== "all")) continue;
			const mid = (a.x + b.x) / 2;
			ctx.beginPath();
			ctx.moveTo(a.x, a.y);
			ctx.bezierCurveTo(mid, a.y, mid, b.y, b.x, b.y);
			ctx.strokeStyle = hot ? "#396ef194" : "#96b6e440";
			ctx.lineWidth = (hot ? 1.2 : 0.7) / z;
			ctx.stroke();
		}
		for (const [n, p] of dense.dots) {
			p.px = x + p.x * z;
			p.py = y + p.y * z;
			const on = current === n.instanceId,
				lit = on || neighbors.has(n.instanceId);
			ctx.globalAlpha = lit ? 1 : current ? 0.24 : 0.72;
			ctx.fillStyle = lit ? "#2363ed" : p.t;
			ctx.strokeStyle = lit ? "#2363ed" : "#abc3e4";
			ctx.lineWidth = 1 / z;
			ctx.beginPath();
			ctx.arc(p.x, p.y, p.r, 0, 2 * Math.PI);
			if (loaded.has(n.instanceId) || on) ctx.fill();
			else ctx.stroke();
			if (on) {
				ctx.beginPath();
				ctx.arc(p.x, p.y, p.r + 2.5, 0, 2 * Math.PI);
				ctx.stroke();
			}
		}
		ctx.globalAlpha = 1;
		return;
	}
	const origin = layers[0]![0]!;
	const steps = pathSteps(net, target.instanceId);
	const route = { path: [origin, ...steps.map(s => index.nodes.get(s.id)!)], steps: steps.map(s => s.edge) };
	const sw = w / (layers.length * 240),
		sh = h / 590,
		unit = sw * z * 240;
	for (const v of reachPoints.values()) {
		v.px = x + v.x * sw * z;
		v.py = y + v.y * sh * z;
	}
	const selected = props.index.nodes.get(props.member),
		active = reachOver || selected || target;
	const hasSelected = !!selected && reachPoints.has(selected);
	const pathNodes = new Set(route.path),
		near = new Set(mapEdges.filter(l => l.a.n === active || l.b.n === active).map(l => l.e));
	const round = (X: number, Y: number, W: number, H: number, R: number) => {
		ctx.beginPath();
		ctx.roundRect(X, Y, W, H, R);
	};
	for (let i = 1; i < layers.length; i++) {
		ctx.fillStyle = "#deE7f3";
		ctx.fillRect(Math.round(x + i * unit), 0, 1, h);
	}
	const curve = (a: Point, b: Point, bend = 0, arrow = false) => {
		const p = a.px,
			q = a.py,
			r = b.px,
			t = b.py;
		if (a === b) {
			ctx.moveTo(p, q);
			ctx.bezierCurveTo(p + 44, q - 42, p + 44, q + 42, p, q);
			return;
		}
		if (Math.max(p, r) < -70 || Math.max(q, t) < -60 || Math.min(p, r) > w + 70 || Math.min(q, t) > h + 60) return;
		let mx = (p + r) / 2;
		const same = Math.abs(r - p) < unit * 0.7;
		if (same) mx += Math.min(unit * 0.35, Math.abs(t - q) * 0.34 + 12);
		ctx.moveTo(p, q);
		ctx.bezierCurveTo(mx, q + bend, mx, t + bend, r, t);
		if (arrow) {
			const xx = (p + r) * 0.125 + 0.75 * mx,
				yy = (q + t) * 0.5 + bend * 0.75,
				angle = Math.atan2(2 * (t - q), r - p);
			ctx.moveTo(xx - 7 * Math.cos(angle - 0.55), yy - 7 * Math.sin(angle - 0.55));
			ctx.lineTo(xx, yy);
			ctx.lineTo(xx - 7 * Math.cos(angle + 0.55), yy - 7 * Math.sin(angle + 0.55));
		}
	};
	// Put every record on the canvas, including same-level and non-tree edges.
	const faded = !!(reachOver || hasSelected);
	if (props.links === "all") {
		ctx.lineWidth = 0.78;
		ctx.strokeStyle = faded ? "#8eaeda28" : "#7296cf38";
		ctx.beginPath();
		let i = 0;
		for (const { a, b, e } of mapEdges) {
			for (let j = 0; j < e.recordCount; j++) curve(a, b, (j - (e.recordCount - 1) / 2) * 5);
			if (++i % 640 === 0) {
				ctx.stroke();
				ctx.beginPath();
			}
		}
		ctx.stroke();
	}
	if ((reachOver || hasSelected || props.links === "near") && props.links !== "path") {
		ctx.beginPath();
		ctx.lineWidth = 1.35;
		ctx.strokeStyle = near.size > 25 ? "#3890c67a" : "#128caaaf";
		for (const e of near)
			curve(
				reachPoints.get(props.index.nodes.get(e.sourceInstanceId)!)!,
				reachPoints.get(props.index.nodes.get(e.targetInstanceId)!)!,
				0,
				near.size < 18
			);
		ctx.stroke();
	}
	const strong = route.steps;
	lineHits = strong;
	for (const e of strong) {
		const a = reachPoints.get(props.index.nodes.get(e.sourceInstanceId)!)!,
			b = reachPoints.get(props.index.nodes.get(e.targetInstanceId)!)!;
		if (!a || !b) continue;
		ctx.beginPath();
		curve(a, b, 0, true);
		ctx.strokeStyle = "#f8fbff";
		ctx.lineWidth = 5;
		ctx.stroke();
		ctx.beginPath();
		curve(a, b, 0, true);
		ctx.strokeStyle = "#2362ee";
		ctx.lineWidth = 2.3;
		ctx.stroke();
	}
	const hot = new Set([active, ...pathNodes]);

	const showNear = new Set(
		reachOver || hasSelected || props.links === "near"
			? [...near].map(e => props.index.nodes.get(otherEnd(e, active.instanceId))!)
			: []
	);
	const rad = Math.min(6, Math.max(1.45, 2.8 * Math.min(sw, sh) * Math.sqrt(z)));
	for (const d of reachPoints.values()) {
		const { px, py, n } = d;
		if (px < 0 || px > w || py < 0 || py > h) continue;
		const on = hot.has(n),
			neighbor = showNear.has(n);
		const size = on ? 5 : neighbor ? 4 : d.main ? 3.9 : rad;
		ctx.beginPath();
		ctx.arc(px, py, size, 0, Math.PI * 2);
		ctx.fillStyle = on ? "#205bec" : neighbor ? "#008da3" : props.appearance(n).color;
		ctx.globalAlpha = on || neighbor ? 1 : faded ? 0.33 : d.main ? 0.95 : 0.73;
		ctx.fill();
		if (size >= 3) {
			ctx.strokeStyle = "#fff";
			ctx.lineWidth = 1;
			ctx.stroke();
		}
	}
	ctx.globalAlpha = 1;
	reachBoxes = [];
	const priority = [
		...new Set([origin, target, reachOver, selected, ...route.path].filter((n): n is FactSummary => !!n && reachPoints.has(n)))
	];

	const list = [...new Set([...priority, ...pointOrder.map(d => d.n)])];
	ctx.textBaseline = "middle";
	ctx.textAlign = "left";
	for (const n of list) {
		const p = reachPoints.get(n);
		if (!p) continue;
		const { px, py } = p,
			mark = hot.has(n),
			root = n === origin,
			end = n === target;
		if (!mark && !p.main && z < 1.65) continue;
		if (px < -15 || px > w + 15 || py < -10 || py > h + 10) continue;
		if (!mark && unit < 95 && z <= 1) continue;
		const big = root || end || mark;
		const lineH = big ? 32 : 26;
		ctx.font = (big ? "600 13px" : "500 12px") + ' "Microsoft YaHei UI","Segoe UI",sans-serif';
		const max = Math.min(z > 1.3 ? 265 : 195, Math.max(64, unit - 27));
		let str = n.displayName;
		if (ctx.measureText(str).width > max - 27) str = str.replace(/（[0-9]+）$/, "");
		if (ctx.measureText(str).width > max - 27) {
			while (str.length > 1 && ctx.measureText(str + "…").width > max - 27) str = str.slice(0, -1);
			str += "…";
		}
		const tw = Math.min(w - 4, ctx.measureText(str).width + 26),
			bx = Math.min(w - tw - 2, Math.max(2, px - tw / 2)),
			by = Math.max(2, Math.min(h - lineH - 2, py - lineH / 2));
		if (reachBoxes.some(v => bx < v.right + 3 && bx + tw > v.left - 3 && by < v.bottom + 4 && by + lineH > v.top - 4)) continue;
		const bottom = by + lineH;
		reachBoxes.push({ left: bx, top: by, right: bx + tw, bottom, n });
		ctx.fillStyle = root ? "#2463ed" : end ? "#edf5ff" : "#fffffffa";
		ctx.strokeStyle = mark ? "#3970f0" : "#d1def1";
		ctx.lineWidth = end ? 1.8 : 1;
		round(bx, by, tw, lineH, 7);
		ctx.fill();
		ctx.stroke();
		ctx.fillStyle = root ? "#fff" : mark ? "#2463ed" : props.appearance(n).color;
		ctx.beginPath();
		ctx.arc(bx + 10, by + lineH / 2, 3.3, 0, Math.PI * 2);
		ctx.fill();
		ctx.fillStyle = root ? "#fff" : mark ? "#174aad" : "#203d60";
		ctx.fillText(str, bx + 18, by + lineH / 2 + 0.5);
	}
}

function reachHit(e: MouseEvent) {
	const r = canvas.value!.getBoundingClientRect(),
		u = e.clientX - r.left,
		v = e.clientY - r.top;
	for (const b of reachBoxes) if (u >= b.left && u <= b.right && v >= b.top && v <= b.bottom) return b.n;
	let best,
		limit = 8;
	for (const d of reachPoints.values()) {
		const dist = Math.hypot(d.px - u, d.py - v);
		if (dist < limit) {
			best = d.n;
			limit = dist;
		}
	}
	return best;
}

function edgeHits(e: MouseEvent) {
	const board = canvas.value!,
		ctx = board.getContext("2d")!,
		{ z, layers, links } = props;
	const r = board.getBoundingClientRect(),
		u = e.clientX - r.left,
		v = e.clientY - r.top;
	const near =
		links === "near" ? new Set(mapEdges.filter(l => l.a.n === props.target || l.b.n === props.target).map(l => l.e)) : null;
	const hits = [];
	ctx.save();
	ctx.resetTransform();
	ctx.lineWidth = 8;
	for (const { a, b, e: edge } of mapEdges) {
		const main = lineHits.includes(edge);
		if (!main && (links === "path" || (near && !near.has(edge)))) continue;
		const x1 = a.px,
			y1 = a.py,
			x2 = b.px,
			y2 = b.py,
			unit = (board.clientWidth / layers.length) * z;
		if (a === b) {
			ctx.beginPath();
			ctx.moveTo(x1, y1);
			ctx.bezierCurveTo(x1 + 44, y1 - 42, x1 + 44, y1 + 42, x1, y1);
			if (ctx.isPointInStroke(u, v)) hits.push(edge);
			continue;
		}
		const same = Math.abs(x2 - x1) < unit * 0.7;
		const mx = (x1 + x2) / 2 + (same ? Math.min(unit * 0.35, Math.abs(y2 - y1) * 0.34 + 12) : 0);
		if (u < Math.min(x1, mx, x2) - 5 || u > Math.max(x1, mx, x2) + 5 || v < Math.min(y1, y2) - 16 || v > Math.max(y1, y2) + 16)
			continue;
		for (let j = 0; j < edge.recordCount; j++) {
			const d = (j - (edge.recordCount - 1) / 2) * 5;
			ctx.beginPath();
			ctx.moveTo(x1, y1);
			ctx.bezierCurveTo(mx, y1 + d, mx, y2 + d, x2, y2);
			if (ctx.isPointInStroke(u, v)) {
				if (main) {
					ctx.restore();
					return [edge];
				}
				hits.push(edge);
				break;
			}
		}
	}
	ctx.restore();
	return hits;
}

function hover(e: PointerEvent) {
	if (e.buttons) {
		over.value = undefined;
		return;
	}
	over.value = reachHit(e);
	hintX.value = Math.max(0, Math.min(props.width - 248, e.offsetX + 14));
	hintY.value = Math.max(0, Math.min(props.height - 84, e.offsetY + 14));
	canvas.value!.style.cursor = over.value ? "pointer" : "grab";
}
function click(e: MouseEvent) {
	const n = reachHit(e);
	if (n) {
		emit("node", n.instanceId);
		return;
	}
	const edges = props.dense ? [] : edgeHits(e);
	if (edges.length) emit("edges", edges);
	else emit("close");
}
function doubleClick(e: MouseEvent) {
	const n = reachHit(e);
	if (n) emit("center", n.instanceId);
}
function position(id: string) {
	const n = props.index.nodes.get(id);
	return n && reachPoints.get(n);
}
defineExpose({ position });
watchPostEffect(drawMap);
onBeforeUnmount(() => {
	reachPoints.clear();
	mapEdges = [];
});
</script>
<style scoped>
canvas {
	position: absolute;
	inset: 0;
	width: 100%;
	height: 100%;
}

.canvas-hint {
	position: absolute;
	width: max-content;
	max-width: 235px;
	padding: 9px 12px;
	font-size: 12px;
	line-height: 1.65;
	color: #577298;
	overflow-wrap: anywhere;
	pointer-events: none;
	background: white;
	border: 1px solid #d2e1f4;
	border-radius: 8px;
	box-shadow: 0 4px 16px #19387119;
}

.canvas-hint b {
	font-size: 13px;
	color: #16345c;
}
</style>
