<script setup lang="ts">
import type { Model } from "./model";
import { sources, literal, fieldTypes } from "./conditions";
import Operand from "./Operand.vue";
import FieldDefinitions from "./FieldDefinitions.vue";
const m = defineModel<Model>({ required: true });
</script>
<template>
	<p>活动字段保存业务数据，计算值只在判定中使用。修改字段代码后请核对引用。</p>
	<FieldDefinitions v-if="m.variables" v-model="m.variables" activity />
	<div class="sf-row">
		<b>计算值</b
		><ElButton
			plain
			type="primary"
			@click="m.calculations!.push({ name: '', label: '', type: 'Number', trigger: '', value: literal({ type: 'Number' }) })"
			>＋ 添加计算</ElButton
		>
	</div>
	<small>可按触发限定范围。按定义顺序计算，只能引用上方同范围或通用的计算值。</small>
	<div v-for="(c, i) in m.calculations" :key="i" class="sf-rule-panel">
		<div class="sf-fields">
			<ElInput v-model.trim="c.label" placeholder="名称" /><ElInput v-model.trim="c.name" placeholder="英文代码" />
			<ElSelect v-model="c.type" @change="c.value = literal(c)"
				><ElOption v-for="(v, k) in fieldTypes" :key="k" :value="k" :label="v"
			/></ElSelect>
			<ElInput v-if="c.type === 'Number'" v-model.trim="c.unit" style="max-width: 90px" placeholder="单位" />
			<ElButton link @click="m.calculations!.splice(i, 1)">移除</ElButton>
		</div>
		<div class="sf-form">
			<label
				>适用触发<ElSelect v-model="c.trigger" clearable placeholder="全部触发" @clear="c.trigger = ''"
					><ElOption v-for="t in m.triggers" :key="t.code" :value="t.code" :label="t.name" /></ElSelect
			></label>
			<label class="wide">计算方式<Operand v-model="c.value" :fields="sources(m, c.trigger, i)" :target="c" allow-calc /></label>
		</div>
	</div>
</template>
