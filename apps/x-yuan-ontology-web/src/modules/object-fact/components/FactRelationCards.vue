<template>
	<div ref="world" class="relation-world" :class="{ trace: !!hot }">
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
			v-for="c in diagram.cards"
			:key="c.key"
			class="rvCard"
			:class="{ center: c.center, isDoc: evidence.labels.has(c.key), hot: lit.has(c.key), picked: member === c.key }"
			:title="c.n.displayName + ' · ' + c.key"
			:style="{
				'--c': appearance(c.n).color,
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
			<span class="nodeKind"
				><ElIcon :size="17"><component :is="evidence.labels.has(c.key) ? Document : appearance(c.n).icon" /></ElIcon
				><span class="fw-cut">{{ c.n.typeName }}</span
				><em v-if="c.center">{{ kind === "path" ? "起点" : "中心" }}</em></span
			>
			<strong :class="{ long: c.title.length > 13 }">{{
				c.title.length < 14
					? c.title
					: c.title.replace(/（([^）]{5,})）(.{5,})?$/, (_, v, t) => "\n（" + v + "）" + (t ? "\n" + t : ""))
			}}</strong>
			<small class="fw-cut">{{ evidence.codes.get(c.key) || c.key }}</small>
		</button>
	</div>
</template>
<script setup lang="ts">
import { Document } from "@element-plus/icons-vue";
import { computed, onBeforeUnmount, ref, shallowRef, watchPostEffect, type Component } from "vue";
import type { FactRelationGroup, FactSummary } from "../types";
import { ends, type Evidence } from "../network-explore";
import { positionLabels, type relationLayout } from "../network-cards";
const props = defineProps<{
	diagram: ReturnType<typeof relationLayout>;
	kind: string;
	evidence: Evidence;
	member: string;
	appearance: (n: FactSummary) => { color: string; icon: Component };
}>();
const emit = defineEmits<{ member: [id: string]; center: [id: string]; edge: [e: FactRelationGroup] }>();
const world = ref<HTMLElement>(),
	hot = shallowRef<string | FactRelationGroup>();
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
function pick(id: string) {
	clearTimeout(timer);
	timer = window.setTimeout(() => emit("member", id), 220);
}
function center(id: string) {
	clearTimeout(timer);
	emit("center", id);
}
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
	gap: 8px;
	align-items: stretch;
	justify-content: center;
	padding: 14px 15px;
	text-align: left;
	white-space: normal;
	background: #fff;
	border: 1px solid #cbdaf0;
	border-radius: 12px;
	box-shadow: 0 4px 12px #2543700b;
	transition:
		box-shadow 0.1s,
		border-color 0.1s;
}

.nodeKind {
	display: flex;
	gap: 6px;
	align-items: center;
	font-size: 13px;
	font-weight: 550;
	color: var(--c);
}

.nodeKind em {
	padding: 0 6px;
	margin-left: auto;
	font-size: 11px;
	font-style: normal;
	font-weight: 450;
	line-height: 18px;
	color: white;
	background: #ffffff26;
	border: 1px solid #ffffff47;
	border-radius: 4px;
}

.rvCard strong {
	display: -webkit-box;
	flex-shrink: 0;
	overflow: hidden;
	-webkit-line-clamp: 3;
	font-size: 17px;
	font-weight: 650;
	line-height: 1.36;
	color: #152f51;
	overflow-wrap: anywhere;
	white-space: pre-line;
	-webkit-box-orient: vertical;
}

.rvCard strong.long {
	font-size: 15px;
	line-height: 20px;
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

.rvCard.isDoc:not(.center) {
	background: linear-gradient(120deg, #f3fcfc, #fff 72%);
	border-color: #addcd9;
}

.rvCard.center {
	color: #fff;
	background: linear-gradient(125deg, #4086ff, #2057e9);
	border-color: #2d6bf4;
	box-shadow:
		0 0 0 5px #dfeaff,
		0 4px 14px #044eca19;
}

.rvCard.center .nodeKind,
.rvCard.center small,
.rvCard.center strong {
	color: white;
}

.rvCard.center strong:not(.long) {
	font-size: 19px;
}

.rvCard.center small {
	opacity: 0.91;
}

.rvCard.hot:not(.center),
.rvCard:hover:not(.center) {
	background-color: white;
	border-color: #74a3fb;
	box-shadow: 0 0 0 3px #dfeaff;
}

.rvCard.picked:not(.center) {
	border-color: #2463ed;
}

.rl {
	color: #3764ad;
	cursor: pointer;
}

.rl .line {
	fill: none;
	stroke: #7398d7;
	stroke-width: 1.9;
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
	stroke: #cfdef6;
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
