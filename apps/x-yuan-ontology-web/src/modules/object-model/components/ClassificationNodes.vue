<template>
	<div
		v-for="group in groups"
		:key="group.id"
		class="class-stack"
		:data-class-owner="group.id"
		:style="{ left: group.x + 'px', top: group.y + 'px', height: group.height + 'px' }"
	>
		<svg width="144" :height="group.height" aria-hidden="true">
			<path :d="'M18 0 v5 q0 4 -4 4 H7 q-5 0 -5 5 V' + (group.height - group.items.at(-1)!.height / 2 - 5)" />
			<path
				v-for="item in group.items"
				:key="JSON.stringify([item.dimensionId, item.termId])"
				:d="'M2 ' + (item.top + item.height / 2 - 5) + ' q0 5 5 5 h8'"
			/>
		</svg>
		<ElPopover
			v-for="item in group.items"
			:key="JSON.stringify([item.dimensionId, item.termId])"
			placement="right"
			trigger="click"
			:width="320"
			:persistent="false"
			@show="loadExamples(item)"
		>
			<template #reference>
				<button
					class="classification-node"
					type="button"
					:style="{ top: item.top + 'px', height: item.height + 'px' }"
					:data-class-term="item.termId"
					:aria-label="item.name + '，' + item.count + ' 个实例'"
					:title="item.dimension + ' / ' + item.path + ' · ' + item.count + ' 个实例'"
					@pointerdown.stop
					@mousedown.stop
					@dblclick.stop
				>
					<ElIcon><PriceTag /></ElIcon>
					<span
						><span v-for="(line, i) in item.lines" :key="i">{{ line }}</span></span
					>
					<small>{{ item.count }}</small>
				</button>
			</template>
			<div class="class-preview">
				<small>分类项 · {{ item.ownerName }}</small>
				<h3>
					{{ item.name }} <ElTag v-if="item.code" type="info" size="small">{{ item.code }}</ElTag>
				</h3>
				<p>{{ item.dimension }} / {{ item.path }}</p>
				<p v-if="item.description">{{ item.description }}</p>
				<strong>匹配实例 · {{ item.count }}</strong>
				<p v-if="item.total > item.count">另有 {{ item.total - item.count }} 个实例仅作分类，不计入此节点</p>
				<RouterLink
					v-for="id in item.examples"
					:key="id"
					:to="{ name: 'object-instance-modeling', query: { focus: id, view: 'canvas' } }"
					>{{ exampleNames.get(id) ?? id }} ↗</RouterLink
				>
				<RouterLink
					class="jump"
					:to="{ name: 'classifications', query: { dim: item.dimensionId, term: item.termId, type: item.owner, children: '1' } }"
					>查看分类 →</RouterLink
				>
			</div>
		</ElPopover>
	</div>
</template>
<script setup lang="ts">
import { ref } from "vue";
import { PriceTag } from "@element-plus/icons-vue";
import { factApi } from "../../object-fact/api";
import type { ClassItem, PositionedStack } from "../classification-nodes";
defineProps<{ groups: PositionedStack[] }>();
const exampleNames = ref(new Map<string, string>());
function loadExamples(item: ClassItem) {
	for (const id of item.examples) {
		if (exampleNames.value.has(id)) continue;
		void factApi
			.detail(id)
			.then(row => exampleNames.value.set(id, row.displayName))
			.catch(() => exampleNames.value.delete(id));
	}
}
</script>
<style scoped>
.class-stack {
	position: absolute;
	z-index: 3;
	width: 144px;
	pointer-events: none;
}

.class-stack > svg {
	position: absolute;
	inset: 0;
	overflow: visible;
	fill: none;
	stroke: #279d87;
	stroke-width: 1.4;
	stroke-dasharray: 4 3;
}

.class-stack .classification-node {
	position: absolute;
	left: 12px;
	display: flex;
	gap: 4px;
	align-items: center;
	width: 132px;
	padding: 3px 5px;
	font-size: 12px;
	font-weight: 550;
	line-height: 16px;
	color: #096e62;
	text-align: left;
	pointer-events: auto;
	cursor: pointer;
	background: #f2fcf9;
	border: 1px solid #87cdbd;
	border-radius: 7px;
	box-shadow: 0 2px 5px #1e534310;
}

.classification-node > span span {
	display: block;
	white-space: nowrap;
}

.classification-node small {
	min-width: 16px;
	margin-left: auto;
	font-size: 10px;
	line-height: 18px;
	color: #116d61;
	text-align: center;
	background: #daf2eb;
	border-radius: 5px;
}

.class-stack .classification-node:hover,
.class-stack .classification-node:focus-visible,
.class-stack .classification-node[aria-expanded="true"] {
	background: #dcf8f2;
	border-color: #079381;
}

.class-preview {
	display: grid;
	gap: 7px;
	overflow-wrap: anywhere;
}

.class-preview small {
	color: #087767;
}

.class-preview h3 {
	font-size: 16px;
	font-weight: 600;
}

.class-preview p {
	font-size: 13px;
	color: var(--el-text-color-regular);
}

.class-preview a {
	color: var(--el-color-primary);
}

.class-preview .jump {
	padding-top: 8px;
	text-align: right;
	border-top: 1px solid var(--el-border-color-lighter);
}
</style>
