<template>
	<ElDialog
		v-model="open"
		class="classification-dialog"
		align-center
		:title="preview ? '确认归属变更' : adding ? (business ? '添加已有实例 · '+anchor?.name : '新增关联') : fixed ? '调整归属' : '批量调整归属'"
		width="min(720px,94vw)"
		append-to-body
		destroy-on-close
		:close-on-click-modal="false"
	>
		<div class="line">
			<strong>{{ dir.dim.name }}</strong
			><ElTag>{{ dir.dim.multi ? "多选" : "单选" }}</ElTag
			><span>已选 {{ selected.length }} 个实例</span>
		</div>
		<template v-if="!preview">
			<div v-if="adding" class="line">
				<span>目标分类</span>
				<strong v-if="locked" class="target-path">{{ anchor?.path }}</strong>
				<ElSelect
					v-else
					:model-value="targets[0]"
					filterable
					aria-label="目标分类"
					:placeholder="business ? '选择该业务类型下的分类' : anchor ? '选择末级分类' : '选择分类项'"
					@update:model-value="pick"
				>
					<ElOption v-for="t in linkOptions" :key="t.id" :label="t.path + (t.code ? ' · ' + t.code : '')" :value="t.id" />
				</ElSelect>
			</div>
			<div v-else class="line">
				<ElSelect v-model="op" style="flex: none; width: 110px">
					<ElOption label="替换为" value="set" /><ElOption v-if="dir.dim.multi" label="追加" value="add" /><ElOption
						label="移除"
						value="remove"
					/><ElOption label="清空" value="clear" />
				</ElSelect>
				<ElSelect
					v-if="op !== 'clear'"
					:key="String(multiple)"
					:model-value="multiple ? targets : targets[0]"
					clearable
					filterable
					:multiple="multiple"
					placeholder="选择分类项"
					@update:model-value="pick"
				>
					<ElOption v-for="t in options" :key="t.id" :label="t.path + (t.code ? ' · ' + t.code : '')" :value="t.id" />
				</ElSelect>
			</div>
			<div v-if="!fixed && (!adding || candidates.length)" class="line">
				<ElInput v-model="query" placeholder="搜索实例名称或代码" clearable /><ElCheckbox
					:model-value="all"
					:indeterminate="some && !all"
					@change="toggle"
					>全选匹配项（{{ available.length }}）</ElCheckbox
				>
			</div>
		</template>
		<div class="rows">
			<div v-for="node in displayed" :key="node.instanceId" class="line row">
				<ElCheckbox
					v-if="!preview && !fixed"
					:model-value="selectedSet.has(node.instanceId)"
					:aria-label="node.displayName"
					@change="
						selected = selectedSet.has(node.instanceId)
							? selected.filter(id => id !== node.instanceId)
							: [...selected, node.instanceId]
					"
				/>
				<strong
					>{{ node.displayName }}<small>{{node.typeName}} · {{ node.businessIdentityText || node.instanceId }}</small></strong
				>
				<span>{{ names(old(node.instanceId)) }}</span>
				<template v-if="preview"
					><ElIcon><Right /></ElIcon><span class="next">{{ names(changes[node.instanceId]!) }}</span></template
				>
			</div>
			<ElEmpty v-if="!displayed.length" :image-size="64" :description="emptyMessage">
				<ElButton v-if="adding && !nodes.length" type="primary" plain @click="emit('browse')">去实例建模</ElButton>
			</ElEmpty>
		</div>
		<p v-if="replacing" class="warning">该维度为单选，确认后将替换所选实例的原分类。</p>
		<template #footer>
			<ElButton @click="preview ? (preview = false) : (open = false)">{{ preview ? "上一步" : "取消" }}</ElButton>
			<ElButton
				v-if="!adding || nodes.length"
				type="primary"
				:loading="saving"
				:disabled="!changed.length || (op !== 'clear' && !targets.length)"
				@click="preview ? submit() : (preview = true)"
				>{{ preview ? (adding ? "确认关联" : "确认保存") : "预览变更" }}（{{ changed.length }}）</ElButton
			>
		</template>
	</ElDialog>
</template>
<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { Right } from "@element-plus/icons-vue";
import { matchesNode } from "../object-fact/network";
import type { FactSummary } from "../object-fact/types";
import { choices, missing, type Change, type Directory, type TypeNode } from "./model";
const props = defineProps<{ business?:boolean; dir: Directory; types: TypeNode[]; nodes: FactSummary[]; saving: boolean; commit: (op: Change) => Promise<boolean> }>();
const emit = defineEmits<{ linked: [term: string]; browse: [] }>();
const open = ref(false),
	preview = ref(false),
	fixed = ref(false),
	adding = ref(false),
	source = ref(""),
	query = ref(""),
	op = ref("set"),
	targets = ref<string[]>([]),
	selected = ref<string[]>([]);
