<script setup lang="ts">
import { computed } from "vue";
import type { Attr } from "./types";
import { multiple, view, objects } from "./store";
const props = defineProps<{ field?: Attr }>();
const value = defineModel<string>();
const options = computed(() => {
	const a = props.field;
	if (a?.dataType === "Reference" && !a.fieldReference)
		return view()
			.instances.filter(i =>
				a.referenceTarget?.some(t => i.objectTypeRef === t || objects.value.get(i.objectTypeRef)?.ancestorIds.includes(t))
			)
			.map(i => ({ code: i.instanceId, label: i.displayName }));
	return (a?.allowedValues || []).map(o => (typeof o === "string" ? { code: o, label: o } : o));
});
const selected = computed({
	get: () => (multiple(props.field) ? (value.value || "").split("、").filter(Boolean) : value.value || ""),
	set: (v: string | string[]) => (value.value = Array.isArray(v) ? v.join("、") : v)
});
</script>
<template>
	<el-select
		v-if="options.length || (field?.dataType === 'Reference' && !field.fieldReference)"
		v-model="selected"
		filterable
		clearable
		:multiple="!!multiple(field)"
		placeholder="请选择"
	>
		<el-option v-for="o in options" :key="o.code" :value="o.code" :label="o.label" />
	</el-select>
	<el-select v-else-if="field?.dataType === 'Boolean'" v-model="value"
		><el-option label="是" value="true" /><el-option label="否" value="false"
	/></el-select>
	<input v-else-if="field?.dataType === 'Date'" v-model="value" type="date" />
	<el-input
		v-else
		v-model="value"
		:title="field?.valueSemantics"
		:placeholder="multiple(field) ? '多个值请用顿号分隔' : field?.dataType === 'DateTime' ? '填写日期或完整时间' : '按原文填写'"
	/>
</template>
