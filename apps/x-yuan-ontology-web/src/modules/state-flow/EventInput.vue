<script setup lang="ts">
import { computed } from "vue";
import { triggerOf, type Input, type Model } from "./model";
const input = defineModel<Input>({ required: true });
const props = defineProps<{ definition: Model; state?: string; trial?: boolean; envelopeOnly?: boolean }>();
const trigger = computed(() => triggerOf(props.definition, input.value.trigger));
const allowed = (code: string) =>
	!props.state ||
	triggerOf(props.definition, code)?.recordOnly ||
	props.definition.transitions.some(t => t.from === props.state && t.trigger === code);
function change() {
	delete input.value.intakeOnly;
	input.value.source = trigger.value?.source;
	input.value.payload = {};
}
function date(value: Date | undefined) {
	return value ? new Date(value).toISOString() : undefined;
}
</script>
<template>
	<div class="sf-form">
		<label v-if="!envelopeOnly"
			>事件或动作
			<ElSelect v-model="input.trigger" @change="change">
				<ElOption
					v-for="t in definition.triggers"
					:key="t.code"
					:value="t.code"
					:label="t.name + (allowed(t.code) ? '' : ' · 当前不可用')"
				/>
			</ElSelect>
		</label>
		<label>来源<ElInput :model-value="input.source ?? trigger?.source" readonly /></label>
		<label
			>{{ trigger?.kind === "REQUEST" ? "请求" : "事件" }}标识<ElInput v-model.trim="input.eventId" placeholder="同一来源内唯一"
		/></label>
		<label>依据<ElInput v-model.trim="input.evidence" placeholder="单号、材料定位或请求依据" /></label>
		<label
			>发生时间<ElDatePicker
				:model-value="input.occurredAt"
				type="datetime"
				:clearable="false"
				@update:model-value="(value: Date) => (input.occurredAt = date(value) ?? '')"
		/></label>
		<label
			>可知时间<ElDatePicker
				:model-value="input.knownAt"
				type="datetime"
				placeholder="未知时留空"
				@update:model-value="(value: Date) => (input.knownAt = date(value))"
		/></label>
		<label v-for="field in envelopeOnly ? [] : trigger?.fields" :key="field.name">
			{{ field.label || field.name }}{{ field.required ? " *" : "" }}{{ field.equals ? " · 须为 " + field.equals : "" }}
			<ElInputNumber
				v-if="field.type === 'Number'"
				:model-value="input.payload[field.name] as number"
				:controls="false"
				@update:model-value="(value: number | undefined) => (input.payload[field.name] = value ?? undefined)"
			/>
			<ElSelect
				v-else-if="field.type === 'Boolean'"
				v-model="input.payload[field.name]"
				clearable
				@clear="input.payload[field.name] = undefined"
				><ElOption label="是" :value="true" /><ElOption label="否" :value="false"
			/></ElSelect>
			<ElDatePicker
				v-else-if="field.type === 'DateTime'"
				:model-value="input.payload[field.name] as string"
				type="datetime"
				@update:model-value="(value: Date) => (input.payload[field.name] = date(value))"
			/>
			<ElSelect
				v-else-if="field.options?.length"
				v-model="input.payload[field.name]"
				clearable
				@clear="input.payload[field.name] = undefined"
				><ElOption v-for="o in field.options" :key="o" :label="o" :value="o"
			/></ElSelect>
			<ElInput
				v-else
				:model-value="input.payload[field.name] as string"
				@update:model-value="(value: string) => (input.payload[field.name] = value || undefined)"
			/>
		</label>
	</div>
	<p v-if="!trial" class="sf-note">
		{{
			trigger?.kind === "REQUEST"
				? "只记录本次请求及内部流转，不向外部服务发起调用。"
				: "按来源和事件标识去重。异常报文将留档待复核，不推进状态。"
		}}
		时间按本机时区填写。
	</p>
</template>
