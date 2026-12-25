<template>
	<ElDialog
		v-model="open"
		class="classification-dialog"
		align-center
		:title="creating ? '新建分类维度' : '配置维度'"
		width="min(560px,94vw)"
		:close-on-click-modal="false"
		append-to-body
		destroy-on-close
	>
		<ElForm label-position="top" @submit.prevent="submit">
			<ElFormItem label="维度名称" required
				><ElInput v-model="draft.name" maxlength="80" placeholder="填写维度名称" autofocus
			/></ElFormItem>
			<ElFormItem v-if="creating && types.length" label="关联对象（选填）">
				<ElSelect v-model="draft.objectTypeRef" clearable filterable placeholder="暂不关联，可稍后选择" aria-label="关联对象">
					<ElOption v-for="t in types" :key="t.id" :label="t.name" :value="t.id" />
				</ElSelect>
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
import { ref } from "vue";
import { ElMessage } from "element-plus";
import { fromLines, newId, type Change, type Dimension } from "./model";
const props = defineProps<{ types: { id: string; name: string }[]; saving: boolean; commit: (op: Change) => Promise<boolean> }>();
const emit = defineEmits<{ select: [id: string] }>();
const open = ref(false),
	creating = ref(false),
	lines = ref("");
const draft = ref<Omit<Dimension, "links">>({} as Omit<Dimension, "links">);
function show(type: string, dim?: Dimension) {
	creating.value = !dim;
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
	dimension.objectTypeRef ||= "";
	if (creating.value) dimension.linked = !!dimension.objectTypeRef;
	try {
		if (creating.value) dimension.terms = fromLines(lines.value);
	} catch (e) {
		ElMessage.error((e as Error).message);
		return;
	}
	if (await props.commit({ op: creating.value ? "create" : "configure", id: dimension.id, dimension })) {
		open.value = false;
		emit("select", dimension.id);
	}
}
defineExpose({ show });
</script>
<style scoped>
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
