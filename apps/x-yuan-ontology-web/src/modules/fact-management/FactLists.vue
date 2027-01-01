<script setup lang="ts">
import { computed, reactive, ref, nextTick, watch, onMounted, type Component } from "vue";
import {
	Search,
	Filter,
	RefreshRight,
	Document,
	FolderOpened,
	ArrowRight,
	Link,
	OfficeBuilding,
	Connection,
	TrendCharts,
	DataAnalysis,
	EditPen,
	Files,
	CircleCheck,
	Notebook,
	Sort,
	Picture,
	VideoCamera,
	ArrowLeft
} from "@element-plus/icons-vue";
import {
	docs,
	papers,
	docURL,
	inbox,
	state,
	numPending,
	subjects,
	person,
	who,
	dname,
	dcode,
	domain,
	view,
	linkedTo,
	linkedFacts,
	docState,
	docReason,
	eventsOf,
	dateText,
	useDesk
} from "./store";
import {
	grouped,
	docIndex,
	place,
	summarize,
	valueText,
	records,
	checkLabel,
	checksFor,
	logFor,
	allGroups,
	kinds
} from "./projection";
import type { Fact, Group, Doc, Lead, Listed, Dialog } from "./types";
const desk = useDesk();
const props = defineProps<{ tab: number; focus: string }>();
const emit = defineEmits<{
	go: [tab: number, id: string];
	select: [id: string];
	form: [dialog: Dialog];
	inspect: [id: string];
	check: [group: Group];
}>();
type Row = Group | Listed<Doc> | Listed<Lead>;
const q = () => ({ text: "", subject: "", kind: "", status: "", doc: "", role: "", start: "", end: "", cut: "", scope: "" });
const filters = reactive([q(), q(), q()]);
filters[0].subject = new URLSearchParams(location.search).get("subject") || "";
const t = computed(() => props.tab),
	f = computed(() => filters[t.value]),
	grid = ref(),
	side = ref(),
	expand = ref(false),
	sort = ref(""),
	marked = ref<string[]>([]),
	size = ref(15),
	pages = reactive([1, 1, 1]),
	picked = reactive(["", "", ""]);
const showDetails = ref(false);
const page = computed({ get: () => pages[t.value], set: n => (pages[t.value] = n) });
const icons: Record<string, Component> = {
	对象实例: OfficeBuilding,
	对象属性: Notebook,
	时序取值: TrendCharts,
	关系明细: Connection,
	历史复算: DataAnalysis,
	图片: Picture,
	视频: VideoCamera,
	来源资料: Files,
	文字: EditPen
};
const types = computed(() =>
	t.value === 0 ? Object.entries(kinds) : t.value === 1 ? ["自动接收", "手工录入", "资料登记"].map(v => [v, v]) : []
);
const tone = (s: string) =>
	["已登记", "已完成", "已记录", "确认无误", "已核验"].includes(s)
		? "ok"
		: ["已复算"].includes(s)
			? "calc"
			: ["已更正", "处理中", "修正取值"].includes(s)
				? "blue"
				: ["不予登记", "已撤回"].includes(s)
					? "off"
					: "wait";
const statuses = computed(
	() =>
		[
			["待核", "需复核", "已更正", "已复算", "已撤回"],
			["待处理", "处理中", "已完成"],
			["待处理", "已登记", "不予登记"]
		][t.value]
);
const words = (s: string) =>
	f.value.text
		.trim()
		.toLowerCase()
		.split(/\s+/)
		.filter(Boolean)
		.every(k => s.toLowerCase().includes(k));
