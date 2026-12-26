<template>
	<svg class="rays" :class="{ inheritance: mode === 'hierarchy' }" :width="plan.width" :height="plan.height">
		<defs>
			<marker
				v-for="s in ['ordinary', 'strong']"
				:id="'tip-' + s"
				:key="s"
				viewBox="0 0 10 10"
				refX="9.7"
				refY="5"
				markerWidth="10"
				markerHeight="10"
				orient="auto-start-reverse"
				markerUnits="userSpaceOnUse"
			>
				<path d="M0 0 10 5 0 10 2 5Z" :fill="s === 'strong' ? '#2463ee' : '#8aa3c5'" />
			</marker>
		</defs>
		<rect
			v-for="frame in plan.frames"
			:key="'group-' + frame.parent"
			class="family"
			:data-family="frame.parent"
			:x="frame.x"
			:y="frame.y"
			:width="frame.width"
			:height="frame.height"
			rx="15"
			:style="{ '--tone': info(frame.parent).color }"
		/>
		<g
			v-for="(line, i) in links"
			:key="mode === 'hierarchy' ? line.id : i"
			:data-child="mode === 'hierarchy' ? line.id : undefined"
			:data-parent="mode === 'hierarchy' ? line.edges[0].target : undefined"
			:class="{ strong: line.strong, selected: line.edges.some(edge => selectedEdges?.has(edge)) }"
			@click="emit('edges', line.edges)"
		>
			<title>
				{{
					mode === "hierarchy"
						? info(line.edges[0].target).name + " → " + info(line.id).name
						: line.edges.map(e => e.name).join("、")
				}}
			</title>
			<path class="hit" :d="line.d" />
			<path
				class="link"
				:d="line.d"
				:style="{ markerStart: line.incoming ? 'var(--mark)' : 'none', markerEnd: line.outgoing ? 'var(--mark)' : 'none' }"
			/>
			<g
				v-if="line.name"
				class="tag"
				:transform="'translate(' + line.x + ' ' + line.y + ')'"
				role="button"
				tabindex="0"
				:aria-label="info(line.id).name + ' ' + line.name"
				@keydown.enter="emit('edges', line.edges)"
			>
				<rect :x="-tagWidth(line.name) / 2" y="-13" :width="tagWidth(line.name)" height="26" rx="7" />
				<text text-anchor="middle" y="4.5">{{ shorten(line.name) }}</text>
			</g>
		</g>
	</svg>
	<div
		v-for="(item, i) in plan.cards"
		:key="mode === 'hierarchy' ? item.id : i"
		:style="{ left: item.x + 'px', top: item.y + 'px', '--tone': info(item.id).color }"
		:class="{
			hero: item.hero,
			'branch-root': item.branchRoot,
			weak: item.weak,
			selected: item.id === inspected,
			tree: mode === 'hierarchy'
		}"
		class="explore-node"
	>
		<button
			class="paper"
			:style="item.width ? { width: item.width + 'px', height: item.height + 'px' } : undefined"
			:data-id="item.id"
			:title="mode === 'hierarchy' ? info(item.id).name + ' · ' + info(item.id).subtitle : info(item.id).name"
			@click="emit('inspect', item.id)"
			@dblclick="emit('focus', item.id)"
		>
			<span class="tile"
				><ElIcon><component :is="info(item.id).icon" /></ElIcon
			></span>
			<span class="node-text"
				><strong>{{ info(item.id).name }}</strong
				><small v-if="mode !== 'hierarchy' || item.hero">{{ info(item.id).subtitle }}</small></span
			>
		</button>
		<button v-if="mode === 'focus' && item.hero && loops.length" class="loops" @click="emit('edges', loops)">
			↻ 自关联 {{ loops.length }} 条
		</button>
	</div>
</template>
<script setup lang="ts">
import { computed, type Component } from "vue";
import type { exploreLayout } from "../exploration";
import type { Branch } from "../topology";
const props = defineProps<{
	mode: string;
	plan: ReturnType<typeof exploreLayout>;
	inspected: string;
	selectedEdges?: ReadonlySet<Branch>;
	loops: Branch[];
	info: (id: string) => { name: string; subtitle: string; color?: string; icon?: Component };
}>();
// Paint selected branches last so neighboring rails never cover their shared stem.
const links = computed(() => {
	const { plan, selectedEdges, mode } = props;
	if (mode !== "hierarchy" || !selectedEdges?.size) return plan.links;
	return [...plan.links].sort((a, b) => Number(selectedEdges.has(a.edges[0])) - Number(selectedEdges.has(b.edges[0])));
});
const emit = defineEmits<{ inspect: [id: string]; focus: [id: string]; edges: [edges: Branch[]] }>();
const shorten = (s: string) => (s.length > 9 ? s.slice(0, 8) + "…" : s);
const tagWidth = (s: string) => Math.max(50, shorten(s).length * 13 + 16);
</script>
<style scoped>
.rays {
	position: absolute;
	inset: 0;
	overflow: visible;
}

