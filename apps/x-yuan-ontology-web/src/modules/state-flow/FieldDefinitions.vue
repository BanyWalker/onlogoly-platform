<script setup lang="ts">
import type { Field } from "./model";
import { fieldTypes, makeField } from "./conditions";
import ValueField from "./ValueField.vue";
const fields = defineModel<Field[]>({ required: true });
defineProps<{ activity?: boolean }>();
function change(f: Field) {
	delete f.options;
	delete f.equals;
	delete f.unit;
	delete f.initial;
}
function options(f: Field, v: string) {
	const list = v
		.split(/[,，]/)
		.map(t => t.trim())
		.filter(Boolean);
	if (list.length) f.options = list;
	else delete f.options;
}
</script>
<template>
	<div class="sf-row">
		<b>{{ activity ? "活动字段" : "输入字段" }}</b
		><ElButton type="primary" plain @click="fields.push(makeField())">＋ 添加字段</ElButton>
	</div>
	<div v-for="(f, i) in fields" :key="i" class="sf-rule-panel">
		<div class="sf-fields">
			<ElInput v-model.trim="f.label" placeholder="字段名称" />
			<ElInput v-model.trim="f.name" placeholder="英文代码" />
			<ElSelect v-model="f.type" @change="change(f)"
				><ElOption v-for="(v, k) in fieldTypes" :key="k" :label="v" :value="k"
			/></ElSelect>
			<ElCheckbox v-model="f.required">必填</ElCheckbox>
			<ElButton text @click="fields.splice(i, 1)">移除</ElButton>
		</div>
		<div class="sf-form">
			<label v-if="f.type === 'Number'">计量单位<ElInput v-model.trim="f.unit" placeholder="可选，比较和计算时核对单位" /></label>
			<label v-if="f.type === 'String'"
				>枚举范围<ElInput
					:model-value="f.options?.join('，')"
					placeholder="多个选项用逗号分隔，留空不限"
					@change="(v: string) => options(f, v)"
			/></label>
			<template v-if="activity"
				><label>初始默认值<ValueField v-model="f.initial" :type="f.type" :options="f.options" /></label
				><ElCheckbox v-model="f.locked">发起后只读</ElCheckbox></template
			>
			<label v-else-if="['String', 'Boolean'].includes(f.type)"
				>固定协议值（可选）<ElInput
					v-model.trim="f.equals"
					:placeholder="f.type === 'Boolean' ? 'true 或 false，留空允许两种结果' : '仅用于协议常量，分支请在转移条件配置'"
			/></label>
		</div>
	</div>
</template>
