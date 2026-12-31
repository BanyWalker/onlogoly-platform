<script setup lang="ts">
import { useRoute, useRouter } from "vue-router";
import { computed, onMounted, ref, shallowRef } from "vue";
import {
	Clock,
	Plus,
	ArrowDown,
	ArrowRight,
	Calendar,
	Connection,
	Search,
	Check,
	EditPen,
	RefreshLeft
} from "@element-plus/icons-vue";
import { ElMessage, ElMessageBox } from "element-plus";
import type { FactCatalog, FactRole } from "../object-fact/types";
import { factApi } from "../object-fact/api";
import { displayValue, propertyValues } from "../object-fact/form";
import { useFactOverlay } from "../object-fact/fullscreen";
import { stageRecord, withFieldValue, type HistoryDraft } from "./history-draft";
import FactPropertyField from "../object-fact/components/FactPropertyField.vue";
import {
	links,
	loadLibrary,
	fieldFor,
	definitions,
	library,
	cap,
	plan,
	update,
	message,
	type Library,
	type Values,
	type Binding,
	type Entry,
	type Change,
	type Target
} from "./model";
import TimeInputs from "./TimeInputs.vue";
const props = defineProps<{
	ownerId: string;
	typeId: string;
	title: string;
	catalog: FactCatalog;
	target: Target;
	role: FactRole;
	values?: Record<string, unknown>;
	drafts?: Record<string, HistoryDraft>;
	groupId?: string;
	records?: { id: string; name: string }[];
	singleRecord?: boolean;
}>();
const emit = defineEmits<{ saved: []; stage: [draft: HistoryDraft] }>();
const overlayTarget = useFactOverlay();
const staged = shallowRef<HistoryDraft>();
const route = useRoute(),
	router = useRouter();
const options = computed(() =>
	links(props.catalog, props.target, props.typeId).filter(
		b => props.target === "object" || (props.records ? !b.attributeId : !!b.attributeId)
	)
);
const record = ref("");
const recordId = computed(() => (props.records ? record.value : props.ownerId));
const choosing = ref(false);
const writable = computed(() => props.role === "MODELER");
const visible = ref(false),
	busy = ref(false),
	error = ref(""),
	modified = ref(false);
const data = shallowRef<Library>();
const timeForm = ref<HTMLFormElement>();
const selected = ref(""),
	mode = ref<Change["action"]>(),
	dates = ref<Values>({}),
	input = ref<unknown>(),
	makeCurrent = ref(false),
	old = ref<Entry>(),
	undoId = ref<string>();
