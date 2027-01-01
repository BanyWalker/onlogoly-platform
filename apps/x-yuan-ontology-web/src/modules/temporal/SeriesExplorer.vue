<script setup lang="ts">
import { computed, ref, shallowRef, watch } from "vue";
import { ElMessage } from "element-plus";
import { TrendCharts } from "@element-plus/icons-vue";
import { factApi } from "../object-fact/api";
import type { FactRole } from "../object-fact/types";
import type { Reading, SeriesDirectory } from "./series";
import { message, update, type Values } from "./model";
import EvidenceButton from "../fact-management/EvidenceButton.vue";
import { sources, trace, type DocumentRef } from "../fact-management/evidence";
import TimeInputs from "./TimeInputs.vue";

const props = defineProps<{ ownerId?: string; role: FactRole }>();
const emit = defineEmits<{ saved: [] }>();
const data = shallowRef<SeriesDirectory>();
const visible = ref(false),
	busy = ref(false),
	error = ref(""),
	q = ref(""),
	metric = ref(""),
	page = ref(1);
const selected = ref(""),
	mode = ref<"list" | "detail" | "append" | "revise" | "reference">("list");
const owner = computed(() => data.value?.owners[props.ownerId || ""]);
const cfg = computed(() => data.value?.temporal);
const slots = computed(() => new Map(cfg.value?.seriesBindings?.map(b => [b.id, b])));
const applicable = computed(() => [...slots.value.values()].filter(b => b.typeId === owner.value?.type && !b.readOnly));
const fields = computed(() =>
	Object.entries(cfg.value?.recordFields?.[owner.value?.type || ""] || {}).filter(([, f]) => !f.owned)
);
const metricNames = computed(() => new Map(cfg.value?.seriesBindings?.map(b => [b.metricId, b.name])));
const name = (id: string) => data.value?.owners[id]?.name || metricNames.value.get(id) || id;
const metricHref = (id: string) => "/metrics?metric=" + encodeURIComponent("series-" + id);
const byId = computed(() => new Map(data.value?.entries.map(r => [r.id, r])));
const current = computed(() => byId.value.get(selected.value));
const previous = computed(() => new Set(data.value?.entries.map(r => r.previousId)));
const references = computed(() => new Set(Object.values(owner.value?.refs || {}).flat()));
const matches = computed(() =>
	(data.value?.entries || []).filter(
		r =>
			!props.ownerId ||
			r.ownerId === props.ownerId ||
			r.metricId === props.ownerId ||
			references.value.has(r.id) ||
			r.sourceIds?.includes(props.ownerId) ||
			r.disclosedBy?.includes(props.ownerId) ||
			r.scopeIds?.includes(props.ownerId) ||
			r.subjectId === props.ownerId ||
			r.venueIds?.includes(props.ownerId)
	)
);
const dates = (r: Reading) => (cfg.value?.seriesRules?.timeKeys[r.planId] || []).map(k => r.times[k]).join(" 至 ");
// Keep arbitrary decimal text intact. Only expand exponents that fit the formatter.
const amount = (input: string) => {
	const match = /^(-?)(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/.exec(input);
	if (!match) return input;
	const digits = match[2] + (match[3] || "");
	const point = match[2].length + Number(match[4] || 0);
	if (Math.abs(point) > 256) return input;
	const whole = point <= 0 ? "0" : digits.slice(0, point).padEnd(point, "0");
	const fraction = point < 0 ? "0".repeat(-point) + digits : digits.slice(point);
	return match[1] + whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",") + (fraction ? "." + fraction : "");
};
const label = (r: Reading) =>
	name(r.ownerId) +
	" · " +
	name(r.metricId) +
	" · " +
	dates(r) +
	" · " +
	(r.dimensions?.rawCategory || r.dimensions?.scopeGroup || r.series) +
	" · " +
	r.id;
