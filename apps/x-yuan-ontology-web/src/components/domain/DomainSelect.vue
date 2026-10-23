<template>
	<div class="domain-picker" :class="$attrs.class" :style="$attrs.style as StyleValue">
		<ElSelect
			v-bind="selectAttrs"
			:model-value="selected"
			:loading="loading"
			:disabled="disabled || !!error"
			filterable
			:clearable="clearable"
			:placeholder="placeholder"
			@update:model-value="select"
			@visible-change="opened"
		>
			<ElOption
				v-if="modelValue && !selectedDomain"
				:value="modelValue"
				:label="`历史领域：${modelValue}（请重新选择）`"
				disabled
			/>
			<ElOption v-for="domain in domains" :key="domain.id" :value="domain.id" :label="domain.name"
				><span>{{ domain.name }}</span
				><small class="domain-code">{{ domain.code }}</small></ElOption
			>
			<template #empty><div class="domain-empty">暂无领域，请在术语管理中维护</div></template>
		</ElSelect>
		<div v-if="error" class="domain-feedback" role="alert">
			<span>{{ error }}</span
			><ElButton link type="primary" :loading="loading" @click="refresh(true)">重试</ElButton>
		</div>
		<div v-else-if="!loading && modelValue && !selectedDomain" class="domain-feedback">
			原领域不在当前目录中，已有值已保留，请按需重新选择。
		</div>
	</div>
</template>

<script setup lang="ts">
import { computed, useAttrs, type StyleValue } from "vue";
import { ElButton, ElOption, ElSelect } from "element-plus";
import { useDomainCatalog } from "./catalog";
import { resolveDomain, selectedValue, type DomainBinding } from "./domain-options";
defineOptions({ inheritAttrs: false });
const props = withDefaults(
	defineProps<{
		modelValue?: string | null;
		bindings?: DomainBinding[];
		disabled?: boolean;
		clearable?: boolean;
		placeholder?: string;
	}>(),
	{ modelValue: "", bindings: () => [], disabled: false, clearable: false, placeholder: "选择领域" }
);
const emit = defineEmits<{ "update:modelValue": [value: string]; change: [value: string] }>();
const attrs = useAttrs();
const selectAttrs = computed(() =>
	Object.fromEntries(Object.entries(attrs).filter(([key]) => !["class", "style"].includes(key)))
);
const { domains, loading, error, refresh } = useDomainCatalog();
const selectedDomain = computed(() => resolveDomain(props.modelValue, [...domains.value], props.bindings));
const selected = computed(() => selectedDomain.value?.id || props.modelValue || "");
function select(value: string | undefined) {
	const domain = domains.value.find(d => d.id === value);
	const result = domain ? selectedValue(domain, props.modelValue, [...domains.value], props.bindings) : "";
	if (result !== props.modelValue) {
		emit("update:modelValue", result);
		emit("change", result);
	}
}
function opened(visible: boolean) {
	if (visible) void refresh(true);
}
</script>

<style scoped>
.domain-picker {
	width: 100%;
	min-width: 0;
}

.domain-picker .el-select {
	width: 100%;
}

.domain-code {
	margin-left: 12px;
	color: var(--el-text-color-secondary);
}

.domain-feedback {
	display: flex;
	flex-wrap: wrap;
	gap: 8px;
	align-items: center;
	margin-top: 4px;
	font-size: 12px;
	line-height: 1.6;
	color: var(--el-color-warning-dark-2);
}

.domain-empty {
	padding: 12px;
	font-size: 13px;
	color: var(--el-text-color-secondary);
	text-align: center;
}
</style>
