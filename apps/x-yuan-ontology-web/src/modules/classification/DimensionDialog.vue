<template>
	<ElDialog
		v-model="open"
		class="classification-dialog"
		align-center
		:title="creating ? '新建分类维度' : '编辑维度'"
		width="min(560px,94vw)"
		:close-on-click-modal="false"
		append-to-body
		destroy-on-close
	>
		<ElForm label-position="top" @submit.prevent="submit">
			<ElFormItem label="维度名称" required
				><ElInput v-model="draft.name" maxlength="80" placeholder="填写维度名称" autofocus
			/></ElFormItem>
			<ElFormItem label="适用范围（可留空，可多选）">
				<TypePicker
					v-model="targets"
					:types="types"
					:domains="domains"
					:disabled="existing?.inheritedTypeRefs"
					label="关联对象类型"
				/>
				<small>{{
					!targets.length
						? "留空时只维护分类目录，已有归属保留。"
						: targets.length > 1
							? "所选对象共用分类目录。每个分类项可单独选择一个对象类型，在图谱中展示。"
							: "可将分类项关联到该类型或其子类型。子类型按平台设置逐级启用维度。"
				}}</small>
				<small v-if="paused" class="scope-warning">保存后将暂停 {{ paused }} 个分类项的类型关联，恢复兼容范围后重新生效。</small>
			</ElFormItem>
			<ElFormItem label="归属方式"
				><ElRadioGroup v-model="draft.multi"
					><ElRadio :value="false" border>单选</ElRadio><ElRadio :value="true" border>多选</ElRadio></ElRadioGroup
				></ElFormItem
			>
			<ElFormItem label="层级限制"><ElCheckbox v-model="draft.leaf">仅允许选择末级分类项</ElCheckbox></ElFormItem>
			<ElFormItem v-if="creating" label="初始分类项（选填）">
				<ElInput v-model="lines" type="textarea" :rows="4" placeholder="每行一项，用 / 分隔层级，例如 上级分类 / 子分类" />
			</ElFormItem>
			<ElFormItem label="实例浏览">
				<ElCheckbox v-model="draft.filter">可用于筛选</ElCheckbox>
				<ElCheckbox v-model="draft.summary">在详情摘要优先显示</ElCheckbox>
			</ElFormItem>
		</ElForm>
		<template #footer
			><ElButton @click="open = false">取消</ElButton
			><ElButton type="primary" :loading="saving" :disabled="!draft.name.trim()" @click="submit">{{
				creating ? "创建维度" : "保存"
			}}</ElButton></template
		>
	</ElDialog>
</template>
<script setup lang="ts">
import { ref, computed } from "vue";
import TypePicker from "./TypePicker.vue";
import type { DomainDef } from "../object-model/types";
import { ElMessage } from "element-plus";
import { directTypes, linkedCandidates, type TypeNode, fromLines, newId, type Change, type Dimension } from "./model";
const props = defineProps<{
	types: TypeNode[];
	domains: DomainDef[];
	saving: boolean;
	commit: (op: Change) => Promise<boolean>;
}>();
const emit = defineEmits<{ select: [id: string] }>();
const open = ref(false),
	creating = ref(false),
	lines = ref("");
const draft = ref<Omit<Dimension, "links">>({} as Omit<Dimension, "links">);
const targets = ref<string[]>([]);
const existing = ref<Dimension>();
const paused = computed(() => {
	const dim = existing.value;
	if (!dim) return 0;
	const valid = new Set(linkedCandidates({ ...dim, linked: true, objectTypeRefs: targets.value }, props.types).map(t => t.id));
	return dim.terms.filter(t => t.linkedTypeRef && !valid.has(t.linkedTypeRef)).length;
});
function show(type: string, dim?: Dimension) {
	existing.value = dim;
	creating.value = !dim;
	targets.value = dim ? [...directTypes(dim)] : type ? [type] : [];
	lines.value = "";
	draft.value = dim
		? {
				id: dim.id,
				objectTypeRef: dim.objectTypeRef,
				name: dim.name,
				multi: dim.multi,
				leaf: dim.leaf,
				filter: dim.filter,
				summary: dim.summary,
				linked: dim.linked,
				terms: dim.terms
			}
		: {
				id: newId(),
				objectTypeRef: type,
				name: "",
				multi: false,
				leaf: false,
				filter: true,
				summary: true,
				linked: !!type,
				terms: []
			};
	open.value = true;
}
async function submit() {
	const dimension = { ...draft.value, name: draft.value.name.trim() };
	if (!dimension.name) return;
	if (creating.value) {
		dimension.objectTypeRefs = [...targets.value];
		// Legacy servers reject a linked dimension without a scalar instead of silently keeping just the first type.
		dimension.objectTypeRef = targets.value.length === 1 ? targets.value[0]! : "";
		dimension.linked = !!targets.value.length;
	}
	try {
		if (creating.value) dimension.terms = fromLines(lines.value);
	} catch (e) {
		ElMessage.error((e as Error).message);
		return;
	}
	const previous = existing.value ? directTypes(existing.value) : [];
	const changed =
		existing.value && (targets.value.length !== previous.length || targets.value.some(id => !previous.includes(id)));
	const change: Change = changed
		? { op: "configure-and-bind", id: dimension.id, dimension, objectTypeRefs: targets.value }
		: { op: creating.value ? "create" : "configure", id: dimension.id, dimension };
	if (await props.commit(change)) {
		open.value = false;
		emit("select", dimension.id);
	}
}
defineExpose({ show });
</script>
<style scoped>
.scope-warning {
	color: var(--el-color-warning-dark-2);
}

small {
	margin-top: 5px;
	line-height: 1.6;
}

:deep(.el-form-item__label) {
	font-weight: 600;
}

:deep(.el-radio-group) {
	display: flex;
	gap: 12px;
	width: 100%;
}

:deep(.el-radio) {
	flex: 1;
	margin: 0;
}
</style>
