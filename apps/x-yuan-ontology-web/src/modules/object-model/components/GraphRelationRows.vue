<template>
	<button
		v-for="edge in items"
		:key="edge.id + '/' + edge.target"
		type="button"
		class="direct-relation"
		:class="{ traced: highlight?.some(e => e.id === edge.id && e.target === edge.target) }"
		:data-relation-id="edge.id"
		:data-source="edge.source"
		:data-target="edge.target"
		:title="domain(edge.source) + ' → ' + domain(edge.target) + ' · ' + edge.id"
		@mouseenter="emit('preview', edge)"
		@mouseleave="emit('preview', undefined)"
		@focus="emit('preview', edge)"
		@blur="emit('preview', undefined)"
		@click="emit('pick', edge)"
	>
		<span>{{ label(edge.source) }}</span>
		<span class="arrow">→</span>
		<strong>{{ edge.name }}</strong>
		<span class="arrow">→</span>
		<span>{{ label(edge.target) }}</span>
	</button>
</template>
<script setup lang="ts">
import type { Branch } from "../topology";

defineProps<{ items: Branch[]; label: (id: string) => string; domain: (id: string) => string; highlight?: Branch[] }>();
const emit = defineEmits<{ pick: [edge: Branch]; preview: [edge: Branch | undefined] }>();
</script>
<style scoped>
button.direct-relation {
	display: grid;
	grid-template-columns: 1fr auto 1.8fr auto 1fr;
	gap: 4px;
	align-items: center;
	width: 100%;
	padding: 9px 0;
	font-size: 13px;
	line-height: 1.5;
	color: #29466a;
	text-align: center;
	text-wrap: balance;
	overflow-wrap: anywhere;
	white-space: normal;
	border-bottom: 1px solid #edf1f8;
}

.direct-relation.traced {
	color: #215ccd;
	background: #edf4ff;
}

.direct-relation strong {
	font-weight: 600;
	color: #215ccd;
}

.direct-relation .arrow {
	color: #738aaa;
}
</style>
