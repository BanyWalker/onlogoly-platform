<script setup lang="ts">
import { computed, useId } from "vue";
import type { State } from "./model";
const props = defineProps<{
	states: State[];
	paths: { from: string; to: string; result?: string }[];
	selected?: number;
	current?: string;
}>();
const emit = defineEmits<{ pick: [index: number]; focus: [code: string] }>();
const uid = useId();
const x = (i: number) => 96 + i * 202;
const chart = computed(() => {
	const lanes: number[][][] = [[], []];
	const edges = props.paths
		.map((path, i) => ({
			i,
			a: props.states.findIndex(s => s.code === path.from),
			b: props.states.findIndex(s => s.code === path.to)
		}))
		.filter(p => p.a >= 0 && p.b >= 0 && (props.paths[p.i]?.result ?? "APPLIED") === "APPLIED")
		.sort((p, q) => Math.abs(p.b - p.a) - Math.abs(q.b - q.a));
	const straight = new Set<number>();
	const lines = edges.map(({ i, a, b }) => {
		const mid = (x(a) + x(b)) / 2;
		if (b === a + 1 && !straight.has(a)) {
			straight.add(a);
			return { i, d: "M" + (x(a) + 66) + " 0 H" + (x(b) - 70), x: mid, y: 0 };
		}
		const side = a >= b ? 0 : 1;
		const sign = side === 0 ? -1 : 1;
		const tracks = lanes[side]!;
		const start = Math.min(a, b),
			end = Math.max(a, b);
		let lane = tracks.findIndex(track => track.every(k => k < start || k > end));
		if (lane < 0) {
			lane = tracks.length;
			tracks.push([]);
		}
		for (let k = start; k <= end; k++) tracks[lane]!.push(k);
		const height = sign * (69 + lane * 36);
		const offset = a === b ? 30 : Math.sign(b - a) * (18 + (lane % 3) * 12);
		const from = x(a) + offset,
			to = x(b) - offset;
		const dx = Math.sign(to - from) * 14;
		const d = [
			"M",
			from,
			sign * 30,
			"V",
			height - sign * 14,
			"Q",
			from,
			height,
			from + dx,
			height,
			"H",
			to - dx,
			"Q",
			to,
			height,
			to,
			height - sign * 14,
			"V",
			sign * 35
		].join(" ");
		return { i, d, x: mid, y: height };
	});
	const top = 60 + lanes[0]!.length * 36;
	return {
		lines: lines.sort((a, b) => Number(a.i === props.selected) - Number(b.i === props.selected)),
		width: Math.max(props.states.length * 202 - 10, 400),
		height: top + 60 + lanes[1]!.length * 36,
		top
	};
});
</script>
<template>
	<div class="sf-graph">
		<svg
			v-if="states.length"
			:viewBox="[0, -chart.top, chart.width, chart.height].join(' ')"
			:style="{ minWidth: chart.width * 0.82 + 'px', maxWidth: chart.width * 1.15 + 'px' }"
			aria-label="状态流转图"
		>
			<defs>
				<marker
					v-for="k in ['idle', 'active']"
					:id="uid + k"
					:key="k"
					markerWidth="7"
					markerHeight="7"
					refX="6"
					refY="3.5"
					orient="auto"
				>
					<path d="M0 0L7 3.5L0 7Z" :fill="k === 'active' ? 'var(--el-color-primary)' : '#8296ad'" />
				</marker>
			</defs>
			<g
				v-for="line in chart.lines"
				:key="line.i"
				role="button"
				tabindex="0"
				:aria-label="'路径 ' + (line.i + 1)"
				class="sf-edge"
				:class="{ active: selected === line.i }"
				@click="emit('pick', line.i)"
				@keydown.enter="emit('pick', line.i)"
			>
				<path fill="none" :d="line.d" stroke="transparent" stroke-width="14" />
				<path
					fill="none"
					:d="line.d"
					class="visible-path"
					:marker-end="'url(#' + uid + (selected === line.i ? 'active' : 'idle') + ')'"
				/>
				<circle :cx="line.x" :cy="line.y" r="12" />
				<text :x="line.x" :y="line.y + 4">{{ line.i + 1 }}</text>
			</g>
			<g
				v-for="(state, i) in states"
				:key="i"
				:transform="'translate(' + x(i) + ' 0)'"
				role="button"
				tabindex="0"
				class="sf-node"
				:class="{ initial: state.initial, terminal: state.final, current: state.code === current }"
				@click="emit('focus', state.code)"
				@keydown.enter="emit('focus', state.code)"
			>
				<title>{{ state.label }} · {{ state.code }}</title>
				<rect x="-66" y="-30" width="132" height="60" rx="9" />
				<text y="-3" class="sf-title">{{ state.label?.length > 8 ? state.label.slice(0, 7) + "…" : state.label }}</text>
				<text y="16">
					{{ state.initial ? "初态" : state.final ? "终态" : "中间态" }}{{ state.code === current ? " · 已选" : "" }}
				</text>
			</g>
		</svg>
		<span v-else>添加状态后显示流转图</span>
	</div>
</template>
<style scoped>
.sf-graph {
	background-color: var(--el-fill-color-lighter);
	background-image: radial-gradient(var(--el-border-color) 0.85px, transparent 0.85px);
	background-size: 16px 16px;
	overflow: auto;
	border: var(--page-line);
	border-radius: 8px;
	max-height: 420px;
}
svg {
	display: block;
	width: 100%;
	margin: auto;
}
g[role] {
	cursor: pointer;
	outline: none;
}
text {
	fill: var(--el-text-color-secondary);
	text-anchor: middle;
	font-size: 12px;
}
.sf-title {
	font-size: 15px;
	fill: var(--el-text-color-primary);
	font-weight: 600;
}
rect,
circle {
	fill: var(--el-bg-color);
	stroke: #a0b2c7;
	stroke-width: 1.4;
}
.initial rect {
	fill: var(--el-color-primary-light-9);
	stroke: var(--el-color-primary);
}
.initial text {
	fill: var(--el-color-primary);
}
.terminal rect {
	fill: var(--el-color-success-light-9);
	stroke: var(--el-color-success);
}
.terminal text {
	fill: var(--el-color-success-dark-2);
}
.visible-path {
	stroke: #8296ad;
	stroke-width: 1.6;
}
.sf-edge:is(.active, :focus-visible, :hover) :is(.visible-path, circle),
.sf-node:is(.current, :focus-visible, :hover) rect {
	stroke: var(--el-color-primary);
	stroke-width: 2.6;
}
.sf-edge:is(.active, :focus-visible, :hover) circle {
	fill: var(--el-color-primary);
}
.sf-edge:is(.active, :focus-visible, :hover) text {
	fill: white;
}
</style>