const allowed = computed(() => {
	const types = new Set(props.nodes.map(node => node.objectTypeRef));
	return new Map([...types].map(id => [id, new Set(choices(props.dir, props.types, id).map(row => row.id))]));
});
const options = computed(() => {
	const types = new Set(props.nodes.filter(n => selectedSet.value.has(n.instanceId)).map(n => n.objectTypeRef));
	const sets = [...types].map(id => allowed.value.get(id)!);
	const available = [...allowed.value.values()];
	return props.dir.rows.filter(row => sets.length ? sets.every(set => set.has(row.id)) : available.some(set => set.has(row.id)));
});
const anchor = computed(() => props.dir.byId.get(source.value));
const locked = computed(() => anchor.value && !(props.business && anchor.value.branch) && options.value.some(row => row.id === source.value));
const linkOptions = computed(() => options.value.filter(t => !anchor.value || (props.business&&t.id===source.value) || t.ancestors.includes(source.value)));
const multiple = computed(() => props.dir.dim.multi || op.value === "remove");
watch(op, value => {
	if (value === "clear") targets.value = [];
});
watch(multiple, v => {
	if (!v) targets.value = targets.value.slice(0, 1);
});
const candidates = computed(() => {
	if (!adding.value) return props.nodes.filter(n => op.value === "clear" || targets.value.every(id => allowed.value.get(n.objectTypeRef)?.has(id)));
	const target = targets.value[0];
	if (!target) return [];
	return props.nodes.filter(n => {
		const ids = old(n.instanceId);
		return allowed.value.get(n.objectTypeRef)?.has(target) && (source.value === missing ? !ids.length : !ids.includes(target));
	});
});
const emptyMessage = computed(() => {
	if (!adding.value) return "没有匹配的实例";
	if (!props.nodes.length) return "当前范围暂无实例，请先新建或导入实例";
	if (!targets.value.length) return "请先选择目标分类";
	if (!candidates.value.length) return "当前范围内没有可关联此分类项的实例";
	return "没有匹配的实例";
});
const available = computed(() => candidates.value.filter(n => matchesNode(n, query.value.trim().toLowerCase())));
const selectedSet = computed(() => new Set(selected.value));
const some = computed(() => available.value.some(n => selectedSet.value.has(n.instanceId)));
const all = computed(() => available.value.length > 0 && available.value.every(n => selectedSet.value.has(n.instanceId)));
function toggle() {
	const next = new Set(selected.value);
	for (const n of available.value)
		if (all.value) next.delete(n.instanceId);
		else next.add(n.instanceId);
	selected.value = [...next];
}
function pick(value?: string | string[]) {
	if (adding.value) selected.value = [];
	targets.value = Array.isArray(value) ? value : value ? [value] : [];
}
function old(id: string) {
	return props.dir.dim.links[id] ?? [];
}
function names(ids: string[]) {
	return ids.map(id => props.dir.byId.get(id)?.path).join("、") || "未归类";
}
const changes = computed(() => {
	const patch: Record<string, string[]> = {};
	for (const id of selected.value) {
		const prev = old(id),
			values = targets.value;
		const next =
			op.value === "clear"
				? []
				: op.value === "add"
					? [...new Set([...prev, ...values])]
					: op.value === "remove"
						? prev.filter(v => !values.includes(v))
						: values;
		if (next.length !== prev.length || next.some(v => !prev.includes(v))) patch[id] = next;
	}
	return patch;
});
const changed = computed(() => Object.keys(changes.value));
const replacing = computed(() => adding.value && !props.dir.dim.multi && changed.value.some(id => old(id).length));
const displayed = computed(() =>
	preview.value
		? props.nodes.filter(n => changes.value[n.instanceId])
		: fixed.value
			? props.nodes.filter(n => selectedSet.value.has(n.instanceId))
			: available.value
);
function show(term = "", id = "") {
	adding.value = false;
	preview.value = false;
	fixed.value = !!id;
	query.value = "";
	op.value = props.dir.dim.multi && !id ? "add" : "set";
	selected.value = id ? [id] : [];
	targets.value = id ? [...old(id)] : options.value.some(row => row.id === term) ? [term] : [];
	open.value = true;
}
function link(term: string) {
	show(term);
	source.value = term;
	adding.value = true;
}
async function submit() {
	if (await props.commit({ op: "assign", id: props.dir.dim.id, changes: changes.value })) {
		open.value = false;
		if (adding.value && targets.value[0]) emit("linked", targets.value[0]);
	}
}
defineExpose({ show, link });
</script>
<style scoped>
.line {
	display: flex;
	gap: 12px;
	align-items: center;
	margin: 0 0 14px;
}

.rows {
	max-height: 42vh;
	overflow: auto;
}

.target-path,
.line .el-select {
	flex: 1;
	min-width: 0;
	overflow-wrap: anywhere;
}

.warning {
	padding: 8px 12px;
	margin-top: 12px;
	color: var(--ctff-text-color-primary);
	background: var(--el-color-warning-light-9);
	border-left: 3px solid var(--el-color-warning);
	border-radius: var(--ctff-radius-default);
}

.row {
	padding: 10px 4px;
	margin: 0;
	overflow-wrap: anywhere;
	border-top: 1px solid var(--el-border-color-lighter);
}

.row strong,
.row span {
	flex: 1;
	min-width: 0;
}

.row small {
	display: block;
	font-weight: 400;
	color: var(--el-text-color-secondary);
}

.next {
	color: var(--el-color-primary);
}
</style>
