<script setup lang="ts">
import { computed } from "vue";
import type { Expression, Field, Rule } from "./model";
import { comparison, operators, logic, variable, literal } from "./conditions";
import Operand from "./Operand.vue";
const p = defineProps<{ fields: Field[]; rules: Rule[]; level?: number }>();
const node = defineModel<Expression>({ required: true });
const left = computed(() => p.fields.find(f => f.name === node.value.left?.binding));
const rule = computed(() => p.rules.find(r => r.ref === node.value.ref));
function make(k: string): Expression {
	if (k === "COMPARE") return comparison(p.fields);
	if (k === "LOGICAL") return { kind: k, op: "AND", args: [comparison(p.fields)] };
	if (k === "RULE") return { kind: k, inputs: {} };
	return { kind: k };
}
function setRule(key: string) {
	const r = p.rules.find(v => v.ref === key);
	node.value = { kind: "RULE", ref: key, inputs: Object.fromEntries((r?.inputs ?? []).map(f => [f.inputKey, variable("")])) };
}
const target = (t: string, unit?: string) => ({ type: ["Integer", "Decimal"].includes(t) ? "Number" : t, unit });
</script>
<template>
	<div class="sf-condition">
		<div class="sf-cond-top">
			<ElSelect v-if="!level" :model-value="node.kind" aria-label="条件方式" @change="(v: string) => (node = make(v))">
				<ElOption value="ALWAYS" label="无附加条件" /><ElOption value="COMPARE" label="单项条件" /><ElOption
					value="LOGICAL"
					label="组合条件"
				/><ElOption value="RULE" label="引用已发布规则" /><ElOption value="ELSE" label="其余已知情况" />
			</ElSelect>
			<template v-if="node.kind === 'LOGICAL' && node.args">
				<ElSelect
					v-model="node.op"
					aria-label="组合方式"
					@change="
						(v: string) => {
							if (v === 'NOT') node.args = node.args!.slice(0, 1);
						}
					"
					><ElOption v-for="(label, key) in logic" :key="key" :label="label" :value="key"
				/></ElSelect>
				<template v-if="node.op !== 'NOT' || !node.args.length">
					<ElButton link type="primary" @click="node.args.push(make('COMPARE'))">＋ 条件</ElButton>
					<ElButton v-if="(level ?? 0) < 5" link type="primary" @click="node.args.push(make('LOGICAL'))">＋ 子组</ElButton>
					<ElButton link type="primary" @click="node.args.push(make('RULE'))">＋ 规则</ElButton>
				</template>
			</template>
		</div>
		<template v-if="node.kind === 'LOGICAL'">
			<div v-for="(_child, i) in node.args" :key="i" class="sf-cond-sub">
				<PathCondition v-model="node.args![i]!" :fields="fields" :rules="rules" :level="(level ?? 0) + 1" />
				<ElButton link aria-label="移除条件" @click="node.args!.splice(i, 1)">移除</ElButton>
			</div>
		</template>
		<div v-if="node.kind === 'COMPARE' && node.left && node.right" class="sf-compare">
			<Operand
				:model-value="node.left"
				:fields="fields"
				@update:model-value="
					v => {
						node.left = v;
						node.op = 'EQ';
						node.right = literal(fields.find(f => f.name === v.binding));
					}
				"
			/>
			<ElSelect v-model="node.op" aria-label="比较方式"
				><ElOption
					v-for="(label, key) in operators"
					:key="key"
					:label="label"
					:value="key"
					:disabled="!['EQ', 'NE'].includes(key) && !['Number', 'DateTime'].includes(left?.type || '')"
			/></ElSelect>
			<Operand v-model="node.right" :fields="fields" :target="left" />
		</div>
		<div v-if="node.kind === 'RULE'" class="sf-form">
			<ElSelect :model-value="node.ref" filterable placeholder="选择已发布的判断规则" @change="setRule"
				><ElOption v-for="r in rules" :key="r.ref" :value="r.ref" :label="r.name + ' · r' + r.ref.split('@').at(-1)"
			/></ElSelect>
			<ElSelect v-model="node.result" placeholder="匹配的结论"
				><ElOption v-for="c in rule?.conclusions" :key="c.conclusionKey" :label="c.name" :value="c.conclusionKey"
			/></ElSelect>
			<template v-if="node.inputs"
				><label v-for="f in rule?.inputs" :key="f.inputKey"
					>{{ f.name }} · {{ f.dataType }} {{ f.unit }}
					<Operand v-model="node.inputs[f.inputKey]!" :fields="fields" :target="target(f.dataType, f.unit)" /></label
			></template>
			<small class="wide"
				>仅列出已发布、输入为单值、固定参数且支持求值的判断规则。{{ rules.length ? "发布后将冻结所选修订。" : "暂无可用修订。" }}
				<RouterLink to="/rule-modeling">规则建模 ↗</RouterLink></small
			>
		</div>
		<small v-if="node.kind === 'ELSE'">仅当同组其他条件都明确不成立时采用。缺少依据不会自动走此分支。</small>
		<small v-if="node.kind === 'ALWAYS'">触发通过来源、字段和权限检查后直接采用。同一前态和触发下只能有这一条路径。</small>
	</div>
</template>
