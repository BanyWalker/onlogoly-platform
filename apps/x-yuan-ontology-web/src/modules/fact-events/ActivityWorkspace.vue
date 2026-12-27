<script setup lang="ts">
import { computed, onMounted, ref, watch } from "vue";
import { useRoute } from "vue-router";
import { ElMessage } from "element-plus";
import { factApi } from "../object-fact/api";
import { useObjectFactStore } from "../object-fact/store";
import type { FactSummary } from "../object-fact/types";
import { eventApi } from "../event-modeling/api";
import type { EventResource } from "../event-modeling/types";
import { triggers, type Activity, type ActivitySummary } from "./activity";

const store = useObjectFactStore();
const route = useRoute();
const filter = ref(String(route.query.instanceId ?? ""));
const busy = ref(false),
	error = ref(""),
	writable = ref(false);
const list = ref<ActivitySummary[]>([]),
	active = ref<Activity>(),
	resources = ref<EventResource[]>([]);
const instances = ref<FactSummary[]>([]),
	revision = ref(0);
const creating = ref(false);
const machineId = ref(""),
	subject = ref(""),
	goal = ref(""),
	activityId = ref("");
const participants = ref<string[]>([]),
	target = ref<number>();
const started = ref(new Date()),
	occurred = ref(new Date());
const eventId = ref(""),
	trigger = ref(0);
