<template>
	<div class="overview">
		<div v-if="paths.length" class="shortcuts">
			<span
				><ElIcon><Guide /></ElIcon>常用路径</span
			>
			<button v-for="p in paths" :key="JSON.stringify([p.owner, p.view, p.id])" :title="p.title" @click="emit('path', p)">
				{{ p.name }} <ElIcon><Right /></ElIcon>
			</button>
		</div>
		<div class="cards">
			<article v-for="card in cards" :key="card.id" :style="{ '--tone': card.tone }">
				<button
					class="heading"
					:title="(card.objects.length ? '查看域内拓扑 · ' : '查看领域说明 · ') + card.name"
					@click="emit('domain', card.id)"
				>
					<span class="glyph"
						><ElIcon><component :is="card.icon" /></ElIcon
					></span>
					<strong>{{ card.name }}</strong
					><small>{{ card.objects.length }} 个对象类型</small>
					<ElIcon><Right /></ElIcon>
				</button>
				<div v-if="card.objects.length" class="items">
					<button v-for="o in card.objects" :key="o.id" :title="'聚焦 ' + o.name + ' · ' + o.id" @click="emit('focus', o.id)">
						{{ o.name }}
					</button>
				</div>
				<p v-else class="items">{{ card.description || "暂未配置对象类型" }}</p>
				<div v-if="card.objects.length" class="totals">
					<button :disabled="!card.internal" @click="emit('list', card.id, false)">
						域内 <b>{{ card.internal }}</b>
					</button>
					<button :disabled="!card.external" @click="emit('list', card.id, true)">
						跨域 <b>{{ card.external }}</b>
					</button>
					<span>条连线</span>
				</div>
				<div v-else class="totals">
					<button @click="emit('domain', card.id)">查看领域说明与查询入口</button>
				</div>
			</article>
		</div>
	</div>
</template>

<script setup lang="ts">
import { Guide, Right } from "@element-plus/icons-vue";
import type { Component } from "vue";

interface Shortcut {
	owner: string;
	view: string;
	id: string;
	name: string;
	title: string;
}
defineProps<{
	cards: {
		id: string;
		name: string;
		description?: string | null;
		tone?: string;
		icon?: Component;
		objects: { id: string; name: string }[];
		internal: number;
		external: number;
	}[];
	paths: Shortcut[];
}>();
const emit = defineEmits<{
	path: [p: Shortcut];
	focus: [id: string];
	domain: [id: string];
	list: [id: string, cross: boolean];
}>();
</script>

<style scoped>
.overview {
	max-width: 1550px;
	margin: auto;
	padding: 16px 20px;
	color: #203957;
	container-type: inline-size;
}
button {
	font: inherit;
	border: 0;
	cursor: pointer;
	background: none;
	color: inherit;
	padding: 0;
	text-align: left;
}
.shortcuts,
.shortcuts span,
.shortcuts button,
.heading,
.items,
.totals {
	display: flex;
	align-items: center;
	gap: 8px;
	flex-wrap: wrap;
}
.shortcuts {
	margin: 0 0 16px;
	font-size: 14px;
}
.shortcuts span {
	font-weight: 600;
	margin-right: 6px;
}
.shortcuts button {
	border: 1px solid #d8e4fb;
	background: white;
	color: #235aca;
	padding: 7px 12px;
	border-radius: 8px;
}
.shortcuts button:hover {
	background: #ecf3ff;
	border-color: #a5c2ff;
}
.cards {
	display: grid;
	grid-template-columns: repeat(3, minmax(0, 1fr));
	gap: 16px;
}
article {
	background: white;
	border: 1px solid #dfe7f3;
	border-radius: 14px;
	display: flex;
	flex-direction: column;
	padding: 18px 20px 12px;
	box-shadow: 0 3px 10px #23467606;
}
article:hover {
	border-color: color-mix(in srgb, var(--tone) 42%, white);
}
.heading {
	width: 100%;
	font-size: 17px;
	gap: 10px;
	flex-wrap: nowrap;
	overflow-wrap: anywhere;
}
.heading small {
	font-size: 12px;
	color: #657996;
	white-space: nowrap;
}
.heading > .el-icon {
	margin-left: auto;
	color: #8295b2;
}
.heading:hover strong,
.heading:hover > .el-icon {
	color: var(--tone);
}
.glyph {
	display: grid;
	place-items: center;
	flex: none;
	width: 32px;
	height: 32px;
	border-radius: 9px;
	background: color-mix(in srgb, var(--tone) 9%, white);
	color: var(--tone);
	font-size: 19px;
}
.items {
	margin: 17px 0;
	gap: 8px;
	font-size: 14px;
}
.items button {
	border-radius: 6px;
	background: #f5f7fb;
	padding: 6px 10px;
	overflow-wrap: anywhere;
}
.items button:hover {
	background: color-mix(in srgb, var(--tone) 10%, white);
	color: var(--tone);
}
.totals {
	border-top: 1px solid #eef2f7;
	margin-top: auto;
	padding-top: 10px;
	font-size: 12px;
	color: #667c9b;
}
.totals button {
	padding: 2px 0;
	margin-right: 5px;
}
.totals b {
	color: #3a5172;
	font-size: 13px;
	margin-left: 4px;
}
.totals button:hover:enabled {
	text-decoration: underline;
	color: #215dda;
}
.totals button:disabled {
	cursor: default;
}
@container (max-width: 930px) {
	.cards {
		grid-template-columns: repeat(2, minmax(0, 1fr));
	}
}
@container (max-width: 570px) {
	.cards {
		grid-template-columns: 1fr;
	}
}
</style>
