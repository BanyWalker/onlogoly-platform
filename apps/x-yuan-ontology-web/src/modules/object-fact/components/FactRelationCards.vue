<template>
	<div ref="world" class="relation-world" :class="{ trace: !!hot, neighborhood: kind === 'node' }">
		<svg width="1" height="1" class="card-lines">
			<defs>
				<marker id="relTip" viewBox="0 0 10 10" refX="9.3" refY="5" markerWidth="6.8" markerHeight="6.8" orient="auto">
					<path d="M0 0 L10 5 L0 10Z" fill="#6d90cf" />
				</marker>
			</defs>
			<g
				v-for="l in diagram.lines"
				:key="'stroke' + l.link.e.groupId"
				class="rl"
				:class="{ proofLine: !l.link.count, hot: active.has(l.link.e) }"
			>
				<path class="line" :d="l.d" :marker-end="l.link.count ? 'url(#relTip)' : undefined" />
			</g>
			<g
				v-for="l in diagram.lines"
				:key="l.link.e.groupId"
				class="rl"
				:class="{ proofLine: !l.link.count, hot: active.has(l.link.e) }"
				tabindex="0"
				role="button"
				:aria-label="l.link.source.title + ' → ' + l.text + ' → ' + l.link.target.title"
				@pointerenter="hot = l.link.e"
				@pointerleave="hot = undefined"
				@keydown.enter.stop="emit('edge', l.link.e)"
				@click.stop="emit('edge', l.link.e)"
			>
				<title>{{ l.link.source.title }} → {{ l.text }} → {{ l.link.target.title }}</title>
				<path class="hit" :d="l.d" />
				<g class="rt" :transform="'translate(' + l.x + ',' + l.y + ')'">
					<rect :width="l.width" :x="-l.width / 2" y="-13" height="26" rx="6" />
					<text text-anchor="middle" y="4.6">{{ l.text }}</text>
				</g>
			</g>
		</svg>
		<button
			v-for="c in cards"
			:key="c.key"
			class="rvCard"
			:class="{ center: c.center, isDoc: evidence.labels.has(c.key), hot: lit.has(c.key), picked: selected.has(c.key) }"
			:aria-pressed="selected.has(c.key)"
			:title="c.n.displayName + ' · ' + c.key"
			:style="{
				'--c': c.color,
				width: c.w + 'px',
				height: c.h + 'px',
				left: c.x - c.w / 2 + 'px',
				top: c.y - c.h / 2 + 'px'
			}"
			@pointerenter="hot = c.key"
			@pointerleave="hot = undefined"
			@click.stop="pick(c.key)"
			@dblclick.stop="center(c.key)"
		>
			<span class="nodeKind">
				<svg
					v-if="c.glyph"
					class="relation-mark"
					:style="{ '--mark': c.glyph.color }"
					aria-hidden="true"
					width="19"
					height="19"
					viewBox="0 0 24 24"
					fill-rule="evenodd"
					stroke-linejoin="round"
					stroke-linecap="round"
				>
					<path v-for="(path, index) in c.glyph.paths" :key="index" v-bind="path" />
				</svg>
				<ElIcon v-else :size="17"><component :is="c.icon" /></ElIcon>
				<span class="fw-cut">{{ c.n.typeName }}</span>
				<em v-if="c.center">{{ kind === "path" ? "起点" : "中心" }}</em>
			</span>
			<strong :class="{ long: c.title.length > 13 }">{{
				kind === "node" || c.title.length < 14
					? c.title
					: c.title.replace(/（([^）]{5,})）(.{5,})?$/, (_, v, t) => "\n（" + v + "）" + (t ? "\n" + t : ""))
			}}</strong>
			<small class="fw-cut">{{ evidence.codes.get(c.key) || c.key }}</small>
		</button>
	</div>
</template>
<script setup lang="ts">
import { Document } from "@element-plus/icons-vue";
import { computed, onBeforeUnmount, ref, shallowRef, watchPostEffect } from "vue";
import { palette } from "../../object-model/graph-colors";
import { relationMark, type CardStyle } from "../topology-symbols";
import type { FactRelationGroup, FactSummary } from "../types";
import { ends, type Evidence } from "../network-explore";
import { positionLabels, type relationLayout } from "../network-cards";
const props = defineProps<{
	diagram: ReturnType<typeof relationLayout>;
	kind: string;
	evidence: Evidence;
	selected: ReadonlySet<string>;
	appearance: (n: FactSummary) => CardStyle;
}>();
const emit = defineEmits<{ member: [id: string]; center: [id: string]; edge: [e: FactRelationGroup] }>();
const world = ref<HTMLElement>(),
	hot = shallowRef<string | FactRelationGroup>();
const cards = computed(() =>
	props.diagram.cards.map(c => {
		const { mark, color, icon } = props.appearance(c.n);
		const doc = props.evidence.labels.has(c.key);
		const glyph = props.kind === "node" && mark && !doc ? relationMark(mark) : undefined;
		return {
			...c,
			glyph,
			icon: doc ? Document : (mark ?? icon),
			color: glyph && color === palette.get("blue") ? "#306ae9" : color
		};
	})
);
const active = computed(
	() =>
		new Set(
			props.diagram.lines
				.map(l => l.link.e)
				.filter(e => hot.value === e || (typeof hot.value === "string" && ends(e).includes(hot.value)))
		)
);
const lit = computed(() => new Set([...active.value].flatMap(ends)));
let timer: number | undefined;
let pending = "";
function commitPick() {
	clearTimeout(timer);
	if (pending) emit("member", pending);
	pending = "";
}
function pick(id: string) {
	if (pending && pending !== id) commitPick();
	clearTimeout(timer);
	pending = id;
	timer = window.setTimeout(commitPick, 210);
}
function center(id: string) {
	clearTimeout(timer);
	pending = "";
	emit("center", id);
}
defineExpose({ commitPick });
onBeforeUnmount(() => clearTimeout(timer));
watchPostEffect(() => {
	if (world.value && !props.diagram.custom) positionLabels(world.value, props.diagram);
});
</script>
<style scoped>
.card-lines {
	position: absolute;
	overflow: visible;
}