const link = computed(() => options.value.find(b => b.id === selected.value));
const attr = computed(() => link.value && fieldFor(props.catalog, link.value));
const rows = computed(
	() => staged.value?.rows ?? (data.value?.entries || []).filter(e => e.bindingId === selected.value).reverse()
);
const current = computed(() => rows.value.find(e => e.current));
const raw = computed(() => {
	if (staged.value) return current.value?.value;
	return attr.value ? data.value?.values?.[props.target === "object" ? attr.value.name : attr.value.id] : undefined;
});
const menu = ref<{ hide: () => void }>();
const search = ref("");
const limit = ref(25);
function brief(b: Binding) {
	const a = fieldFor(props.catalog, b);
	if (!a) return plan(b.planId)?.name;
	const value = props.values?.[props.target === "object" ? a.name : a.id];
	return value === undefined ? "尚未指定" : displayValue(value, a);
}
function forName(key: string) {
	return options.value.find(b => label(b) === key);
}
function openField(key: string) {
	const b = forName(key);
	if (b) open(b.id);
}
defineExpose({ hasField: (key: string) => !!forName(key), openField });
const list = computed(() => {
	const b = link.value;
	if (!b || !attr.value || raw.value === undefined || current.value) return rows.value;
	return [{ id: "", bindingId: b.id, planId: b.planId, value: raw.value, current: true, times: {} }, ...rows.value] as Entry[];
});
const canCaptureTime = computed(() => !attr.value && writable.value && !list.value.length);
const filterId = ref("");
const filterTimes = ref<Values>({});
const dateFields = computed(() => {
	const ids = new Set(rows.value.map(r => r.planId));
	return library.value.fields.filter(f => [...ids].some(id => plan(id)?.fields.includes(f.id)));
});
const filterPlan = computed(() => rows.value.find(row => plan(row.planId)?.fields.includes(filterId.value))?.planId);
function filterBy(id: string) {
	filterId.value = id;
	filterTimes.value = {};
}
const filtered = computed(() => {
	const text = search.value.trim().toLowerCase();
	const time = filterTimes.value[filterId.value];
	return list.value.filter(
		row =>
			(!time || row.times[filterId.value]?.startsWith(time)) &&
			(!text ||
				[displayValue(row.value, attr.value), ...Object.values(row.times).map(displayTime)]
					.join(" ")
					.toLowerCase()
					.includes(text))
	);
});
function displayTime(t: string) {
	return t.replace("T", " ");
}
function planCaption(id: string) {
	const p = plan(id);
	return p ? cap(p) : id;
}
const groups = computed(() => {
	const map = new Map<string, Entry[]>();
	for (const r of filtered.value.slice(0, limit.value)) {
		if (!map.has(r.planId)) map.set(r.planId, []);
		map.get(r.planId)?.push(r);
	}
	return [...map].map(([id, rows]) => ({ id, rows, fields: definitions(id) }));
});
function label(b: Binding) {
	return b.attributeId ? fieldFor(props.catalog, b)?.name || b.attributeId : "关系明细";
}
function choose(id: string) {
	selected.value = id;
	search.value = "";
	limit.value = 25;
	filterBy("");
	error.value = "";
	mode.value = undefined;
	undoId.value = undefined;
	staged.value = undefined;
}
async function fetchRows() {
	const result = await factApi.temporal(recordId.value);
	update(result);
	data.value = result;
}
async function open(id: string, detailId?: string) {
	record.value = detailId || props.records?.[0]?.id || "";
	choosing.value = !!props.records && props.records.length > 1 && !detailId;
	menu.value?.hide();
	data.value = undefined;
	visible.value = true;
	busy.value = !choosing.value;
	if (!detailId) modified.value = false;
	choose(id);
	if (choosing.value) return;
	try {
		const pending = props.drafts?.[id];
		if (pending || !recordId.value) data.value = library.value;
		else await fetchRows();
		const b = link.value;
		if (!b) throw Error("方案已变更，请刷新后再试");
		if (props.drafts) {
			if (!attr.value) throw Error("属性已变更，请刷新后再试");
			const name = attr.value.name;
			const original = list.value;
			const field = propertyValues({ attributes: [attr.value] }, props.values ?? {})[name];
			staged.value = withFieldValue(pending ?? { bindingId: id, planId: b.planId, name, original, rows: original }, field);
		}
	} catch (e) {
		data.value = undefined;
		error.value = message(e);
	} finally {
		busy.value = false;
	}
}
function begin(action: Change["action"], row?: Entry) {
	error.value = "";
	mode.value = action;
	old.value = row;
	dates.value = { ...row?.times };
	input.value = undefined;
	makeCurrent.value = raw.value === undefined;
}
async function save(action: Change["action"], row?: Entry) {
	const b = link.value,
		lib = data.value;
	if (!b || !lib || busy.value || !writable.value) return;
	if (action !== "select" && timeForm.value && !timeForm.value.reportValidity()) return;
	busy.value = true;
	error.value = "";
	try {
		const change: Change = {
			bindingId: b.id,
			planId: row?.planId || b.planId,
			entryId: row?.id || undefined,
			action,
			...(action !== "select" ? { times: dates.value } : {})
		};
		const scheme = plan(change.planId);
		if (scheme?.start && scheme.end && change.times) {
			const start = change.times[scheme.start] || "";
			const end = change.times[scheme.end] || "";
			const length = Math.min(start.length, end.length);
			if (end.slice(0, length) < start.slice(0, length)) throw Error("结束时间不能早于开始时间");
		}
		if (action === "append" && attr.value) {
			const name = attr.value.name;
			if (
				input.value == null ||
				(typeof input.value === "string" && !input.value.trim()) ||
				(Array.isArray(input.value) && !input.value.length)
			)
				throw Error("请填写属性值");
			change.value = propertyValues({ attributes: [attr.value] }, { [name]: input.value })[name];
			change.makeCurrent = makeCurrent.value;
		}
		const prior = current.value?.id;
		if (staged.value) {
			staged.value = stageRecord(staged.value, change);
			emit("stage", staged.value);
		} else {
			const body = { temporalChanges: [change] };
			const res =
				props.target === "object"
					? await factApi.edit(recordId.value, body, props.role, lib.revision)
					: await factApi.updateRelationRecord(recordId.value, body, props.role, lib.revision);
			modified.value = true;
			mode.value = undefined;
			await fetchRows();
			if (res.warnings?.length) ElMessage.warning(res.warnings[0]!.message);
			else ElMessage.success("时序记录已保存");
		}
		search.value = "";
		filterBy("");
		mode.value = undefined;
		if (action === "select" || change.makeCurrent) undoId.value = prior;
	} catch (e) {
		error.value = message(e);
	} finally {
		busy.value = false;
	}
}
async function undo() {
	const r = rows.value.find(v => v.id === undoId.value);
	if (r) {
		await save("select", r);
		if (!error.value) undoId.value = undefined;
	}
}
async function close(done: () => void) {
	if (busy.value) return;
	if (mode.value)
		try {
			await ElMessageBox.confirm("放弃尚未保存的取值和时间？", "关闭时序记录", {
				appendTo: overlayTarget.value,
				confirmButtonText: "放弃",
				cancelButtonText: "继续填写"
			});
		} catch {
			return;
		}
	done();
}
function finished() {
	if (modified.value) emit("saved");
	modified.value = false;
}
onMounted(async () => {
	if (props.drafts) return;
	if (props.target === "object" || route.query.binding) await loadLibrary();
	const { from, focus, binding, group } = route.query;
	if (from !== "temporal" || typeof binding !== "string" || !options.value.some(b => b.id === binding)) return;
	if (
		props.target === "object"
			? focus !== props.ownerId
			: !props.groupId || group !== props.groupId || (!props.records && !props.singleRecord)
	)
		return;
	await router.replace({ query: { ...route.query, binding: undefined } });
	await open(binding);
});
</script>
<template>
	<template v-if="target === 'object' && !drafts"
		><ElPopover
			v-if="options.length"
			ref="menu"
			trigger="click"
			placement="bottom-start"
			:width="354"
			:persistent="false"
			:show-arrow="false"
			popper-class="attribute-choices"
		>
			<template #reference
				><button type="button" class="detail-action history-trigger">
					时序记录<ElIcon><ArrowDown /></ElIcon></button
			></template>
			<div class="te-pop-top"><span>属性</span><span>当前值</span></div>
			<button v-for="k in options" :key="k.id" type="button" @click="open(k.id)">
				<b>{{ label(k) }}</b
				><span :title="brief(k)">{{ brief(k) }}</span
				><ElIcon><ArrowRight /></ElIcon>
			</button> </ElPopover
	></template>
	<div v-else-if="target === 'relation' && options.length">
		<button v-for="b in options" :key="b.id" type="button" class="ts-link" @click.stop="open(b.id)">
			<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
				<path d="M3 12a9 9 0 1 0 2-6L3 9m0-6v6h6M12 7v5l4 2" />
			</svg>
			<b>{{ b.attributeId ? label(b) + " · 时序记录" : "明细时序记录" }}</b
			><span>{{ brief(b) }}</span
			><i>›</i>
		</button>
	</div>
	<ElDialog
		v-model="visible"
		class="ts-dialog t2 te-ui"
		align-center
		append-to-body
		:append-to="overlayTarget"
		destroy-on-close
		width="min(866px,96vw)"
		:before-close="close"
		:close-on-click-modal="false"
		@closed="finished"
	>
		<template #header="{ titleId }"
			><div :id="titleId" class="te-title">
				<span class="te-symbol"
					><ElIcon><Calendar v-if="target === 'object'" /><Connection v-else /></ElIcon></span
				>{{ title }} · {{ link ? label(link) : "时序记录" }}
			</div></template
		>
		<template v-if="choosing">
			<div class="ts-pane instance-choose">
				<div class="tm-heading">
					<b>选择关系记录</b><span class="tl-chip">{{ records?.length }} 条</span>
				</div>
				<div class="te-people">
					<a v-for="r in records" :key="r.id" class="tl-row" href="#" @click.prevent="open(selected, r.id)"
						><div>
							<b>{{ r.name }}</b
							><small>{{ r.id }}</small>
						</div>
						<ElIcon><ArrowRight /></ElIcon
					></a>
				</div>
			</div>
			<div class="ts-footer"><span class="fill"></span><ElButton @click="visible = false">关闭</ElButton></div>
		</template>
		<template v-else-if="link && data">
			<div v-loading="busy" class="ts-pane record-sheet">
				<template v-if="!mode">
					<div v-if="records" class="tm-heading">
						<b>{{ recordId }}</b
						><button v-if="records.length > 1" type="button" class="ts-text" @click="choosing = true">选择其他关系记录</button>
					</div>
					<div v-if="attr || canCaptureTime" class="record-head">
						<div v-if="attr" class="te-current">
							<small><i></i>当前值</small>
							<strong>{{ raw !== undefined ? displayValue(raw, attr) : "尚未指定" }}</strong>
						</div>
						<ElButton v-if="attr && writable" type="primary" :icon="Plus" @click="begin('append')">添加时序记录</ElButton>
						<ElButton v-if="canCaptureTime" type="primary" @click="begin('capture')">填写明细时间</ElButton>
					</div>
					<div class="tm-heading record-count">
						<b
							>时序记录 <span class="tl-num">{{ list.length }}</span></b
						>
						<span class="te-plan-name"
							><ElIcon><Clock /></ElIcon>时序方案 · {{ planCaption(link.planId) }}</span
						>
					</div>
					<div v-if="list.length > 5" class="te-search te-record-search">
						<ElIcon><Search /></ElIcon
						><input v-model="search" type="search" aria-label="搜索时序记录" placeholder="搜索属性值或时间" />
					</div>
					<details v-if="rows.length > 1" class="ts-filter g7-disclosure">
						<summary>按时间字段筛选</summary>
						<select :value="filterId" aria-label="按时间字段筛选" @change="filterBy(($event.target as HTMLSelectElement).value)">
							<option value="">全部时间字段</option>
							<option v-for="f in dateFields" :key="f.id" :value="f.id">{{ cap(f) }}</option>
						</select>
						<TimeInputs v-if="filterPlan" :key="filterId" v-model="filterTimes" :plan-id="filterPlan" :field-id="filterId" />
					</details>
					<section v-for="g in groups" :key="g.id">
						<div v-if="g.id !== link.planId" class="old-plan">原方案 · {{ planCaption(g.id) }}</div>
						<div class="record-scroll">
							<table>
								<thead>
									<tr>
										<th v-if="attr">{{ attr.name }}</th>
										<th v-for="t in g.fields" :key="t.id" :title="t.description">{{ t.name }}</th>
										<th v-if="writable">操作</th>
									</tr>
								</thead>
								<tbody>
									<tr v-for="row in g.rows" :key="row.id" :class="{ chosen: row.current }">
										<td v-if="attr" :data-label="attr.name">
											{{ displayValue(row.value, attr) }}
											<span v-if="row.current" class="is-current"
												><ElIcon><Check /></ElIcon>当前值</span
											>
										</td>
										<td
											v-for="t in g.fields"
											:key="t.id"
											class="te-when"
											:data-label="t.name"
											:class="{ missing: !row.times[t.id] }"
										>
											{{ row.times[t.id] ? displayTime(row.times[t.id]) : "—" }}
										</td>
										<td v-if="writable" class="te-ops">
											<div class="record-buttons">
												<button type="button" class="ts-text" @click="begin(row.id ? 'times' : 'capture', row)">
													<ElIcon><EditPen /></ElIcon>{{ Object.keys(row.times).length ? "编辑时间" : "补充时间" }}
												</button>
												<button v-if="attr && !row.current" type="button" class="ts-text" @click="save('select', row)">
													设为当前值
												</button>
											</div>
										</td>
									</tr>
								</tbody>
							</table>
						</div>
					</section>
					<div v-if="!list.length" class="tl-none">还没有时序记录</div>
					<div v-else-if="!filtered.length" class="tl-none">
						没有匹配的时序记录&emsp;<button
							class="ts-text"
							@click="
								search = '';
								filterBy('');
							"
						>
							清除搜索
						</button>
					</div>
					<button v-if="limit < filtered.length" type="button" class="ts-text" @click="limit += 25">加载更多</button>
				</template>
				<template v-else>
					<div class="tm-heading">
						<b>{{ mode === "append" && attr ? "添加时序记录" : "填写时间" }}</b
						><span class="te-plan-name"
							><ElIcon><Clock /></ElIcon>{{ planCaption(old?.planId || link.planId) }}</span
						>
					</div>
					<div v-if="attr" class="entry-value">
						<FactPropertyField
							v-if="mode === 'append' && attr"
							v-model="input"
							:attribute="attr"
							editing
							:creating="false"
							hide-null-choice
						/>
						<div v-else-if="attr">
							<small>{{ attr.name }}</small
							><strong>{{ displayValue(old?.value ?? raw, attr) }}</strong>
						</div>
					</div>
					<div class="te-times-title">时间字段 <small>选填</small></div>
					<form ref="timeForm" @submit.prevent><TimeInputs v-model="dates" :plan-id="old?.planId || link.planId" /></form>
					<label v-if="mode === 'append' && attr" class="record-pin"
						><input v-model="makeCurrent" type="checkbox" /><span>设为当前值</span
						><small v-if="raw !== undefined && makeCurrent">将替换「{{ displayValue(raw, attr) }}」</small></label
					>
				</template>
				<p v-if="error" class="ts-warn" role="alert">{{ error }}</p>
			</div>
			<div class="ts-footer">
				<span v-if="drafts" class="te-plan-name">随实例一起保存</span>
				<button v-if="undoId !== undefined && !mode" type="button" class="ts-text" @click="undo()">
					<ElIcon><RefreshLeft /></ElIcon>撤销当前值切换
				</button>
				<span class="fill"></span>
				<template v-if="mode">
					<ElButton
						@click="
							mode = undefined;
							error = '';
						"
						>取消</ElButton
					>
					<ElButton type="primary" :loading="busy" @click="save(mode, old)">保存记录</ElButton>
				</template>
				<ElButton v-else @click="visible = false">关闭</ElButton>
			</div>
		</template>
		<div v-else v-loading="busy" class="ts-pane" style="min-height: 160px">
			<ElAlert v-if="error" :title="error" type="error" :closable="false" />
		</div>
	</ElDialog>