const values = ref<Record<string, string | number | boolean | Date | undefined>>({});
const machines = computed(() =>
	resources.value
		.filter(r => r.kind === "STATE_MACHINE")
		.flatMap(r => r.publications.map(p => ({ ...p, key: r.resourceKey, id: r.resourceKey + "/" + p.revision })))
);
const selected = computed(() => machines.value.find(m => m.id === machineId.value));
const measured = computed(() => selected.value?.payload.transitions?.some(t => t.guard !== "NONE"));
const subjects = computed(() => instances.value.filter(i => i.objectTypeRef === selected.value?.payload.objectTypeRef));
const machine = computed(
	() => machines.value.find(m => m.key === active.value?.machineKey && m.revision === active.value?.machineRevision)?.payload
);
const options = computed(() => triggers(machine.value, active.value?.state ?? ""));
const current = computed(() => options.value[trigger.value]);
const definition = computed(
	() =>
		resources.value
			.find(r => r.resourceKey === current.value?.eventResourceKey)
			?.publications.find(p => p.revision === current.value?.eventRevision)?.payload
);
const request = computed(() => current.value?.triggerKind === "REQUEST");
const source = computed(() => (request.value ? "REQUEST" : (definition.value?.source ?? "").trim()));
const paths = computed(() =>
	machine.value?.transitions?.filter(t =>
		t.from === active.value?.state && t.triggerCode === current.value?.triggerCode && t.triggerKind === current.value?.triggerKind
	) ?? []
);
const fields = computed(() =>
	request.value ? [] : (definition.value?.fields ?? []).filter(f => !["activityId", "eventId", "occurredAt"].includes(f.name))
);
const names = computed(() => new Map(instances.value.map(n => [n.instanceId, n.displayName])));
function stateLabel(code: string) {
	return machine.value?.states?.find(s => s.code === code)?.label || code;
}
function resetStep() {
	trigger.value = 0;
	occurred.value = new Date();
	eventId.value = "";
	values.value = {};
}
async function run(work: () => Promise<void>) {
	if (busy.value) return;
	busy.value = true;
	error.value = "";
	try {
		await work();
	} catch (e) {
		error.value = (e as Error).message;
	} finally {
		busy.value = false;
	}
}
async function refresh() {
	await run(async () => {
		const caps = await eventApi.capabilities();
		if (!caps.liveRuntimeAvailable) throw new Error("正式活动服务不可用，请检查后端版本和工作空间。联调沙盘可独立使用。");
		writable.value = caps.canModel && store.writable;
		const [results, definitions] = await Promise.all([factApi.activities(filter.value), eventApi.list()]);
		list.value = results.items.reverse();
		revision.value = results.revision;
		resources.value = definitions.items;
		const rows: FactSummary[] = [];
		for (let page = 1; ; page++) {
			const result = await factApi.list({ page, pageSize: 1000 });
			if (result.revision !== revision.value) throw new Error("实例已更新，请刷新后重试");
			rows.push(...result.items);
			if (!result.items.length || rows.length >= result.total) break;
		}
		instances.value = rows;
		const id = list.value.find(a => a.activityId === active.value?.activityId)?.activityId ?? list.value[0]?.activityId;
		active.value = id ? await factApi.activity(id) : undefined;
		resetStep();
	});
}
function prepare() {
	activityId.value = crypto.randomUUID();
	goal.value = "";
	started.value = new Date();
	target.value = undefined;
	participants.value = [];
	const preferred = instances.value.find(i => i.instanceId === filter.value);
	machineId.value =
		([...machines.value].reverse().find(m => m.payload.objectTypeRef === preferred?.objectTypeRef) ?? machines.value.at(-1))?.id ?? "";
	subject.value = subjects.value.find(n => n.instanceId === filter.value)?.instanceId ?? "";
	creating.value = true;
	error.value = "";
}
function select(id: string) {
	void run(async () => {
		active.value = await factApi.activity(id);
		revision.value = active.value.revision;
		resetStep();
	});
}
function show(result: Activity) {
	active.value = result;
	revision.value = result.revision;
	list.value = [result, ...list.value.filter(a => a.activityId !== result.activityId)];
	resetStep();
}
function start() {
	void run(async () => {
		const m = selected.value;
		if (!m || !started.value) return;
		const result = await factApi.startActivity(
			{
				activityId: activityId.value,
				machineKey: m.key,
				machineRevision: m.revision,
				instanceId: subject.value,
				participantIds: participants.value,
				goal: goal.value,
				occurredAt: started.value.toISOString(),
				target: measured.value ? target.value : undefined
			},
			store.role,
			revision.value
		);
		if (filter.value && result.instanceId !== filter.value && !result.participantIds.includes(filter.value)) {
			filter.value = "";
			list.value = (await factApi.activities()).items.reverse();
		}
		show(result);
		creating.value = false;
		ElMessage.success("活动已发起，实例初态已确认");
	});
}
function submit() {
	void run(async () => {
		const a = active.value,
			t = current.value;
		if (!a || !t || !occurred.value) return;
		const payload = Object.fromEntries(
			fields.value.map(f => [f.name, values.value[f.name]]).filter(([, v]) => v !== undefined && v !== "" && v !== null)
		);
		const result = await factApi.registerEvent(
			a.activityId,
			{
				eventId: eventId.value,
				source: source.value,
				triggerKind: t.triggerKind,
				triggerCode: t.triggerCode,
				occurredAt: occurred.value.toISOString(),
				payload
			},
			store.role,
			a.revision
		);
		show(result);
		ElMessage.success(result.duplicate ? "已登记过此事件，进度未重复累计" : "活动和实例状态已保存");
	});
}
watch(trigger, () => {
	values.value = {};
});
onMounted(refresh);
</script>

