<script setup lang="ts">
import { classNodeHeight, type ClassBlock, type ClassLeaf } from "../classification-layout";
import { nodeHeight } from "../topology";
import { ref, computed } from "vue";
const props = defineProps<{ forest: ClassBlock[]; owner: string; marked: string }>();
const emit = defineEmits<{
	hover: [id: string];
	choose: [leaf: ClassLeaf];
	expand: [block: ClassBlock];
	locate: [block: ClassBlock];
	jump: [block: ClassBlock];
}>();
const over = ref("");
const current = computed(() => over.value || props.marked);
const related = computed(() => props.forest.find(g => g.nodes.some(n => n.key === current.value)));
function enter(g?: ClassBlock, n?: ClassLeaf) {
	over.value = n?.key || "";
	emit("hover", g?.id || "");
}
const active = (g: ClassBlock) => props.owner === g.id || related.value === g;
const visible = (g: ClassBlock) => g.firstRow || g.full || active(g);
</script>
<template>
	<div class="class-stack links">
		<svg :width="Math.max(...forest.map(g => g.x + g.w)) + 32" :height="Math.max(...forest.map(g => g.y)) + 6" fill="none">
			<g v-for="g in forest" :key="g.id" :stroke="active(g) ? '#586d8a' : '#94a1b5'" :stroke-width="active(g) ? 2.4 : 1.45">
				<path v-if="visible(g)" :d="g.route" :stroke-dasharray="active(g) ? 'none' : '5 5'" />
				<circle :cx="g.anchor.x" :cy="g.anchor.y + nodeHeight / 2" r="3" fill="white" />
				<circle :cx="g.x + g.port" :cy="g.y" r="3" :fill="active(g) ? '#586d8a' : '#8999b0'" />
				<path
					class="class-link"
					:d="visible(g) ? g.route : 'M' + g.anchor.x + ' ' + (g.anchor.y + nodeHeight / 2) + 'v5'"
					:data-route="g.id"
					:aria-label="'定位' + g.ownerName + '的业务类型'"
					role="button"
					tabindex="0"
					fill="none"
					stroke="transparent"
					stroke-width="11"
					@focus="enter(g)"
					@blur="enter()"
					@mouseenter="enter(g)"
					@mouseleave="enter()"
					@pointerdown.stop
					@click.stop="emit('jump', g)"
					@keydown.enter.prevent="emit('jump', g)"
					@keydown.space.prevent="emit('jump', g)"
				/>
			</g>
		</svg>
	</div>
	<div
		v-for="g in forest"
		:key="g.id"
		class="class-stack leaf-group"
		:data-tree="g.id"
		:class="{ lit: active(g), expanded: g.expanded }"
		role="group"
		:aria-label="g.ownerName + ' · ' + g.items.length + ' 种业务类型'"
		:style="{ left: g.x + 'px', top: g.y + 'px', width: g.w + 'px', height: g.h + 'px' }"
	>
		<button
			v-if="g.expanded"
			class="collapse-bottom"
			:aria-label="'收起' + g.ownerName + '的业务类型'"
			@click.stop="emit('expand', g)"
		>
			收起
		</button>
		<div class="block-owner">
			<button class="owner-name" :aria-label="'定位对象 ' + g.ownerName" @click.stop="emit('locate', g)">
				<span class="class-label">{{ g.ownerName }}</span>
			</button>
			<span class="amount class-label"
				>{{ g.nodes.length && g.nodes.length < g.items.length ? g.nodes.length + " / " : "" }}{{ g.items.length }} 种</span
			>
			<button
				v-if="g.overflow"
				class="expand-tree"
				:aria-expanded="g.expanded"
				:aria-label="(g.expanded ? '收起' : '展开') + g.ownerName + '的业务类型'"
				@click.stop="emit('expand', g)"
			>
				<span class="class-label">{{ g.expanded ? "收起" : "展开全部" }}</span>
			</button>
		</div>
		<svg v-if="g.expanded" :width="g.w" :height="g.h" fill="none" aria-hidden="true">
			<g
				v-for="d in g.groups"
				:key="d.id"
				:stroke="d.nodes.some(n => n.key === current) ? '#586d8a' : '#bcc7d6'"
				stroke-width="1.1"
			>
				<path :d="d.roads.join(' ')" />
				<circle cx="20" :cy="d.top + 12" r="2" fill="#8798b1" stroke="none" />
				<path
					v-for="n in d.nodes"
					:key="n.key"
					:d="'M' + n.cx + ' ' + n.cy + 'V' + (n.y + 1)"
					:stroke="n.key === current ? '#586d8a' : undefined"
					:stroke-width="n.key === current ? 2 : 1.1"
				/>
			</g>
		</svg>
		<template v-for="d in g.groups" :key="d.id">
			<button
				class="dimension-name"
				:class="{ on: d.nodes.some(n => n.key === current), leading: d === g.groups[0] }"
				:style="{ top: d.top + 'px' }"
				:data-dim="d.id"
				:title="d.name"
				:aria-label="d.name + '，定位所属对象' + g.ownerName"
				@mouseenter="enter(g)"
				@mouseleave="enter()"
				@click.stop="emit('locate', g)"
			>
				<span class="class-label">{{ d.name }}</span>
			</button>
			<button
				v-for="n in d.nodes"
				:key="n.key"
				class="classification-node"
				:data-class-owner="g.id"
				:data-term-id="n.item.termId"
				:data-key="n.key"
				:aria-pressed="n.key === marked"
				:aria-label="[n.item.ownerName, n.item.dimension, n.item.name, n.item.code].join(' · ')"
				:style="{ left: n.x + 'px', top: n.y + 'px', width: n.w + 'px', height: classNodeHeight + 'px' }"
				@mouseenter="enter(g, n)"
				@mouseleave="enter()"
				@focus="enter(g, n)"
				@blur="enter()"
				@pointerdown.stop
				@click.stop="emit('choose', n)"
				@dblclick.stop
			>
				<span
					><span>{{ n.item.name }}</span></span
				>
			</button>
		</template>
	</div>