</template>
<style scoped>
.record-sheet .record-head {
	display: flex;
	align-items: center;
	justify-content: space-between;
	padding: 14px 16px;
	gap: 16px;
	border-radius: 7px;
	background: var(--soft);
}
.record-sheet strong {
	color: var(--ink);
	font-size: 16px;
	display: block;
	overflow-wrap: anywhere;
	padding-top: 3px;
}
.record-sheet small {
	color: var(--tm-dim);
	font-size: 13px;
	font-weight: 400;
}
.record-count {
	margin: 20px 0 10px;
}
.record-count b {
	font-size: 15px;
}
.record-scroll {
	overflow: auto;
}
.record-sheet table {
	width: 100%;
	border-collapse: collapse;
	text-align: left;
	font-size: 13px;
}
.record-sheet :is(td, th) {
	padding: 12px 10px;
	border-bottom: 1px solid var(--line);
	min-width: 110px;
	overflow-wrap: anywhere;
}
.record-sheet th {
	font-weight: 550;
	background: var(--soft);
}
.record-sheet td:first-child {
	min-width: 160px;
}
.record-sheet td:last-child {
	white-space: nowrap;
}
.record-sheet tr.chosen {
	background: var(--el-color-primary-light-9);
}
.record-buttons,
.record-pin,
.is-current {
	display: inline-flex;
	gap: 11px;
	align-items: center;
}
.is-current {
	color: var(--el-color-success-dark-2);
	font-size: 12px;
	white-space: nowrap;
	gap: 3px;
	margin-left: 4px;
}
.old-plan {
	padding: 14px 0;
	color: var(--tm-dim);
	font-size: 13px;
}
.record-pin {
	margin-top: 24px;
	font-size: 13px;
	gap: 7px;
	cursor: pointer;
}
.entry-value {
	margin: 18px 0;
}
.record-sheet .entry-value :deep(.el-select input.el-select__input) {
	background: transparent;
	border: none;
	padding: 0;
	outline: 0;
	height: 23px;
}
.ts-filter {
	margin-bottom: 12px;
}
.ts-filter select {
	margin: 8px 0;
}
</style>