const titles = computed(() => [...new Set(matches.value.map(r => r.metricId))]);
const filtered = computed(() => {
	const query = q.value.trim().toLowerCase();
	return matches.value
		.filter(
			r =>
				(!metric.value || r.metricId === metric.value) &&
				(!query ||
					[
						r.legacyId,
						r.id,
						r.rowId,
						r.series,
						r.assessment,
						r.provenance?.label,
						r.provenance?.locator,
						r.ownerId,
						r.metricId,
						r.value,
						dates(r),
						name(r.ownerId),
						name(r.metricId),
						...(r.sourceIds || []),
						...Object.values(r.dimensions || {})
					]
						.join(" ")
						.toLowerCase()
						.includes(query))
		)
		.sort((a, b) => dates(b).localeCompare(dates(a)) || Number(b.revision) - Number(a.revision));
});
const listed = computed(() => filtered.value.slice((page.value - 1) * 10, page.value * 10));
watch([q, metric], () => {
	page.value = 1;
});
const referring = computed(() =>
	Object.entries(data.value?.owners || {}).filter(([, o]) =>
		Object.values(o.refs || {})
			.flat()
			.includes(selected.value)
	)
);
const dependents = computed(
	() =>
		data.value?.entries.filter(
			r => r.previousId === selected.value || Object.values(r.calculation?.inputs || {}).includes(selected.value)
		) || []
);
const writeable = computed(() => props.role === "MODELER");
const binding = ref(""),
	series = ref(""),
	times = ref<Values>({}),
	value = ref(""),
	sourceIds = ref<string[]>([]),
	locator = ref(""),
	scope = ref(""),
	category = ref(""),
	rowId = ref(""),
	currency = ref(""),
	field = ref(""),
	ids = ref<string[]>([]),
	subject = ref(""),
	scopeIds = ref<string[]>([]),
	disclosedBy = ref<string[]>([]),
	venueIds = ref<string[]>([]);
const slot = computed(() => slots.value.get(binding.value));
const documents = shallowRef<Record<string, DocumentRef>>(),
	fixedSource = ref(false);