<template>
	<div v-loading="busy" class="activities">
		<div class="ev-section-head">
			<div class="ev-actions">
				<h2>活动记录 · {{ list.length }}</h2>
				<ElTag
					v-if="filter"
					closable
					@close="
						filter = '';
						refresh();
					"
					>{{ names.get(filter) || filter }}</ElTag
				>
			</div>
			<div class="ev-actions">
				<ElButton @click="refresh">刷新</ElButton>
				<ElButton type="primary" :disabled="!writable || !machines.length" @click="prepare">发起活动</ElButton>
			</div>
		</div>
		<ElAlert v-if="error && !creating" :title="error" type="error" :closable="false" />
		<ElEmpty
			v-if="!list.length && !busy && !error"
			:description="machines.length ? '还没有活动记录，选择主体实例发起活动' : '先发布状态机，再为主体实例发起活动'"
		>
			<RouterLink v-if="!machines.length" to="/event-modeling">前往事件与状态建模</RouterLink>
		</ElEmpty>
		<div v-if="list.length" class="activity-grid">
			<aside>
				<button
					v-for="a in list"
					:key="a.activityId"
					class="ev-resource"
					:class="{ selected: a.activityId === active?.activityId }"
					@click="select(a.activityId)"
				>
					<strong>{{ a.goal }}</strong>
					<span>{{ a.subjectName }} · {{ a.state }}{{ a.archived ? " · 已归档" : "" }}</span>
					<code>{{ a.activityId }}</code>
				</button>
			</aside>
			<main v-if="active">
				<div class="ev-section-head">
					<div>
						<h2>{{ active.goal }}</h2>
						<p>{{ active.subjectName }} · {{ active.instanceId }} · {{ active.machineName }} r{{ active.machineRevision }}</p>
					</div>
					<ElTag :type="active.terminal ? 'success' : 'primary'">{{ stateLabel(active.state) }}</ElTag>
				</div>
				<p>参与方 · {{ active.participantIds.map(id => names.get(id) || id).join("、") || "未指定" }}</p>
				<div v-if="active.target" class="progress">
					<strong>累计 {{ active.completed }} / {{ active.target }}</strong>
					<ElProgress :percentage="Math.round((active.completed / active.target) * 10000) / 100" />
				</div>
				<section v-if="!active.terminal && writable && options.length">
					<h3>登记活动步骤</h3>
					<div class="ev-form-grid">
						<label
							>触发
							<ElSelect v-model="trigger" aria-label="触发">
								<ElOption
									v-for="(t, i) in options"
									:key="i"
									:value="i"
									:label="(t.triggerKind === 'REQUEST' ? '操作请求' : '来源事件') + ' · ' + t.triggerCode"
								/>
							</ElSelect>
						</label>
						<label>发生时间<ElDatePicker v-model="occurred" type="datetime" :clearable="false" /></label>
						<label>{{ request ? "请求标识" : "事件标识" }}<ElInput v-model.trim="eventId" placeholder="同一来源内唯一" /></label>
						<label>来源<ElInput :model-value="source" readonly /></label>
						<label v-for="f in fields" :key="f.name"
							>{{ f.label || f.name }}{{ f.required || f.name === current?.quantityField ? " *" : "" }}
							<ElInputNumber v-if="f.type === 'Number'" v-model="values[f.name]" :controls="false" :aria-label="f.name" />
							<ElDatePicker v-else-if="f.type === 'DateTime'" v-model="values[f.name]" type="datetime" />
							<ElSelect v-else-if="f.type === 'Boolean'" v-model="values[f.name]" clearable
								><ElOption label="是" :value="true" /><ElOption label="否" :value="false"
							/></ElSelect>
							<ElInput v-else v-model="values[f.name]" />
						</label>
					</div>
					<div class="ev-notice">
						<div v-if="request">只按请求路径更新活动与实例状态，不调用外部服务。</div>
						<div v-else>{{ definition?.name }} r{{ current?.eventRevision }} · 同一来源和标识仅登记一次。{{ definition?.evidencePolicy }}</div>
						<div v-for="p in paths" :key="p.id">
							{{ p.guard === "BELOW_TARGET" ? "累计低于目标" : p.guard === "TARGET_REACHED" ? "累计达到目标" : "满足触发条件" }}
							→ {{ stateLabel(p.to) }} · {{ p.name }}
						</div>
					</div>
					<ElButton type="primary" :disabled="!eventId || !source || !occurred" @click="submit">{{
						request ? "登记请求" : "登记事件"
					}}</ElButton>
				</section>
				<p v-else-if="!active.terminal && !options.length">当前状态没有可用的转换路径。</p>
				<section>
					<h3>状态历史 · {{ active.steps.length }} 次触发</h3>
					<ElTimeline>
						<ElTimelineItem :timestamp="new Date(active.startedAt).toLocaleString()" placement="top">
							发起活动 · {{ stateLabel(active.initialState) }} · {{ active.startedBy }}
						</ElTimelineItem>
						<ElTimelineItem
							v-for="step in active.steps"
							:key="step.operationId"
							type="primary"
							:timestamp="new Date(step.occurredAt).toLocaleString()"
							placement="top"
						>
							<strong>{{ stateLabel(step.from) }} → {{ stateLabel(step.to) }}</strong>
							<span v-if="step.quantity != null"> +{{ step.quantity }} · 累计 {{ step.completed }}</span>
							<p>
								{{ step.source }} · {{ step.triggerCode }}{{ step.eventRevision ? " r" + step.eventRevision : "" }} ·
								{{ step.eventId }}
							</p>
							<details>
								<summary>查看依据</summary>
								<p>{{ step.actor }} · {{ step.recordedAt }} · {{ step.transitionId }} · {{ step.operationId }}</p>
								<code>{{ JSON.stringify(step.payload) }}</code>
							</details>
						</ElTimelineItem>
					</ElTimeline>
				</section>
			</main>
		</div>
		<ElDialog
			v-model="creating"
			title="发起正式活动"
			class="ev-create-dialog ev-page"
			width="min(620px,94vw)"
			:close-on-click-modal="false"
			append-to-body
		>
			<div class="ev-form-grid">
				<label class="wide"
					>已发布状态机
					<ElSelect v-model="machineId" filterable @change="subject = ''">
						<ElOption
							v-for="m in machines"
							:key="m.id"
							:value="m.id"
							:label="m.payload.name + ' · ' + m.payload.code + ' r' + m.revision"
						/>
					</ElSelect>
				</label>
				<label class="wide"
					>主体实例
					<ElSelect
						v-model="subject"
						filterable
						placeholder="选择与状态机类型一致的实例"
						no-data-text="暂无匹配实例，请先在实例建模中创建"
					>
						<ElOption
							v-for="n in subjects"
							:key="n.instanceId"
							:value="n.instanceId"
							:label="n.displayName + ' · ' + n.instanceId"
						/>
					</ElSelect>
				</label>
				<label class="wide"
					>参与方<ElSelect v-model="participants" filterable multiple placeholder="可选择多个实例">
						<ElOption
							v-for="n in instances"
							:key="n.instanceId"
							:value="n.instanceId"
							:label="n.displayName + ' · ' + n.instanceId"
						/> </ElSelect
				></label>
				<label class="wide">活动目标<ElInput v-model.trim="goal" placeholder="本次活动要完成什么" maxlength="512" /></label>
				<label>开始时间<ElDatePicker v-model="started" type="datetime" :clearable="false" /></label>
				<label v-if="measured">目标量<ElInputNumber v-model="target" :controls="false" :min="0" /></label>
				<label class="wide">活动标识<ElInput v-model.trim="activityId" /></label>
			</div>
			<ElAlert v-if="error" :title="error" type="error" :closable="false" />
			<p>发起后将写入主体实例的初态，后续状态仅通过已发布的转换更新。</p>
			<template #footer>
				<ElButton @click="creating = false">取消</ElButton>
				<ElButton
					type="primary"
					:loading="busy"
					:disabled="!activityId || !subject || !goal || !started || (measured && !target)"
					@click="start"
					>确认发起</ElButton
				>
			</template>
		</ElDialog>
	</div>
</template>

<style scoped>
.activities {
	padding: var(--page-gutter);
	overflow: auto;
	overflow-wrap: anywhere;
}

.activity-grid {
	display: grid;
	grid-template-columns: minmax(200px, 25%) minmax(0, 1fr);
	gap: var(--page-gutter);
}

main {
	padding: var(--page-gutter);
	border: var(--page-line);
	border-radius: 8px;
}

section {
	padding-top: 18px;
	margin-top: 18px;
	border-top: var(--page-line);
}

section h3,
.progress {
	margin: 0 0 16px;
}

.progress {
	margin-top: 12px;
}

summary {
	color: var(--el-color-primary);
	cursor: pointer;
}

.ev-form-grid :deep(.el-input-number),
.ev-form-grid :deep(.el-date-editor) {
	width: 100%;
}

@media (width <= 780px) {
	.activity-grid,
	.ev-form-grid {
		grid-template-columns: minmax(0, 1fr);
	}

	aside {
		max-height: 160px;
		overflow: auto;
	}
}
</style>
