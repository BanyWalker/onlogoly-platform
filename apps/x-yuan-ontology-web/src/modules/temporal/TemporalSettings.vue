<script setup lang="ts">
import { computed, ref, shallowRef, nextTick, onMounted, watch } from "vue";
import { useRoute } from "vue-router";
import { ElMessage, ElMessageBox } from "element-plus";
import { Clock, Connection, Document, ArrowRight, ArrowLeft, Search, RefreshLeft } from "@element-plus/icons-vue";
import { factApi } from "../object-fact/api";
import type { FactCatalog } from "../object-fact/types";
import type { AttributeDef } from "../object-model/types";
import {
	library,
	loadLibrary,
	timeError,
	plan,
	enabled,
	group,
	multi,
	timeType,
	definitions,
	message,
	type Location,
	type Log,
	type Plan
} from "./model";
import AuditLog from "./AuditLog.vue";
import PlanLibrary from "./PlanLibrary.vue";
import BindPlan from "./BindPlan.vue";
import "./temporal.css";
const visible = ref(false),
	pending = ref(false),
	error = ref(""),
	tab = ref("plans"),
	focus = ref("");
const schema = shallowRef<FactCatalog>();
const actions = ref<Log[]>([]),
	showLog = ref(false);
const binder = ref<InstanceType<typeof BindPlan>>(),
	position = ref<Location>();
const directory = ref<InstanceType<typeof PlanLibrary>>();
const assign = ref<Plan>();
const q = ref(""),
	area = ref("全部"),
	filter = ref("全部"),
	page = ref(1);
