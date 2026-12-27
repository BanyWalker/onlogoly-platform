<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { useRoute } from "vue-router";
import { ElMessage, ElMessageBox } from "element-plus";
import { flowApi } from "./api";
import {
	clone,
	download,
	guards,
	measured,
	newInput,
	outcomes,
	pending,
	stateName,
	time,
	triggerOf,
	type Catalog,
	type Input,
	type Run
} from "./model";
import DecisionTrace from "./DecisionTrace.vue";
import ValueField from "./ValueField.vue";
import { initValues, scalar } from "./conditions";
import type { Entry } from "./model";
import EventInput from "./EventInput.vue";
import type { Capabilities } from "../event-modeling/types";
const props = defineProps<{ catalog: Catalog; caps?: Capabilities; preferred?: string }>();
const emit = defineEmits<{ design: []; reload: [] }>();
const busy = ref(false),
	issue = ref(""),
	filter = ref(""),
	status = ref("all"),
	id = ref(String(useRoute().query.run ?? "")),
	creating = ref(false),
	registering = ref(false);
const version = ref(0),
	start = ref<Partial<Run>>({}),
	entry = ref<Input>(newInput());
const until = ref<Date>(),
	known = ref<Date>();
const query = ref("");
const releases = computed(() => props.catalog.flows.flatMap(f => f.publications.map(p => ({ ...p, flowId: f.id }))).reverse());
function waiting(run: Run) {
	const processed = new Map(run.entries.filter(e => e.appliesTo).map(e => [e.appliesTo, e.seq]));
	return run.entries.filter(e => e.outcome === "RECEIVED" && !processed.has(e.seq));
}
const candidates = computed(() =>
	[...props.catalog.runs]
		.reverse()
		.filter(
			r =>
				(status.value === "all" ||
					(status.value === "received" && waiting(r).length > 0) ||
					(status.value === "pending" && r.entries.some(pending)) ||
					(status.value === "open" && !r.terminal) ||
					(status.value === "done" && r.terminal)) &&
				[r.goal, r.subject, r.id, r.participants, ...r.entries.map(e => e.input.eventId)]
					.join(" ")
					.toLowerCase()
					.includes(filter.value.trim().toLowerCase())
		)
);
const active = computed(() => candidates.value.find(r => r.id === id.value) ?? candidates.value[0]);
const release = computed(() =>
	releases.value.find(p => p.flowId === active.value?.flowId && p.revision === active.value.version)
);
const model = computed(() => release.value?.definition);
const selected = computed(() => releases.value[version.value]);
const history = computed(
	() =>
		active.value?.entries.filter(
			e =>
				(!until.value || new Date(e.input.occurredAt) <= until.value) &&
				(!known.value || (!!e.input.knownAt && new Date(e.input.knownAt) <= known.value)) &&
				JSON.stringify([e.input, e.message, e.actor]).toLowerCase().includes(query.value.trim().toLowerCase())
		) ?? []
);
watch(
	() => active.value?.id,
	() => {
		query.value = "";
		until.value = undefined;
		known.value = undefined;
	}
);
function show(run: Run) {
	const list = props.catalog.runs;
	const i = list.findIndex(r => r.id === run.id);
	if (i < 0) list.push(run);
	else list[i] = run;
	status.value = "all";
	filter.value = "";
	id.value = run.id;
	query.value = "";
	until.value = undefined;
	known.value = undefined;
}
const preview = ref<Entry>();
watch(
	[entry, active],
	() => {
		preview.value = undefined;
	},
	{ deep: true }
);
function previewEntry() {
	void perform(async () => {
		const data = JSON.stringify(entry.value);
		const activeId = active.value!.id;
		const check = await flowApi.preview(active.value!, entry.value);
		if (active.value?.id === activeId && data === JSON.stringify(entry.value)) preview.value = check;
	});
}
function prepare() {
	version.value = Math.max(
		0,
		releases.value.findIndex(p => p.flowId === props.preferred)
	);
	start.value = {
		startedAt: new Date().toISOString(),
		id: crypto.randomUUID(),
		goal: selected.value?.definition.goal,
		values: selected.value ? initValues(selected.value.definition) : {}
	};
	issue.value = "";
	creating.value = true;
}
async function perform(work: () => Promise<void>) {
	if (busy.value) return;
	busy.value = true;
	issue.value = "";
	try {
		await work();
	} catch (e) {
		issue.value = (e as Error).message;
	} finally {
		busy.value = false;
	}
}
function begin() {
	const s = selected.value;
	if (!s) return;
	void perform(async () => {
		show(await flowApi.start({ ...start.value, flowId: s.flowId, version: s.revision }));
		creating.value = false;
		ElMessage.success("已发起独立活动");
	});
}
function prepareEntry(original?: Input, seq?: number) {
	const m = model.value!;
	const first = m.transitions.find(p => p.from === active.value?.state)?.trigger;
	entry.value = original ? clone(original) : newInput(triggerOf(m, first ?? "") ?? m.triggers[0]);
	if (seq) entry.value.receiptSeq = seq;
	issue.value = "";
	registering.value = true;
}
function register() {
	void perform(async () => {
		const result = await flowApi.register(active.value!, entry.value, preview.value?.previewToken);
		show(result.run);
		registering.value = false;
		if (result.outcome === "APPLIED") ElMessage.success(result.message);
		else if (result.outcome === "DUPLICATE") ElMessage.info(result.message);
		else if (["RECORDED", "DENIED", "RECEIVED"].includes(result.outcome)) ElMessage.info(result.message);
		else ElMessage.warning(result.message + "，已保存待复核记录");
	});
}
async function resolve(seq: number) {
	const run = active.value!;
	let note = "";
	try {
		note = (
			await ElMessageBox.prompt("仅追加复核结论，保留原报文与原状态。需要重新登记时请使用新标识并引用原单。", "记录复核依据", {
				confirmButtonText: "确定",
				cancelButtonText: "取消",
				inputPattern: /\S/,
				inputErrorMessage: "请填写复核结论"
			})
		).value;
	} catch {
		return;
	}
	void perform(async () => show(await flowApi.resolve(run, seq, note)));
}
</script>
<template>
	<div class="sf-layout">
		<aside>
			<div class="sf-row">
				<b>独立活动 · {{ catalog.runs.length }}</b
				><ElButton link type="primary" @click="emit('reload')">刷新</ElButton>
			</div>
			<ElInput v-model="filter" clearable placeholder="主体、参与方、事件号" />
			<ElSelect v-model="status"
				><ElOption label="全部活动" value="all" /><ElOption label="进行中" value="open" /><ElOption
					label="已结束"
					value="done" /><ElOption label="含待复核事件" value="pending" /><ElOption label="有待应用收件" value="received"
			/></ElSelect>
			<ElButton type="primary" style="width: 100%" :disabled="!caps?.canModel || !releases.length" @click="prepare"
				>＋ 发起活动</ElButton
			>
			<button v-for="r in candidates" :key="r.id" class="sf-option" :class="{ selected: r === active }" @click="id = r.id">
				<b>{{ r.subject }}</b
				><small>{{ r.goal }}</small
				><small
					>{{ r.terminal ? "已结束" : "进行中" }} · {{ r.entries.filter(pending).length }} 待复核 ·
					{{ waiting(r).length }} 待应用</small
				>
			</button>
		</aside>
		<main>
			<ElAlert v-if="issue && !creating && !registering" type="error" :title="issue" @close="issue = ''" />
			<template v-if="active && model">
				<div class="sf-row">
					<div>
						<h2>{{ active.subject }} · {{ stateName(model, active.state) }}</h2>
						<small>{{ model.name }} r{{ active.version }} · {{ active.id }}</small>
					</div>
					<div class="sf-actions">
						<ElButton @click="download({ release, activity: active }, active.id)">导出完整记录</ElButton>
						<ElButton type="primary" :disabled="!caps?.canModel || busy" @click="prepareEntry()">{{
							active.terminal ? "补登记异常" : "登记事件 / 动作"
						}}</ElButton>
					</div>
				</div>
				<p>{{ active.goal }}</p>
				<p>
					参与方 · {{ active.participants || "未指定" }} · 发起人 · {{ active.startedBy }} · 开始 · {{ time(active.startedAt) }}
				</p>
				<div class="sf-progress">
					<div class="sf-row">
						<b
							>有效触发 {{ active.entries.filter(e => e.outcome === "APPLIED").length }} 次 · 待复核
							{{ active.entries.filter(pending).length }} 条</b
						>
						<b v-if="active.target"
							>累计 {{ active.completed }} / {{ active.target }} {{ model.unit }} · 差额
							{{ Number((active.target - active.completed).toPrecision(12)) }} {{ model.unit }}</b
						>
					</div>
					<div v-if="model.variables?.length" class="sf-values">
						<span v-for="f in model.variables" :key="f.name"
							>{{ f.label || f.name }} <b>{{ scalar(active.values?.[f.name]) }} {{ f.unit }}</b></span
						>
					</div>
					<ElProgress v-if="active.target" :percentage="Math.round((10000 * active.completed) / active.target) / 100" />
					<p v-if="active.terminal">已到终态。新报文仅供核对，不能再次推进。</p>
					<p v-else>
						可用触发 ·
						{{
							[
								...new Set(model.transitions.filter(p => p.from === active?.state).map(p => triggerOf(model!, p.trigger)?.name))
							].join("、")
						}}
					</p>
				</div>
				<div class="sf-row">
					<b>事件与状态历史 · {{ history.length }} 条</b><small>时间筛选仅影响记录列表</small>
				</div>
				<div class="sf-actions sf-filters">
					<ElInput v-model="query" clearable placeholder="标识、依据、来源或操作人" />
					<ElDatePicker v-model="until" type="datetime" placeholder="发生时间截至" />
					<ElDatePicker v-model="known" type="datetime" placeholder="可知时间截至" />
				</div>
				<small v-if="known">已排除可知时间未知的记录。上方进度为当前值。</small>
				<article v-for="e in [...history].reverse()" :key="e.seq" class="sf-item">
					<div class="sf-row">
						<div>
							<ElTag size="small" :type="e.outcome === 'APPLIED' ? 'success' : pending(e) ? 'warning' : 'info'">{{
								outcomes[e.outcome]
							}}</ElTag>
							<b>{{ e.seq }} · {{ triggerOf(model, e.input.trigger)?.name || e.input.trigger }}</b> ·
							{{ stateName(model, e.from) }} → {{ stateName(model, e.to) }}
							{{ e.outcome === "APPLIED" && e.quantity ? " +" + e.quantity + " " + model.unit : "" }}
						</div>
						<div>
							<span v-if="e.appliesTo">应用第 {{ e.appliesTo }} 条收件</span>
							<template v-if="e.outcome === 'RECEIVED'">
								<span v-if="!waiting(active).includes(e)">已处理</span>
								<ElButton v-else-if="caps?.canModel" link type="primary" @click="prepareEntry(e.input, e.seq)">预演应用</ElButton>
							</template>
							<ElButton v-if="pending(e) && caps?.canReview" link type="primary" @click="resolve(e.seq)">复核</ElButton
							><ElButton v-if="caps?.canModel" link @click="prepareEntry(e.input)">复制报文</ElButton>
						</div>
					</div>
					<p>{{ e.message }}{{ e.guard ? " · " + guards[e.guard] : "" }} {{ active.target ? " · 累计 " + e.completed : "" }}</p>
					<p>
						{{ e.input.source }} · {{ e.input.eventId }} · 发生 {{ time(e.input.occurredAt) }} · 依据
						{{ e.input.evidence || "缺失" }}
					</p>
					<details>
						<summary>查看证据、时间与判定依据</summary>
						<DecisionTrace committed :decision="e" :model="model" :trigger="e.input.trigger" />
						<p>可知 {{ e.input.knownAt ? time(e.input.knownAt) : "未知" }} · 登记 {{ time(e.recordedAt) }} · {{ e.actor }}</p>
						<pre>{{ JSON.stringify(e.input, null, 2) }}</pre>
					</details>
					<p v-if="e.resolution">复核结论 · {{ e.resolution.note }} · {{ e.resolution.actor }} · {{ time(e.resolution.at) }}</p>
				</article>
				<ElEmpty v-if="!history.length" :image-size="64" description="暂无匹配的历史记录" />
			</template>
			<ElEmpty
				v-else
				:description="
					!releases.length
						? '先在流转设计中保存、验收、签认并发布方案。'
						: catalog.runs.length
							? '没有符合筛选条件的活动'
							: '选择已发布的方案，发起独立活动。'
				"
			>
				<ElButton v-if="!releases.length" type="primary" @click="emit('design')">前往流转设计</ElButton>
			</ElEmpty>
		</main>
	</div>
	<ElDialog
		v-model="creating"
		class="sf-dialog"
		append-to-body
		title="发起独立活动"
		width="min(680px,94vw)"
		:close-on-click-modal="false"
	>
		<div v-if="selected" class="sf-form">
			<label class="wide"
				>流转方案与发布修订<ElSelect
					v-model="version"
					@change="
						start.goal = selected?.definition.goal;
						start.target = undefined;
						start.values = selected ? initValues(selected.definition) : {};
					"
					><ElOption
						v-for="(v, i) in releases"
						:key="i"
						:value="i"
						:label="v.definition.name + ' · ' + v.definition.code + ' r' + v.revision" /></ElSelect
			></label>
			<small class="wide">{{ selected.definition.scope }}</small>
			<label>活动标识<ElInput v-model.trim="start.id" /></label
			><label>业务主体 / 业务编号<ElInput v-model.trim="start.subject" /></label>
			<label>参与方<ElInput v-model.trim="start.participants" /></label>
			<label
				>开始时间<ElDatePicker
					:model-value="start.startedAt"
					type="datetime"
					:clearable="false"
					@update:model-value="(v: Date) => (start.startedAt = new Date(v).toISOString())"
			/></label>
			<label class="wide">本次目标<ElInput v-model.trim="start.goal" /></label>
			<template v-if="start.values"
				><label v-for="f in selected.definition.variables" :key="f.name"
					>{{ f.label || f.name }} {{ f.unit }} {{ f.required ? "*" : ""
					}}<ValueField v-model="start.values[f.name]" :type="f.type" :options="f.options" /></label
			></template>
			<label v-if="measured(selected.definition)"
				>目标量（{{ selected.definition.unit }}）<ElInputNumber v-model="start.target" :controls="false"
			/></label>
		</div>
		<p>活动按标识独立推进。主体、参与方只作文字记录，不会创建或修改实例。</p>
		<ElAlert v-if="issue" type="error" :title="issue" />
		<template #footer
			><ElButton @click="creating = false">取消</ElButton
			><ElButton type="primary" :loading="busy" @click="begin">发起活动</ElButton></template
		>
	</ElDialog>
	<ElDialog
		v-model="registering"
		class="sf-dialog"
		append-to-body
		:title="entry.receiptSeq ? '应用第 ' + entry.receiptSeq + ' 条收件' : '登记事件或动作'"
		width="min(680px,94vw)"
		:close-on-click-modal="false"
	>
		<template v-if="entry.receiptSeq && model">
			<b>{{ triggerOf(model, entry.trigger)?.name }} · {{ entry.eventId }}</b>
			<p>按活动当前状态重新判定。来源、时间和字段沿用原始收件。</p>
			<pre>{{ JSON.stringify(entry.payload, null, 2) }}</pre>
			<p>依据 · {{ entry.evidence }}</p>
		</template>
		<template v-else-if="model">
			<EventInput v-model="entry" :state="active?.state" :definition="model" />
			<ElCheckbox
				v-if="
					model.formatVersion === 2 &&
					triggerOf(model, entry.trigger)?.kind === 'EVENT' &&
					!triggerOf(model, entry.trigger)?.recordOnly
				"
				v-model="entry.intakeOnly"
				>仅收件，稍后应用</ElCheckbox
			>
		</template>
		<div v-if="model && preview" class="sf-rule-panel">
			<b>只读预演 · {{ outcomes[preview.outcome] }} → {{ stateName(model, preview.to) }}</b>
			<p>{{ preview.message }}</p>
			<DecisionTrace :model="model" :decision="preview" :trigger="entry.trigger" />
		</div>
		<ElAlert v-if="issue" type="error" :title="issue" />
		<template #footer
			><ElButton @click="registering = false">取消</ElButton
			><ElButton
				v-if="model?.formatVersion && !preview"
				:disabled="!entry.eventId || !entry.trigger || !entry.evidence"
				type="primary"
				:loading="busy"
				@click="previewEntry"
				>{{ entry.receiptSeq ? "按当前状态预演" : "预演登记" }}</ElButton
			>
			<ElButton
				v-else
				:disabled="!entry.eventId || !entry.trigger || !entry.evidence"
				type="primary"
				:loading="busy"
				@click="register"
				>{{ entry.receiptSeq ? "确认处理" : "确认登记" }}</ElButton
			></template
		>
	</ElDialog>
</template>
