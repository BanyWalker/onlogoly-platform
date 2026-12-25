<template>
	<section class="fact-collection">
		<header class="fw-row">
			<h2>集合分析</h2>
			<select v-model="type" aria-label="分析对象类型" class="fw-input">
				<option value="">全部实例</option>
				<option v-for="t in types" :key="t.key" :value="t.key">{{ t.title }} · {{ t.count }}</option>
			</select>
			<button class="fw-button" @click="drawer?.show()"><ElIcon><Filter/></ElIcon>筛选{{activeCount || ""}}{{ includeChildren ? " · 含子类型" : "" }}</button>
			<ClassificationFilter ref="drawer" :type="type" :type-nodes="typeNodes" :children="includeChildren" :selection="facets" :dimensions="dimensions" :nodes="pool" :types="types" @apply="applyFilters"/>
			<input v-model.trim="keyword" type="search" class="fw-input" aria-label="筛选集合成员" placeholder="筛选实例名称或标识" />
			<select v-model="predicate" class="fw-input" aria-label="筛选关系类型">
				<option value="">全部关系</option>
				<option v-for="[id, label] in relations" :key="id" :value="id">{{ label }}</option>
			</select>
			<button class="fw-button" @click="reset">重置</button>
			<button class="fw-button fw-end" @click="csv">导出明细</button>
		</header>
		<div class="analysis-card">
			<div class="fw-row">
				<h3>关联分布</h3>
				<small>{{ members.length }} 个实例 · {{ groups.length }} 组关系 · {{ countRecords(groups) }} 条记录</small>
				<div class="fw-seg fw-end">
					<button :class="{ active: !matrix }" @click="matrix = false">按关系</button
					><button :class="{ active: matrix }" @click="matrix = true">类型矩阵</button>
				</div>
			</div>
			<div v-if="!groups.length" class="fw-message">集合内没有匹配的关系</div>
			<div v-else-if="matrix" class="table-wrap">
				<table>
					<thead>
						<tr>
							<th>源类型 ↓ / 目标类型 →</th>
							<th v-for="col in columns" :key="col">{{ title(col) }}</th>
						</tr>
					</thead>
					<tbody>
						<tr v-for="[row, cells] in cellsByType" :key="row">
							<th>{{ title(row) }}</th>
							<td v-for="col in columns" :key="col">
								<button
									v-if="cells.has(col)"
									class="cell"
									:class="{ selected: subset === cells.get(col) }"
									@click="choose(cells.get(col)!)"
								>
									{{ cells.get(col)!.count }}</button
								><span v-else>—</span>
							</td>
						</tr>
					</tbody>
				</table>
			</div>
			<div v-else class="bars">
				<button v-for="b in bars" :key="b.key" class="bar" :class="{ selected: subset === b }" @click="choose(b)">
					<span class="fw-cut">{{ b.title }}</span
					><span class="track"><i :style="{ width: (b.count / bars[0]!.count) * 100 + '%' }"></i></span><b>{{ b.count }}</b>
				</button>
			</div>
			<small>按实际方向计数，任一端命中集合即纳入。同一条记录只统计一次。点击数字或条形图查看明细。</small>
		</div>
		<div class="analysis-card">
			<div class="fw-row">
				<h3>{{ subset?.title || "集合明细" }}</h3>
				<button v-if="subset" class="fw-text" @click="subset = undefined">清除选择</button>
				<div class="fw-seg fw-end">
					<button :class="{ active: !showEdges }" @click="showEdges = false">实例 {{ visibleMembers.length }}</button
					><button :class="{ active: showEdges }" @click="showEdges = true">关系组 {{ visibleEdges.length }}</button>
				</div>
			</div>
			<div class="table-wrap">
				<table v-if="showEdges">
					<thead>
						<tr>
							<th>源实例</th>
							<th>关系</th>
							<th>目标实例</th>
							<th>记录数</th>
						</tr>
					</thead>
					<tbody>
						<tr v-for="e in visibleEdges.slice(start, start + size)" :key="e.groupId">
							<td>
								<button @click="$emit('open', e.sourceInstanceId)">{{ name(e.sourceInstanceId) }}</button>
							</td>
							<td>{{ e.relationName }} →</td>
							<td>
								<button @click="$emit('open', e.targetInstanceId)">{{ name(e.targetInstanceId) }}</button>
							</td>
							<td>
								<button @click="$emit('records', e)">{{ e.recordCount }} 条记录 ›</button>
							</td>
						</tr>
					</tbody>
				</table>
				<table v-else>
					<thead>
						<tr>
							<th>实例名称</th>
							<th>对象类型</th>
							<th>业务标识</th>
							<th>入向记录</th>
							<th>出向记录</th>
							<th>操作</th>
						</tr>
					</thead>
					<tbody>
						<tr v-for="n in visibleMembers.slice(start, start + size)" :key="n.instanceId">
							<td>
								<button @click="$emit('open', n.instanceId)">{{ n.displayName }}</button>
							</td>
							<td>{{ n.typeName }}</td>
							<td>{{ n.businessIdentityText || n.instanceId }}</td>
							<td>{{ incoming.get(n.instanceId) || 0 }}</td>
							<td>{{ outgoing.get(n.instanceId) || 0 }}</td>
							<td><button @click="$emit('center', n.instanceId)">总拓扑</button></td>
						</tr>
					</tbody>
				</table>
				<div v-if="!total" class="fw-message">没有匹配的记录</div>
			</div>
			<ElPagination
				v-if="total > size"
				v-model:current-page="page"
				small
				:total="total"
				:page-size="size"
				layout="total,prev,pager,next,jumper"
			/>
		</div>
	</section>
