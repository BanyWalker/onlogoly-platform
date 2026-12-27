<script setup lang="ts">
import { computed, ref, onMounted, onBeforeUnmount, watch, nextTick } from "vue";
import { onBeforeRouteLeave, useRoute } from "vue-router";
import { ElMessage, ElMessageBox } from "element-plus";
import { eventApi } from "../event-modeling/api";
import type { Capabilities } from "../event-modeling/types";
import { flowApi } from "./api";
import { expandTemplate } from "./upgrade";
import DefinitionEditor from "./DefinitionEditor.vue";
import AcceptanceCases from "./AcceptanceCases.vue";
import ActivityLedger from "./ActivityLedger.vue";
import { asModel, clone, download, emptyModel, time, type Catalog, type Model, type Flow, type Report } from "./model";
import "./state-flow.css";
const route = useRoute();
const catalog = ref<Catalog>({ flows: [], runs: [], examples: [], warnings: [] });
function upgrade() {
	try {
		draft.value = expandTemplate(draft.value);
		page.value = "graph";
		ElMessage.success("已展开为字段、计算和条件。请核对原有固定值、精度、超量处理及案例，保存前不会生效。");
	} catch (e) {
		ElMessage.error((e as Error).message);
	}
}
const caps = ref<Capabilities>(),
	busy = ref(false),
	error = ref(""),
	filter = ref(""),
	page = ref("graph");
const ledger = ref(route.query.view === "ledger");
const current = ref<Flow>(),
	example = ref(-1),
	draft = ref(emptyModel()),
	baseline = ref(""),
	report = ref<Report>();
const editor = ref<InstanceType<typeof DefinitionEditor>>(),
	file = ref<HTMLInputElement>();
