<script setup lang="ts">
import { computed, ref, watch, nextTick } from "vue";
import { flowApi } from "./api";
import {
	type Model,
	type Path,
	type Rule,
	type Entry,
	type Values,
	clone,
	stateName,
	newInput,
	triggerOf,
	outcomes
} from "./model";
import { summary, actions, sources, initValues, variable } from "./conditions";
import Operand from "./Operand.vue";
import ValueField from "./ValueField.vue";
import EventInput from "./EventInput.vue";
import PathCondition from "./PathCondition.vue";
import DecisionTrace from "./DecisionTrace.vue";

const props = defineProps<{ model: Model; index: number; rules: Rule[] }>();
const path = defineModel<Path>({ required: true });
const fields = computed(() => sources(props.model, path.value.trigger));
const siblings = computed(() =>
	props.model.transitions.filter((p, i) => i !== props.index && p.from === path.value.from && p.trigger === path.value.trigger)
);
const event = computed(() => triggerOf(props.model, path.value.trigger));
const values = ref<Values>(initValues(props.model));
const input = ref(newInput(event.value));
const result = ref<Entry>(),
	issue = ref(""),
	pending = ref(false);
const options = computed(() => {
	const available: { name: string; values: Values; input: typeof input.value }[] = [];
	for (const c of props.model.cases) {
		let state = props.model.states.find(s => s.initial)?.code;
		const data = { ...initValues(props.model), ...c.values };
		c.steps.forEach((s, i) => {
			if (s.trigger === path.value.trigger && state === path.value.from) {
				const { trigger, source, eventId, occurredAt, knownAt, evidence, payload } = s;
				available.push({
					name: c.name + " · " + (i + 1),
					values: { ...data },
					input: { trigger, source: source ?? event.value?.source, eventId, occurredAt, knownAt, evidence, payload }
				});
			}
			state = s.state;
			Object.assign(data, s.expectedValues);
		});
	}
	return available;
});
const sample = ref<number>();
const verdict = ref<HTMLElement>();
function choose(i?: number) {
	const choice = i == null ? undefined : options.value[i];
	sample.value = i;
	values.value = choice ? clone(choice.values) : initValues(props.model);
	input.value = choice ? clone(choice.input) : { ...newInput(event.value), eventId: "TEST-1", evidence: "仅用于试算" };
}
watch(
	() => [path.value.from, path.value.trigger],
	() => choose(options.value.length ? 0 : undefined),
	{ immediate: true }
);
watch(
	[path, input, values],
	() => {
		result.value = undefined;
		issue.value = "";
	},
	{ deep: true }
);
async function simulate() {
	const draft = clone(props.model);
	if (props.index < 0) draft.transitions.push(path.value);
	else draft.transitions[props.index] = path.value;
	draft.cases = [];
	pending.value = true;
	issue.value = "";
	result.value = undefined;
	const key = JSON.stringify([path.value, values.value, input.value]);
	try {
		const answer = await flowApi.simulate(draft, path.value.from, values.value, input.value);
		if (key === JSON.stringify([path.value, values.value, input.value])) result.value = answer;
	} catch (err) {
		issue.value = (err as Error).message;
	} finally {
		pending.value = false;
		await nextTick();
		verdict.value?.scrollIntoView({ block: "nearest" });
	}
}
</script>
<template>
	<div class="sf-form">
		<label
			>起始状态<ElSelect
				v-model="path.from"
				@change="
					() => {
						if (path.result !== 'APPLIED') path.to = path.from;
					}
				"
				><ElOption v-for="s in model.states.filter(s => !s.final)" :key="s.code" :value="s.code" :label="s.label" /></ElSelect
		></label>
		<label
			>触发事件或请求<ElSelect v-model="path.trigger" no-data-text="请先在事件与动作中添加触发"
				><ElOption
					v-for="t in model.triggers.filter(t => !t.recordOnly)"
					:key="t.code"
					:label="t.name"
					:value="t.code" /></ElSelect
		></label>
	</div>
	<div class="sf-row"><b>转移条件</b><small>同一前态与触发下最多命中一个分支</small></div>
	<section class="sf-rule-panel">
		<PathCondition v-if="path.when" v-model="path.when" :fields="fields" :rules="rules" />
	</section>
	<details v-if="siblings.length" class="sf-note">
		<summary>同组其他分支 · {{ siblings.length }} 条</summary>
		<p v-for="p in siblings" :key="p.id">
			{{ p.id }} · {{ summary(model, p, rules) }} → {{ p.result === "APPLIED" ? stateName(model, p.to) : actions[p.result!] }}
		</p>
	</details>
	<div class="sf-form">
		<label
			>处理结果<ElSelect
				v-model="path.result"
				@change="
					(v: string) => {
						if (v !== 'APPLIED') {
							path.to = path.from;
							path.assign = [];
							delete path.emit;
						}
					}
				"
				><ElOption v-for="(v, k) in actions" :key="k" :value="k" :label="v" /></ElSelect
		></label>
		<label v-if="path.result === 'APPLIED'"
			>目标状态<ElSelect v-model="path.to"
				><ElOption v-for="s in model.states" :key="s.code" :label="s.label" :value="s.code" /></ElSelect
		></label>
		<label v-else>状态变化<ElInput readonly :model-value="'保持 ' + stateName(model, path.from)" /></label>
		<label :class="{ wide: path.result !== 'APPLIED' }"
			>处理说明<ElInput v-model.trim="path.effect" placeholder="说明处理原因和效果"
		/></label>
		<label v-if="path.result === 'APPLIED'"
			>本地结果事件（可选）<ElInput v-model.trim="path.emit" placeholder="仅记入活动历史"
		/></label>
	</div>
	<template v-if="path.result === 'APPLIED' && path.assign">
		<div class="sf-row">
			<b>数据变更</b
			><ElButton link type="primary" @click="path.assign.push({ field: '', value: variable('') })">＋ 添加写入项</ElButton>
		</div>
		<small v-if="!path.assign.length">当前只切换状态。需更新数据时，先在「活动字段与计算」中定义字段。</small>
		<div v-for="(a, i) in path.assign" :key="i" class="sf-assignment">
			<ElSelect v-model="a.field" placeholder="要写入的活动字段" @change="a.value = variable('')"
				><ElOption v-for="f in model.variables?.filter(f => !f.locked)" :key="f.name" :label="f.label || f.name" :value="f.name"
			/></ElSelect>
			<Operand v-model="a.value" :fields="fields" :target="model.variables?.find(f => f.name === a.field)" allow-calc />
			<ElButton link @click="path.assign.splice(i, 1)">移除</ElButton>
		</div>
	</template>
	<section class="sf-rule-panel">
		<div class="sf-row">
			<b>样本试算 · {{ path.id }}</b
			><ElButton type="primary" plain :loading="pending" @click="simulate">试算所有分支</ElButton>
		</div>
		<ElSelect :model-value="sample" placeholder="手动输入试算数据" clearable @change="choose">
			<ElOption v-for="(c, i) in options" :key="i" :label="c.name" :value="i" />
		</ElSelect>
		<small>从案例预填当前步骤的前值。单步试算不回放历史，不写入台账。</small>
		<div class="sf-form sf-pad">
			<label v-for="f in model.variables" :key="f.name"
				>{{ f.label || f.name }} {{ f.unit }}<ValueField v-model="values[f.name]" :type="f.type" :options="f.options"
			/></label>
			<label v-for="f in event?.fields" :key="f.name"
				>{{ f.label || f.name }} {{ f.unit }}<ValueField v-model="input.payload[f.name]" :type="f.type" :options="f.options"
			/></label>
		</div>
		<details>
			<summary>时间、来源与依据</summary>
			<EventInput v-model="input" :definition="model" trial envelope-only />
		</details>
		<div ref="verdict">
			<ElAlert v-if="issue" type="warning" :title="issue" :closable="false" />
			<template v-if="result">
				<p>
					<b>{{ outcomes[result.outcome] }} · {{ stateName(model, path.from) }} → {{ stateName(model, result.to) }}</b>
					{{ result.message }}
				</p>
				<DecisionTrace :decision="result" :model="model" :trigger="path.trigger" />
			</template>
		</div>
	</section>
</template>
