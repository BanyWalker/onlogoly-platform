<template>
	<div v-loading="saving || loading" class="object-dimensions">
		<div v-if="error" class="line">{{ error }} <ElButton link @click="load">重试</ElButton></div>
		<template v-else>
			<div v-if="linked.length || (writable && available.length) || !candidates.length" class="line">
				<strong v-if="linked.length">本级关联 · {{ linked.length }}</strong>
				<span v-else class="empty">{{ candidates.length ? "暂无本级关联" : "暂无关联维度" }}</span>
				<ElButton
					v-if="writable && available.length"
					link
					type="primary"
					size="small"
					:icon="Plus"
					@click="
						picked = [];
						open = true;
					"
					>关联已有维度</ElButton
				>
			</div>
			<div v-for="dim in linked" :key="dim.id" class="item">
				<div class="line">
					<strong>{{ dimensionLabel(dim, dimensions) }}</strong
					><ElButton v-if="writable" type="danger" link size="small" @click="unlink(dim)">移除</ElButton>
				</div>
				<div class="rules">
					{{ dim.multi ? "多选" : "单选" }}{{ dim.leaf ? " · 仅末级" : "" }}{{ dim.filter ? " · 可筛选" : ""
					}}{{ dim.summary ? " · 摘要优先" : "" }}
				</div>
				<details v-if="dim.terms.length">
					<summary>{{ dim.terms.length }} 个分类项 · {{ Object.keys(dim.links).length }} 个实例</summary>
					<div v-for="row in tree(dim).rows" :key="row.id" class="path">{{ row.path }}</div>
				</details>
			</div>
			<section v-if="parent && candidates.length" class="item">
				<div class="line">
					<strong>父级可选 · {{ inherited.length }} / {{ candidates.length }}</strong>
					<ElButton v-if="writable && availableParents.length" link type="primary" @click="inherit(availableParents, true)"
						>全部继承</ElButton
					>
				</div>
				<div v-for="dim in candidates" :key="dim.id" class="choice">
					<ElCheckbox
						:model-value="applies(dim, objectTypeRef)"
						:disabled="!writable || saving"
						@change="inherit([dim], Boolean($event))"
						>{{ dimensionLabel(dim, dimensions) }}</ElCheckbox
					>
					<div class="rules">{{ originPath(dim) }} · {{ dim.multi ? "多选" : "单选" }}{{ dim.leaf ? " · 仅末级" : "" }}</div>
				</div>
			</section>
			<div v-if="linked.length || inherited.length" class="rules">
				生效维度 {{ linked.length + inherited.length }} · 本级实例 {{ count }}
			</div>
		</template>
		<ElDialog v-model="open" title="关联已有维度" width="min(460px,94vw)" append-to-body>
			<ElCheckboxGroup v-model="picked"
				><ElCheckbox v-for="d in available" :key="d.id" :value="d.id" style="display: flex"
					>{{ dimensionLabel(d, dimensions) }} · {{ d.terms.length }} 项{{ d.objectTypeRef ? " · 恢复关联" : "" }}</ElCheckbox
				></ElCheckboxGroup
			>
			<template #footer
				><ElButton @click="open = false">取消</ElButton
				><ElButton type="primary" :disabled="!picked.length" :loading="saving" @click="link">确认关联</ElButton></template
			>
		</ElDialog>
	</div>
</template>
<script setup lang="ts">
import { computed, ref } from "vue";
import { Plus } from "@element-plus/icons-vue";
import { applies, dimensionLabel, tree, typePath, type Dimension } from "./model";
import type { useDimensions } from "./useDimensions";
const props = defineProps<{ objectTypeRef: string; state: ReturnType<typeof useDimensions> }>();
const { catalog, facts, loading, saving, error, commit, load } = props.state;
const writable = computed(() => facts.writable);
const dimensions = computed(() => catalog.value?.classificationDimensions ?? []);
const types = computed(() => catalog.value?.types ?? []);
const current = computed(() => types.value.find(t => t.id === props.objectTypeRef));
const count = computed(() => current.value?.instanceCount ?? 0);
const parent = computed(() => current.value?.parentTypeId ?? "");
const candidates = computed(() => (parent.value ? dimensions.value.filter(d => applies(d, parent.value)) : []));
const inherited = computed(() => candidates.value.filter(d => applies(d, props.objectTypeRef)));
const availableParents = computed(() => candidates.value.filter(d => !applies(d, props.objectTypeRef)));
function originPath(dim: Dimension) {
	const path = typePath(types.value, props.objectTypeRef);
	return path
		.slice(path.indexOf(dim.objectTypeRef))
		.map(id => types.value.find(t => t.id === id)?.name ?? id)
		.join(" → ");
}
async function inherit(dims: Dimension[], linked: boolean) {
	await commit({ op: "inherit", ids: dims.map(d => d.id), linked, objectTypeRef: props.objectTypeRef });
}
const open = ref(false),
	picked = ref<string[]>([]);
const available = computed(() =>
		dimensions.value.filter(d => !d.linked && (!d.objectTypeRef || d.objectTypeRef === props.objectTypeRef))
	),
	linked = computed(() => dimensions.value.filter(d => d.linked && d.objectTypeRef === props.objectTypeRef));
async function link() {
	if (await commit({ op: "link", ids: picked.value, linked: true, objectTypeRef: props.objectTypeRef })) open.value = false;
}
async function unlink(dim: Dimension) {
	await commit({ op: "link", ids: [dim.id], linked: false, objectTypeRef: props.objectTypeRef });
}
</script>
<style scoped>
.object-dimensions {
	font-size: 13px;
	overflow-wrap: anywhere;
}

.empty {
	color: var(--el-text-color-secondary);
}

.line :deep(.el-button),
.choice :deep(.el-checkbox__label) {
	font-size: 13px;
}

.line {
	display: flex;
	flex-wrap: wrap;
	gap: 8px;
	align-items: center;
	justify-content: space-between;
}

.item {
	padding: 10px 0 0;
	margin-top: 10px;
	border-top: 1px solid var(--el-border-color-lighter);
}

.item:first-child {
	padding-top: 0;
	margin-top: 0;
	border-top: none;
}

.choice {
	margin-top: 10px;
}

.choice :deep(.el-checkbox__label) {
	overflow-wrap: anywhere;
	white-space: normal;
}

.rules,
.path {
	margin-top: 5px;
	font-size: 12px;
	color: var(--el-text-color-secondary);
}

summary {
	margin-top: 10px;
	font-size: 13px;
	color: var(--el-color-primary);
	cursor: pointer;
}
</style>
