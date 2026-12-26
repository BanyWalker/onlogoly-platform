<template>
	<div v-for="edge in items" :key="edge.id + '/' + edge.target" class="relation-choice">
		<button
			type="button"
			class="relation-item"
			:class="[
				inheritedFrom ? 'inherited-relation' : 'direct-relation',
				{ traced: highlight?.some(e => e.id === edge.id && e.source === edge.source && e.target === edge.target) }
			]"
			:data-relation-id="edge.id"
			:data-source="edge.source"
			:data-target="edge.target"
			:title="
				(inheritedFrom ? '继承自 ' + inheritedFrom + ' · ' : '') +
				domain(edge.source) +
				' → ' +
				domain(edge.target) +
				' · ' +
				edge.id
			"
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
		<ElCheckbox
			v-if="editable && !inheritedFrom"
			:model-value="mainline(edge)"
			:disabled="saving"
			:aria-label="[label(edge.source), edge.name, label(edge.target), '主线'].join(' ')"
			:title="mainline(edge) ? '从主线移除这条关系，保留节点' : '将这条关系和两端节点加入主线'"
			@change="emit('mark', edge)"
			>主线</ElCheckbox
		>
		<small v-else-if="!inheritedFrom && mainline(edge)" class="mainline-tag">主线</small>
	</div>
</template>
<script setup lang="ts">
import type { Branch } from "../topology";

defineProps<{
	items: Branch[];
	label: (id: string) => string;
	domain: (id: string) => string;
	highlight?: Branch[];
	inheritedFrom?: string;
	mainline: (edge: Branch) => boolean;
	editable: boolean;
	saving?: boolean;
}>();
const emit = defineEmits<{ pick: [edge: Branch]; preview: [edge: Branch | undefined]; mark: [edge: Branch] }>();
</script>
<style scoped>
.relation-choice {
	display: flex;
	gap: 6px;
	align-items: center;
	border-bottom: 1px solid #edf1f8;
}

.mainline-tag {
	flex: none;
	padding: 1px 5px;
	color: #215ccd;
	background: #edf4ff;
	border-radius: 4px;
}

button.relation-item {
	display: grid;
	grid-template-columns: 1fr auto 1.8fr auto 1fr;
	gap: 4px;
	align-items: center;
	width: 100%;
	min-width: 0;
	padding: 9px 0;
	font-size: 13px;
	line-height: 1.5;
	color: #29466a;
	text-align: center;
	text-wrap: balance;
	overflow-wrap: anywhere;
	white-space: normal;
}

.relation-item.traced {
	color: #215ccd;
	background: #edf4ff;
}

.relation-item strong {
	font-weight: 600;
	color: #215ccd;
}

.relation-item .arrow {
	color: #738aaa;
}

.inherited-relation .arrow {
	position: relative;
	width: 16px;
	font-size: 0;
	color: #3772cb;
	border-top: 1px dashed currentcolor;
}

.inherited-relation .arrow::after {
	position: absolute;
	top: -3.5px;
	right: 0;
	content: "";
	border-block: 3px solid transparent;
	border-left: 5px solid currentcolor;
}
</style>