const scroll = ref<HTMLElement>();
const pageSize = 20;
const filtered = computed(() => q.value || area.value !== "全部" || filter.value !== "全部");
watch([q, area, filter, assign], () => {
	page.value = 1;
	scroll.value?.scrollTo(0, 0);
});
function clearFilters() {
	q.value = "";
	filter.value = area.value = "全部";
	page.value = 1;
}
async function leave(done: () => void) {
	if (directory.value?.busy) return;
	if (directory.value?.editing) {
		try {
			await ElMessageBox.confirm("尚未保存本次修改，确认放弃？", "放弃修改", {
				confirmButtonText: "放弃修改",
				cancelButtonText: "继续编辑"
			});
		} catch {
			return;
		}
	}
	done();
}
function switchTab(key: string) {
	assign.value = undefined;
	clearFilters();
	tab.value = key;
}
function applyItem(p: Plan) {
	focus.value = p.id;
	switchTab("guide");
	assign.value = p;
}
function cancelApply() {
	switchTab("plans");
}
const catalogue = computed(() => {
	const uses = new Map(library.value.bindings.map(b => [JSON.stringify([b.target, b.typeId, b.attributeId]), b.planId]));
	function row(loc: Location, name: string, attr?: AttributeDef, identity?: string[]) {
		const allowed = !attr || enabled(attr, identity);
		const title = name + (attr ? " · " + attr.name : "");
		const code = loc.attributeId || loc.typeId;
		const isMulti = !!attr && multi(attr);
		const format = attr ? timeType(attr) + " · " + (isMulti ? "多值" : "单值") : "关系明细";
		const planId = uses.get(JSON.stringify([loc.target, loc.typeId, loc.attributeId]));
		const status = plan(planId)?.name || (allowed ? "未启用" : "随原记录");
		const search = [title, loc.typeId, code, group(loc), status, ...(planId ? definitions(planId).map(f => f.name) : [])]
			.join(" ")
			.toLowerCase();
		return { title, code, area: group(loc), allowed, format, isMulti, planId, status, loc, search };
	}
	const rows: ReturnType<typeof row>[] = [];
	for (const t of schema.value?.types || [])
		for (const a of t.attributes)
			if (!a.inherited)
				rows.push(row({ target: "object", typeId: t.id, attributeId: a.id }, t.name, a, t.identitySpec?.attributes));
	for (const t of schema.value?.relations || []) {
		rows.push(row({ target: "relation", typeId: t.id, attributeId: "" }, t.name));
		for (const a of t.recordSchema?.attributes || [])
			if (!a.inherited)
				rows.push(
					row({ target: "relation", typeId: t.id, attributeId: a.id }, t.name, a, t.recordSchema?.identitySpec?.attributes)
				);
	}
	return rows.sort((a, b) => Number(!!b.planId) - Number(!!a.planId));
});
const results = computed(() => {
	const words = q.value.trim().toLowerCase().split(/\s+/);
	return catalogue.value.filter(r => {
		if (assign.value && (!r.allowed || (r.loc.target === "relation" && !assign.value.supportsRelation))) return false;
		if (area.value !== "全部" && area.value !== r.area) return false;
		if (filter.value === "已启用" && !r.planId) return false;
		if (filter.value === "多值" && !r.isMulti) return false;
		if (filter.value === "未启用" && (!r.allowed || r.planId)) return false;
		if (filter.value === "随原记录" && r.allowed) return false;
		return words.every(w => r.search.includes(w));
	});
});
async function open(id = "") {
	visible.value = true;
	pending.value = true;
	error.value = "";
	focus.value = id;
	switchTab("plans");
	try {
		await loadLibrary();
		if (timeError.value) throw Error(timeError.value);
		schema.value = await factApi.catalog();
	} catch (e) {
		error.value = message(e);
	} finally {
		pending.value = false;
	}
}
const route = useRoute();
onMounted(() => {
	if (typeof route.query.temporalPlan === "string") open(route.query.temporalPlan);
});
async function audit() {
	try {
		actions.value = (await factApi.temporal("", true)).events || [];
		showLog.value = true;
	} catch (e) {
		ElMessage.error(message(e));
	}
}
async function link(l: Location) {
	position.value = l;
	await nextTick();
	await binder.value?.open();
}
</script>
<template>
	<button type="button" class="ts-trigger" @click="open()">
		<ElIcon><Clock /></ElIcon>时序配置
	</button>
	<ElDialog
		v-model="visible"
		title="时序配置"
		append-to-body
		class="ts-dialog t2 te-ui"
		width="min(1040px,96vw)"
		:before-close="leave"
		align-center
		:close-on-click-modal="false"
		destroy-on-close
	>
		<template #header="{ titleId }"
			><div :id="titleId" class="te-title">
				<span class="te-symbol"
					><ElIcon><Clock /></ElIcon></span
				><span>时序配置</span>
				<ElButton link type="primary" style="margin-left: auto; margin-right: 24px" :icon="Document" @click="audit"
					>操作日志</ElButton
				>
			</div></template
		>
		<nav class="tl-tabs" aria-label="时序配置">
			<button
				v-for="(name, key) in { plans: '时序方案', guide: '方案关联' }"
				:key="key"
				type="button"
				:aria-pressed="tab === key"
				@click="tab !== key && leave(() => switchTab(key))"
			>
				{{ name }}
			</button>
		</nav>
		<div v-if="pending" v-loading="true" class="ts-pane" style="min-height: 360px"></div>
		<div v-else-if="error" class="ts-pane">
			<ElAlert type="error" :title="error" :closable="false" /><ElButton @click="open(focus)">重试</ElButton>
		</div>
		<PlanLibrary
			v-else-if="schema && tab === 'plans'"
			ref="directory"
			:catalog="schema"
			:focus="focus"
			@back="visible = false"
			@apply="applyItem"
			@link="link"
		/>
		<template v-else>
			<div class="ts-pane catalog8">
				<div v-if="assign" class="tm-heading tl-applying">
					<b>选择使用位置 · {{ assign.name }}</b
					><button class="ts-text" @click="cancelApply">
						<ElIcon><ArrowLeft /></ElIcon>返回方案
					</button>
				</div>
				<div class="filters8">
					<div class="te-search">
						<ElIcon><Search /></ElIcon
						><input v-model="q" type="search" placeholder="搜索类型、属性、方案或标识" aria-label="搜索类型、属性或标识" />
					</div>
					<select v-model="area" aria-label="类型">
						<option value="全部">全部类型</option>
						<option v-for="f in ['对象属性', '关系明细', '关系属性']" :key="f">{{ f }}</option>
					</select>
					<select v-model="filter" aria-label="范围">
						<option value="全部">全部配置</option>
						<option v-for="f in ['已启用', '多值', '随原记录', '未启用']" :key="f">{{ f }}</option>
					</select>
					<button type="button" class="ts-text" :disabled="!filtered" @click="clearFilters">
						<ElIcon><RefreshLeft /></ElIcon>重置
					</button>
				</div>
				<div ref="scroll" class="te-guide">
					<div class="g7-row head8"><b>名称</b><span>标识</span><span>类型</span><span>时序配置</span></div>

					<a
						v-for="r in results.slice((page - 1) * pageSize, page * pageSize)"
						:key="r.code + '-' + r.loc.typeId + '-' + r.area"
						class="g7-row"
						:href="r.allowed ? '#' : undefined"
						@click.prevent="r.allowed && link(r.loc)"
					>
						<b
							><ElIcon class="te-row-icon" :class="{ relation: r.loc.target === 'relation' }"
								><Connection v-if="r.loc.target === 'relation'" /><Document v-else /></ElIcon
							>{{ r.title }}</b
						>
						<span class="te-code">{{ r.code }}</span
						><span>{{ r.format }}</span>
						<span
							><span class="te-status" :class="{ linked: !!r.planId, passive: !r.allowed }">{{ r.status }}</span></span
						>
						<ElIcon v-if="r.allowed"><ArrowRight /></ElIcon>
					</a>
					<div v-if="!results.length" class="tl-none">
						没有匹配的使用位置
						<button v-if="filtered" type="button" class="ts-text" @click="clearFilters">清除筛选</button>
					</div>
				</div>
			</div>
			<div class="ts-footer">
				<small>共 {{ results.length }} 项</small
				><ElPagination
					v-if="results.length > pageSize"
					v-model:current-page="page"
					:total="results.length"
					:page-size="pageSize"
					:pager-count="5"
					small
					layout="prev, pager, next"
				/><span class="fill"></span
				><ElButton
					v-if="!assign && filter === '已启用'"
					type="primary"
					plain
					@click="
						filter = '未启用';
						area = '全部';
						q = '';
					"
					>配置新位置</ElButton
				><ElButton @click="visible = false">关闭</ElButton>
			</div>
		</template>
	</ElDialog>
	<BindPlan
		v-if="position"
		ref="binder"
		:position="position"
		:catalog="schema"
		:initial="assign?.id"
		no-trigger
		@done="assign && cancelApply()"
	/>
	<AuditLog v-if="showLog && schema" :catalog="schema" :actions="actions" @close="showLog = false" />
</template>
