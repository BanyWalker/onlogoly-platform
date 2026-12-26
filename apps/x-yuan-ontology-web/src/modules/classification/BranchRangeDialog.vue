<template>
	<ElDialog
		:model-value="true"
		title="编辑关联"
		class="classification-dialog"
		width="min(640px,94vw)"
		align-center
		append-to-body
		@update:model-value="emit('cancel')"
	>
		<div class="branch-heading">
			<strong>{{ objectName }} → {{ directory.dim.name }}</strong>
			<small>实例可选 {{ usable }} 项{{ directory.dim.leaf ? " · 仅末级" : "" }}</small>
		</div>
		<div class="branch-mode">
			<span>可选范围</span>
			<ElRadioGroup v-model="mode" aria-label="可选范围">
				<ElRadioButton value="all">完整目录</ElRadioButton>
				<ElRadioButton value="branches">指定分支</ElRadioButton>
			</ElRadioGroup>
		</div>
		<template v-if="mode === 'branches'">
			<p class="branch-hint">勾选一个分类会包含其下级。</p>
			<div v-if="roots.length" class="branch-chips">
				<ElTag v-for="id in roots" :key="id" closable :title="directory.byId.get(id)?.path" @close="removeRoot(id)">
					{{ directory.byId.get(id)?.name ?? id }}
				</ElTag>
			</div>
			<ElInput v-model="query" :prefix-icon="Search" clearable placeholder="搜索分类名称或编码" />
			<div class="branch-list" role="group" aria-label="分类分支">
				<div
					v-for="row in rows"
					:key="row.id"
					class="branch-row"
					:style="{ paddingInlineStart: `min(${row.ancestors.length * 16 + 8}px, 32%)` }"
				>
					<ElButton
						v-if="row.branch && !query.trim()"
						text
						size="small"
						:icon="folded.has(row.id) ? ArrowRight : ArrowDown"
						:aria-label="(folded.has(row.id) ? '展开' : '收起') + row.name"
						:aria-expanded="!folded.has(row.id)"
						@click="toggleRow(row.id)"
					/>
					<span v-else class="branch-spacer" />
					<ElCheckbox
						:model-value="picked.has(row.id) || hasSelectedAncestor(row)"
						:indeterminate="partial.has(row.id) && !picked.has(row.id) && !hasSelectedAncestor(row)"
						:disabled="hasSelectedAncestor(row)"
						@change="toggleRoot(row, Boolean($event))"
					>
						{{ row.name }}
					</ElCheckbox>
					<small v-if="row.code">{{ row.code }}</small>
				</div>
				<p v-if="!rows.length" class="branch-hint">没有匹配的分类</p>
			</div>
		</template>
		<template #footer>
			<ElButton @click="emit('cancel')">取消</ElButton>
			<ElButton type="primary" :disabled="mode === 'branches' && !roots.length" @click="apply">应用修改</ElButton>
		</template>
	</ElDialog>
</template>

<script setup lang="ts">
import { ArrowDown, ArrowRight, Search } from "@element-plus/icons-vue";
import { computed, ref } from "vue";
import { within, type Directory } from "./model";

const props = defineProps<{ objectName: string; directory: Directory; initialRoots: string[] }>();
const emit = defineEmits<{ apply: [roots: string[]]; cancel: [] }>();
const mode = ref(props.initialRoots.length ? "branches" : "all");
const query = ref("");
const folded = ref(new Set<string>());
const roots = ref([...props.initialRoots]);
const rows = computed(() => props.directory.visible(query.value, folded.value));
const picked = computed(() => new Set(roots.value));
const partial = computed(() => new Set(roots.value.flatMap(id => props.directory.byId.get(id)?.ancestors ?? [])));
const usable = computed(
	() =>
		props.directory.rows.filter(
			row => (!props.directory.dim.leaf || !row.branch) && (mode.value === "all" || within(row, roots.value))
		).length
);
type Row = Directory["rows"][number];
const hasSelectedAncestor = (row: Row) => row.ancestors.some(id => picked.value.has(id));
function toggleRow(id: string) {
	if (folded.value.has(id)) folded.value.delete(id);
	else folded.value.add(id);
}
function removeRoot(id: string) {
	roots.value = roots.value.filter(root => root !== id);
}
function toggleRoot(row: Row, checked: boolean) {
	if (!checked) {
		removeRoot(row.id);
		return;
	}
	roots.value = [...roots.value.filter(id => !props.directory.byId.get(id)?.ancestors.includes(row.id)), row.id];
}
function apply() {
	emit("apply", mode.value === "all" ? [] : [...roots.value]);
}
</script>

<style scoped>
.branch-heading,
.branch-mode,
.branch-row,
.branch-chips {
	display: flex;
	gap: 12px;
	align-items: center;
}

.branch-heading,
.branch-mode,
.branch-chips {
	flex-wrap: wrap;
	margin-bottom: 12px;
}

.branch-heading {
	justify-content: space-between;
}

.branch-hint,
small {
	color: var(--ctff-text-color-tertiary);
}

.branch-hint {
	margin: 0 0 8px;
}

.branch-list {
	max-height: min(360px, 42dvh);
	margin-top: 8px;
	overflow: auto;
	border: 1px solid var(--ctff-border-color-component);
	border-radius: var(--ctff-radius-default);
}

.branch-list > p {
	padding: 12px;
}

.branch-row {
	gap: 6px;
	min-height: 38px;
	padding-inline-end: 10px;
	border-bottom: 1px solid var(--ctff-border-color-grid);
}

.branch-row:last-child {
	border-bottom: 0;
}

.branch-row:hover {
	background: var(--el-fill-color-light);
}

.branch-row :deep(.el-checkbox) {
	flex: 1;
	height: auto;
	padding-block: 8px;
	margin: 0;
}

.branch-row :deep(.el-checkbox__label) {
	overflow-wrap: anywhere;
	white-space: normal;
}

.branch-spacer,
.branch-row :deep(.el-button) {
	flex: 0 0 24px;
	padding: 0;
}
</style>
