<script setup lang="ts">
import { ref } from "vue";
import { ElMessageBox } from "element-plus";
import { clone, measured, newInput, outcomes, stateName, triggerOf, type Model, type Report, type Sample } from "./model";
import DecisionTrace from "./DecisionTrace.vue";
import ValueField from "./ValueField.vue";
import { initValues, scalar } from "./conditions";
import EventInput from "./EventInput.vue";
const model = defineModel<Model>({ required: true });
defineProps<{ report?: Report; editable: boolean }>();
defineEmits<{ check: [] }>();
const active = ref(-1),
	step = ref(0),
	sample = ref<Sample>();
function edit(i: number) {
	active.value = i;
	sample.value = i < 0 ? { name: "", steps: [] } : clone(model.value.cases[i]!);
	if (model.value.formatVersion) {
		sample.value.values ??= initValues(model.value);
		for (const item of sample.value.steps) item.expectedValues ??= {};
	}
	step.value = 0;
	if (!sample.value.steps.length) add();
}
function add(copy = false) {
	const c = sample.value!;
	c.steps.push(
		copy
			? clone(c.steps[step.value]!)
			: {
					...newInput(model.value.triggers[0]),
					expected: "APPLIED",
					state: "",
					...(model.value.formatVersion ? { expectedValues: {} } : {})
				}
	);
	step.value = c.steps.length - 1;
}
function save() {
	if (active.value < 0) model.value.cases.push(sample.value!);
	else model.value.cases[active.value] = sample.value!;
	sample.value = undefined;
}
async function remove(i: number) {
	try {
		await ElMessageBox.confirm("从草稿删除该案例？", "删除案例", { confirmButtonText: "确定", cancelButtonText: "取消" });
	} catch {
		return;
	}
	model.value.cases.splice(i, 1);
}
</script>
<template>
	<div class="sf-row">
		<div><b>验收案例</b><span class="sf-muted">每个案例独立从初态开始，无业务写入</span></div>
		<div class="sf-actions">
			<ElButton :disabled="!editable" @click="edit(-1)">＋ 新增案例</ElButton
			><ElButton type="primary" @click="$emit('check')">运行全部案例</ElButton>
		</div>
	</div>
	<ElAlert
		v-if="report?.passed"
		:closable="false"
		show-icon
		type="success"
		:title="
			'检查通过 · ' +
			report.results.length +
			' 个案例，' +
			report.results.reduce((n, v) => n + v.checks.length, 0) +
			' 步结果全部符合预期'
		"
	/>
	<div v-else-if="report" class="sf-errors">
		<p v-for="(issue, i) in report.issues" :key="i">{{ issue }}</p>
	</div>
	<p v-else class="sf-note">同时检查路径可达性、终态、准入条件与案例结果。发布前需覆盖正常与拒绝路径。</p>
	<div v-if="report?.coverage" class="sf-note">
		实际命中 {{ report.coverage.hit }} / {{ report.coverage.total }} 条路径 · 缺少反例
		{{ report.coverage.missingNegative.length }} 条
	</div>
	<article v-for="(c, i) in model.cases" :key="i" class="sf-item">
		<div class="sf-row">
			<div>
				<b>{{ c.name }}</b
				><span v-if="c.target" class="sf-muted">目标 {{ c.target }} {{ model.unit }}</span>
			</div>
			<small v-if="c.values">{{
				model.variables?.map(f => (f.label || f.name) + " " + scalar(c.values?.[f.name] ?? f.initial)).join(" · ")
			}}</small>
			<div v-if="editable">
				<ElButton link type="primary" @click="edit(i)">编辑案例</ElButton><ElButton link @click="remove(i)">移除</ElButton>
			</div>
		</div>
		<div class="sf-scroll">
			<table>
				<thead>
					<tr>
						<th>步骤</th>
						<th>触发与标识</th>
						<th>输入</th>
						<th>预期结果</th>
						<th>实测与依据</th>
					</tr>
				</thead>
				<tbody>
					<tr v-for="(s, k) in c.steps" :key="k">
						<td>{{ k + 1 }}</td>
						<td>{{ triggerOf(model, s.trigger)?.name || s.trigger }} · {{ s.eventId }}</td>
						<td>
							<details>
								<summary>{{ Object.values(s.payload).join(" / ") || s.evidence || "详情" }}</summary>
								<p>{{ s.occurredAt }} · {{ s.evidence }}</p>
								<code>{{ JSON.stringify(s.payload) }}</code>
							</details>
						</td>
						<td>
							{{ outcomes[s.expected] }} · {{ stateName(model, s.state) }} {{ s.completed }} {{ s.pathId }}
							<div v-if="s.expectedValues">
								<small v-for="(v, key) in s.expectedValues" :key="key"
									>{{ model.variables?.find(f => f.name === key)?.label || key }} {{ scalar(v) }}
								</small>
							</div>
						</td>
						<td>
							<template v-for="actual in [report?.results[i]?.checks[k]]" :key="actual?.outcome">
								<details v-if="actual">
									<summary :class="actual.passed ? 'sf-good' : 'sf-bad'">
										{{ actual.passed ? "✓" : "×" }} {{ outcomes[actual.outcome] }} · {{ stateName(model, actual.state) }}
										{{ c.target ? actual.completed : "" }} {{ actual.pathId }}
									</summary>
									{{ actual.message }}<DecisionTrace :decision="actual" :model="model" :trigger="s.trigger" />
								</details>
								<span v-else>未运行</span>
							</template>
						</td>
					</tr>
				</tbody>
			</table>
		</div>
	</article>
	<ElDialog
		:model-value="!!sample"
		class="sf-dialog"
		append-to-body
		title="验收案例"
		width="min(730px,94vw)"
		:close-on-click-modal="false"
		@close="sample = undefined"
	>
		<template v-if="sample">
			<div class="sf-form">
				<template v-if="sample.values"
					><label v-for="f in model.variables" :key="f.name"
						>{{ f.label || f.name }} · 前值 {{ f.unit
						}}<ValueField v-model="sample.values[f.name]" :type="f.type" :options="f.options" /></label
				></template>
				<label>案例名称<ElInput v-model.trim="sample.name" /></label
				><label v-if="measured(model)"
					>目标量（{{ model.unit }}）<ElInputNumber v-model="sample.target" :controls="false"
				/></label>
			</div>
			<div class="sf-row">
				<ElSelect v-model="step" style="width: 180px"
					><ElOption v-for="(s, i) in sample.steps" :key="i" :value="i" :label="'步骤 ' + (i + 1) + ' · ' + s.eventId"
				/></ElSelect>
				<div>
					<ElButton @click="add()">＋ 步骤</ElButton><ElButton @click="add(true)">复制到末尾</ElButton
					><ElButton
						:disabled="sample.steps.length === 1"
						@click="
							sample.steps.splice(step, 1);
							step = 0;
						"
						>移除</ElButton
					>
				</div>
			</div>
			<template v-if="sample.steps[step]">
				<EventInput v-model="sample.steps[step]!" :definition="model" trial />
				<div class="sf-form sf-expect">
					<label
						>预期处理<ElSelect v-model="sample.steps[step]!.expected"
							><ElOption v-for="(label, key) in outcomes" :key="key" :label="label" :value="key" /></ElSelect
					></label>
					<label
						>预期状态<ElSelect v-model="sample.steps[step]!.state"
							><ElOption v-for="s in model.states" :key="s.code" :value="s.code" :label="s.label" /></ElSelect
					></label>
					<template v-if="model.formatVersion">
						<label
							>预期路径<ElSelect
								v-model="sample.steps[step]!.pathId"
								clearable
								placeholder="无路径时留空"
								@clear="delete sample.steps[step]!.pathId"
								@change="
									(k: string) => {
										const p = model.transitions.find(t => t.id === k);
										if (p) {
											sample!.steps[step]!.expected = p.result!;
											sample!.steps[step]!.state = p.to;
										}
									}
								"
								><ElOption
									v-for="p in model.transitions.filter(p => p.trigger === sample!.steps[step]!.trigger)"
									:key="p.id"
									:value="p.id!"
									:label="p.id + ' · ' + stateName(model, p.from) + ' · ' + p.effect" /></ElSelect
						></label>
						<label v-for="f in model.variables" :key="f.name"
							>预期{{ f.label || f.name }} {{ f.unit
							}}<ValueField v-model="sample.steps[step]!.expectedValues![f.name]" :type="f.type" :options="f.options"
						/></label>
					</template>
					<label v-if="measured(model)"
						>预期累计<ElInputNumber v-model="sample.steps[step]!.completed" :controls="false"
					/></label>
				</div>
			</template>
		</template>
		<template #footer
			><ElButton @click="sample = undefined">取消</ElButton><ElButton type="primary" @click="save">应用到草稿</ElButton></template
		>
	</ElDialog>
</template>
