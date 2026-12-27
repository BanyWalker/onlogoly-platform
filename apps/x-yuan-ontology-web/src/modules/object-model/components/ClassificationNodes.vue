<template>
	<div
		v-for="group in groups"
		:key="group.id"
		class="class-stack"
		:style="{ left: group.x + 'px', top: group.y + 'px', height: group.height + 'px' }"
	>
		<svg width="144" height="10" aria-hidden="true">
			<path d="M72 0V10" stroke="#12977c" stroke-width="2" stroke-dasharray="3 2" />
		</svg>
		<button
			class="classification-node"
			:data-class-owner="group.id"
			:title="group.items[0]?.ownerName + ' · 展开业务类型拓扑'"
			@pointerdown.stop
			@mousedown.stop
			@dblclick.stop
			@click.stop="$emit('open', group.id)"
		>
			<span><span>业务类型</span></span
			><small>{{ group.items.length }} 种 ›</small>
		</button>
	</div>
</template>
<script setup lang="ts">
import type { PositionedStack } from "../classification-nodes";
defineProps<{ groups: PositionedStack[] }>();
defineEmits<{ open: [id: string] }>();
</script>
<style scoped>
.class-stack {
	position: absolute;
	z-index: 5;
	width: 144px;
	pointer-events: none;
}

.class-stack > svg {
	display: block;
}

.class-stack .classification-node {
	display: flex;
	gap: 4px;
	align-items: center;
	justify-content: space-between;
	min-width: 124px;
	height: 28px;
	padding: 0 10px;
	margin: auto;
	font-size: 13px;
	font-weight: 600;
	color: #057564;
	pointer-events: auto;
	cursor: pointer;
	background: #e5faf3;
	border: 1px solid #76cabc;
	border-radius: 7px;
}

.classification-node small {
	font-size: 13px;
	font-weight: 600;
}

.class-stack .classification-node:hover,
.class-stack .classification-node:focus-visible {
	background: #c8f3e6;
	border-color: #057564;
}
</style>
