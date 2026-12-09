<template>
	<aside class="fact-type-panel">
		<div class="fact-type-heading">
			<strong>实例清单</strong><span>（{{ visibleCount }} / {{ totalCount }}）</span>
		</div>
		<nav class="fact-type-scroll" aria-label="对象类型">
			<div
				v-for="row in rows"
				:key="row.type.id"
				class="fact-type-row"
				:class="{ 'is-selected': selectedTypes.includes(row.type.id) }"
				:data-depth="row.depth"
				:style="{ marginLeft: `${row.depth * 16}px` }"
			>
				<button
					v-if="row.children.length"
					type="button"
					class="fact-type-toggle"
					:style="{ color: row.type.color }"
					:aria-expanded="!collapsed.has(row.type.id)"
					:aria-label="`${collapsed.has(row.type.id) ? '展开' : '收起'}${row.type.name}的子类型`"
					@click="toggleBranch(row.type.id)"
				>
					<svg
						class="fact-type-chevron"
						:class="{ 'is-expanded': !collapsed.has(row.type.id) }"
						viewBox="0 0 12 12"
						aria-hidden="true"
					>
						<path d="M4 2l4 4-4 4" />
					</svg>
				</button>
				<button
					type="button"
					class="fact-type-item"
					:class="{ 'is-selected': selectedTypes.includes(row.type.id), 'has-toggle': row.children.length }"
					:data-type-id="row.type.id"
					:aria-pressed="selectedTypes.includes(row.type.id)"
					@click="choose(row.type.id)"
				>
					<span v-if="!row.children.length" class="fact-type-marker" aria-hidden="true">
						<i class="fact-type-dot" :style="{ background: row.type.color }" />
					</span>
					<span class="fact-type-name" :title="row.type.name">{{ row.type.name }}</span>
					<span v-if="row.type.isAbstract" class="fact-type-abstract" title="抽象类型，数量汇总所有子类实例；点击筛选整个分支"
						>抽象</span
					>
					<span class="fact-type-count" :title="row.type.isAbstract ? '包含所有子类实例' : undefined">{{
						row.type.instanceCount
					}}</span>
				</button>
			</div>
			<p v-if="!types.length" class="fact-type-empty">暂无对象类型</p>
		</nav>
		<button type="button" class="fact-type-reset" :disabled="!selectedTypes.length" @click="emit('select', [])">清除筛选</button>
	</aside>
</template>

<script setup lang="ts">
import { computed, ref } from "vue";
import type { FactTypeItem } from "../types";
import { factTypeTree, type FactTypeBranch } from "../type-hierarchy";

const props = defineProps<{
	types: FactTypeItem[];
	selectedTypes: string[];
	visibleCount: number;
	totalCount: number;
}>();
const emit = defineEmits<{ (event: "select", ids: string[]): void }>();
const collapsed = ref(new Set<string>());
const rows = computed(() => {
	const result: (FactTypeBranch & { depth: number })[] = [];
	function visit(branch: FactTypeBranch, depth: number) {
		result.push({ ...branch, depth });
		if (!collapsed.value.has(branch.type.id)) branch.children.forEach(child => visit(child, depth + 1));
	}
	factTypeTree(props.types).forEach(branch => visit(branch, 0));
	return result;
});
function toggleBranch(id: string) {
	const next = new Set(collapsed.value);
	if (next.has(id)) next.delete(id);
	else next.add(id);
	collapsed.value = next;
}
function choose(id: string) {
	emit(
		"select",
		props.selectedTypes.includes(id) ? props.selectedTypes.filter(value => value !== id) : [...props.selectedTypes, id]
	);
}
</script>

<style scoped>
.fact-type-panel {
	display: flex;
	flex: 0 0 192px;
	flex-direction: column;
	min-width: 0;
	min-height: 0;
	overflow: hidden;
	background: var(--el-bg-color);
	border: 0;
	border-right: 1px solid var(--el-border-color-lighter);
	border-radius: 0;
}

.fact-type-heading {
	display: flex;
	flex-wrap: wrap;
	gap: 2px;
	align-items: baseline;
	padding: 10px 10px 8px;
	font-size: 13px;
	color: var(--el-text-color-primary);
}

.fact-type-heading > span {
	font-size: 12px;
	font-weight: 400;
	color: var(--el-text-color-secondary);
}

.fact-type-scroll {
	flex: 1;
	padding: 0 6px 6px;
	overflow: auto;
}

.fact-type-row {
	display: flex;
	align-items: center;
	padding: 0 6px;
	margin: 1px 0;
	border: 1px solid transparent;
	border-radius: 6px;
}

.fact-type-toggle {
	display: inline-flex;
	flex: 0 0 16px;
	align-items: center;
	align-self: stretch;
	justify-content: center;
	padding: 0;
	cursor: pointer;
	background: transparent;
	border: 0;
}

.fact-type-chevron {
	width: 12px;
	height: 12px;
	fill: none;
	stroke: currentcolor;
	stroke-width: 1.5;
	stroke-linecap: round;
	stroke-linejoin: round;
	transition: transform 0.15s ease;
}

.fact-type-chevron.is-expanded {
	transform: rotate(90deg);
}

.fact-type-item {
	display: flex;
	flex: 1;
	gap: 6px;
	align-items: center;
	min-width: 0;
	padding: 6px 0;
	font: inherit;
	font-size: 12px;
	line-height: 18px;
	color: var(--el-text-color-secondary);
	text-align: left;
	cursor: pointer;
	background: transparent;
	border: 0;
}

.fact-type-item.has-toggle {
	margin-left: 6px;
}

.fact-type-row:hover {
	background: var(--el-fill-color-light);
}

.fact-type-row.is-selected {
	background: var(--el-color-primary-light-9);
	border-color: var(--el-color-primary-light-7);
}

.fact-type-item.is-selected {
	color: var(--el-text-color-regular);
}

.fact-type-item:focus-visible,
.fact-type-toggle:focus-visible,
.fact-type-reset:focus-visible {
	outline: 2px solid var(--el-color-primary);
	outline-offset: -2px;
}

.fact-type-marker {
	display: inline-flex;
	flex: 0 0 16px;
	align-items: center;
	justify-content: center;
}

.fact-type-dot {
	width: 7px;
	height: 7px;
	border-radius: 50%;
}

.fact-type-name {
	flex: 1;
	min-width: 0;
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
}

.fact-type-count {
	font-variant-numeric: tabular-nums;
	color: var(--el-text-color-placeholder);
}

.fact-type-abstract {
	flex-shrink: 0;
	padding: 0 3px;
	font-size: 10px;
	color: var(--el-text-color-secondary);
	background: var(--el-fill-color-light);
	border-radius: 3px;
}

.fact-type-hint {
	padding: 6px 10px;
	margin: 0;
	font-size: 11px;
	color: var(--el-text-color-secondary);
}

.fact-type-reset {
	padding: 7px 10px;
	font: inherit;
	font-size: 12px;
	color: var(--el-color-primary);
	cursor: pointer;
	background: transparent;
	border: 0;
	border-top: 1px solid var(--el-border-color-lighter);
}

.fact-type-reset:disabled {
	color: var(--el-text-color-placeholder);
	cursor: not-allowed;
}

.fact-type-empty {
	padding: 12px 8px;
	font-size: 12px;
	color: var(--el-text-color-placeholder);
}

@media (width <= 960px) {
	.fact-type-panel {
		flex-basis: 168px;
	}
}
</style>
