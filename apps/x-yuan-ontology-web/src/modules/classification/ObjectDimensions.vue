<template>
	<div v-loading="saving || loading" class="object-dimensions">
		<div v-if="error" class="line">{{ error }} <ElButton link @click="load">重试</ElButton></div>
		<template v-else>
			<div v-if="linked.length || (writable && available.length) || !candidates.length" class="line">
				<strong v-if="linked.length">本级关联 · {{ linked.length }}</strong>
				<span v-else class="empty">{{ candidates.length ? "暂无本级关联" : "暂无关联维度" }}</span>
				<ElButton v-if="writable && available.length" link type="primary" size="small" :icon="Plus" @click="openPicker"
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
				<div class="line rules">
					<span>{{ scopeLabel(dim) }}</span>
					<RouterLink :to="destination(dim)">查看分类 ↗</RouterLink>
					<ElButton v-if="writable" link type="primary" @click="editRange(dim)">设置可选分支</ElButton>
				</div>
				<details v-if="dim.terms.length">
					<summary>{{ dim.terms.length }} 个分类项</summary>
					<div v-for="row in tree(dim).rows" :key="row.id" class="path">
						<RouterLink :to="destination(dim, row.id)">{{ row.path }}</RouterLink>
					</div>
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
					<div v-if="applies(dim, objectTypeRef)" class="line rules">
						<span>{{ scopeLabel(dim) }}</span>
						<RouterLink :to="destination(dim)">查看分类 ↗</RouterLink>
						<ElButton v-if="writable" link type="primary" @click="editRange(dim)">设置可选分支</ElButton>
					</div>
					<details v-if="applies(dim, objectTypeRef) && dim.terms.length">
						<summary>查看可选分类项</summary>
						<div v-for="row in inheritedTerms(dim)" :key="row.id" class="path">
							<RouterLink :to="destination(dim, row.id)">{{ row.path }}</RouterLink>
						</div>
					</details>
				</div>
			</section>
			<div v-if="linked.length || inherited.length" class="rules">
				生效维度 {{ linked.length + inherited.length }} · 本级实例 {{ count }}
			</div>
		</template>
		<ElDialog v-model="rangeOpen" title="设置可选分支" width="min(520px,94vw)" append-to-body destroy-on-close>
			<template v-if="editing">
				<strong>{{ current?.name }} · {{ editing.name }}</strong>
				<p>勾选分支会包含其下级。留空时{{ directTypes(editing).includes(objectTypeRef) ? "使用完整目录" : "沿用父级范围" }}。</p>
				<ElTreeSelect
					v-model="roots"
					:data="rangeTree"
					node-key="id"
					multiple
					show-checkbox
					check-strictly
					check-on-click-node
					:expand-on-click-node="false"
					clearable
					filterable
					:filter-node-method="filterBranch"
					:reserve-keyword="false"
					collapse-tags
					collapse-tags-tooltip
					:max-collapse-tags="2"
					fit-input-width
					popper-class="dimension-branch-picker"
					aria-label="可选分支"
					placeholder="使用默认范围"
				>
					<template #default="{ data }">
						<span class="branch-option" :title="data.path">
							<span>{{ data.name }}</span>
							<small v-if="data.code">{{ data.code }}</small>
						</span>
					</template>
				</ElTreeSelect>
				<p>实例可选 {{ usable.length }} 项{{ editing.leaf ? " · 仅末级" : "" }}</p>
				<ElScrollbar max-height="200px"
					><div v-for="row in usable" :key="row.id">{{ row.path }}</div></ElScrollbar
				>
			</template>
			<template #footer>
				<ElButton @click="rangeOpen = false">取消</ElButton>
				<ElButton type="primary" :loading="saving" @click="saveRange">预览并保存</ElButton>
			</template>
		</ElDialog>
		<ElDialog v-model="open" title="关联已有维度" width="min(460px,94vw)" append-to-body>
			<ElInput v-model="search" clearable placeholder="搜索维度" />
			<ElScrollbar max-height="50vh">
				<ElCheckboxGroup v-model="picked">
					<ElCheckbox v-for="d in filtered" :key="d.id" :value="d.id" style="display: flex">
						{{ dimensionLabel(d, dimensions) }} · {{ d.terms.length }} 项{{
							d.terms.some(t => t.linkedTypeRef) && directTypes(d).length ? " · 保留已有类型关联" : ""
						}}{{ detachedTypes(d).includes(objectTypeRef) ? " · 恢复关联" : "" }}
					</ElCheckbox>
				</ElCheckboxGroup>
				<p v-if="!filtered.length">没有匹配的维度</p>
			</ElScrollbar>
			<template #footer
				><ElButton @click="open = false">取消</ElButton
				><ElButton type="primary" :disabled="!picked.length" :loading="saving" @click="link">确认关联</ElButton></template
			>
		</ElDialog>
	</div>