.family {
	fill: color-mix(in srgb, var(--tone) 4%, #f9fbff);
	stroke: color-mix(in srgb, var(--tone) 24%, white);
}

.rays.inheritance .link {
	stroke-width: 1.65;
}

.rays g {
	cursor: pointer;
}

.rays > g {
	--mark: url("#tip-ordinary");
}

.rays > g:is(.strong, .selected) {
	--mark: url("#tip-strong");
}

.rays:has(> g.selected) > g:not(.selected, :hover),
.rays.inheritance:has(> g.selected) > g:not(.selected) {
	opacity: 0.3;
}

.hit,
.link {
	fill: none;
	stroke: #8ea6c6;
	stroke-width: 2;
}

.hit {
	stroke: transparent;
	stroke-width: 15;
}

.rays :is(.strong, .selected) .link,
.rays:not(.inheritance:has(> g.selected)) g:hover > .link {
	stroke: #2463ee;
	stroke-width: 2.6;
}

.tag rect {
	fill: white;
	stroke: #d5e1f0;
}

.tag text {
	font-size: 13px;
	fill: #516985;
}

.rays :is(.strong, .selected) rect,
.tag:hover rect {
	fill: #eef5ff;
	stroke: #b1cbff;
}

.rays :is(.strong, .selected) text,
.tag:hover text {
	font-weight: 600;
	fill: #2463ee;
}

.explore-node {
	position: absolute;
	transform: translate(-50%, -50%);
}

.paper {
	display: flex;
	gap: 12px;
	align-items: center;
	width: 176px;
	height: 68px;
	padding: 0 13px;
	color: #193653;
	text-align: left;
	cursor: pointer;
	background: white;
	border: 1px solid #d6e2f3;
	border-radius: 11px;
	box-shadow: 0 4px 10px #22457910;
}

.tile {
	display: grid;
	flex: none;
	place-items: center;
	width: 36px;
	height: 36px;
	font-size: 22px;
	color: var(--tone);
	background: color-mix(in srgb, var(--tone) 9%, white);
	border-radius: 9px;
}

.node-text {
	display: grid;
	flex: 1;
	gap: 4px;
	min-width: 0;
}

strong,
small {
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
}

strong {
	font-size: 16px;
	font-weight: 650;
}

small {
	font-size: 12px;
	color: #7387a1;
}

.hero .paper,
.branch-root .paper {
	width: 196px;
	height: 84px;
	color: white;
	background: linear-gradient(125deg, #4085ff, #1858e0);
	border-color: #2561df;
	box-shadow:
		0 0 0 5px #d5e5ff,
		0 0 0 6px #a8c8ff,
		0 8px 18px #2064e72e;
}

.hero .tile,
.branch-root .tile {
	width: 44px;
	height: 44px;
	font-size: 25px;
	color: white;
	background: #ffffff2e;
}

.hero strong {
	font-size: 18px;
}

.hero small {
	font-size: 13px;
	color: #e5efff;
}

.weak {
	opacity: 0.56;
}

.weak:hover {
	opacity: 1;
}

.paper:hover,
.selected .paper {
	border-color: #2463ef;
}

.tree:not(.hero) .paper {
	gap: 8px;
	padding: 0 9px;
	border-radius: 9px;
}

.tree:not(.hero) .tile {
	width: 26px;
	height: 26px;
	font-size: 17px;
	border-radius: 7px;
}

.tree.selected .paper {
	box-shadow: 0 0 0 4px #2463ef36;
}

.tree strong {
	display: -webkit-box;
	-webkit-line-clamp: 2;
	line-height: 1.25;
	overflow-wrap: anywhere;
	white-space: normal;
	-webkit-box-orient: vertical;
}

.tree:not(.hero) strong {
	font-size: 15px;
}

.loops {
	position: absolute;
	bottom: -17px;
	left: 50%;
	padding: 3px 10px;
	font-size: 12px;
	color: #2463ee;
	white-space: nowrap;
	cursor: pointer;
	background: #edf5ff;
	border: 1px solid #a4c8fc;
	border-radius: 14px;
	transform: translateX(-50%);
}
</style>