</template>
<script setup lang="ts">
import { computed, ref, shallowRef, watch } from "vue";
import type { FactRelationGroup, RelationRecordContext, FactGraph } from "../types";
import { type FactIndex, countRecords, matchesNode } from "../network";
import { Filter } from "@element-plus/icons-vue";
import ClassificationFilter from "../../classification/ClassificationFilter.vue";
import { applies, filterScope, tree, predicate as byClassification, type Dimension, type Facets } from "../../classification/model";
const props = defineProps<{ typeNodes: import("../../classification/model").TypeNode[]; dimensions: Dimension[]; index: FactIndex; graph: FactGraph; types: { key: string; title: string; count: number }[] }>();
defineEmits<{ open: [id: string]; center: [id: string]; records: [e: RelationRecordContext] }>();
type Bucket = { key: string; title: string; edges: FactRelationGroup[]; count: number };
const type = ref(""),
	keyword = ref(""),
	predicate = ref(""),
	matrix = ref(false),
	showEdges = ref(false),
	subset = shallowRef<Bucket>(),
	page = ref(1),
	size = 20;
const relations = computed(() => new Map(props.graph.edges.map(e => [e.relationTypeRef, e.relationName])));
const name = (id: string) => props.index.nodes.get(id)?.displayName ?? id;
const title = (t: string) => props.types.find(v => v.key === t)?.title ?? t;
const drawer = ref<InstanceType<typeof ClassificationFilter>>();
const facets = ref<Facets>({});
const includeChildren = ref(false);
const activeCount = computed(() => Object.values(facets.value).flat().length);
watch(type, () => { facets.value = {}; includeChildren.value = false; }, { flush:"sync" });
function applyFilters(key:string,selection:Facets, children = false) {
	type.value = key;
	includeChildren.value = children;
	facets.value = selection;
}
const pool = computed(() => {
	const q = keyword.value.toLowerCase();
	return props.graph.nodes.filter(
		n =>
			matchesNode(n, q) &&
			(!predicate.value || props.index.adjacent.get(n.instanceId)?.some(e => e.relationTypeRef === predicate.value))
	);
});
const members = computed(() => {
	const dirs = props.dimensions.filter(d => applies(d, type.value)).map(tree);
	const test = byClassification(dirs, facets.value);
	const ids = filterScope(dirs, props.typeNodes, type.value, includeChildren.value);
	return pool.value.filter(n => (!type.value || ids.has(n.objectTypeRef)) && test(n));
});
const groups = computed(() => {
	const ids = new Set(members.value.map(n => n.instanceId));
	return props.graph.edges.filter(
		e =>
			(!predicate.value || e.relationTypeRef === predicate.value) && (ids.has(e.sourceInstanceId) || ids.has(e.targetInstanceId))
	);
});
function add(map: Map<string, Bucket>, key: string, label: string, e: FactRelationGroup) {
	const bucket = map.get(key) ?? { key, title: label, edges: [], count: 0 };
	bucket.edges.push(e);
	bucket.count += e.recordCount;
	map.set(key, bucket);
}
const bars = computed(() => {
	const map = new Map<string, Bucket>();
	for (const e of groups.value) add(map, e.relationTypeRef, e.relationName, e);
	return [...map.values()].sort((a, b) => b.count - a.count);
});
const cellsByType = computed(() => {
	const map = new Map<string, Map<string, Bucket>>();
	for (const e of groups.value) {
		const a = props.index.nodes.get(e.sourceInstanceId)!.objectTypeRef,
			b = props.index.nodes.get(e.targetInstanceId)!.objectTypeRef;
		const row = map.get(a) ?? new Map<string, Bucket>();
		add(row, b, title(a) + " → " + title(b), e);
		map.set(a, row);
	}
	return map;
});
const columns = computed(() => [...new Set([...cellsByType.value.values()].flatMap(m => [...m.keys()]))]);
const visibleEdges = computed(() => subset.value?.edges ?? groups.value);
function counts(side: "sourceInstanceId" | "targetInstanceId") {
	return computed(() => {
		const m = new Map<string, number>();
		for (const e of visibleEdges.value) m.set(e[side], (m.get(e[side]) ?? 0) + e.recordCount);
		return m;
	});
}
const incoming = counts("targetInstanceId"),
	outgoing = counts("sourceInstanceId");
