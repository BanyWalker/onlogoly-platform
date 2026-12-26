<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import { onBeforeRouteLeave, useRoute } from "vue-router";
import { ElDialog, ElMessage, ElMessageBox } from "element-plus";
import BusinessFlow from "./BusinessFlow.vue";
import { eventApi, newOperationKey } from "./api";
import type { BusinessCase, Capabilities, Definition, EventResource, ModelObject, Transition } from "./types";
import { enumValueCode, enumValueMeaning } from "../object-model/enum-values";
import "./event-modeling.css";

const route = useRoute();
const view = ref("flow");
const section = ref("definition");
const busy = ref(false);
const error = ref("");
const resources = ref<EventResource[]>([]);
const objects = ref<ModelObject[]>([]);
const caps = ref<Capabilities>();
const current = ref<EventResource>();
const payload = ref<Definition>(blank("EVENT_TYPE"));
const cases = ref<BusinessCase[]>([]);
const baseline = ref("");
const search = ref("");
const stateFilter = ref("all");
const transitionId = ref("");
const createDialog = ref(false);
const createKind = ref("EVENT_TYPE");
const createName = ref("");
const createKey = ref(newOperationKey());
const publishKey = ref("");
const publishRevision = ref(0);
const raw = ref("");
const rawMode = ref(false);
const rawBaseline = ref("");
const snapshot = () => JSON.stringify({ payload: payload.value, cases: cases.value });
const dirty = computed(
	() => current.value && (snapshot() !== baseline.value || (rawMode.value && raw.value !== rawBaseline.value))
);
const listed = computed(() =>
	resources.value.filter(
		item =>
			item.kind === (view.value === "events" ? "EVENT_TYPE" : "STATE_MACHINE") &&
			`${item.payload?.name} ${item.payload?.code}`.toLowerCase().includes(search.value.toLowerCase()) &&
			(stateFilter.value === "all" ||
				(stateFilter.value === "published" ? item.publications.length > 0 : item.publications.length === 0))
	)
);
const selectedObject = computed(() => objects.value.find(item => item.id === payload.value.objectTypeRef));
const attributes = computed(
	() =>
		selectedObject.value?.attributes.filter(item => item.dataType === "Enumeration" && (item.cardinality?.max ?? 1) === 1) ?? []
);
const transition = computed(() => payload.value.transitions?.find(item => item.id === transitionId.value));
const publishedEvents = computed(() =>
	resources.value.filter(item => item.kind === "EVENT_TYPE" && item.publications.length > 0)
);
const latestReport = computed(() => current.value?.reports.at(-1));
const quantityFields = computed(() => publishedEvents.value
	.find(item => item.resourceKey === transition.value?.eventResourceKey)?.publications
	.find(p => p.revision === transition.value?.eventRevision)?.payload.fields?.filter(f => f.type === "Number") ?? []);
const canEdit = computed(() => caps.value?.canModel && !busy.value);
const stateOptions = computed(() => attributes.value.find(item => item.id === payload.value.attributeId)?.allowedValues ?? []);
function protectUnload(event: BeforeUnloadEvent) {
	if (dirty.value) {
		event.preventDefault();
		event.returnValue = "";
	}
}
onMounted(() => window.addEventListener("beforeunload", protectUnload));
onBeforeUnmount(() => window.removeEventListener("beforeunload", protectUnload));

