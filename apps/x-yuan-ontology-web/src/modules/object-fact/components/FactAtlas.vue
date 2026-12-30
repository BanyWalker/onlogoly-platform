<template>
	<div v-if="!net.nodes.length" class="atlas-empty">暂无已关联实例，可从左侧查看未关联实例</div>
	<svg v-else class="atlas" role="group" aria-label="全库图谱" @click.self="emit('close')" @pointerleave="hover = ''">
		<defs>
			<marker
				v-for="tone in ['normal', 'hot']"
				:id="prefix + tone"
				:key="tone"
				viewBox="0 0 8 8"
				markerWidth="7"
				markerHeight="7"
				markerUnits="userSpaceOnUse"
				refX="7.6"
				refY="4"
				orient="auto"
			>
				<path d="M0 0 L8 4 L0 8 L1.7 4Z" :fill="tone === 'hot' ? '#2965e8' : '#89a7cc'" />
			</marker>
		</defs>
		<g v-for="(b, i) in islands" :key="i" class="island">
			<rect :x="b.x" :y="b.y" :width="b.width" :height="b.height" rx="10" />
			<text v-if="b.width > 90 && b.height > 72 && layout.islands.length < 5" :x="b.x + b.width / 2" :y="b.y + 17">独立关系</text>
		</g>
		<g
			v-for="w in layers.lines"
			:key="w.key"
			class="atlas-wire"
			:class="{ hot: w.hot, muted: w.muted, inside: w.inside, heavy: w.count > 1 }"
			role="button"
			:tabindex="0"
			:aria-label="w.title"
			@pointerenter="edgeHover = w.key"
			@pointerleave="edgeHover = ''"
			@click.stop="emit('edges', w.groups)"
			@keydown.enter.stop="emit('edges', w.groups)"
		>
			<title>{{ w.title }}</title>
			<path class="stroke" :d="w.d" :marker-end="'url(#' + prefix + (w.hot ? 'hot' : 'normal') + ')'" />
			<path class="touch" :d="w.d" />
		</g>
		<g
			v-for="p in layers.dots"
			:key="p.id"
			class="atlas-point"
			:class="{ muted: p.muted }"
			role="button"
			tabindex="0"
			:aria-label="p.node.displayName"
			:aria-pressed="p.picked"
			:transform="'translate(' + p.x + ' ' + p.y + ')'"
			@pointerenter="hover = p.id"
			@pointerleave="hover = ''"
			@click.stop="emit('node', p.id)"
			@keydown.enter.stop="emit('node', p.id)"
			@keydown.space.prevent="emit('node', p.id)"
		>
			<title>{{ p.node.displayName }} · {{ p.node.typeName }} · {{ p.id }}</title>
			<circle :r="Math.max(9, p.r + 4)" fill="transparent" />
			<circle
				v-if="p.hot || p.r > 12"
				:r="p.r + 4"
				:stroke="p.style.color"
				:stroke-opacity="p.hot ? 1 : 0.35"
				:stroke-width="p.picked ? 2 : 1"
				:fill="p.style.color"
				fill-opacity=".11"
			/>
			<circle :r="p.r" :fill="p.style.color" stroke="white" stroke-width="1.6" />
			<g
				v-if="p.r >= 9"
				:transform="'translate(' + -p.r * 0.57 + ' ' + -p.r * 0.57 + ')'"
				:font-size="p.r * 1.14"
				color="white"
				class="atlas-icon"
			>
				<component :is="p.style.icon" />
			</g>
			<g v-if="p.picked" :transform="'translate(' + p.r * 0.8 + ' ' + -p.r * 0.8 + ')'">
				<circle r="7.5" fill="#225ce5" stroke="#fff" stroke-width="1.4" />
				<path d="M-3 0l2 2 4-4" fill="none" stroke="#fff" stroke-width="1.6" stroke-linecap="round" />
			</g>
		</g>
		<text
			v-for="l in labels.names"
			:key="l.id"
			:x="l.x"
			:y="l.y + 4"
			class="atlas-name"
			:class="{ muted: l.muted, hot: l.hot }"
			:font-size="l.font"
			:font-weight="l.weight"
		>
			{{ l.text }}
		</text>
		<g v-for="l in labels.tags" :key="l.key" class="edge-label" :class="{ hot: l.hot }" @click.stop="emit('edges', l.groups)">
			<rect :x="l.x - l.half" :y="l.y - 10" :width="l.half * 2" height="20" rx="4" />
			<text :x="l.x" :y="l.y + 4">{{ l.text }}</text>
		</g>
	</svg>
