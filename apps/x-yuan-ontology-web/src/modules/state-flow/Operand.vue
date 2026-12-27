<script setup lang="ts">
import { computed } from "vue";
import type { Expression, Field } from "./model";
import { literal, variable } from "./conditions";
import ValueField from "./ValueField.vue";
const p = defineProps<{
	fields: Field[];
	target?: Pick<Field, "type" | "unit" | "options">;
	allowCalc?: boolean;
	depth?: number;
}>();
const value = defineModel<Expression>({ required: true });
const choices = computed(() =>
	p.fields.filter(f => !p.target || (f.type === p.target.type && (f.unit || "") === (p.target.unit || "")))
);
function set(k: string) {
	if (k === "LITERAL") value.value = literal(p.target);
	else if (k === "ADD" || k === "SUBTRACT")
		value.value = { kind: k, left: variable(choices.value[0]?.name || ""), right: literal(p.target) };
	else value.value = variable(k);
}
</script>
<template>
	<div class="sf-operand">
		<ElSelect
			:model-value="value.kind === 'VAR' ? value.binding : value.kind"
			filterable
			placeholder="选择字段"
			aria-label="取值来源"
			@change="set"
		>
			<ElOption v-if="target" value="LITERAL" label="固定值" />
			<template v-if="allowCalc && target?.type === 'Number' && (depth ?? 0) < 4"
				><ElOption value="ADD" label="相加（＋）" /><ElOption value="SUBTRACT" label="相减（−）"
			/></template>
			<ElOption v-for="f in choices" :key="f.name" :value="f.name" :label="f.label + (f.unit ? '（' + f.unit + '）' : '')" />
		</ElSelect>
		<ValueField v-if="value.kind === 'LITERAL'" v-model="value.value" :type="target?.type" :options="target?.options" />
		<div v-if="value.left && value.right" class="sf-subexpr">
			<Operand v-model="value.left" :fields="fields" :target="target" allow-calc :depth="(depth ?? 0) + 1" />
			<b>{{ value.kind === "ADD" ? "＋" : "−" }}</b>
			<Operand v-model="value.right" :fields="fields" :target="target" allow-calc :depth="(depth ?? 0) + 1" />
		</div>
	</div>
</template>