</template>
<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { Plus } from "@element-plus/icons-vue";
import {
	applies,
	bindingPath,
	directTypes,
	detachedTypes,
	dimensionLabel,
	effectiveRoots,
	tree,
	within,
	type Dimension
} from "./model";
import type { useDimensions } from "./useDimensions";
const props = defineProps<{ objectTypeRef: string; state: ReturnType<typeof useDimensions> }>();
const { catalog, facts, loading, saving, error, commit, load } = props.state;
const writable = computed(() => facts.writable);
const dimensions = computed(() => catalog.value?.classificationDimensions ?? []);
function destination(dim: Dimension, term?: string) {
	return { name: "classifications", query: { dim: dim.id, type: props.objectTypeRef, term } };
}
const types = computed(() => catalog.value?.types ?? []);
function inheritedTerms(dim: Dimension) {
	const roots = effectiveRoots(dim, types.value, props.objectTypeRef);
	return tree(dim).rows.filter(row => within(row, roots));
}
const current = computed(() => types.value.find(t => t.id === props.objectTypeRef));
const count = computed(() => current.value?.instanceCount ?? 0);
const parent = computed(() => current.value?.parentTypeId ?? "");
const rangeOpen = ref(false),
	editingId = ref(""),
	roots = ref<string[]>([]);
const editing = computed(() => dimensions.value.find(dim => dim.id === editingId.value));
watch(
	() => props.objectTypeRef,
	() => (open.value = rangeOpen.value = false)
);
function scopeLabel(dim: Dimension) {
	const own = dim.branchRootsByType?.[props.objectTypeRef];
	const ids = effectiveRoots(dim, types.value, props.objectTypeRef);
	const label = ids?.map(id => dim.terms.find(t => t.id === id)?.name ?? id).join("、") ?? "完整目录";
	return (!own && !directTypes(dim).includes(props.objectTypeRef) ? "沿用父级 · " : "可选范围 · ") + label;
}
const rangeOptions = computed(() => {
	const dim = editing.value;
	if (!dim) return [];
	const limit = directTypes(dim).includes(props.objectTypeRef) ? undefined : effectiveRoots(dim, types.value, parent.value);
	return tree(dim).rows.filter(row => within(row, limit));
});
type BranchOption = (typeof rangeOptions.value)[number] & { label: string; children: BranchOption[] };
const rangeTree = computed(() => {
	const top: BranchOption[] = [];
	const byId = new Map<string, BranchOption>();
	// Rows are in parent-first order. An inherited range may start below the catalog root.
	for (const row of rangeOptions.value) {
		const option: BranchOption = { ...row, label: row.name + (row.code ? " · " + row.code : ""), children: [] };
		(byId.get(row.parentId)?.children ?? top).push(option);
		byId.set(row.id, option);
	}
	return top;
});
function filterBranch(query: string, data: Record<string, unknown>) {
	return String(data.search).includes(query.trim().toLowerCase());
}
const usable = computed(() =>
	rangeOptions.value.filter(row => (!editing.value?.leaf || !row.branch) && (!roots.value.length || within(row, roots.value)))
);
function editRange(dim: Dimension) {
	editingId.value = dim.id;
	roots.value = [...(dim.branchRootsByType?.[props.objectTypeRef] ?? [])];
	rangeOpen.value = true;
}
async function saveRange() {
	if (await commit({ op: "restrict", id: editingId.value, objectTypeRef: props.objectTypeRef, roots: [...roots.value] }))
		rangeOpen.value = false;
}
const candidates = computed(() =>
	parent.value ? dimensions.value.filter(d => applies(d, parent.value) && !directTypes(d).includes(props.objectTypeRef)) : []
);
const inherited = computed(() => candidates.value.filter(d => applies(d, props.objectTypeRef)));
const availableParents = computed(() => candidates.value.filter(d => !applies(d, props.objectTypeRef)));
function originPath(dim: Dimension) {
	return bindingPath(dim, types.value, props.objectTypeRef)
		.map(id => types.value.find(t => t.id === id)?.name ?? id)
		.join(" → ");
}
async function inherit(dims: Dimension[], linked: boolean) {
	await commit({ op: "inherit", ids: dims.map(d => d.id), linked, objectTypeRef: props.objectTypeRef });
}
const open = ref(false),
	search = ref(""),
	picked = ref<string[]>([]);
const available = computed(() => dimensions.value.filter(d => !applies(d, props.objectTypeRef))),
	linked = computed(() => dimensions.value.filter(d => directTypes(d).includes(props.objectTypeRef)));
const filtered = computed(() =>
	available.value.filter(d => (d.name + " " + d.id).toLowerCase().includes(search.value.trim().toLowerCase()))
);
function openPicker() {
	picked.value = [];
	search.value = "";
	open.value = true;
}
async function link() {
	if (await commit({ op: "link", ids: picked.value, linked: true, objectTypeRef: props.objectTypeRef })) open.value = false;
}
async function unlink(dim: Dimension) {
	await commit({ op: "link", ids: [dim.id], linked: false, objectTypeRef: props.objectTypeRef });
}
</script>
<style scoped>
:global(.dimension-branch-picker .el-tree-node__content) {
	height: 32px;
}

:global(.dimension-branch-picker .el-select-dropdown__item) {
	display: flex;
	align-items: center;
}

:global(.dimension-branch-picker .el-select-dropdown__item.is-selected::after) {
	display: none;
}

.branch-option {
	display: flex;
	gap: 10px;
	align-items: center;
	min-width: 0;
	line-height: 20px;
}

.branch-option > span {
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
}

.branch-option small {
	font-size: 12px;
	font-variant-numeric: tabular-nums;
	color: var(--el-text-color-secondary);
}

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