.nodeKind,
.rvCard small {
	flex-shrink: 0;
}

.rvCard.isDoc:not(.center) .nodeKind {
	color: #008898;
}

.rvCard {
	position: absolute;
	display: flex;
	flex-direction: column;
	gap: 4px;
	align-items: stretch;
	justify-content: center;
	padding: 13px 14px;
	text-align: left;
	white-space: normal;
	background: #fff;
	border: 1px solid color-mix(in srgb, var(--c) 13%, #edf1f8);
	border-radius: 11px;
	box-shadow: 0 2px 5px #24406908;
	transition:
		box-shadow 0.1s,
		border-color 0.1s;
}

.nodeKind {
	display: flex;
	gap: 6px;
	align-items: center;
	min-height: 22px;
	font-size: 14px;
	font-weight: 500;
	color: color-mix(in srgb, var(--c) 74%, #0b2246);
}

.nodeKind em {
	padding: 1px 7px;
	margin-left: auto;
	font-size: 11px;
	font-style: normal;
	font-weight: 600;
	line-height: 19px;
	color: #225dc3;
	background: #ebf3ff;
	border-radius: 5px;
}

.rvCard strong {
	display: -webkit-box;
	flex-shrink: 0;
	overflow: hidden;
	-webkit-line-clamp: 3;
	font-size: 16px;
	font-weight: 650;
	line-height: 1.35;
	color: #193353;
	text-wrap: balance;
	overflow-wrap: anywhere;
	white-space: pre-line;
	-webkit-box-orient: vertical;
}

.rvCard strong.long {
	font-size: 14px;
	line-height: 19px;
}

.rvCard:has(strong.long) {
	gap: 6px;
	padding-block: 9px;
}

.rvCard:not(.isDoc) strong.long {
	-webkit-line-clamp: 2;
}

.rvCard small {
	font-size: 12px;
	font-variant-numeric: tabular-nums;
	color: #6a81a2;
}

.rvCard.center {
	border: 2px solid #6797ed;
	box-shadow: 0 0 0 4px #3879ed14;
}

.rvCard.center strong {
	color: #194fae;
}

.rvCard.center strong:not(.long) {
	font-size: 19px;
}

.neighborhood .rvCard {
	font-family: "Segoe UI", "Microsoft YaHei UI", "Microsoft YaHei", sans-serif;
	line-height: 1.5;
	background: linear-gradient(115deg, color-mix(in srgb, var(--c) 9%, white), color-mix(in srgb, var(--c) 3%, white));
	border-color: color-mix(in srgb, var(--c) 34%, white);
	box-shadow:
		0 2px 4px #24406908,
		0 4px 10px color-mix(in srgb, var(--c) 6%, transparent);
}

.neighborhood .rvCard:has(strong.long) {
	gap: 4px;
}

.neighborhood .rvCard:not(.center) .nodeKind {
	font-weight: 600;
}

.rvCard:not(.center) .relation-mark {
	color: var(--mark);
}

.neighborhood .rvCard.center {
	background: linear-gradient(132deg, #4082ff, #2159e8);
	border: 1px solid #346df7;
	box-shadow: 0 0 0 5px #deebff;
}

.neighborhood .center :is(.nodeKind, strong, small) {
	color: white;
}

.neighborhood .nodeKind em {
	padding: 0 5px;
	font-weight: 650;
	color: white;
	background: #ffffff17;
	border: 1px solid #fff5;
	border-radius: 6px;
}

.rvCard.hot:not(.center),
.rvCard:hover:not(.center) {
	background-color: white;
	border-color: #74a3fb;
	box-shadow: 0 0 0 3px #dfeaff;
}

.rvCard.picked,
.neighborhood .rvCard.center.picked {
	border-color: #397cf6;
	box-shadow: 0 0 0 3px #3678f52b;
}

.neighborhood {
	--relation-label: #245fcd;
	--relation-stroke: #7199e3;
	--relation-weight: 1.75;
	--relation-border: #c5d9ff;
}

.rl {
	color: var(--relation-label, #3764ad);
	cursor: pointer;
}

.rl .line {
	fill: none;
	stroke: var(--relation-stroke, #7398d7);
	stroke-width: var(--relation-weight, 1.9);
}

.rl .hit {
	fill: none;
	stroke: transparent;
	stroke-width: 18;
}

.rl text {
	font:
		500 13px "Microsoft YaHei UI",
		"Segoe UI",
		sans-serif;
	fill: currentColor;
}

.rl rect {
	fill: #fff;
	stroke: var(--relation-border, #cfdef6);
	stroke-width: 1;
}

.rl.proofLine {
	color: #13827f;
}

.rl.proofLine .line {
	stroke: #64b6b4;
	stroke-width: 1.7;
	stroke-dasharray: 6 5;
}

.rl.proofLine rect {
	fill: #f3fdfc;
	stroke: #bce4e0;
}

.rl:hover rect,
.rl.hot rect {
	stroke: currentColor;
}

.rl:hover .line,
.rl.hot .line {
	stroke: currentColor;
	stroke-width: 2.4;
}

.rl .peek {
	visibility: hidden;
}

.rl:hover .peek,
.rl:focus .peek,
.rl.hot .peek {
	visibility: visible;
}

.trace .rl:not(.hot) {
	opacity: 0.2;
}

.trace .rvCard:not(.hot) {
	opacity: 0.5;
}
</style>