const moreCount = computed(
	() => ["scope", "cut", "role", "start", "end", "doc"].filter(k => f.value[k as keyof ReturnType<typeof q>]).length
);
const hasFilter = computed(() => Object.values(f.value).some(Boolean) || (!t.value && sort.value));
const pool = computed<Row[]>(() => {
	const a = f.value;
	if (t.value === 1)
		return inbox.value
			.filter(
				l =>
					(!a.subject || l.names.includes(a.subject)) &&
					(!a.kind || l.origin === a.kind) &&
					words(
						[l.title, l.id, l.text, ...l.names.map(id => who(l, id)), ...l.sources.map(id => dcode(id) + " " + dname(id))].join(
							" "
						)
					)
			)
			.map(x => ({ ...x, status: state(x) }));
	if (t.value === 2)
		return docs.value.filter(d => words([d.name, d.url, docReason(d.id)].join(" "))).map(x => ({ ...x, status: docState(x.id) }));
	if (!a.text.trim() && !a.kind && !a.subject && !moreCount.value) return allGroups.value;
	const sub = a.subject;
	const matches = records.value.filter(r => {
		if ((a.kind && r.kind !== a.kind) || (a.doc && !r.material.includes(a.doc))) return false;
		if (
			sub &&
			!(a.role === "发布方"
				? r.publishers?.includes(sub)
				: a.role === "关系对端"
					? r.target === sub
					: a.role === "记录主体"
						? r.subject === sub
						: r.subject === sub || r.target === sub)
		)
			return false;
		if (
			(a.start && ((!r.end && !r.start) || (r.end || r.start).slice(0, 10) < a.start)) ||
			(a.end && ((!r.end && !r.start) || (r.start || r.end).slice(0, 10) > a.end))
		)
			return false;
		if (
			(a.cut && (!r.day || r.day > a.cut)) ||
			(a.scope && ![r.report, r.category, r.scope, r.categoryGroup].join(" ").includes(a.scope))
		)
			return false;
		return words(r.search + " " + r.type);
	});
	return grouped(matches);
});
function mainStatus(x: Row) {
	if (!("kind" in x) || x.dead) return x.status;
	const label = checkLabel(x);
	if (label.startsWith("已核验") && x.status === "待核") return "已核验";
	return label === "待核实" ? "待核" : label === "需复核" ? label : x.status;
}
const statusList = (x: Row) =>
	"kind" in x
		? [...new Set([...x.items.map(a => a.status).filter(a => a !== "待核" || mainStatus(x) !== "已核验"), mainStatus(x)])]
		: [x.status];
const counts = computed(() => {
	const out: Record<string, number> = {};
	for (const x of pool.value) for (const s of statusList(x)) out[s] = (out[s] || 0) + 1;
	return out;
});
const results = computed(() => {
	const list = pool.value.filter(x => !f.value.status || statusList(x).includes(f.value.status));
	if (t.value === 0 && sort.value)
		(list as Group[]).sort(
			(a, b) => (a.end || a.start || "").localeCompare(b.end || b.start || "") * (sort.value === "desc" ? -1 : 1)
		);
	return list;
});
const shown = computed(() => results.value.slice((page.value - 1) * size.value, page.value * size.value));
const active = computed(() => shown.value.find(r => r.id === picked[t.value]) || shown.value[0]);
const fact = computed(() => (t.value === 0 ? (active.value as Group) : undefined));
const doc = computed(() => (t.value === 2 ? (active.value as Listed<Doc>) : undefined));
const refs = computed(() => (fact.value ? [...new Set(fact.value.items.flatMap(v => v.material))] : []));
const checks = computed(() =>
	fact.value ? fact.value.items.flatMap(r => logFor(r.id)).sort((a, b) => b.at.localeCompare(a.at)) : []
);
const leadRefs = computed(() =>
	fact.value ? inbox.value.filter(l => fact.value?.items.some(r => linkedFacts(r.id).includes(l))) : []
);
const pagePicks = computed(() => shown.value.filter(x => x.status === "待处理").map(x => x.id));
const nChecked = computed(() => pagePicks.value.filter(id => marked.value.includes(id)).length);
function toggle(id: string) {
	marked.value = marked.value.includes(id) ? marked.value.filter(v => v !== id) : [...marked.value, id];
}
function all(v: unknown) {
	marked.value = v
		? [...new Set([...marked.value, ...pagePicks.value])]
		: marked.value.filter(id => !pagePicks.value.includes(id));
}
const docGroups = computed<Record<string, Fact[]>>(() => docIndex.value.get(doc.value?.id || "") || {});
const group = ref(""),
	find = ref("");