</template>
<script setup lang="ts">
import { computed, ref, useId, watch, type Component } from "vue";
import { atlasLayout, pairKey } from "../atlas";
import type { Neighborhood } from "../network";
import type { FactSummary, FactRelationGroup } from "../types";
const props = defineProps<{
	net: Neighborhood;
	selected: Set<string>;
	kind: string;
	route: FactRelationGroup[];
	activeEdge: string;
	appearance: (n: FactSummary) => { color: string; icon: Component };
	width: number;
	height: number;
	x: number;
	y: number;
	z: number;
}>();
const emit = defineEmits<{ node: [id: string]; edges: [groups: FactRelationGroup[]]; close: [] }>();
const prefix = useId() + "-atlas-";
const hover = ref(""),
	edgeHover = ref("");
const layout = computed(() => atlasLayout(props.net));
watch(layout, () => {
	hover.value = edgeHover.value = "";
});
const px = (x: number) => props.x + x * props.width * props.z;
const py = (y: number) => props.y + y * props.height * props.z;
const islands = computed(() =>
	layout.value.islands.map(b => ({
		x: px(b.x) + 4,
		y: py(b.y) + 4,
		width: Math.max(0, b.width * props.width * props.z - 8),
		height: Math.max(0, b.height * props.height * props.z - 8)
	}))
);
const points = computed(() => {
	const s = Math.min(1.3, Math.max(0.49, Math.min(props.width / 1300, props.height / 740))) * Math.pow(props.z, 0.54);
	const size = Math.min(1.5, Math.sqrt(145 / layout.value.points.length));
	return layout.value.points.map(p => {
		const r = Math.min(29, Math.max(2.5, Math.min(21, 4 + 3.2 * Math.sqrt(p.degree)) * s * size));
		return { ...p, x: px(p.x), y: py(p.y), r, style: props.appearance(p.node) };
	});
});
const wires = computed(() => {
	const byId = new Map(points.value.map(p => [p.id, p]));
	return layout.value.wires.map((w, i) => {
		const a = byId.get(w.source)!,
			b = byId.get(w.target)!;
		const dx = b.x - a.x,
			dy = b.y - a.y,
			len = Math.hypot(dx, dy) || 1;
		const bend = w.reverse ? 0.22 : (i % 2 ? 1 : -1) * Math.min(0.094, 38 / len);
		const cx = (a.x + b.x) / 2 - dy * bend,
			cy = (a.y + b.y) / 2 + dx * bend;
		function end(p: typeof a) {
			const t = Math.min(0.75, (p.r + 1) / (Math.hypot(cx - p.x, cy - p.y) || 1));
			return { x: p.x + (cx - p.x) * t, y: p.y + (cy - p.y) * t };
		}
		const start = end(a),
			finish = end(b),
			loop = a === b,
			r = Math.max(9, a.r);
		const d = loop
			? ["M", a.x - r * 0.65, a.y - r * 0.7, "c", -2.6 * r, -3.6 * r, 3.9 * r, -3.6 * r, 1.3 * r, 0].join(" ")
			: ["M", start.x, start.y, "Q", cx, cy, finish.x, finish.y].join(" ");
		const at = (t: number) =>
			loop
				? { x: a.x, y: a.y - 3.4 * r }
				: {
						x: (1 - t) ** 2 * start.x + 2 * (1 - t) * t * cx + t * t * finish.x,
						y: (1 - t) ** 2 * start.y + 2 * (1 - t) * t * cy + t * t * finish.y
					};
		const names = [...new Set(w.groups.map(e => e.relationName))];
		const title = [a.node.displayName, names.join("、"), b.node.displayName].join(" → ") + " · " + w.count + " 条记录";
		const text = names[0] + (names.length > 1 ? " 等" + names.length + "种" : w.count > 1 ? " ×" + w.count : "");
		return { ...w, d, at, len, title, text, score: a.degree + b.degree };
	});
});
const layers = computed(() => {
	const seeds = new Set<string>();
	for (const p of points.value) if (props.selected.has(p.id)) seeds.add(p.id);
	if (hover.value) seeds.add(hover.value);
	if (props.kind) for (const p of points.value) if (p.node.objectTypeRef === props.kind) seeds.add(p.id);
	const path = new Set(props.route.map(e => pairKey(e.sourceInstanceId, e.targetInstanceId)));
	const active = edgeHover.value || props.activeEdge;
	const choosing = !!(seeds.size || active || path.size);
	const lit = new Set(seeds);
	const lines = wires.value.map(w => {
		const inside = path.has(w.key) || w.key === active || (seeds.has(w.source) && seeds.has(w.target));
		const hot = inside || seeds.has(w.source) || seeds.has(w.target);
		if (hot) {
			lit.add(w.source);
			lit.add(w.target);
		}
		return { ...w, hot, inside, muted: choosing && !hot };
	});
	const dots = points.value.map(p => {
		const picked = props.selected.has(p.id),
			hot = lit.has(p.id);
		return {
			...p,
			hot,
			picked,
			muted: choosing && !hot,
			rank: Number(p.id === hover.value) * 500 + Number(picked) * 200 + Number(hot) * 100 + Math.min(p.degree, 90)
		};
	});
	return { lines, dots };
});
const ctx = document.createElement("canvas").getContext("2d")!;
function textWidth(text: string, font = 12, weight = 400) {
	ctx.font = weight + " " + font + 'px "Microsoft YaHei UI",sans-serif';
	return ctx.measureText(text).width;
}
const labels = computed(() => {
	const names = [],
		tags = [];
	const { width, height, z } = props;
	const rects = points.value.map(p => ({ x: p.x, y: p.y, w: p.r + 3, h: p.r + 3 }));
	for (const b of islands.value)
		if (b.width > 90 && b.height > 72) rects.push({ x: b.x + b.width / 2, y: b.y + 14, w: 30, h: 10 });
	function place(x: number, y: number, w: number, h: number) {
		if (
			x - w < 2 ||
			x + w > width - 2 ||
			y - h < 2 ||
			y + h > height - 2 ||
			rects.some(b => Math.abs(b.x - x) < b.w + w && Math.abs(b.y - y) < b.h + h)
		)
			return false;
		rects.push({ x, y, w: w + 2, h: h + 1 });
		return true;
	}
	const budget = Math.max(10, Math.ceil((width * height) / 18500));
	const ordered = layers.value.dots.toSorted((a, b) => b.rank - a.rank);
	for (const p of ordered) {
		if (names.length >= budget) break;
		const independent =
			islands.value.length < 5 &&
			islands.value.some(b => p.x >= b.x && p.x < b.x + b.width && p.y >= b.y && p.y < b.y + b.height);
		if (!p.hot && !independent && p.degree < 2 && z < 1.15 && points.value.length > 36) continue;
		if (p.x < 0 || p.y < 0 || p.x > width || p.y > height) continue;
		const font = p.r >= 14 ? 14 : p.r >= 9 ? 13 : 12,
			weight = p.hot || p.r >= 13 ? 650 : 500;
		const limit = z > 1.7 ? 26 : p.hot ? 18 : independent ? 8 : 12;
		const text = p.node.displayName.length > limit ? p.node.displayName.slice(0, limit - 1) + "…" : p.node.displayName;
		const w = textWidth(text, font, weight) / 2 + 3,
			dx = p.r + w + 6,
			dy = p.r + font * 0.65 + 6;
		for (const [a, b] of [
			[0, dy],
			[0, -dy],
			[dx, 0],
			[-dx, 0],
			[dx * 0.89, dy],
			[-dx * 0.89, -dy],
			[dx * 0.89, -dy],
			[-dx * 0.89, dy]
		] as const) {
			const x = p.x + a,
				y = p.y + b;
			if (!place(x, y, w, font * 0.64)) continue;
			names.push({ id: p.id, text, weight, font, x, y, hot: p.hot, muted: p.muted });
			break;
		}
	}
	const priority = (w: (typeof layers.value.lines)[number]) =>
		Number(w.key === edgeHover.value) * 10000 + Number(w.inside) * 1000 + w.count * 4 + w.score;
	for (const w of layers.value.lines.filter(w => !w.muted).sort((a, b) => priority(b) - priority(a))) {
		if (tags.length >= Math.max(4, Math.round(budget * 0.24))) break;
		const half = textWidth(w.text) / 2 + 6;
		if (!w.hot && w.source !== w.target && w.len < half * 2 + 25) continue;
		for (const t of [0.5, 0.38, 0.62, 0.27, 0.73]) {
			const { x, y } = w.at(t);
			if (!place(x, y, half, 11)) continue;
			tags.push({ key: w.key, groups: w.groups, hot: w.hot, text: w.text, x, y, half });
			break;
		}
	}
	return { names, tags };
});
function position(id: string) {
	return points.value.find(p => p.id === id);
}
defineExpose({ position });
</script>
<style scoped>
.atlas {
	display: block;
	width: 100%;
	height: 100%;
	overflow: hidden;
	text-anchor: middle;
}