function blank(kind: string): Definition {
	return {
		name: "",
		code: "",
		description: "",
		owner: "",
		objectTypeRef: "",
		...(kind === "EVENT_TYPE"
			? { source: "", fields: [] }
			: { mode: "MANAGED", attributeId: "", dimensionCode: "", states: [], transitions: [] })
	};
}
function message(reason: unknown) {
	return reason instanceof Error ? reason.message : String(reason);
}
async function run(action: () => Promise<void>) {
	busy.value = true;
	error.value = "";
	try {
		await action();
	} catch (reason) {
		error.value = message(reason);
	} finally {
		busy.value = false;
	}
}
function apply(resource: EventResource) {
	current.value = resource;
	const p = resource.payload;
	const compatible =
		!!p &&
		typeof p === "object" &&
		!Array.isArray(p) &&
		["fields", "states", "transitions"].every(
			key =>
				p[key] === undefined ||
				(Array.isArray(p[key]) && (p[key] as unknown[]).every(value => !!value && typeof value === "object"))
		);
	payload.value = compatible ? structuredClone(p) : blank(resource.kind);
	cases.value = structuredClone(resource.cases);
	baseline.value = snapshot();
	raw.value = JSON.stringify(p, null, 2);
	rawBaseline.value = raw.value;
	rawMode.value = !compatible;
	transitionId.value = payload.value.transitions?.[0]?.id ?? "";
}
async function refreshList() {
	resources.value = (await eventApi.list()).items;
}
async function confirmLeave() {
	if (!dirty.value) return true;
	try {
		await ElMessageBox.confirm("当前定义有未保存的修改，离开将放弃这些修改。", "离开编辑", {
			confirmButtonText: "放弃修改",
			cancelButtonText: "继续编辑",
			type: "warning"
		});
		return true;
	} catch {
		return false;
	}
}
async function select(item: EventResource) {
	if (!(await confirmLeave())) return;
	await run(async () => {
		apply(await eventApi.bundle(item.resourceKey));
		section.value = "definition";
	});
}
async function changeView(target: string | number) {
	const next = String(target);
	if (next === view.value) return;
	view.value = next;
	current.value = undefined;
	search.value = "";
	section.value = "definition";
	const item = listed.value[0];
	if (item) await select(item);
}
async function beforeViewChange() {
	return !busy.value && (await confirmLeave());
}
function changeSection(target: string | number) {
	const next = String(target);
	section.value = next;
	if (next === "json" && !rawMode.value) {
		raw.value = JSON.stringify(payload.value, null, 2);
		rawMode.value = true;
	}
}
async function create() {
	await run(async () => {
		const draft = blank(createKind.value);
		draft.name = createName.value;
		if (route.query.objectType) draft.objectTypeRef = String(route.query.objectType);
		const resource = await eventApi.create(createKind.value, draft, createKey.value);
		createDialog.value = false;
		createKey.value = newOperationKey();
		view.value = createKind.value === "EVENT_TYPE" ? "events" : "machines";
		apply(resource);
		await refreshList();
	});
}
async function save() {
	await run(async () => {
		if (!current.value) return;
		const value = rawMode.value ? JSON.parse(raw.value) : payload.value;
		apply(await eventApi.save(current.value, value, cases.value));
		await refreshList();
		ElMessage.success("草稿已保存");
	});
}
async function review() {
	await run(async () => {
		if (!current.value) return;
		apply(await eventApi.review(current.value));
		await refreshList();
		ElMessage.success("当前语义与案例已签认");
	});
}
async function publish() {
	await run(async () => {
		if (!current.value) return;
		if (!publishKey.value || publishRevision.value !== current.value.revision) {
			publishKey.value = newOperationKey();
			publishRevision.value = current.value.revision;
		}
		const result = await eventApi.publish(current.value, publishKey.value);
		apply(await eventApi.bundle(current.value.resourceKey));
		await refreshList();
		section.value = result.state === "PUBLISHED" ? "versions" : "report";
		if (result.state === "PUBLISHED") ElMessage.success("已生成不可变发布修订");
	});
}
async function remove() {
	try {
		await ElMessageBox.confirm("删除当前未发布定义？", "删除草稿", {
			type: "warning",
			confirmButtonText: "删除",
			cancelButtonText: "取消"
		});
	} catch {
		return;
	}
	await run(async () => {
		if (!current.value) return;
		await eventApi.remove(current.value);
		current.value = undefined;
		await refreshList();
	});
}
function chooseObject() {
	if (current.value?.kind === "STATE_MACHINE") {
		payload.value.attributeId = "";
		payload.value.states = [];
		payload.value.transitions = [];
	}
}
function chooseAttribute() {
	const attribute = attributes.value.find(item => item.id === payload.value.attributeId);
	payload.value.states = (attribute?.allowedValues ?? []).map((item, index) => ({
		code: enumValueCode(item),
		label: enumValueMeaning(item) || enumValueCode(item),
		initial: index === 0,
		final: false
	}));
	payload.value.transitions = [];
}
function addTransition() {
	const item: Transition = {
		id: crypto.randomUUID(),
		name: "新转换",
		from: payload.value.states?.[0]?.code ?? "",
		to: payload.value.states?.[1]?.code ?? "",
		triggerKind: payload.value.mode === "OBSERVED" ? "EVENT" : "REQUEST",
		triggerCode: "",
		guard: "NONE"
	};
	payload.value.transitions ??= [];
	payload.value.transitions.push(item);
	transitionId.value = item.id;
}
function toggleState(code: string) {
	payload.value.states ??= [];
	const index = payload.value.states.findIndex(item => item.code === code);
	if (index >= 0) payload.value.states.splice(index, 1);
	else {
		const option = stateOptions.value.find(item => enumValueCode(item) === code);
		if (option)
			payload.value.states.push({
				code,
				label: enumValueMeaning(option) || code,
				initial: false,
				final: false
			});
	}
}
function setEvent() {
	if (!transition.value) return;
	const event = publishedEvents.value.find(item => item.resourceKey === transition.value?.eventResourceKey);
	const publication = event?.publications.find(item => item.revision === Number(transition.value?.eventRevision));
	if (publication) transition.value.triggerCode = publication.payload.code;
}
function graphPath(t: Transition) {
	const states = payload.value.states ?? [];
	const from = states.findIndex(item => item.code === t.from);
	const to = states.findIndex(item => item.code === t.to);
	if (from < 0 || to < 0) return "";
	const x1 = 110 + from * 210,
		x2 = 110 + to * 210;
	if (from === to) return `M ${x1 - 25} 120 C ${x1 - 90} 25 ${x1 + 90} 25 ${x1 + 25} 120`;
	return from < to
		? `M ${x1 + 75} 150 Q ${(x1 + x2) / 2} ${150 - (to - from - 1) * 65} ${x2 - 80} 150`
		: `M ${x1 - 40} 180 Q ${(x1 + x2) / 2} 285 ${x2 + 40} 180`;
}
function graphLabel(t: Transition) {
	return (
		110 +
		(((payload.value.states ?? []).findIndex(item => item.code === t.from) +
			(payload.value.states ?? []).findIndex(item => item.code === t.to)) /
			2) *
			210
	);
}
onBeforeRouteLeave(async () => !busy.value && (await confirmLeave()));
onMounted(() =>
	run(async () => {
		const [capabilities, catalog] = await Promise.all([eventApi.capabilities(), eventApi.catalog()]);
		caps.value = capabilities;
		objects.value = catalog.objects;
		await refreshList();
		if (route.query.objectType) {
			view.value = "machines";
			const item = listed.value.find(item => item.payload.objectTypeRef === route.query.objectType);
			if (item) apply(await eventApi.bundle(item.resourceKey));
		}
	})
);
</script>

