<template>
	<ElDialog
		v-model="open"
		class="classification-dialog"
		align-center
		:title="editing ? '编辑分类项' : '新增分类项'"
		width="min(480px,94vw)"
		append-to-body
		:close-on-click-modal="false"
	>
		<ElForm label-position="top" @submit.prevent="submit">
			<ElFormItem label="上级分类"
				><ElSelect v-model="term.parentId" filterable :empty-values="[null, undefined]" placeholder="顶级分类"
					><ElOption label="顶级分类" value="" /><ElOption
						v-for="t in parents"
						:key="t.id"
						:label="t.path"
						:value="t.id" /></ElSelect
			></ElFormItem>
			<ElFormItem label="分类名称" required
				><ElInput v-model="term.name" placeholder="填写分类名称" maxlength="100" autofocus @keyup.enter="submit"
			/></ElFormItem>
			<ElFormItem label="分类编码（选填）"
				><ElInput v-model="term.code" maxlength="80" placeholder="同一维度内唯一"
			/></ElFormItem>
		</ElForm>
		<template #footer
			><ElButton @click="open = false">取消</ElButton
			><ElButton :loading="saving" :disabled="!term.name.trim()" type="primary" @click="submit">保存</ElButton></template
		>
	</ElDialog>
</template>
<script setup lang="ts">
import { ref, computed } from "vue";
import { newId, type Term, type Directory } from "./model";
const props = defineProps<{ dir: Directory; saving: boolean; save: (terms: Term[], selected: string) => Promise<boolean> }>();
const open = ref(false),
	editing = ref(false),
	term = ref<Term>({ id: "", parentId: "", name: "", code: "" });
const parents = computed(() => props.dir.rows.filter(t => t.id !== term.value.id && !t.ancestors.includes(term.value.id)));
function show(parentId = "", current?: Term) {
	editing.value = !!current;
	term.value = current
		? { id: current.id, name: current.name, parentId: current.parentId, code: current.code }
		: { id: newId(), parentId, name: "", code: "" };
	open.value = true;
}
async function submit() {
	const t = { ...term.value, name: term.value.name.trim(), code: term.value.code.trim() };
	if (!t.name) return;
	const terms = props.dir.dim.terms;
	if (await props.save(editing.value ? terms.map(row => (row.id === t.id ? t : row)) : [...terms, t], t.id)) open.value = false;
}
defineExpose({ show });
</script>