.atlas-empty {
	display: grid;
	place-content: center;
	height: 100%;
	color: #627999;
}

.atlas-icon :deep(svg) {
	width: 1em;
	height: 1em;
	color: white;
}

.island {
	font-size: 12px;
	pointer-events: none;
	fill: #617fa7;
}

.island rect {
	fill: #ffffffb8;
	stroke: #c6d7ef;
	stroke-dasharray: 4 4;
}

.atlas-point,
.atlas-wire,
.edge-label {
	cursor: pointer;
	outline: none;
}

.atlas-wire {
	opacity: 0.67;
	fill: none;
	stroke: #91acd1;
	stroke-width: 1.15;
}

.atlas-wire.heavy {
	stroke-width: 1.65;
}

.atlas-wire.hot,
.atlas-wire:focus-visible {
	opacity: 1;
	stroke: #407ef4;
	stroke-width: 1.85;
}

.atlas-wire.inside,
.atlas-wire:hover {
	stroke: #1354e1;
	stroke-width: 2.6;
}

.touch {
	stroke: transparent;
	stroke-width: 9;
}

.atlas-wire.muted {
	opacity: 0.12;
}

.atlas-point:focus-visible circle:first-of-type {
	stroke: #215beb;
}

.atlas-point.muted,
.atlas-name.muted {
	opacity: 0.24;
}

.atlas-name {
	pointer-events: none;
	fill: #344f71;
	stroke: #f8faff;
	stroke-width: 4;
	stroke-linejoin: round;
	paint-order: stroke;
}

.atlas-name.hot {
	fill: #123fa0;
}

.edge-label {
	font-size: 12px;
	fill: #526f97;
}

.edge-label rect {
	fill: #fafcff;
	stroke: #d5e0f2;
}

.edge-label.hot,
.edge-label:hover {
	fill: #1657de;
}

.edge-label.hot rect,
.edge-label:hover rect {
	fill: #e8f0ff;
	stroke: #a5c2ff;
}
</style>