const dirty = computed(() => baseline.value !== "" && baseline.value !== JSON.stringify(draft.value));
const writable = computed(() => !!caps.value?.canModel && !busy.value);
const approved = computed(() => !dirty.value && !!current.value?.review);
const tabs = [
	["graph", "流转图"],
	["events", "事件与动作"],
	["cases", "案例验收"],
	["versions", "签认与版本"]
] as const;
const listed = computed(() => catalog.value.flows.filter(f => matches(f.draft)));
const matches = (m: Model) => (m.name + " " + m.code + " " + m.scope).toLowerCase().includes(filter.value.trim().toLowerCase());
async function run(action: () => Promise<void>) {
	if (busy.value) return;
	error.value = "";
	busy.value = true;
	try {
		await action();
	} catch (e) {
		error.value = (e as Error).message;
	} finally {
		busy.value = false;
	}
}
function load(model: Model, flow?: Flow, i = -1, tab = "graph") {
	current.value = flow;
	example.value = i;
	draft.value = clone(model);
	baseline.value = JSON.stringify(draft.value);
	report.value = undefined;
	page.value = tab;
	error.value = "";
}
function first() {
	const sampleIndex = catalog.value.examples.findIndex(m => m.code === route.query.sample);
	if (sampleIndex >= 0) return load(catalog.value.examples[sampleIndex]!, undefined, sampleIndex);
	const flow = catalog.value.flows.find(f => f.id === route.query.flow) ?? catalog.value.flows[0],
		sample = catalog.value.examples[0];
	if (flow) load(flow.draft, flow);
	else load(sample ?? emptyModel(), undefined, sample ? 0 : -1);
}
async function confirmLeave() {
	if (busy.value) return false;
	if (!dirty.value) return true;
	try {
		await ElMessageBox.confirm("离开会放弃尚未保存的修改。", "未保存的草稿", {
			confirmButtonText: "放弃修改",
			cancelButtonText: "继续编辑"
		});
		return true;
	} catch {
		return false;
	}
}
function refresh(initial = false) {
	void run(async () => {
		const [data, permissions] = await Promise.all([flowApi.catalog(), eventApi.capabilities()]);
		caps.value = permissions;
		catalog.value = data;
		if (initial) first();
		else if (current.value) {
			const f = data.flows.find(f => f.id === current.value?.id);
			if (f && f.revision !== current.value.revision) load(f.draft, f);
			if (!f) first();
		}
	});
}
async function choose(model: Model, flow?: Flow, i = -1) {
	if (await confirmLeave()) load(model, flow, i);
}
async function create() {
	if (!(await confirmLeave())) return;
	load(emptyModel());
	await nextTick();
	editor.value?.open("基本信息");
}
async function changeArea(target: boolean) {
	if (ledger.value === target || !(await confirmLeave())) return;
	if (dirty.value) load(JSON.parse(baseline.value), current.value, example.value);
	ledger.value = target;
	if (target) refresh();
}
async function imported() {
	const source = file.value?.files?.[0];
	if (!source) return;
	file.value!.value = "";
	if (!(await confirmLeave())) return;
	void run(async () => {
		const model = asModel(JSON.parse(await source.text()));
		load(model);
		ElMessage.success("已读取到未保存草稿，请核对代码与案例");
	});
}
function replace(flow: Flow, tab: string) {
	const index = catalog.value.flows.findIndex(f => f.id === flow.id);
	if (index < 0) catalog.value.flows.unshift(flow);
	else catalog.value.flows[index] = flow;
	load(flow.draft, flow, -1, tab);
}
function save() {
	void run(async () => {
		replace(await flowApi.save(draft.value, current.value), page.value);
		ElMessage.success("已保存到工作空间");
	});
}
function check() {
	page.value = "cases";
	void run(async () => {
		report.value = await flowApi.check(draft.value);
	});
}
async function approve(publish: boolean) {
	if (!current.value || dirty.value) return;
	try {
		await ElMessageBox.confirm(
			publish ? "将固定当前定义、事件、动作及验收结果。既有活动仍使用原修订。" : "确认已核对本次定义、案例输入及实测结果？",
			publish ? "发布流转方案" : "签认定义与案例",
			{ confirmButtonText: "确定", cancelButtonText: "取消" }
		);
	} catch {
		return;
	}
	void run(async () => {
		replace(await flowApi.approve(current.value!, publish), "versions");
		ElMessage.success(publish ? "已发布，可发起独立活动" : "已签认当前草稿");
	});
}
async function remove() {
	if (!current.value) return;
	try {
		await ElMessageBox.confirm("删除此未发布草稿及未保存的修改？", "删除草稿", {
			confirmButtonText: "确定",
			cancelButtonText: "取消"
		});
	} catch {
		return;
	}
	void run(async () => {
		await flowApi.remove(current.value!);
		catalog.value.flows = catalog.value.flows.filter(f => f.id !== current.value!.id);
		first();
	});
}
function protect(e: BeforeUnloadEvent) {
	if (dirty.value) {
		e.preventDefault();
		e.returnValue = "";
	}
}
watch(draft, () => (report.value = undefined), { deep: true });
onMounted(() => {
	refresh(true);
	window.addEventListener("beforeunload", protect);
});
onBeforeUnmount(() => window.removeEventListener("beforeunload", protect));
onBeforeRouteLeave(confirmLeave);
</script>
<template>
	<div v-loading="busy" class="sf-page ctff-content-page">
		<header class="ctff-page-heading">
			<div>
				<h1>状态流转</h1>
				<p>独立管理生命周期，不改写对象或实例</p>
			</div>
			<div class="sf-actions">
				<div class="sf-switch">
					<button :class="{ on: !ledger }" @click="changeArea(false)">流转设计</button
					><button :class="{ on: ledger }" @click="changeArea(true)">活动台账 · {{ catalog.runs.length }}</button>
				</div>
				<RouterLink to="/event-modeling">事件与状态建模 ↗</RouterLink>
			</div>
		</header>
		<ElAlert v-if="error" :title="error" type="error" @close="error = ''" />
		<ElAlert v-for="w in catalog.warnings" :key="w" :title="w" type="warning" />
		<ActivityLedger
			v-if="ledger"
			:catalog="catalog"
			:caps="caps"
			:preferred="current?.id"
			@reload="refresh()"
			@design="changeArea(false)"
		/>
		<div v-else class="sf-layout">
			<aside>
				<div class="sf-row">
					<b>流转方案</b><ElButton type="primary" plain size="small" :disabled="!writable" @click="create">＋ 新建</ElButton>
				</div>
				<ElInput v-model="filter" clearable placeholder="搜索名称、代码或范围" />
				<div class="sf-row">
					<small>工作空间 · {{ listed.length }}</small
					><ElButton link :disabled="!writable" @click="file?.click()">导入 JSON</ElButton>
				</div>
				<input ref="file" hidden type="file" accept=".json" @change="imported" />
				<button
					v-for="f in listed"
					:key="f.id"
					class="sf-option"
					:class="{ selected: current?.id === f.id }"
					@click="choose(f.draft, f)"
				>
					<b>{{ f.draft.name }}</b
					><small>{{ f.publications.length ? "已发布 r" + f.publications.length : "草稿" }} · {{ f.draft.code }}</small>
				</button>
				<p v-if="!listed.length">{{ filter ? "没有匹配的方案" : "可从下方示例另存为草稿" }}</p>
				<div class="sf-row"><small>参考示例 · 仅预览和试跑</small></div>
				<template v-for="(m, i) in catalog.examples" :key="i">
					<button v-if="matches(m)" class="sf-option" :class="{ selected: example === i }" @click="choose(m, undefined, i)">
						<b>{{ m.name }}</b
						><small>{{ m.states.length }} 个状态 · {{ m.triggers.length }} 项触发 · {{ m.cases.length }} 个案例</small>
					</button>
				</template>
			</aside>
			<main>
				<div class="sf-row">
					<div>
						<h2>
							{{ draft.name || "未命名方案" }}
							<ElTag size="small" :type="dirty ? 'warning' : approved ? 'success' : 'info'">{{
								dirty
									? "有未保存修改"
									: example >= 0
										? "示例"
										: !current
											? "未保存"
											: approved
												? "已签认"
												: "草稿 r" + current.revision
							}}</ElTag>
						</h2>
						<small
							>{{ draft.code || "代码待配置" }} · {{ draft.owner || "责任人待配置"
							}}{{ draft.unit ? " · 单位 " + draft.unit : "" }}</small
						>
					</div>
					<div class="sf-actions">
						<ElButton
							:disabled="!writable || !draft.formatVersion"
							@click="
								page = 'graph';
								nextTick(() => editor?.open('基本信息'));
							"
							>基本信息</ElButton
						>
						<ElButton @click="download(draft, draft.code || 'flow')">导出</ElButton>
						<ElButton @click="check">检查并试跑</ElButton>
						<ElButton type="primary" :disabled="!writable || !draft.formatVersion || (!!current && !dirty)" @click="save">{{
							example >= 0 ? "另存为草稿" : "保存草稿"
						}}</ElButton>
					</div>
				</div>
				<p>{{ draft.dimension ? draft.dimension + " · " : "" }}{{ draft.scope }} {{ draft.goal }}</p>
				<div v-if="!draft.formatVersion" class="sf-note">
					旧版定义仅供查看和回放。转换会建立未保存的通用草稿，已有活动保持原版本。<ElButton :disabled="!writable" @click="upgrade"
						>转换为通用草稿</ElButton
					>
				</div>
				<nav class="sf-tabs">
					<button v-for="[key, label] in tabs" :key="key" :class="{ active: key === page }" @click="page = key">
						{{ label }}
					</button>
				</nav>
				<DefinitionEditor
					v-if="page === 'graph' || page === 'events'"
					ref="editor"
					v-model="draft"
					:page="page"
					:rules="catalog.rules ?? []"
					:flows="catalog.flows"
					:editable="writable && !!draft.formatVersion"
					:fixed="!!current?.publications.length"
				/>
				<AcceptanceCases
					v-else-if="page === 'cases'"
					v-model="draft"
					:report="report"
					:editable="writable && !!draft.formatVersion"
					@check="check"
				/>
				<template v-else>
					<div class="sf-row">
						<b>当前草稿</b
						><ElButton v-if="current && !current.publications.length" link type="danger" :disabled="!writable" @click="remove"
							>删除草稿</ElButton
						>
					</div>
					<p v-if="!current || dirty" class="sf-note">请先保存草稿，再检查案例并完成签认。</p>
					<template v-else>
						<p>{{ current.updatedBy }} · {{ time(current.updatedAt) }} · 草稿修订 {{ current.revision }}</p>
						<p v-if="approved">签认人 {{ current.review?.actor }} · {{ time(current.review!.at) }}</p>
						<p v-else>{{ report?.passed ? "全部案例符合预期，可签认当前定义。" : "请先运行全部案例并查看实测结果。" }}</p>
						<div class="sf-actions">
							<ElButton @click="check">运行案例</ElButton>
							<ElButton
								:disabled="!draft.formatVersion || !report?.passed || !caps?.canReview || approved"
								@click="approve(false)"
								>签认定义与案例</ElButton
							>
							<ElButton
								type="primary"
								:disabled="
									!writable || !draft.formatVersion || !approved || current.review?.digest === current.publications.at(-1)?.digest
								"
								@click="approve(true)"
								>发布修订</ElButton
							>
						</div>
					</template>
					<div class="sf-row">
						<b>发布历史</b
						><ElButton v-if="current?.publications.length" type="primary" plain @click="changeArea(true)">进入活动台账</ElButton>
					</div>
					<article v-for="v in [...(current?.publications ?? [])].reverse()" :key="v.revision" class="sf-item">
						<div class="sf-row">
							<b>r{{ v.revision }} · {{ v.definition.name }}</b
							><ElButton link type="primary" @click="download(v.definition, v.definition.code + '-r' + v.revision)"
								>导出定义</ElButton
							>
						</div>
						<p>签认 {{ v.review.actor }} · 发布 {{ v.actor }} · {{ time(v.at) }} · 通过 {{ v.report.results.length }} 个案例</p>
						<details>
							<summary>查看定义和实测记录</summary>
							<pre>{{ JSON.stringify(v, null, 2) }}</pre>
						</details>
					</article>
					<ElEmpty v-if="!current?.publications.length" :image-size="64" description="暂无发布修订" />
				</template>
			</main>
		</div>
	</div>
</template>