const sourceOptions = computed(() => (documents.value ? Object.entries(documents.value) : choices("sourceIds")));
let generation = 0;
function choices(k: "sourceIds" | "scopeIds" | "disclosedBy" | "venueIds") {
	const types = cfg.value?.seriesRules?.types[k] || [];
	return Object.entries(data.value?.owners || {}).filter(([, o]) => types.includes(o.type));
}
const spec = computed(() => fields.value.find(([key]) => field.value === key)?.[1]);
const possible = computed(
	() => data.value?.entries.filter(r => !spec.value?.bindingIds || spec.value.bindingIds.includes(r.bindingId)) || []
);
const activeId = computed(() => (mode.value === "revise" ? current.value?.ownerId : props.ownerId));
const relation = computed(() => !!data.value?.owners[activeId.value || ""]?.source);
function view(id: string) {
	if (!byId.value.has(id)) return;
	selected.value = id;
	mode.value = "detail";
	error.value = "";
}
async function open(key = "") {
	busy.value = true;
	error.value = "";
	q.value = "";
	metric.value = "";
	page.value = 1;
	mode.value = "list";
	try {
		const result = await factApi.series();
		data.value = result;
		if (result.temporal) update({ ...result.temporal, revision: result.revision });
		if (key) {
			const hit = result.entries.find(r => r.legacyId === key || r.id === key);
			if (hit) view(hit.id);
			else if (metricNames.value.has(key)) metric.value = key;
			else {
				ElMessage.warning("未找到该实例、指标或记录版本");
				return;
			}
		}
		visible.value = true;
	} catch (e) {
		ElMessage.error(message(e));
	} finally {
		busy.value = false;
	}
}
defineExpose({ open });
async function start(r?: Reading) {
	const sequence = ++generation;
	error.value = "";
	mode.value = r ? "revise" : "append";
	binding.value = r?.bindingId || "";
	value.value = r?.value || "";
	series.value = r?.series || "";
	times.value = { ...r?.times };
	sourceIds.value = [...(r?.sourceIds || [])];
	fixedSource.value = false;
	locator.value = r?.provenance?.locator || "";
	scope.value = "";
	category.value = "";
	currency.value = "";
	rowId.value = "";
	scopeIds.value = [];
	venueIds.value = [];
	disclosedBy.value = [];
	subject.value = owner.value?.source || props.ownerId || "";
	if (owner.value?.source) {
		const key = cfg.value?.dateMappings?.[owner.value.type]?.sourceField;
		if (!r && key) sourceIds.value = [...(owner.value.links?.[key] || [])];
	}
	try {
		const id = r?.ownerId || props.ownerId;
		const type = data.value?.owners[id || ""]?.type;
		const fixed = !!type && !!cfg.value?.dateMappings?.[type]?.sharedEvidence;
		const [index, selected] = await Promise.all([sources(), r ? trace("time:" + r.id) : fixed ? trace("edge:" + id) : undefined]);
		if (generation !== sequence) return;
		documents.value = index.documents;
		const link = selected?.links.find(a => a.role === "primary");
		if (link) {
			sourceIds.value = [...link.sources];
			fixedSource.value = fixed;
			if (r) locator.value = link.loc || "";
		}
	} catch {
		if (generation === sequence) error.value = "来源资料加载失败，请重新打开录入窗口";
	}
}
function pickField(key: string) {
	field.value = key;
	ids.value = [...(owner.value?.refs?.[key] || [])];
}
function link() {
	error.value = "";
	mode.value = "reference";
	pickField(fields.value[0][0]);
}
async function save() {
	if (!data.value || busy.value) return;
	const refOnly = mode.value === "reference",
		revise = mode.value === "revise";
	const body: Record<string, unknown> = { kind: "series", action: mode.value, ownerId: activeId.value };
	if (refOnly) Object.assign(body, { field: field.value, ids: ids.value });
	else {
		Object.assign(body, { bindingId: binding.value, value: value.value, sourceIds: sourceIds.value, locator: locator.value });
		if (!relation.value) body.times = times.value;
		if (revise) body.entryId = selected.value;
		else {
			Object.assign(body, {
				series: series.value,
				subjectId: subject.value,
				dimensions: { scope: scope.value, rawCategory: category.value }
			});
			if (rowId.value) body.rowId = rowId.value;
			if (currency.value) body.currency = currency.value;
			if (venueIds.value.length) body.venueIds = venueIds.value;
			if (disclosedBy.value.length) body.disclosedBy = disclosedBy.value;
			if (relation.value) body.scopeIds = [owner.value?.source, owner.value?.target].filter(k => k !== subject.value);
			else if (scopeIds.value.length) body.scopeIds = scopeIds.value;
		}
	}
	busy.value = true;
	error.value = "";
	try {
		const result = await factApi.configureTime(body, props.role, data.value.revision);
		ElMessage.success(refOnly ? "引用已更新" : "已保存新版本");
		emit("saved");
		await open(refOnly ? "" : result.id);
	} catch (e) {
		error.value = message(e);
	} finally {
		busy.value = false;
	}
}
</script>
<template>
	<ElButton
		:class="{ 'series-launcher': !ownerId }"
		:icon="ownerId ? TrendCharts : undefined"
		:loading="busy && !visible"
		:text="!!ownerId"
		:size="ownerId ? 'small' : 'default'"
		@click="open()"
	>
		<svg
			v-if="!ownerId && !(busy && !visible)"
			width="18"
			height="18"
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			stroke-width="1.8"
			stroke-linecap="round"
			stroke-linejoin="round"
			aria-hidden="true"
		>
			<path d="M3 3v17h7M6 13l4-5 3 2 6-7" />
			<circle cx="17" cy="16.5" r="5" />
			<path d="M17 14v2.5l1.7 1" />
		</svg>
		<span title="在存量记录中检索指标和版本">存量指标时序</span>
	</ElButton>
	<ElDialog
		v-model="visible"
		width="min(1080px,96vw)"
		append-to-body
		destroy-on-close
		align-center
		:close-on-click-modal="false"
		:title="ownerId ? name(ownerId) + ' · 指标时序' : '指标时序'"
	>
		<div class="series-body">
			<ElAlert v-if="error" type="error" :title="error" :closable="false" />
			<template v-if="mode === 'list'">
				<div class="series-tools">
					<ElInput v-model="q" clearable placeholder="搜索主体、日期、分类、旧编号或记录版本" />
					<ElSelect v-model="metric" clearable filterable placeholder="全部指标"
						><ElOption v-for="k in titles" :key="k" :label="name(k)" :value="k"
					/></ElSelect>
					<ElLink v-if="metric" type="primary" :href="metricHref(metric)">查看指标定义</ElLink>
					<ElButton v-if="writeable && fields.length" @click="link">编辑引用</ElButton>
					<ElButton v-if="writeable && applicable.length" type="primary" @click="start()">新增取值</ElButton>
				</div>
				<ElTable
					:data="listed"
					height="min(54vh,510px)"
					empty-text="当前范围没有匹配的时序值"
					@row-click="(r: Reading) => view(r.id)"
				>
					<ElTableColumn label="所属方" min-width="140" show-overflow-tooltip
						><template #default="{ row: r }">{{ name(r.ownerId) }}</template></ElTableColumn
					>
					<ElTableColumn label="指标与口径" min-width="200" show-overflow-tooltip
						><template #default="{ row: r }"
							><strong>{{ name(r.metricId) }}</strong
							><small>{{ r.dimensions?.rawCategory || r.dimensions?.scope || r.series }}</small></template
						></ElTableColumn
					>
					<ElTableColumn label="时点或期间" min-width="186"
						><template #default="{ row: r }">{{ dates(r) }}</template></ElTableColumn
					>
					<ElTableColumn align="right" label="取值" min-width="162"
						><template #default="{ row: r }">{{ amount(r.value) }} {{ r.unit.name }}</template></ElTableColumn
					>
					<ElTableColumn label="版本" min-width="110"
						><template #default="{ row: r }"
							><ElButton link type="primary" @click.stop="view(r.id)"
								>第 {{ r.revision }} 版{{ previous.has(r.id) ? " · 旧版" : "" }}</ElButton
							><small>{{ r.assessment }}</small></template
						></ElTableColumn
					>
				</ElTable>
				<ElPagination
					v-model:current-page="page"
					:page-size="10"
					:total="filtered.length"
					layout="total,prev,pager,next,jumper"
				/>
			</template>
			<template v-else-if="mode === 'detail' && current">
				<div class="series-tools">
					<ElButton @click="mode = 'list'">返回列表</ElButton>
					<strong>{{ name(current.metricId) }} · {{ amount(current.value) }} {{ current.unit.name }}</strong>
					<ElButton
						v-if="writeable && !previous.has(current.id) && !slots.get(current.bindingId)?.readOnly"
						@click="start(current)"
						>更正取值</ElButton
					>
				</div>
				<ElDescriptions :column="2" border label-width="120px">
					<ElDescriptionsItem label="所属方">{{ name(current.ownerId) }} · {{ current.ownerId }}</ElDescriptionsItem>
					<ElDescriptionsItem label="观察主体">{{ name(current.subjectId) }}</ElDescriptionsItem>
					<ElDescriptionsItem label="记录版本">{{ current.id }}</ElDescriptionsItem>
					<ElDescriptionsItem label="原观测编号">{{ current.legacyId || "—" }}</ElDescriptionsItem>
					<ElDescriptionsItem
						v-for="(v, k) in current.times"
						:key="k"
						:label="cfg?.fields.find(f => f.id === k)?.name || String(k)"
						>{{ v }}</ElDescriptionsItem
					>
					<ElDescriptionsItem label="指标版本">
						<ElLink type="primary" :href="metricHref(current.metricId)">
							{{ current.metricId }} · {{ slots.get(current.bindingId)?.metricVersion }}
						</ElLink>
					</ElDescriptionsItem>
					<ElDescriptionsItem label="原文取值"
						>{{ current.unit.rawText || current.value }} {{ current.unit.currency }}</ElDescriptionsItem
					>
					<ElDescriptionsItem label="序列">{{ current.series }}</ElDescriptionsItem>
					<ElDescriptionsItem label="统计范围"
						>{{ current.dimensions?.scope || current.route || "—" }} {{ current.dimensions?.rawCategory }}
						{{ current.rowId }}</ElDescriptionsItem
					>
					<ElDescriptionsItem v-if="current.scopeIds" label="限定范围">{{
						current.scopeIds.map(name).join("、")
					}}</ElDescriptionsItem>
					<ElDescriptionsItem v-if="current.disclosedBy" label="披露方">{{
						current.disclosedBy.map(name).join("、")
					}}</ElDescriptionsItem>
					<ElDescriptionsItem v-if="current.venueIds" label="场所">{{
						current.venueIds.map(name).join("、")
					}}</ElDescriptionsItem>
					<ElDescriptionsItem label="来源依据" :span="2">
						<EvidenceButton :target="'time:' + current.id" :calculated="!!current.calculation" />
					</ElDescriptionsItem>
					<ElDescriptionsItem v-if="current.previousId" label="更正前"
						><ElButton link type="primary" @click="view(current.previousId)">{{
							current.previousId
						}}</ElButton></ElDescriptionsItem
					>
					<ElDescriptionsItem v-if="current.calculation" label="计算输入" :span="2">
						<div>公式版本 {{ current.calculation.methodVersion }} · {{ current.calculation.computed }}</div>
						<ElButton v-for="(id, k) in current.calculation.inputs" :key="id" link type="primary" @click="view(id)"
							>{{ k }} · {{ id }}</ElButton
						>
					</ElDescriptionsItem>
					<ElDescriptionsItem v-if="dependents.length" label="后续引用" :span="2"
						><div v-for="r in dependents" :key="r.id">
							<ElButton link type="primary" @click="view(r.id)">{{ name(r.metricId) }} · {{ r.id }}</ElButton>
						</div></ElDescriptionsItem
					>
					<ElDescriptionsItem v-if="referring.length" label="使用此版本" :span="2"
						><div v-for="[id, o] in referring" :key="id">{{ o.name }} · {{ id }}</div></ElDescriptionsItem
					>
				</ElDescriptions>
			</template>
			<ElForm v-else label-width="110px" @submit.prevent>
				<template v-if="mode === 'reference'">
					<ElFormItem label="引用用途"
						><ElSelect :model-value="field" @change="pickField"
							><ElOption v-for="[k, s] in fields" :key="k" :label="s.name" :value="k" /></ElSelect
					></ElFormItem>
					<ElFormItem label="记录版本"
						><ElSelect
							v-model="ids"
							filterable
							multiple
							:multiple-limit="spec?.max || 0"
							placeholder="按企业、指标、日期或版本搜索"
							><ElOption v-for="r in possible" :key="r.id" :label="label(r)" :value="r.id" /></ElSelect
					></ElFormItem>
				</template>
				<template v-else>
					<template v-if="mode === 'append'">
						<ElFormItem label="指标" required
							><ElSelect v-model="binding" filterable @change="times = {}"
								><ElOption v-for="b in applicable" :key="b.id" :label="b.name + ' · ' + b.unit" :value="b.id" /></ElSelect
						></ElFormItem>
						<ElFormItem label="序列标识" required><ElInput v-model="series" placeholder="相同口径沿用原序列标识" /></ElFormItem>
						<ElFormItem v-if="relation" label="观察主体"
							><ElSelect v-model="subject"
								><ElOption
									v-for="id in [owner?.source || '', owner?.target || '']"
									:key="id"
									:label="name(id)"
									:value="id" /></ElSelect
						></ElFormItem>
						<ElFormItem label="统计口径"><ElInput v-model="scope" placeholder="报表范围、统计条件等" /></ElFormItem>
						<ElFormItem label="分类原文"><ElInput v-model="category" /></ElFormItem>
						<ElFormItem label="分类行号"><ElInput v-model="rowId" placeholder="同一分类行的不同指标共用行号" /></ElFormItem>
						<ElFormItem v-if="!relation" label="限定范围"
							><ElSelect v-model="scopeIds" multiple filterable
								><ElOption v-for="[id, o] in choices('scopeIds')" :key="id" :label="o.name" :value="id" /></ElSelect
						></ElFormItem>
						<ElFormItem label="披露方"
							><ElSelect v-model="disclosedBy" multiple filterable
								><ElOption v-for="[id, o] in choices('disclosedBy')" :key="id" :label="o.name" :value="id" /></ElSelect
						></ElFormItem>
						<ElFormItem label="交易场所"
							><ElSelect v-model="venueIds" multiple filterable
								><ElOption v-for="[id, o] in choices('venueIds')" :key="id" :label="o.name" :value="id" /></ElSelect
						></ElFormItem>
						<ElFormItem label="币种"><ElInput v-model="currency" /></ElFormItem>
					</template>
					<ElAlert v-else :closable="false" title="更正后会新增版本，原引用仍指向原版本。" />
					<ElFormItem :label="slot?.name || '取值'" required
						><ElInput v-model="value"
							><template #append>{{ slot?.unit }}</template></ElInput
						></ElFormItem
					>
					<ElFormItem v-if="slot" label="时间"
						><span v-if="relation">使用整笔关系的时间</span><TimeInputs v-else v-model="times" :plan-id="slot.planId"
					/></ElFormItem>
					<ElFormItem label="来源资料" required
						><ElSelect v-model="sourceIds" filterable multiple :disabled="fixedSource"
							><ElOption v-for="[id, o] in sourceOptions" :key="id" :label="o.name" :value="id" /></ElSelect
					></ElFormItem>
					<ElFormItem label="原文位置" required><ElInput v-model="locator" /></ElFormItem>
				</template>
				<ElFormItem
					><ElButton
						@click="
							error = '';
							mode = 'list';
						"
						>取消</ElButton
					><ElButton type="primary" :loading="busy" @click="save">保存</ElButton></ElFormItem
				>
			</ElForm>
		</div>
	</ElDialog>