const used = computed(() => Object.entries(docGroups.value).filter(([, v]) => v.length));
const docItems = computed(() =>
	(docGroups.value[group.value] || []).filter(x => x.search.includes(find.value.toLowerCase().trim()))
);
const statusCount = (n: number) => n.toLocaleString("zh-CN");
const when = (x: Fact) => [x.start, x.end].filter(Boolean).join(" 至 ") || x.period || "—";
const loc = (g: Group, id: string) => {
	const item = g.items.find(x => x.material.includes(id));
	return item ? place(item, id) : "";
};
function sourceCaption(g: Group, id: string) {
	return loc(g, id) || "关联资料";
}
const opened = ref(false);
const leadTitle = (l: Lead) => l.title || l.text.slice(0, 45);
function clear() {
	const n = t.value;
	Object.assign(filters[n], q());
	showDetails.value = false;
	if (!n) {
		sort.value = "";
		expand.value = false;
	}
	if (n === 2) marked.value = [];
	pages[n] = 1;
}
function select(row: Row) {
	if (t.value === 1) {
		emit("go", 1, row.id);
		return;
	}
	picked[t.value] = row.id;
	emit("select", row.id);
	showDetails.value = true;
}
function form(mode: string, ids?: string[]) {
	emit("form", { mode, ids: ids || marked.value.slice() });
}
function viewDoc(id: string) {
	emit("go", 2, id);
}
function pageTo(n: number) {
	pages[t.value] = n;
	const a = shown.value[0];
	if (a && t.value !== 1) {
		picked[t.value] = a.id;
		emit("select", a.id);
	}
}
function locate(n: number, id: string) {
	if (n === 1) return;
	if (!id) {
		showDetails.value = false;
		return;
	}
	nextTick(async () => {
		const index = () => results.value.findIndex(v => v.id === id || (n === 0 && "kind" in v && v.items.some(a => a.id === id)));
		if (index() < 0) {
			clear();
			await nextTick();
		}
		const pos = index();
		if (pos >= 0) {
			pages[n] = Math.floor(pos / size.value) + 1;
			picked[n] = results.value[pos].id;
			showDetails.value = true;
			nextTick(() => grid.value?.querySelector("tr.current")?.scrollIntoView({ block: "nearest" }));
		}
	});
}
function refresh(v?: { lead?: string; source?: string }) {
	marked.value = marked.value.filter(id => docState(id) === "待处理");
	if (v?.lead) {
		Object.assign(filters[1], q());
		pages[1] = 1;
	}
	if (v?.source && t.value === 2 && !f.value.status) locate(2, v.source);
}
defineExpose({ locate, refresh });
watch(
	filters,
	() => {
		showDetails.value = false;
		page.value = 1;
		if (grid.value) grid.value.scrollTop = 0;
	},
	{ deep: true }
);
watch(
	() => f.value.status,
	() => {
		if (t.value === 2) marked.value = [];
	}
);
watch([t, size, page], () => {
	if (grid.value) grid.value.scrollTop = 0;
});
watch(size, () => pages.fill(1));
watch(
	() => results.value.length,
	n => {
		if (page.value > Math.max(1, Math.ceil(n / size.value))) page.value = 1;
	}
);
watch(
	() => active.value?.id,
	() => {
		if (side.value) side.value.scrollTop = 0;
		opened.value = false;
		find.value = "";
		group.value = used.value[0]?.[0] || "";
	},
	{ immediate: true }
);
onMounted(() => locate(t.value, props.focus));
</script>
<template>
	<div class="fd-lists">
		<div class="fd-filter">
			<el-input
				v-model="f.text"
				class="fd-search"
				:prefix-icon="Search"
				clearable
				:placeholder="['搜索主体、事实内容或字段', '搜索线索内容、实例或来源', '搜索资料名称、链接或不予登记原因'][t]"
				aria-label="搜索"
			/>
			<el-select v-if="t !== 2" v-model="f.subject" filterable clearable placeholder="全部主体" aria-label="主体"
				><el-option v-for="s in subjects" :key="s.id" :value="s.id" :label="s.name"
			/></el-select>
			<el-select
				v-if="t !== 2"
				v-model="f.kind"
				clearable
				filterable
				:placeholder="t === 1 ? '全部来源' : '全部内容'"
				aria-label="类型"
				><el-option v-for="[key, v] in types" :key="key" :value="key" :label="v"
			/></el-select>
			<el-button v-if="!t" :icon="Filter" :type="expand || moreCount ? 'primary' : ''" plain @click="expand = !expand"
				>更多筛选{{ moreCount ? " · " + moreCount : "" }}</el-button
			>
			<el-button :icon="RefreshRight" text :disabled="!hasFilter && !marked.length" @click="clear">重置</el-button>
			<template v-if="t === 2 && desk.writable"
				><i class="grow" /><el-button v-if="marked.length" @click="form('不予登记')">不予登记</el-button
				><el-button :disabled="!marked.length" :type="marked.length ? 'primary' : ''" :icon="Link" @click="form('登记为线索')"
					>{{ marked.length > 1 ? "合并登记为一条线索" : "登记为线索"
					}}{{ marked.length ? "（" + marked.length + "）" : "" }}</el-button
				></template
			>
		</div>
		<div v-if="!t && expand" class="fd-more inputs">
			<label
				>来源资料<el-select v-model="f.doc" clearable filterable placeholder="全部资料"
					><el-option v-for="d in docs" :key="d.id" :value="d.id" :label="d.name" /></el-select
			></label>
			<label
				>主体角色<el-select v-model="f.role" clearable placeholder="参与双方"
					><el-option v-for="s in ['记录主体', '发布方', '关系对端']" :key="s" :value="s" /></el-select
			></label>
			<label>统计口径或分类<el-input v-model="f.scope" placeholder="输入口径或分类" clearable /></label>
			<label>业务时间起<input v-model="f.start" type="date" /></label
			><label>业务时间止<input v-model="f.end" type="date" /></label
			><label>公开日期截至<input v-model="f.cut" type="date" /></label>
			<small v-if="f.start && f.end && f.end < f.start" class="all warn">业务时间止不能早于起始日期。</small>
		</div>
		<div class="fd-pills">
			<span v-if="t === 2" class="muted">登记状态</span
			><button v-for="s in ['', ...statuses]" :key="s" :class="{ on: s === f.status }" @click="f.status = s">
				{{ s || "全部" }}<small>{{ statusCount(s ? counts[s] || 0 : pool.length) }}</small>
			</button>
			<i class="grow" /><template v-if="t === 2 && marked.length"
				><span>已选 {{ marked.length }} 份</span><button class="ln" @click="marked = []">清空选择</button></template
			>
		</div>
		<div class="fd-split" :class="{ single: t === 1, peek: showDetails && active }">
			<div class="fd-left">
				<div ref="grid" class="fd-grid">
					<table v-if="t === 0" class="fd-table fd-values">
						<colgroup>
							<col width="21%" />
							<col width="39%" />
							<col width="17%" />
							<col width="12%" />
							<col width="11%" />
						</colgroup>
						<thead>
							<tr>
								<th>主体</th>
								<th>事实内容</th>
								<th>
									<button @click="sort = sort === 'desc' ? 'asc' : sort === 'asc' ? '' : 'desc'">
										业务时间 <el-icon v-if="!sort"><Sort /></el-icon>{{ sort === "desc" ? "↓" : sort ? "↑" : "" }}
									</button>
								</th>
								<th>状态</th>
								<th>操作</th>
							</tr>
						</thead>
						<tbody>
							<tr
								v-for="x in shown as Group[]"
								:key="x.id"
								:class="{ current: active === x }"
								tabindex="0"
								@click="select(x)"
								@keydown.enter.self="select(x)"
							>
								<td>
									<b :title="person(x.subject)">{{ person(x.subject) }}</b
									><small
										>{{ x.type
										}}<button
											v-if="x.primaryDoc"
											class="ln fd-mini-doc"
											:title="dname(x.primaryDoc)"
											@click.stop="viewDoc(x.primaryDoc)"
										>
											· {{ dcode(x.primaryDoc) }}{{ x.docCount > 1 ? " +" + (x.docCount - 1) : "" }}
										</button></small
									>
								</td>
								<td>
									<b :title="x.caption" class="fd-caption"
										><el-icon :class="x.target ? 'orange' : x.input ? 'violet' : 'accent'"
											><component :is="icons[x.kind]" /></el-icon
										>{{ x.target || x.type === "基本信息" || x.items.length > 1 ? x.caption : x.title }}</b
									>
									<small v-if="x.project && x.items.length === 1" class="numeric">{{ valueText(x) }}</small
									><small v-else-if="x.type === '实例属性'" :title="valueText(x)">{{ valueText(x) }}</small
									><small v-else-if="x.project && x.items.length > 1" class="fd-figures"
										><span v-for="v in x.items" :key="v.id">{{ v.short || v.title }} {{ valueText(v) }}</span></small
									><small v-else :title="x.note">{{ x.note || x.type }}</small>
								</td>
								<td>
									<span class="clip">{{ x.start || x.end || x.period || "—" }}</span
									><small v-if="x.start && x.end">至 {{ x.end }}</small
									><small v-else-if="x.pending">日期待核</small>
								</td>
								<td>
									<span class="dot" :class="tone(mainStatus(x))">{{ mainStatus(x) }}</span
									><small v-if="checkLabel(x).startsWith('已核验')">{{ checkLabel(x) }}</small>
								</td>
								<td>
									<button
										v-if="!x.dead && desk.writable"
										class="ln"
										@click.stop="
											select(x);
											emit('check', x);
										"
									>
										重新核验</button
									><button v-else class="ln" @click.stop="emit('inspect', x.id)">查看</button>
								</td>
							</tr>
						</tbody>
					</table>
					<table v-else-if="t === 1" class="fd-table fd-leads">
						<colgroup>
							<col width="30%" />
							<col width="15%" />
							<col width="23%" />
							<col width="13%" />
							<col width="10%" />
							<col width="9%" />
						</colgroup>
						<thead>
							<tr>
								<th>线索内容</th>
								<th>涉及实例</th>
								<th>来源资料</th>
								<th>核实进度</th>
								<th>状态</th>
								<th>操作</th>
							</tr>
						</thead>
						<tbody>
							<tr
								v-for="l in shown as Listed<Lead>[]"
								:key="l.id"
								tabindex="0"
								@click="select(l)"
								@keydown.enter.self="select(l)"
							>
								<td>
									<div class="line">
										<span class="fd-ico" :class="{ purple: l.type === '视频' || l.type === '图片' }"
											><el-icon><component :is="icons[l.type] || Document" /></el-icon
										></span>
										<div class="grow">
											<b :title="l.title">{{ leadTitle(l) }}</b
											><small :title="l.text">{{ l.text || l.file?.name || l.sources.map(dname).join("、") || l.type }}</small>
										</div>
									</div>
								</td>
								<td>
									<b v-if="l.names.length" :title="l.names.map(id => who(l, id)).join('、')">{{
										l.names.map(id => who(l, id)).join("、")
									}}</b
									><span v-else class="soft">未关联</span><small v-if="l.names.length > 1">{{ l.names.length }} 个实例</small>
								</td>
								<td>
									<button v-for="d in l.sources.slice(0, 2)" :key="d" class="ln clip" @click.stop="viewDoc(d)">
										{{ dname(d) }}</button
									><small>{{ l.origin }} · {{ l.sources.length ? l.sources.length + " 份资料" : l.type }}</small>
								</td>
								<td>
									<span v-if="!l.items.length && !l.news.length && !l.created?.length" class="soft">{{
										l.draft ? "草稿未完成" : "未添加核实项"
									}}</span
									><template v-else
										>{{ l.items.filter(i => i.done).length + (l.created?.length || 0) }} /
										{{ l.items.length + l.news.length + (l.created?.length || 0) }} 项<small>{{
											numPending(l) ? numPending(l) + " 项待提交" : l.closed ? "已处理" : "有未匹配内容"
										}}</small></template
									>
								</td>
								<td>
									<span class="dot" :class="tone(l.status)">{{ l.status }}</span>
								</td>
								<td>
									<button class="ln">
										{{ l.closed ? "查看结果" : l.status === "处理中" ? "继续核实" : "核实线索" }}
										<el-icon><ArrowRight /></el-icon>
									</button>
								</td>
							</tr>
						</tbody>
					</table>
					<table v-else class="fd-table fd-docs">
						<colgroup>
							<col width="40" />
							<col />
							<col width="113" />
							<col width="99" />
							<col width="167" />
						</colgroup>
						<thead>
							<tr>
								<th>
									<el-checkbox
										aria-label="选择本页待处理资料"
										:disabled="!desk.writable || !pagePicks.length"
										:indeterminate="nChecked > 0 && nChecked < pagePicks.length"
										:model-value="nChecked > 0 && nChecked === pagePicks.length"
										@change="all"
									/>
								</th>
								<th>资料名称</th>
								<th>关联线索</th>
								<th>登记状态</th>
								<th>操作</th>
							</tr>
						</thead>
						<tbody>
							<tr
								v-for="d in shown as Listed<Doc>[]"
								:key="d.id"
								:class="{ current: active === d, marked: marked.includes(d.id) }"
								tabindex="0"
								@click="select(d)"
								@keydown.enter.self="select(d)"
							>
								<td @click.stop>
									<el-checkbox
										:aria-label="'选择 ' + d.name"
										:disabled="!desk.writable || d.status !== '待处理'"
										:model-value="marked.includes(d.id)"
										@change="toggle(d.id)"
									/>
								</td>
								<td>
									<b :title="d.name">{{ d.name }}</b
									><small
										><el-icon><Document /></el-icon>
										<a
											v-if="docURL(d)"
											class="fd-anchor"
											:href="docURL(d)"
											:title="d.url"
											target="_blank"
											rel="noopener noreferrer"
											@click.stop
											>{{ domain(d) }} ↗</a
										>
										<template v-if="docReason(d.id)"> · {{ docReason(d.id) }}</template></small
									>
								</td>
								<td>{{ linkedTo(d.id).length }} 条</td>
								<td>
									<span class="dot" :class="tone(d.status)">{{ d.status }}</span>
								</td>
								<td>
									<div class="fd-links">
										<span v-if="!desk.writable && d.status !== '已登记'">—</span
										><template v-else-if="d.status === '待处理'"
											><button
												class="ln"
												@click.stop="form('登记为线索', marked.length > 1 && marked.includes(d.id) ? undefined : [d.id])"
											>
												{{ marked.length > 1 && marked.includes(d.id) ? "合并登记" : "登记为线索" }}</button
											><button class="ln" @click.stop="form('不予登记', [d.id])">不予登记</button></template
										>
										<template v-else-if="d.status === '不予登记'"
											><button class="ln" @click.stop="form('修改原因', [d.id])">修改原因</button
											><button class="ln" @click.stop="form('恢复待处理', [d.id])">恢复待处理</button></template
										>
										<button
											v-else
											class="ln"
											@click.stop="linkedTo(d.id).length === 1 ? emit('go', 1, linkedTo(d.id)[0].id) : select(d)"
										>
											查看线索（{{ linkedTo(d.id).length }}）
										</button>
									</div>
								</td>
							</tr>
						</tbody>
					</table>
					<div v-if="!shown.length" class="fd-empty">
						<el-icon><FolderOpened /></el-icon>暂无匹配内容<el-button v-if="hasFilter" link type="primary" @click="clear"
							>重置筛选</el-button
						>
					</div>
				</div>
				<div class="fd-foot">
					<span>共 {{ statusCount(results.length) }} {{ ["组", "条", "份"][t] }}</span
					><el-pagination
						:total="results.length"
						:page-size="size"
						:current-page="page"
						:page-sizes="[10, 15, 30, 50]"
						:pager-count="5"
						layout="sizes,prev,pager,next"
						@current-change="pageTo"
						@size-change="(n: number) => (size = n)"
					/>
				</div>
			</div>

			<aside v-if="t !== 1 && active" ref="side" :key="active.id" class="fd-side">
				<div class="fd-side-head">
					<button class="ln narrow" @click="showDetails = false">
						<el-icon><ArrowLeft /></el-icon> 返回列表
					</button>
					<h3>{{ t === 0 ? "事实详情" : "资料详情" }}</h3>
					<i class="grow" /><span class="dot" :class="tone(mainStatus(active))">{{ mainStatus(active) }}</span>
				</div>
				<template v-if="fact">
					<div class="fd-subject">
						<span class="fd-ico"
							><el-icon><component :is="icons[fact.kind]" /></el-icon
						></span>
						<div class="grow">
							<h2>{{ person(fact.subject) }}</h2>
							<small>{{ fact.type }}&emsp;·&emsp;{{ fact.subject }}</small>
						</div>
					</div>
					<div class="fd-paper">
						<b>{{
							fact.items.length > 1 && fact.project
								? fact.caption
								: fact.target
									? summarize(fact)
									: fact.type === "基本信息"
										? fact.caption
										: fact.title
						}}</b>
						<small v-if="fact.start || fact.end || fact.period">{{ when(fact) }}{{ fact.pending ? " · 日期待核" : "" }}</small>
						<small v-if="fact.report || fact.category">{{
							[fact.report && fact.report + "口径", fact.items.length === 1 ? fact.category : ""].filter(Boolean).join(" · ")
						}}</small>
						<div v-for="o in checksFor(fact).slice(0, opened ? 100 : 4)" :key="o.record.id + o.key" class="fd-pairs">
							<span>{{ o.key }}</span
							><strong class="numeric" :class="{ big: fact.project && fact.items.length === 1 }">{{ o.value }}</strong>
						</div>
						<button v-if="checksFor(fact).length > 4" class="ln" @click="opened = !opened">
							{{ opened ? "收起" : "展开全部 " + checksFor(fact).length + " 项" }}
						</button>
					</div>
					<p v-if="fact.stale" class="fd-warn">输入已变动，历史复算结果需复核。</p>
					<div class="line">
						<el-button @click="emit('inspect', fact.id)">完整记录</el-button
						><el-button v-if="!fact.dead && desk.writable" type="primary" :icon="CircleCheck" @click="emit('check', fact)"
							>重新核验</el-button
						>
					</div>
					<h4>
						来源依据 <small>{{ refs.length }}</small>
					</h4>
					<div v-for="id in refs" :key="id" class="fd-ref">
						<button class="ln" @click="viewDoc(id)">
							<el-icon><Document /></el-icon> {{ dname(id) }}
						</button>
						<small>{{ sourceCaption(fact, id) }}</small>
						<a
							v-if="papers.get(id) && docURL(papers.get(id), loc(fact, id))"
							:href="docURL(papers.get(id), loc(fact, id))"
							target="_blank"
							rel="noopener"
							>打开外链 ↗</a
						>
					</div>
					<p v-if="!refs.length" class="muted">{{ fact.source || "尚未关联来源资料" }}</p>
					<template v-if="checks.length"
						><h4>
							核验记录 <small>{{ checks.length }}</small>
						</h4>
						<div v-for="a in checks" :key="a.at" class="fd-ref">
							<div class="line">
								<b>{{ a.key }}</b
								><i class="grow" /><span class="dot" :class="tone(a.outcome)">{{ a.outcome }}</span>
							</div>
							<p>
								<del v-if="a.before !== a.after">{{ a.before }} → </del>{{ a.after }}
							</p>
							<p v-if="a.note">{{ a.note }}</p>
							<button v-if="a.doc" class="ln" @click="viewDoc(a.doc)">{{ dname(a.doc) }}</button
							><small>{{ [a.loc, dateText(a.at)].filter(Boolean).join(" · ") }}</small>
						</div></template
					>
					<template v-if="leadRefs.length"
						><h4>相关线索</h4>
						<button v-for="l in leadRefs" :key="l.id" class="fd-jump" @click="emit('go', 1, l.id)">
							{{ l.title }}<el-icon><ArrowRight /></el-icon></button
					></template>
					<template v-if="fact.project || fact.target"
						><h4>记录定位</h4>
						<button class="fd-jump" @click="emit('inspect', fact.id)">
							查看原记录、修订及引用 <el-icon><ArrowRight /></el-icon></button
					></template>
				</template>
				<template v-if="doc">
					<div class="fd-subject">
						<span class="fd-ico"
							><el-icon><Document /></el-icon
						></span>
						<div class="grow">
							<h2>{{ doc.name }}</h2>
							<small :title="doc.url">{{ domain(doc) }}</small>
						</div>
					</div>
					<div class="line wrap">
						<a v-if="docURL(doc)" class="fd-anchor" :href="docURL(doc)" target="_blank" rel="noopener">打开外链 ↗</a
						><i class="grow" />
						<template v-if="desk.writable && doc.status === '待处理'"
							><el-button size="small" @click="form('不予登记', [doc.id])">不予登记</el-button
							><el-button type="primary" size="small" @click="form('登记为线索', [doc.id])">登记为线索</el-button></template
						>
						<el-button v-if="desk.writable && doc.status === '不予登记'" size="small" @click="form('恢复待处理', [doc.id])"
							>恢复待处理</el-button
						>
					</div>
					<div
						v-for="x in (view().corrections || []).filter(c => c.from === doc?.id || c.to === doc?.id)"
						:key="x.from"
						class="fd-paper spaced"
					>
						<b>{{ x.from === doc.id ? "更正涉及" : "更正依据" }}</b>
						<button class="ln" @click="emit('go', 2, x.from === doc.id ? x.to : x.from)">
							{{ dname(x.from === doc.id ? x.to : x.from) }}
						</button>
						<p>{{ x.note }}</p>
					</div>
					<div v-if="docReason(doc.id)" class="fd-paper spaced">
						<div class="line">
							<b>不予登记原因</b><i class="grow" /><button v-if="desk.writable" class="ln" @click="form('修改原因', [doc.id])">
								修改原因
							</button>
						</div>
						<p>{{ docReason(doc.id) }}</p>
					</div>
					<template v-if="doc.status !== '不予登记'"
						><h4>
							关联线索 <small>{{ linkedTo(doc.id).length }}</small>
						</h4>
						<button v-for="l in linkedTo(doc.id)" :key="l.id" class="fd-jump" @click="emit('go', 1, l.id)">
							<span
								>{{ l.title }}<small>{{ state(l) }} · {{ l.origin }}</small></span
							><el-icon><ArrowRight /></el-icon>
						</button>
						<p v-if="doc.status === '待处理'" class="muted">可勾选多份待处理资料，合并登记为一条线索。</p></template
					>
					<details v-if="eventsOf(doc.id).length" class="fd-trail">
						<summary>状态记录 · {{ eventsOf(doc.id).length }}</summary>
						<div v-for="a in eventsOf(doc.id).slice().reverse()" :key="a.at">
							<b>{{ a.action }}</b>
							<p>{{ a.reason }}</p>
							<small>{{ dateText(a.at) }}</small>
						</div>
					</details>
					<h4>
						涉及的事实 <small>{{ used.reduce((sum, a) => sum + a[1].length, 0) }}</small>
					</h4>
					<template v-if="used.length">
						<div class="fd-tags">
							<button
								v-for="[key, items] in used"
								:key="key"
								:class="{ on: group === key }"
								@click="
									group = key;
									find = '';
								"
							>
								{{ key }} {{ items.length }}
							</button>
						</div>
						<el-input
							v-if="docGroups[group]?.length > 6"
							v-model="find"
							size="small"
							clearable
							:prefix-icon="Search"
							placeholder="搜索相关事实"
						/>
						<button v-for="v in docItems" :key="v.id" class="fd-jump" @click="emit('go', 0, v.id)">
							<span
								>{{ person(v.subject) }} · {{ summarize(v)
								}}<small>{{ v.category || v.end || v.start }}&emsp;{{ place(v, doc.id) }}</small></span
							><el-icon><ArrowRight /></el-icon>
						</button>
						<p v-if="!docItems.length" class="muted">未找到对应事实</p>
					</template>
					<p v-else class="muted">暂无关联事实</p>
				</template>
			</aside>
		</div>
	</div>
</template>
