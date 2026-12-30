<script setup lang="ts">
import { QuestionFilled, Clock, Close } from "@element-plus/icons-vue";
import { ref } from "vue";
import { definitions, library, type Values } from "./model";
const props = defineProps<{ planId: string; modelValue: Values; fieldId?: string }>();
const emit = defineEmits<{ "update:modelValue": [value: Values] }>();
const precise = ref<Record<string, boolean>>({});
function input(id: string, value: string, clock = false) {
	const old = props.modelValue[id] || "";
	const updated = { ...props.modelValue };
	if (clock) updated[id] = old.slice(0, 10) + (value ? "T" + value : "");
	else if (value) updated[id] = value + old.slice(10);
	else delete updated[id];
	emit("update:modelValue", updated);
}
function toggle(id: string) {
	precise.value[id] = !(precise.value[id] || props.modelValue[id]?.includes("T"));
	if (!precise.value[id]) input(id, "", true);
}

function hasClock(id: string) {
	return precise.value[id] || props.modelValue[id]?.includes("T");
}
</script>
<template>
	<div class="entry-times">
		<div
			v-for="f in definitions(planId).filter(x => !fieldId || x.id === fieldId)"
			:key="f.id"
			class="bt-field"
			role="group"
			:aria-label="f.name + '录入'"
		>
			<div class="bt-name">
				<span class="bt-label"
					><span>{{ f.name }}</span>
					<ElTooltip v-if="f.description" :content="f.description" :show-after="180" placement="top" popper-class="te-help-tip">
						<ElIcon tabindex="0" :aria-label="f.name + '说明'"><QuestionFilled /></ElIcon></ElTooltip
				></span>
				<button
					v-if="!hasClock(f.id) && f.format === 'datetime'"
					type="button"
					class="ts-text bt-toggle"
					:aria-label="f.name + ' · 添加时刻'"
					@click="toggle(f.id)"
				>
					<ElIcon><Clock /></ElIcon>添加时刻
				</button>
				<span v-if="hasClock(f.id)" class="bt-clock"
					>{{ library.timeZone }}
					<button type="button" class="ts-text" :aria-label="f.name + ' · 移除时刻'" title="移除时刻" @click="toggle(f.id)">
						<ElIcon><Close /></ElIcon></button
				></span>
			</div>
			<div class="bt-inputs">
				<input
					:type="f.format === 'year' ? 'text' : f.format === 'month' ? 'month' : 'date'"
					:aria-label="f.name"
					:inputmode="f.format === 'year' ? 'numeric' : undefined"
					:maxlength="f.format === 'year' ? 4 : undefined"
					:pattern="f.format === 'year' ? '(?!0000)[0-9]{4}' : undefined"
					:placeholder="f.format === 'year' ? '四位年份' : undefined"
					:value="modelValue[f.id]?.slice(0, 10) || ''"
					@input="input(f.id, ($event.target as HTMLInputElement).value)"
				/>
				<input
					v-if="hasClock(f.id)"
					type="text"
					class="bt-time"
					:aria-label="f.name + ' · 时刻'"
					autocomplete="off"
					placeholder="时:分 或 时:分:秒"
					title="24 小时制，例如 09:30 或 09:30:15"
					pattern="(?:[01][0-9]|2[0-3]):[0-5][0-9](?::[0-5][0-9])?"
					required
					maxlength="8"
					:disabled="!modelValue[f.id]"
					:value="modelValue[f.id]?.slice(11) || ''"
					@input="input(f.id, ($event.target as HTMLInputElement).value, true)"
				/>
			</div>
		</div>
	</div>
</template>
<style scoped>
.bt-field {
	font-size: 13px;
	min-width: 0;
	display: flex;
	flex-direction: column;
	gap: 5px;
	color: var(--el-text-color-primary);
}
.bt-name,
.bt-label,
.bt-clock,
.bt-inputs,
.bt-toggle {
	display: flex;
	align-items: center;
	gap: 6px;
}
.bt-label {
	min-width: 0;
	overflow-wrap: anywhere;
}
.bt-label .el-icon {
	flex: none;
	cursor: help;
	color: var(--el-text-color-secondary);
}
.bt-name {
	justify-content: space-between;
	min-height: 22px;
	flex-wrap: wrap;
}
.bt-toggle,
.bt-clock {
	white-space: nowrap;
	font-size: 12px;
}
.bt-clock {
	color: var(--el-text-color-secondary);
}
.bt-clock button {
	padding: 3px;
	display: flex;
}
.bt-inputs {
	flex-wrap: wrap;
}
.bt-inputs input {
	flex: 1.25 1 140px;
	max-width: 100%;
	width: 100%;
	min-width: 0;
	height: 35px;
	border: 1px solid var(--el-border-color);
	border-radius: 5px;
	background: var(--el-bg-color);
	color: var(--el-text-color-primary);
	padding: 0 9px;
	font: inherit;
	box-sizing: border-box;
	font-variant-numeric: tabular-nums;
}
.bt-inputs input.bt-time {
	flex: 1 1 128px;
}
.bt-inputs input:focus {
	outline: 1px solid var(--el-color-primary);
	border-color: var(--el-color-primary);
}
.bt-invalid {
	color: var(--el-color-danger);
	font-size: 12px;
}

.entry-times {
	display: grid;
	grid-template-columns: repeat(auto-fit, minmax(min(290px, 100%), 1fr));
	gap: 14px 18px;
}
</style>
