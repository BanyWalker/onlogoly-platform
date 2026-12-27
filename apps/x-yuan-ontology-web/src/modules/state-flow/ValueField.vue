<script setup lang="ts">
import type { Scalar } from "./model";
defineProps<{ type?: string; options?: string[]; disabled?: boolean }>();
const value = defineModel<Scalar>();
</script>
<template>
	<ElSelect v-if="options?.length" v-model="value" clearable :disabled="disabled" @clear="value = undefined"
		><ElOption v-for="v in options" :key="v" :value="v" :label="v"
	/></ElSelect>
	<ElSelect
		v-else-if="type === 'Boolean'"
		v-model="value"
		clearable
		:disabled="disabled"
		placeholder="未提供"
		@clear="value = undefined"
		><ElOption label="是" :value="true" /><ElOption label="否" :value="false"
	/></ElSelect>
	<ElInputNumber
		v-else-if="type === 'Number'"
		:model-value="value as number"
		:controls="false"
		:disabled="disabled"
		@update:model-value="(v: number | undefined) => (value = v ?? undefined)"
	/>
	<ElDatePicker
		v-else-if="type === 'DateTime'"
		:model-value="value as string"
		type="datetime"
		:disabled="disabled"
		@update:model-value="(v: Date | undefined) => (value = v ? new Date(v).toISOString() : undefined)"
	/>
	<ElInput
		v-else
		:model-value="value as string"
		:disabled="disabled"
		:placeholder="'请输入'"
		@update:model-value="(v: string) => (value = v || undefined)"
	/>
</template>