const visibleMembers = computed(() =>
	!subset.value ? members.value : members.value.filter(n => incoming.value.has(n.instanceId) || outgoing.value.has(n.instanceId))
);
const start = computed(() => (page.value - 1) * size),
	total = computed(() => (showEdges.value ? visibleEdges.value.length : visibleMembers.value.length));
function reset() {
	facets.value = {};
	type.value = "";
	keyword.value = "";
	predicate.value = "";
	subset.value = undefined;
	showEdges.value = false;
}
function choose(b: Bucket) {
	subset.value = subset.value === b ? undefined : b;
	showEdges.value = true;
}
watch([groups, matrix], () => (subset.value = undefined));
watch([visibleEdges, showEdges], () => (page.value = 1));
watch(() => props.graph, reset);
function csv() {
	const rows = showEdges.value
		? [
				["源实例", "关系", "目标实例", "记录数", "关系组编号"],
				...visibleEdges.value.map(e => [
					name(e.sourceInstanceId),
					e.relationName,
					name(e.targetInstanceId),
					e.recordCount,
					e.groupId
				])
			]
		: [
				["实例编号", "名称", "类型", "业务标识", "入向记录", "出向记录"],
				...visibleMembers.value.map(n => [
					n.instanceId,
					n.displayName,
					n.typeName,
					n.businessIdentityText,
					incoming.value.get(n.instanceId) || 0,
					outgoing.value.get(n.instanceId) || 0
				])
			];
	const text = rows
		.map(row =>
			row
				.map(
					v =>
						'"' +
						String(v)
							.replace(/^(\s*[=+@-])/, "'$1")
							.replaceAll('"', '""') +
						'"'
				)
				.join(",")
		)
		.join("\r\n");
	const link = document.createElement("a");
	link.href = URL.createObjectURL(new Blob(["\ufeff" + text], { type: "text/csv;charset=utf-8" }));
	link.download = "集合分析.csv";
	link.click();
	setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
defineExpose({ csv });
</script>
<style scoped>
.fact-collection {
	flex: 1;
	min-width: 0;
	padding: 18px;
	overflow: auto;
	background: #f5f7fb;
}

.fw-row {
	flex-wrap: wrap;
}

header h2 {
	margin-right: 6px;
	font-size: 19px;
	font-weight: 650;
}

header .fw-input {
	width: 165px;
}

.analysis-card {
	padding: 15px 18px;
	margin: 16px 0;
	background: white;
	border: 1px solid var(--line);
	border-radius: 10px;
}

.table-wrap,
.bars {
	max-height: 290px;
	margin: 14px 0;
	overflow: auto;
}

.bar {
	display: grid;
	grid-template-columns: 130px minmax(100px, 1fr) 65px;
	align-items: center;
	width: 100%;
	padding: 6px;
	text-align: left;
}

.bar b {
	text-align: right;
}

.track {
	background: #f2f5fb;
	border-radius: 4px;
}

.track i {
	display: block;
	min-width: 2px;
	height: 12px;
	background: #669bff;
	border-radius: 4px;
}

.bar:hover,
.selected {
	color: var(--blue);
	background: #eff5ff;
}

.selected .track i {
	background: var(--blue);
}

table {
	width: 100%;
	font-size: 13px;
	text-align: left;
	white-space: nowrap;
	border-collapse: collapse;
}

td,
th {
	padding: 10px 14px;
	border-bottom: 1px solid #edf1f8;
}

th {
	font-weight: 500;
	color: #52647f;
	background: #f6f8fc;
}

thead {
	position: sticky;
	top: 0;
}

td button {
	color: var(--blue);
}

td button:hover {
	text-decoration: underline;
}

.cell {
	min-width: 40px;
	padding: 4px 10px;
	background: #eef5ff;
	border-radius: 5px;
}

.cell.selected {
	color: white;
	background: var(--blue);
}
</style>
