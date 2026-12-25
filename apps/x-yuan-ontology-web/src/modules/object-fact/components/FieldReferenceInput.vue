<template>
	<div>
		<ElSelect :model-value="selected" :multiple="isMultiple" :disabled="disabled || loading || !scopeAvailable" filterable clearable class="field-reference-select" placeholder="选择字段定义" @update:model-value="change">
			<ElOption v-for="choice in choices" :key="choice.key" :value="choice.key" :label="choice.label" />
		</ElSelect>
		<div v-if="error" role="alert">字段目录加载失败，请刷新后重试。</div>
		<div v-else-if="!scopeAvailable">无法确定关系端点类型，请先加载关联对象。</div>
	</div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { objectModelApi } from "@/modules/object-model/api";
import type { Catalog } from "@/modules/rule-modeling/types";
import type { AttributeDef } from "@/modules/object-model/types";
import { multiple } from "../form";

const props = defineProps<{ attribute: AttributeDef; modelValue?: unknown; disabled: boolean; endpointType?: string }>();
const emit = defineEmits<{ (event: "update:modelValue", value: unknown): void }>();
const catalog = ref<Pick<Catalog, "objects" | "relations"> | null>(null);
const loading = ref(true), error = ref(false);
const isMultiple = computed(() => multiple(props.attribute));
const scopeAvailable = computed(() => props.attribute.fieldReference?.scope === "ANY" || !!props.endpointType);
const selected = computed(() => isMultiple.value ? (Array.isArray(props.modelValue) ? props.modelValue.map(value => JSON.stringify(value)) : []) : props.modelValue ? JSON.stringify(props.modelValue) : "");
const choices = computed(() => {
	if (!catalog.value) return [];
	const config = props.attribute.fieldReference;
	const result: { key: string; label: string }[] = [];
	for (const owner of catalog.value.objects) {
		if (owner.historical || owner.status === "deprecated" || owner.lifecycle === "RETIRED" || (config?.scope !== "ANY" && owner.id !== props.endpointType)) continue;
		for (const field of owner.attributes ?? []) if (!field.fieldReference && config?.dataTypes.some(type => type === field.dataType)) {
			const key = JSON.stringify({ ownerKey: owner.elementKey, ownerRevision: owner.revision, memberId: field.id });
			result.push({ key, label: `${owner.name} / ${field.name} · ${field.dataType} · v${owner.revision}` });
		}
	}
	if (config?.scope === "ANY") for (const owner of catalog.value.relations ?? []) {
		if (owner.historical || owner.status === "deprecated") continue;
		for (const field of owner.recordSchema?.attributes ?? []) if (!field.fieldReference && config.dataTypes.some(type => type === field.dataType)) {
			const key = JSON.stringify({ ownerKey: owner.elementKey, ownerRevision: owner.revision, memberId: field.id });
			result.push({ key, label: `${owner.name}（关系） / ${field.name} · ${field.dataType} · v${owner.revision}` });
		}
	}
	const values = Array.isArray(selected.value) ? selected.value : selected.value ? [selected.value] : [];
	for (const key of values) if (!result.some(choice => choice.key === key)) result.push({ key, label: `已选固定版本：${key}` });
	return result;
});
function change(value: string | string[]) {
	emit("update:modelValue", Array.isArray(value) ? value.map(item => JSON.parse(item)) : value ? JSON.parse(value) : undefined);
}
onMounted(async () => {
	try { catalog.value = await objectModelApi.fieldCatalog(); } catch { error.value = true; } finally { loading.value = false; }
});
</script>

<style scoped>
.field-reference-select { width: 100%; }
</style>
