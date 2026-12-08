<template>
	<div class="type-hierarchy" aria-label="类型继承画布">
		<div class="hierarchy-toolbar">
			<div class="hierarchy-hint">虚线空心三角指向父类型 · 点击类型查看定义</div>
			<div class="hierarchy-zoom" role="group" aria-label="类型继承图缩放">
				<button type="button" aria-label="缩小类型继承图" :disabled="zoom <= 0.5" @click="setZoom(zoom - 0.1)">−</button>
				<button
					type="button"
					class="zoom-reset"
					aria-label="恢复类型继承图默认比例"
					title="恢复默认比例"
					@click="setZoom(defaultZoom)"
				>
					{{ Math.round(zoom * 100) }}%
				</button>
				<button type="button" aria-label="放大类型继承图" :disabled="zoom >= 1.5" @click="setZoom(zoom + 0.1)">+</button>
			</div>
		</div>
		<div ref="viewportRef" class="hierarchy-viewport">
			<ElEmpty v-if="!objects.length" description="暂无类型" />
			<div v-else class="hierarchy-stage" :style="{ width: `${layout.width * zoom}px`, height: `${layout.height * zoom}px` }">
				<div
					class="hierarchy-content"
					:style="{ width: `${layout.width}px`, height: `${layout.height}px`, transform: `scale(${zoom})` }"
				>
					<svg :width="layout.width" :height="layout.height" aria-hidden="true">
						<defs>
							<marker
								id="inheritance-triangle"
								viewBox="0 0 12 12"
								refX="10"
								refY="6"
								markerWidth="12"
								markerHeight="12"
								orient="auto-start-reverse"
							>
								<path d="M 1 1 L 11 6 L 1 11 Z" fill="white" stroke="#7c8ba6" />
							</marker>
						</defs>
						<path
							v-for="edge in layout.edges"
							:key="edge.id"
							:d="edge.path"
							fill="none"
							stroke="#7c8ba6"
							stroke-width="1.5"
							stroke-dasharray="6 4"
							marker-end="url(#inheritance-triangle)"
						/>
					</svg>
					<button
						v-for="node in layout.nodes"
						:key="node.id"
						type="button"
						class="type-node"
						:data-type-id="node.id"
						:aria-pressed="selectedId === node.id"
						:class="{ abstract: node.isAbstract, selected: selectedId === node.id }"
						:style="{ left: `${node.x}px`, top: `${node.y}px`, width: `${TYPE_NODE_WIDTH}px`, minHeight: `${node.height}px` }"
						@click="emit('select', node.id)"
					>
						<span class="type-kind"
							>{{ node.isAbstract ? "抽象类型" : "具体类型" }}{{ node.lifecycle === "RETIRED" ? " · 已停用" : "" }}</span
						>
						<strong :title="node.name">{{ node.name }}</strong
						><small :title="node.id">{{ node.id }}</small>
					</button>
				</div>
			</div>
		</div>
	</div>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, watch } from "vue";
import type { GraphObject } from "../types";
import { TYPE_NODE_WIDTH, typeHierarchyLayout } from "../type-hierarchy";
const props = defineProps<{ objects: GraphObject[]; selectedId?: string }>();
const emit = defineEmits<{ select: [id: string] }>();
const viewportRef = ref<HTMLElement>();
const defaultZoom = 0.85;
const zoom = ref(defaultZoom);
const layout = computed(() => typeHierarchyLayout(props.objects));
async function focusType(id?: string) {
	await nextTick();
	const viewport = viewportRef.value,
		node = layout.value.nodes.find(item => item.id === id);
	if (!viewport || !node) return;
	viewport.scrollTo({
		left: Math.max(0, (node.x + TYPE_NODE_WIDTH / 2) * zoom.value - viewport.clientWidth / 2),
		top: Math.max(0, (node.y + node.height / 2) * zoom.value - viewport.clientHeight / 2)
	});
}
function setZoom(value: number) {
	zoom.value = Math.max(0.5, Math.min(1.5, Math.round(value * 100) / 100));
	void focusType(props.selectedId);
}
watch(
	[() => props.selectedId, layout],
	() => {
		void focusType(props.selectedId);
	},
	{ immediate: true }
);
defineExpose({ focusType });
</script>

<style scoped>
.type-hierarchy {
	position: absolute;
	inset: 0;
	display: flex;
	flex-direction: column;
	overflow: hidden;
	background: var(--el-fill-color-extra-light);
}

.hierarchy-toolbar {
	display: flex;
	flex: 0 0 auto;
	flex-wrap: wrap;
	gap: 8px;
	align-items: center;
	justify-content: space-between;
	padding: 6px 12px;
	background: var(--el-bg-color);
	border-bottom: 1px solid var(--el-border-color-lighter);
}

.hierarchy-hint {
	font-size: 11px;
	color: var(--el-text-color-secondary);
}

.hierarchy-zoom {
	display: flex;
	gap: 2px;
	align-items: center;
}

.hierarchy-zoom button {
	min-width: 26px;
	height: 26px;
	font-size: 13px;
	color: var(--el-text-color-regular);
	cursor: pointer;
	background: transparent;
	border: 1px solid var(--el-border-color-lighter);
	border-radius: 4px;
}

.hierarchy-zoom button:disabled {
	cursor: default;
	opacity: 0.4;
}

.hierarchy-zoom .zoom-reset {
	min-width: 44px;
	font-size: 11px;
}

.hierarchy-viewport {
	flex: 1;
	min-width: 0;
	min-height: 0;
	overflow: auto;
	overscroll-behavior: contain;
}

.hierarchy-stage {
	position: relative;
	min-width: 100%;
}

.hierarchy-content {
	position: absolute;
	top: 0;
	left: 0;
	transform-origin: top left;
}

.hierarchy-content svg {
	position: absolute;
	inset: 0;
}

.type-node {
	position: absolute;
	box-sizing: border-box;
	display: grid;
	gap: 4px;
	align-content: start;
	padding: 12px;
	color: var(--el-text-color-primary);
	text-align: left;
	cursor: pointer;
	background: var(--el-bg-color);
	border: 1px solid var(--el-border-color);
	border-radius: 8px;
}

.type-node.abstract {
	border: 1.5px dashed #8a94b4;
}

.type-node.selected,
.type-node:focus-visible {
	outline: 2px solid var(--el-color-primary);
	outline-offset: 2px;
}

.type-node.selected {
	background: var(--el-color-primary-light-9);
}

.type-kind {
	font-size: 10px;
	line-height: 12px;
	color: var(--el-text-color-secondary);
}

.type-node small {
	font-size: 10px;
	line-height: 14px;
	color: var(--el-text-color-secondary);
	overflow-wrap: anywhere;
}

.type-node strong {
	font-size: 13px;
	line-height: 18px;
	overflow-wrap: anywhere;
	white-space: normal;
}
</style>