</template>
<style scoped>
.class-stack {
	position: absolute;
	z-index: 3;
	line-height: 1;
	pointer-events: none;
}

.class-stack > svg,
.links {
	position: absolute;
	inset: 0;
	overflow: visible;
}

.links {
	z-index: 4;
}

.class-link {
	pointer-events: stroke;
	cursor: pointer;
}

.class-link:focus-visible {
	outline: 0;
	stroke: #64789633;
}

.leaf-group {
	color: #42546c;
	background: #ffffffd9;
	border: 1px solid #d2dbe7;
	border-radius: 11px;
	transition:
		border-color 0.15s,
		background 0.15s;
}

.leaf-group.lit {
	background: #fbfcff;
	border-color: #879ab6;
	box-shadow: 0 0 0 2px #6478961a;
}

.leaf-group button {
	pointer-events: auto;
	cursor: pointer;
}

.block-owner,
.dimension-name,
.collapse-bottom {
	position: absolute;
	top: 9px;
	display: flex;
	align-items: center;
	height: 24px;
	white-space: nowrap;
}

.block-owner {
	right: 14px;
	gap: 7px;
	max-width: calc(100% - 160px);
	font:
		13.5px/1 "Microsoft YaHei UI",
		"Microsoft YaHei",
		sans-serif;
	font-variant-numeric: tabular-nums;
	color: #6c8293;
}

.block-owner .amount,
.block-owner .expand-tree {
	flex-shrink: 0;
}

.owner-name {
	min-width: 0;
	overflow: hidden;
	text-overflow: ellipsis;
	font-weight: 500;
	color: #55657d;
}

.amount {
	color: #6a8292;
}

.collapse-bottom,
.expand-tree {
	padding: 4px;
	font-size: 13.5px;
	color: #386bb2;
}

.expand-tree {
	margin-left: 4px;
}

.collapse-bottom {
	top: auto;
	right: 14px;
	bottom: 7px;
}

.dimension-name {
	left: 17px;
	max-width: calc(100% - 226px);
	height: 24px;
	font-size: 15px;
	font-weight: 600;
	line-height: 1;
	color: #394e69;
}

.expanded .dimension-name {
	left: 27px;
}

.expanded .dimension-name:not(.leading) {
	max-width: calc(100% - 40px);
}

.owner-name:hover,
.collapse-bottom:hover,
.expand-tree:hover,
.dimension-name.on,
.dimension-name:hover,
.lit .dimension-name.on {
	color: #3e5575;
}

.class-stack .classification-node {
	position: absolute;
	display: grid;
	place-items: center;
	padding: 0;
	font:
		400 14px/1.1 "Microsoft YaHei UI",
		"Microsoft YaHei",
		sans-serif;
	color: #465973;
	white-space: nowrap;
	background: #eff2f7;
	border: 1px solid #dce3ed;
	border-radius: 6px;
}

.classification-node > span,
.dimension-name span {
	min-width: 0;
	max-width: 100%;
	overflow: hidden;
	text-overflow: ellipsis;
}

.lit .classification-node,
.expanded .classification-node {
	background: #f4f7fc;
	border-color: #b9c8dc;
}

.class-stack .classification-node:is(:hover, :focus-visible, [aria-pressed="true"]) {
	color: #fff;
	background: #546987;
	border-color: #465c7a;
	box-shadow: 0 0 0 3px #6e82a026;
}
</style>