</template>
<style scoped>
.series-launcher.el-button {
	flex: none;
	height: 34px;
	padding: 0 12px;
	font-size: 14px;
	font-weight: 500;
	color: #2458cf;
	background: #f3f7ff;
	border: 1px solid #c8dafe;
	border-radius: 7px;
}

.series-launcher svg {
	margin-right: 7px;
}

.series-launcher.el-button:hover,
.series-launcher.el-button:focus-visible {
	color: #174dc9;
	background: #e9f1ff;
	border-color: #8fb5ff;
}

.series-launcher.el-button:focus-visible {
	outline: 2px solid #8fb5ff;
	outline-offset: 2px;
}

.series-launcher.el-button:active {
	background: #dceaff;
	border-color: #719ffc;
}

.series-status {
	padding: 0 5px;
	margin-left: 6px;
	font-size: 11px;
	line-height: 20px;
	color: #895100;
	background: #fff3db;
	border-radius: 3px;
}

html.dark .series-status {
	color: #ffda91;
	background: #513918;
}

.series-body {
	max-height: 72vh;
	overflow: auto;
}

.series-tools {
	display: flex;
	gap: 12px;
	align-items: center;
	margin: 4px 0 18px;
}

.series-tools .el-select {
	width: 280px;
}

.series-tools strong {
	flex: 1;
}

.series-body small {
	display: block;
	color: var(--el-text-color-secondary);
}

.series-body .el-pagination {
	margin-top: 14px;
}

.series-body :deep(.el-table__row) {
	cursor: pointer;
}

.series-body :deep(.el-descriptions__content) {
	overflow-wrap: anywhere;
}

.series-body .el-alert {
	margin-bottom: 12px;
}
</style>
