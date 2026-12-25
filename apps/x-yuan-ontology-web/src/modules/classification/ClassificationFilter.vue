<template>
	<ElDrawer v-model="open" title="筛选实例" size="min(470px,96vw)" append-to-body destroy-on-close class="classification-filter">
		<div class="filter-content">
			<strong>对象类型</strong>
			<ElSelect v-model="draftType" filterable clearable placeholder="全部类型" aria-label="筛选对象类型" @change="changeType">
				<ElOption v-for="t in types" :key="t.key" :value="t.key" :label="t.title + ' · ' + t.count" />
			</ElSelect>
			<ElCheckbox v-if="scope.size > 1" v-model="draftChildren">含已启用的子类型</ElCheckbox>
			<ElInput v-if="dirs.length" v-model="search" :prefix-icon="Search" placeholder="搜索分类名称、路径或编码" clearable />
			<ElEmpty v-if="!dirs.length" description="此对象暂无可筛选的分类维度" :image-size="72" />
			<section v-for="block in blocks" :key="block.dir.dim.id">
				<div class="head">
					<strong>{{ dimensionLabel(block.dir.dim, dimensions) }}</strong
					><ElButton v-if="draft[block.dir.dim.id]?.length" link type="primary" @click="delete draft[block.dir.dim.id]"
						>清除</ElButton
					>
				</div>
				<div class="options">
					<div
						v-for="row in block.rows"
						:key="row.id"
						class="option"
						:style="{ paddingLeft: Math.min(row.ancestors.length, 8) * 15 + 'px' }"
					>
						<button
							v-if="row.branch && !search"
							:aria-label="folded.has(row.id) ? '展开 ' + row.name : '收起 ' + row.name"
							@click="folded.has(row.id) ? folded.delete(row.id) : folded.add(row.id)"
						>
							<ElIcon><component :is="folded.has(row.id) ? ArrowRight : ArrowDown" /></ElIcon>
						</button>
						<span v-else class="spacer"></span>
						<ElCheckbox
							:title="row.path"
							:model-value="!!draft[block.dir.dim.id]?.includes(row.id)"
							@change="toggle(block.dir.dim.id, row.id)"
							>{{ row.name }}</ElCheckbox
						>
						<small>{{ block.counts.get(row.id) || 0 }}</small>
					</div>
					<div v-if="!search" class="option">
						<span class="spacer"></span
						><ElCheckbox :model-value="!!draft[block.dir.dim.id]?.includes(missing)" @change="toggle(block.dir.dim.id, missing)"
							>未归类</ElCheckbox
						><small>{{ block.counts.get(missing) || 0 }}</small>
					</div>
					<span v-else-if="!block.rows.length">无匹配分类</span>
				</div>
			</section>
		</div>
		<template #footer
			><div class="footer">
				<ElButton
					link
					@click="
						draft = {};
						search = '';
						folded.clear();
						draftType = '';
					"
					>重置</ElButton
				><span /><ElButton @click="open = false">取消</ElButton
				><ElButton type="primary" @click="apply">应用筛选（{{ result.length }}）</ElButton>
			</div></template
		>
	</ElDrawer>
</template>
<script setup lang="ts">
import { computed, ref } from "vue";
import { Search, ArrowRight, ArrowDown } from "@element-plus/icons-vue";
import {
	applies,
	filterScope,
	dimensionLabel,
	missing,
	predicate,
	tree,
	type TypeNode,
	type Dimension,
	type Facets
} from "./model";
import type { FactSummary } from "../object-fact/types";
const props = defineProps<{
	type: string;
	dimensions: Dimension[];
	selection: Facets;
	nodes: FactSummary[];
	types: { key: string; title: string; count: number }[];
	currentType?: string;
	typeNodes: TypeNode[];
	children: boolean;
	scopeDimension?: string;
}>();
const emit = defineEmits<{ apply: [type: string, selection: Facets, children: boolean] }>();
const draftChildren = ref(false);
const open = ref(false),
	search = ref(""),
	draftType = ref(""),
	draft = ref<Facets>({}),
	folded = ref(new Set<string>());
function changeType() {
	draftChildren.value = false;
	draft.value = {};
	search.value = "";
	folded.value.clear();
}
function show() {
	changeType();
	draftType.value =
		props.type ||
		(props.currentType && props.dimensions.some(d => applies(d, props.currentType!)) ? props.currentType : "") ||
		props.dimensions[0]?.objectTypeRef ||
		"";
	draftChildren.value = props.children;
	draft.value = Object.fromEntries(Object.entries(props.selection).map(([key, values]) => [key, [...values]]));
	open.value = true;
}
function toggle(dim: string, id: string) {
	const set = new Set(draft.value[dim]);
	if (set.has(id)) set.delete(id);
	else set.add(id);
	if (set.size) draft.value[dim] = [...set];
	else delete draft.value[dim];
}
const dirs = computed(() => props.dimensions.filter(d => applies(d, draftType.value)).map(tree));
const scope = computed(() =>
	filterScope(dirs.value, props.typeNodes, draftType.value, true, props.type === draftType.value ? props.scopeDimension : "")
);
const pool = computed(() =>
	props.nodes.filter(
		n => !draftType.value || (draftChildren.value ? scope.value.has(n.objectTypeRef) : n.objectTypeRef === draftType.value)
	)
);
const result = computed(() => pool.value.filter(predicate(dirs.value, draft.value)));
const blocks = computed(() =>
	dirs.value.map(dir => ({
		dir,
		rows: dir.visible(search.value, folded.value),
		counts: dir.counts(pool.value.filter(predicate(dirs.value, draft.value, dir.dim.id)))
	}))
);
function apply() {
	emit("apply", draftType.value || "", draft.value, draftChildren.value && scope.value.size > 1);
	open.value = false;
}
defineExpose({ show });
</script>
<style scoped>
.filter-content {
	display: flex;
	flex-direction: column;
	gap: 14px;
}

.head,
.option,
.footer {
	display: flex;
	gap: 7px;
	align-items: center;
}

.head {
	justify-content: space-between;
	padding: 12px 0 5px;
	border-top: 1px solid var(--el-border-color-lighter);
}

.options {
	max-height: 320px;
	padding-right: 8px;
	overflow: auto;
}

.option:hover {
	background: var(--el-fill-color-light);
}

.option button,
.spacer {
	display: grid;
	flex: none;
	place-items: center;
	width: 20px;
	cursor: pointer;
}

.option :deep(.el-checkbox) {
	flex: 1;
	min-width: 0;
	height: auto;
	min-height: 33px;
	overflow-wrap: anywhere;
	white-space: normal;
}

.option small {
	color: var(--el-text-color-secondary);
}

.footer span {
	flex: 1;
}
</style>