<template>
	<div class="ev-page ctff-content-page" :aria-busy="busy">
		<header class="ev-heading ctff-page-heading">
			<div>
				<h1>事件与状态建模</h1>
				<p>
					{{
						view === "flow"
							? "从发生的事实，到受控的状态转换，串起完整业务过程。"
							: view === "events"
								? "定义发生了什么、由谁产生，以及如何理解这份事实。"
								: "定义对象状态及合法转换，让每次变化都有据可查。"
					}}
				</p>
			</div>
			<ElTag v-if="caps?.localMode" class="ev-badge" size="small" effect="plain" type="info"
				>本地开发模式 · {{ caps.subject }}</ElTag
			>
		</header>
		<ElTabs
			:model-value="view"
			class="ev-tabs"
			aria-label="建模工作区"
			:before-leave="beforeViewChange"
			@update:model-value="changeView"
		>
			<ElTabPane label="业务链路" name="flow" />
			<ElTabPane label="事件定义" name="events" />
			<ElTabPane label="状态机" name="machines" />
		</ElTabs>
		<ElAlert v-if="error" :title="error" type="error" show-icon @close="error = ''" />
		<ElAlert v-if="caps && !caps.storageAvailable" :title="caps.storageMessage" type="error" :closable="false" show-icon />
		<BusinessFlow v-if="view === 'flow'" />
		<div v-else class="ev-workbench">
			<aside class="ev-catalog">
				<div class="ev-section-head">
					<strong>{{ view === "events" ? "事件目录" : "对象状态维度" }}</strong
					><ElButton
						class="ev-button"
						:disabled="!canEdit"
						@click="
							async () => {
								if (await confirmLeave()) {
									createKind = view === 'events' ? 'EVENT_TYPE' : 'STATE_MACHINE';
									createName = '';
									createDialog = true;
								}
							}
						"
						>＋ 新建
					</ElButton>
				</div>
				<ElInput v-model="search" class="ev-input" placeholder="搜索名称 / 代码" aria-label="搜索定义" /><ElSelect
					v-model="stateFilter"
					class="ev-input"
					aria-label="筛选发布状态"
					><ElOption value="all" :label="'全部定义'" /><ElOption value="draft" :label="'尚未发布'" /><ElOption
						value="published"
						:label="'已有发布版本'" /></ElSelect
				><button
					v-for="item in listed"
					:key="item.resourceKey"
					class="ev-resource"
					:class="{ selected: current?.resourceKey === item.resourceKey }"
					@click="select(item)"
				>
					<strong>{{ item.payload?.name || "未命名草稿" }}</strong
					><code>{{ item.payload?.code || "尚未设置代码" }}</code
					><span
						>{{ item.publications.length ? `已发布 r${item.publications.length}` : "草稿" }} ·
						{{ item.payload?.objectTypeRef || "主体待配置" }}</span
					>
				</button>
				<div v-if="!listed.length" class="ev-empty">
					{{ search ? "没有匹配的定义" : "从一份新定义开始" }}<small>草稿允许暂缺字段，发布时统一检查。</small>
				</div>
			</aside>
			<section v-if="current" class="ev-editor">
				<div class="ev-editor-heading">
					<div>
						<span class="ev-overline">{{ current.kind === "EVENT_TYPE" ? "事件定义" : "对象状态机" }}</span>
						<h2>{{ payload?.name || "未命名草稿" }}</h2>
						<p>
							草稿修订 {{ current.revision }} · {{ dirty ? "有未保存的修改" : "草稿已保存" }} ·
							{{ current.reviewCurrent ? "案例已签认" : "待专家签认" }}
						</p>
					</div>
					<div class="ev-actions">
						<ElButton class="ev-button" :disabled="!canEdit" @click="save">保存草稿</ElButton
						><ElButton class="ev-button" :disabled="!canEdit || !!dirty" type="primary" @click="publish">发布</ElButton>
					</div>
				</div>
				<div class="ev-progress">
					<span>① 编辑草稿</span><span :class="{ done: current.reviewCurrent && !dirty }">② 专家签认</span
					><span :class="{ done: current.publications.length > 0 }">③ 发布修订</span
					><small>{{
						dirty ? "下一步：保存修改" : current.reviewCurrent ? "下一步：发布当前修订" : "下一步：完善业务案例并签认"
					}}</small>
				</div>
				<ElTabs :model-value="section" class="ev-editor-tabs" aria-label="定义详情" @update:model-value="changeSection">
					<ElTabPane
						v-for="tab in [
							{ id: 'definition', name: '配置定义' },
							{ id: 'cases', name: '业务案例与签认' },
							{ id: 'versions', name: '发布版本' },
							{ id: 'report', name: '检查报告' },
							{ id: 'json', name: '原始 JSON' }
						]"
						:key="tab.id"
						:label="tab.name"
						:name="tab.id"
					/>
				</ElTabs>
				<fieldset
					class="ev-editor-body"
					:disabled="busy || ((section === 'definition' || section === 'json') && !caps?.canModel)"
				>
					<template v-if="section === 'definition' && !rawMode">
						<details class="ev-foundation" :open="current.kind === 'EVENT_TYPE' || !payload.attributeId">
							<summary>基本信息与主体 · {{ payload.objectTypeRef || "待配置" }}</summary>
							<div class="ev-form-grid">
								<label>业务名称<ElInput v-model="payload.name" class="ev-input" :disabled="!canEdit" /></label
								><label
									>定义代码<ElInput
										v-model="payload.code"
										class="ev-input"
										:readonly="current.publications.length > 0"
										:disabled="!canEdit" /></label
								><label
									>主体对象<ElSelect
										v-model="payload.objectTypeRef"
										class="ev-input"
										:placeholder="'请选择对象类型'"
										filterable
										:disabled="!canEdit"
										@change="chooseObject"
										><ElOption
											v-for="object in objects"
											:key="object.id"
											:value="object.id"
											:label="String(object.name) + ' · ' + String(object.id)" /></ElSelect></label
								><label>责任人 / 团队<ElInput v-model="payload.owner" class="ev-input" :disabled="!canEdit" /></label
								><label class="wide"
									>业务含义<ElInput
										v-model="payload.description"
										class="ev-input"
										:rows="2"
										:disabled="!canEdit"
										type="textarea"
										resize="vertical"
								/></label>
							</div>
						</details>
						<template v-if="current.kind === 'EVENT_TYPE'"
							><label class="ev-field"
								>逻辑来源与产生条件<ElInput
									v-model="payload.source"
									class="ev-input"
									:rows="2"
									placeholder="例如：监控系统检测到告警异常恢复后产生。定义保存不执行采集。"
									:disabled="!canEdit"
									type="textarea"
									resize="vertical"
								/>
							</label>
							<div class="ev-section-head">
								<h3>载荷字段</h3>
								<ElButton
									class="ev-button"
									@click="
										payload.fields ??= [];
										payload.fields.push({ name: '', type: 'String', required: false });
									"
								>
									＋ 新增字段
								</ElButton>
							</div>
							<div v-for="(field, index) in payload.fields" :key="index" class="ev-field-row">
								<ElInput
									v-model="field.name"
									class="ev-input"
									placeholder="字段代码"
									aria-label="字段代码"
									:disabled="!canEdit"
								/><ElSelect v-model="field.type" class="ev-input" aria-label="字段类型" :disabled="!canEdit"
									><ElOption :label="'String'" :value="'String'" /><ElOption :label="'Number'" :value="'Number'" /><ElOption
										:label="'Boolean'"
										:value="'Boolean'" /><ElOption :label="'DateTime'" :value="'DateTime'" /></ElSelect
								><ElCheckbox v-model="field.required" class="ev-check" :disabled="!canEdit">必填</ElCheckbox
								><ElButton class="ev-button" @click="payload.fields?.splice(index, 1)">移除</ElButton>
							</div>
							<div class="ev-notice">事件保存后可供显式引用。登记事件不会自动改变实例状态，转换需要单独申请应用。</div></template
						>
						<template v-else>
							<div class="ev-form-grid ev-machine-meta">
								<label
									>状态属性<ElSelect
										v-model="payload.attributeId"
										class="ev-input"
										:placeholder="'请选择单值枚举属性'"
										filterable
										:disabled="!canEdit"
										@change="chooseAttribute"
										><ElOption
											v-for="attribute in attributes"
											:key="attribute.id"
											:value="attribute.id"
											:label="String(attribute.name) + ' · ' + String(attribute.id)" /></ElSelect></label
								><label>维度代码<ElInput v-model="payload.dimensionCode" class="ev-input" :disabled="!canEdit" /></label
								><label
									>维护方式<ElSelect v-model="payload.mode" class="ev-input" :disabled="!canEdit"
										><ElOption value="MANAGED" :label="'平台管理 MANAGED'" /><ElOption
											value="OBSERVED"
											:label="'来源观测 OBSERVED'" /></ElSelect
								></label>
							</div>
							<details v-if="payload.attributeId" class="ev-state-config">
								<summary>{{ payload.states?.length ?? 0 }} 个状态 · 选择状态、配置初态与终态</summary>
								<div class="ev-actions">
									<ElCheckbox
										v-for="option in stateOptions"
									:key="enumValueCode(option)"
										class="ev-check"
										:model-value="payload.states?.some(item => item.code === enumValueCode(option))"
										:disabled="!canEdit"
										@change="toggleState(enumValueCode(option))"
										>{{ enumValueMeaning(option) || enumValueCode(option) }}</ElCheckbox
									>
								</div>
								<div class="ev-state-options">
									<article v-for="state in payload.states" :key="state.code" class="ev-state-option">
										<strong>{{ state.label }}</strong
										><code>{{ state.code }}</code
										><span
											><ElCheckbox v-model="state.initial" class="ev-check" :disabled="!canEdit">初态</ElCheckbox
											><ElCheckbox v-model="state.final" class="ev-check" :disabled="!canEdit">终态</ElCheckbox></span
										>
									</article>
								</div>
							</details>
							<div class="ev-section-head">
								<h3>状态图与转换</h3>
								<ElButton class="ev-button" @click="addTransition">＋ 新增转换</ElButton>
							</div>
							<div class="ev-state-graph">
								<svg
									:viewBox="`0 0 ${Math.max(700, (payload.states?.length ?? 0) * 210 + 20)} 300`"
									:style="{ minWidth: `${Math.max(700, (payload.states?.length ?? 0) * 210 + 20)}px` }"
									aria-label="状态转换图"
								>
									<defs>
										<marker id="ev-arrow" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto">
											<path d="M0,0 L8,4 L0,8" fill="var(--el-color-primary)" />
										</marker>
									</defs>
									<g
										v-for="t in payload.transitions"
										:key="t.id"
										class="ev-graph-transition"
										role="button"
										tabindex="0"
										:aria-label="t.name"
										@click="transitionId = t.id"
										@keydown.enter="transitionId = t.id"
									>
										<path
											:d="graphPath(t)"
											fill="none"
											:stroke="transitionId === t.id ? 'var(--el-color-primary)' : 'var(--el-border-color)'"
											:stroke-width="transitionId === t.id ? 3 : 1.5"
											marker-end="url(#ev-arrow)"
										/>
										<text
											:x="graphLabel(t)"
											:y="
												t.from === t.to
													? 65
													: (payload.states ?? []).findIndex(s => s.code === t.from) >
														  (payload.states ?? []).findIndex(s => s.code === t.to)
														? 240
														: 130
											"
											text-anchor="middle"
										>
											{{ t.name }}
										</text>
									</g>
									<g v-for="(state, index) in payload.states" :key="state.code">
										<rect
											:x="35 + index * 210"
											y="120"
											width="150"
											height="65"
											rx="10"
											:fill="state.initial ? 'var(--el-color-primary-light-9)' : 'var(--el-bg-color)'"
											:stroke="state.final ? 'var(--el-color-primary)' : 'var(--el-border-color)'"
											:stroke-width="state.final ? 2 : 1"
										/>
										<text :x="110 + index * 210" y="148" text-anchor="middle">{{ state.label }}</text>
										<text :x="110 + index * 210" y="168" text-anchor="middle" class="ev-node-code">{{ state.code }}</text>
									</g>
								</svg>
							</div>
							<div class="ev-transition-layout">
								<div class="ev-transition-list">
									<button
										v-for="t in payload.transitions"
										:key="t.id"
										class="ev-resource"
										:class="{ selected: transitionId === t.id }"
										@click="transitionId = t.id"
									>
										<strong>{{ t.name }}</strong
										><span>{{ t.from }} → {{ t.to }}</span
										><code>{{ t.triggerKind }} · {{ t.triggerCode || "触发待配置" }}</code>
									</button>
									<div v-if="!payload.transitions?.length" class="ev-empty">添加转换，配置显式触发与前后状态。</div>
								</div>
								<div v-if="transition" class="ev-form-grid">
									<label class="wide">转换名称<ElInput v-model="transition.name" class="ev-input" :disabled="!canEdit" /></label
									><label
										>起始状态<ElSelect v-model="transition.from" class="ev-input" filterable :disabled="!canEdit"
											><ElOption
												v-for="state in payload.states"
												:key="state.code"
												:value="state.code"
												:label="String(state.label)" /></ElSelect></label
									><label
										>目标状态<ElSelect v-model="transition.to" class="ev-input" filterable :disabled="!canEdit"
											><ElOption
												v-for="state in payload.states"
												:key="state.code"
												:value="state.code"
												:label="String(state.label)" /></ElSelect></label
									><label
										>触发类型<ElSelect v-model="transition.triggerKind" class="ev-input" :disabled="!canEdit" @change="transition.guard = 'NONE'"
											><ElOption value="REQUEST" :label="'操作请求'" /><ElOption
												value="EVENT"
												:label="'来源事件'" /></ElSelect></label
									><label>触发代码<ElInput v-model="transition.triggerCode" class="ev-input" :disabled="!canEdit" /></label
									><template v-if="transition.triggerKind === 'EVENT'"
										><label
											>固定事件定义<ElSelect
												v-model="transition.eventResourceKey"
												class="ev-input"
												:placeholder="'选择已发布事件'"
												filterable
												:disabled="!canEdit"
												@change="transition.eventRevision = undefined"
												><ElOption
													v-for="event in publishedEvents"
													:key="event.resourceKey"
													:value="event.resourceKey"
													:label="String(event.payload.name)" /></ElSelect></label
										><label
											>发布修订<ElSelect
												v-model="transition.eventRevision"
												class="ev-input"
												filterable
												:disabled="!canEdit"
												@change="setEvent"
												><ElOption :value="undefined" :label="'显式选择修订'" /><ElOption
													v-for="publication in publishedEvents.find(e => e.resourceKey === transition?.eventResourceKey)
														?.publications ?? []"
													:key="publication.revision"
													:value="publication.revision"
													:label="' r' + String(publication.revision)" /></ElSelect></label></template
									><label class="wide"
										>额外业务守卫<ElSelect v-model="transition.guard" class="ev-input" :disabled="!canEdit"
											><ElOption value="NONE" label="无额外条件，不累计" />
											<ElOption v-if="transition.triggerKind === 'EVENT'" value="BELOW_TARGET" label="累计后低于活动目标" />
											<ElOption v-if="transition.triggerKind === 'EVENT'" value="TARGET_REACHED" label="累计后达到活动目标" />
											<ElOption
												value="RULE"
												:label="'规则引用（本增量仅保存草稿）'" /></ElSelect
									></label>
									<template v-if="['BELOW_TARGET','TARGET_REACHED'].includes(transition.guard)">
										<label class="wide">本次增量字段
											<ElSelect v-model="transition.quantityField" :disabled="!canEdit" placeholder="选择事件中的数值字段">
												<ElOption v-for="f in quantityFields" :key="f.name" :value="f.name" :label="f.name" />
											</ElSelect>
										</label>
										<div class="wide ev-notice">同一触发可分别配置低于目标和达到目标的路径。允许连续分次上报时，请为中间状态配置回到自身的路径。超量会被拒绝。</div>
									</template>
									<ElButton
										class="ev-button"
										type="danger"
										plain
										@click="
											payload.transitions = payload.transitions?.filter(t => t.id !== transitionId);
											transitionId = payload.transitions?.[0]?.id ?? '';
										"
										>删除当前转换
									</ElButton>
								</div>
							</div>
						</template>
					</template>
					<div v-else-if="section === 'definition' && rawMode" class="ev-notice">
						原始 JSON 正在编辑，请先保存或重新加载后返回表单，避免覆盖未知字段。
					</div>
					<template v-if="section === 'cases'">
						<fieldset :disabled="!canEdit" class="ev-case-editor">
							<div class="ev-section-head">
								<div>
									<h3>业务案例</h3>
									<p>审阅输入条件、预期结果及拒绝边界。签认不代表已执行规则。</p>
								</div>
								<ElButton class="ev-button" @click="cases.push({ kind: 'NORMAL', input: '', expected: '' })"
									>＋ 新增案例</ElButton
								>
							</div>
							<div v-for="(item, index) in cases" :key="index" class="ev-case">
								<label
									>案例类型<ElSelect v-model="item.kind" class="ev-input" :disabled="!canEdit"
										><ElOption value="NORMAL" :label="'正常案例'" /><ElOption value="REJECTED" :label="'拒绝案例'" /><ElOption
											value="UNKNOWN"
											:label="'未知 / 不可构造说明'" /></ElSelect></label
								><label
									>输入与条件<ElInput
										v-model="item.input"
										class="ev-input"
										:rows="2"
										:disabled="!canEdit"
										type="textarea"
										resize="vertical" /></label
								><label
									>预期结果<ElInput
										v-model="item.expected"
										class="ev-input"
										:rows="2"
										:disabled="!canEdit"
										type="textarea"
										resize="vertical" /></label
								><ElButton class="ev-button" @click="cases.splice(index, 1)">移除</ElButton>
							</div>
						</fieldset>
						<ElButton class="ev-button" :disabled="!!dirty || !caps?.canReview || busy" type="primary" @click="review">
							签认当前定义与案例
						</ElButton>
						<p v-if="current.review">
							最近签认：{{ current.review.subject }} · {{ new Date(current.review.at).toLocaleString() }} ·
							{{ current.reviewCurrent ? "有效" : "内容已变化，需要重新签认" }}
						</p></template
					>
					<template v-if="section === 'versions'"
						><div v-if="!current.publications.length" class="ev-empty">
							还没有发布版本<small>保存草稿、完成案例签认后，发布第一份固定修订。</small>
						</div>
						<details v-for="publication in [...current.publications].reverse()" :key="publication.revision" class="ev-version">
							<summary>
								r{{ publication.revision }} · {{ publication.payload.name }} · {{ new Date(publication.at).toLocaleString() }}
							</summary>
							<pre>{{ JSON.stringify(publication.payload, null, 2) }}</pre>
						</details></template
					>
					<template v-if="section === 'report'"
						><div v-if="!latestReport" class="ev-empty">发布时生成检查报告</div>
						<div v-else-if="!latestReport.issues.length" class="ev-notice">本次发布检查通过。</div>
						<button
							v-for="(issue, index) in latestReport?.issues ?? []"
							:key="index"
							class="ev-issue"
							@click="section = issue.field === 'cases' ? 'cases' : 'definition'"
						>
							<strong>{{ issue.message }}</strong
							><code>{{ issue.field }} · {{ issue.code }}</code
							><span>去修改 →</span>
						</button></template
					>
					<template v-if="section === 'json'"
						><p>保留原始草稿与未知字段；不完整内容也可保存。正式发布时检查业务结构。</p>
						<ElInput
							v-model="raw"
							class="ev-input ev-json"
							spellcheck="false"
							aria-label="原始定义 JSON"
							:disabled="!canEdit"
							type="textarea"
							resize="vertical"
						/>
					</template>
				</fieldset>
				<div class="ev-editor-footer">
					<span>{{ current.resourceKey }}</span
					><ElButton
						v-if="!current.publications.length"
						class="ev-button"
						:disabled="!canEdit"
						type="danger"
						plain
						@click="remove"
					>
						删除未发布定义
					</ElButton>
				</div>
			</section>
			<div v-else class="ev-editor ev-empty">
				<h2>{{ busy ? "正在加载…" : "选择或新建一份定义" }}</h2>
				<p>定义与发布历史保存到后端工作空间，刷新后可继续编辑。</p>
			</div>
		</div>
		<ElDialog v-model="createDialog" class="ev-create-dialog" title="新建定义" width="460px"
			><label class="ev-field"
				>定义类型<ElSelect v-model="createKind" class="ev-input"
					><ElOption value="EVENT_TYPE" :label="'事件定义'" /><ElOption
						value="STATE_MACHINE"
						:label="'对象状态机'" /></ElSelect></label
			><label class="ev-field"
				>业务名称<ElInput v-model="createName" class="ev-input" placeholder="可以先保存一份不完整的草稿" /></label
			><template #footer
				><ElButton class="ev-button" @click="createDialog = false">取消</ElButton
				><ElButton class="ev-button" :disabled="busy" type="primary" @click="create">创建草稿</ElButton></template
			></ElDialog
		>
	</div>
</template>
