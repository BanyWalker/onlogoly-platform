<template>
	<div class="fact-inspector" :class="{ compact }">
		<div v-if="error" class="fw-message">{{ error }} <button class="fw-button" @click="load">重试</button></div>
		<div v-else-if="!detail" v-loading="true" class="fw-message">正在读取实例…</div>
		<template v-else>
			<div class="fw-record">
				<div class="fw-row">
					<span class="fw-symbol"
						><ElIcon><OfficeBuilding /></ElIcon
					></span>
					<div class="fw-fill">
						<h2>{{ detail.displayName }}</h2>
						<small>{{ compact ? "" : detail.typeName + " · " }}{{ detail.businessIdentityText || detail.instanceId }}</small>
						<small v-if="!compact && detail.fullName && detail.displayName !== detail.fullName" class="full-name">{{
							detail.fullName
						}}</small>
					</div>
					<EvidenceButton v-if="!compact" :target="'obj:'+id" />
					<button v-if="!compact" class="fw-button" @click="$emit('map', id)">
						<ElIcon><Share /></ElIcon>总拓扑
					</button>
					<button v-if="editing && !compact" class="fw-button" @click="$emit('edit', id)">编辑属性与分类</button>
				</div>
				<div v-if="compact" class="fw-row local-tools">
					<button class="fw-button primary" @click="$emit('open', id)">实例详情</button>
					<EvidenceButton :target="'obj:'+id" />
					<button v-if="id !== center" class="fw-button" @click="$emit('map', id)">以此为中心</button>
					<button v-if="editing" class="fw-button" @click="$emit('edit', id)">编辑</button>
				</div>
				<div v-if="detail.marks.length" class="fw-hint">
					<button @click="showMarks = !showMarks">
						{{ detail.marks.some(m => m.markKind === "invalidRef") ? "引用失效" : "待复核" }} · {{ detail.marks.length }} 项
						{{ showMarks ? "收起" : "查看" }}
					</button>
					<ul v-if="showMarks">
						<li v-for="(m, i) in detail.marks" :key="i">{{ m.reason }}</li>
					</ul>
				</div>
				<ClassificationTags v-if="compact" :id="id" :type-id="detail.objectTypeRef" :dimensions="store.catalog.classificationDimensions" />
				<h3 v-if="compact" class="field-heading">实例属性</h3>
				<dl v-if="compact || allFields" class="fw-props">
					<div v-for="entry in visibleFields" :key="entry.key">
						<dt>{{ entry.key }} <button v-if="!compact && historyPanel?.hasField(entry.key)" type="button" class="av-link" @click="historyPanel.openField(entry.key)">记录</button></dt>
						<dd>{{ entry.value }} <EvidenceButton v-if="!compact && Object.hasOwn(detail.propertyValues,entry.key)" label="依据" :target="'attr:'+id+':'+entry.key" /></dd>
					</div>
				</dl>
				<ClassificationTags v-if="!compact" :id="id" :type-id="detail.objectTypeRef" :dimensions="store.catalog.classificationDimensions" />
				<div :class="{'instance-actions':!compact}"><button v-if="fields.length > limit" class="fw-text" :aria-expanded="allFields" @click="allFields = !allFields">
					{{ allFields ? "收起属性" : "全部属性 · " + fields.length }}
					<ElIcon><component :is="allFields ? ArrowUp : ArrowDown" /></ElIcon>
				</button>
					<TimeHistory v-if="!compact" ref="historyPanel" :key="detail.instanceId" :values="detail.propertyValues" target="object" :owner-id="detail.instanceId" :type-id="detail.objectTypeRef" :title="detail.displayName" :role="store.role" :catalog="store.catalog" @saved="store.refresh()" />
					<MetricSlot compact v-if="!compact" :subject="detail.instanceId" :type-id="detail.objectTypeRef" :role="store.role" @saved="store.refresh()" />
					<SeriesExplorer v-if="!compact" :owner-id="detail.instanceId" :role="store.role" @saved="store.refresh()" />
					<RouterLink v-if="!compact" class="fw-text" :to="{ name: 'fact-events', query: { instanceId: id } }">查看关联活动与状态历史</RouterLink>
				</div>
			</div>
			<div class="fw-record direct">
				<div class="fw-row">
					<h3>关联关系</h3>
					<small>{{ new Set(edges.map(e => e.relationTypeRef)).size }} 类 · {{ countRecords(edges) }} 条记录</small>
					<button v-if="!compact" class="fw-text fw-end" @click="$emit('path')">
						<ElIcon><Connection /></ElIcon> 查找路径
					</button>
					<div v-if="!compact" class="fw-seg">
						<button :class="{ active: diagram }" @click="diagram = true">
							<ElIcon><Share /></ElIcon> 关系图
						</button>
						<button :class="{ active: !diagram }" @click="diagram = false">
							<ElIcon><List /></ElIcon> 明细表
						</button>
					</div>
					<button v-if="editing && !compact" class="fw-button" @click="$emit('relations', id)">管理关系</button>
				</div>
				<div class="fw-row local-tools">
					<div class="fw-seg">
						<button
							v-for="(v, i) in ['全部', '出向', '入向']"
							:key="v"
							:class="{ active: direction === i }"
							@click="direction = i"
						>
							{{ v }} {{ directionCounts[i] }}
						</button>
					</div>
					<input v-model.trim="query" class="fw-input fw-fill" placeholder="搜索关系或关联实例" aria-label="搜索直接关系" />
				</div>
				<div v-if="!compact && diagram && filtered.length" class="relation-graph">
					<button class="root-node" @click="$emit('map', id)">
						<ElIcon><OfficeBuilding /></ElIcon>{{ detail.displayName }}
					</button>
					<div class="branches">
						<div v-for="[key, group] in branches" :key="key" class="branch">
							<span class="connector" :class="{ outbound: group.out }"
								><span>{{ group.name }}</span></span
							>
							<div class="endpoint">
								<button
									class="branch-head"
									:aria-expanded="expanded.has(key)"
									@click="expanded.has(key) ? expanded.delete(key) : expanded.add(key)"
								>
									<ElIcon><Box /></ElIcon>
									<span
										><strong
											>{{ group.type }} <b>{{ countRecords(group.items) }}</b></strong
										>
										<small v-if="!expanded.has(key)"
											>{{
												group.items
													.slice(0, 2)
													.map(e => e.other.displayName)
													.join("、")
											}}{{ group.items.length > 2 ? " 等" : "" }}</small
										></span
									>
									<ElIcon><component :is="expanded.has(key) ? ArrowDown : ArrowRight" /></ElIcon>
								</button>
								<template v-if="expanded.has(key)">
									<div v-for="relation in group.items" :key="relation.groupId" class="member">
										<button class="fw-text" @click="$emit('open', relation.other.instanceId)">
											{{ relation.other.displayName }}
										</button>
										<button class="fw-text" @click="$emit('records', relation)">{{ relation.recordCount }} 条记录 ›</button>
									</div>
								</template>
							</div>
						</div>
					</div>
				</div>
				<template v-if="compact || !diagram">
					<div v-if="!compact && kinds.length" class="fw-kinds">
						<button :class="{ active: !kind }" @click="kind = ''">全部类型</button>
						<button v-for="[k, item] in kinds" :key="k" :class="{ active: kind === k }" @click="kind = k">
							{{ item.label }} · {{ item.count }}
						</button>
					</div>
					<div v-for="item in filtered.slice((page - 1) * size, page * size)" :key="item.groupId" class="direct-row">
						<span class="relation-name"
							>{{ item.relationName }} {{ item.sourceInstanceId === id ? "→" : "←"
							}}{{ item.modelStatus === "CUSTOM" ? " · 模型外" : item.modelStatus === "DEVIATION" ? " · 待复核" : "" }}</span
						>
						<button class="fw-text fw-fill" @click="$emit('open', item.other.instanceId)">
							{{ item.other.displayName }} <small>{{ item.other.typeName }}</small>
						</button>
						<button class="fw-text" @click="$emit('records', item)">{{ item.recordCount }} 条记录 ›</button>
					</div>

					<ElPagination
						v-if="filtered.length > size"
						v-model:current-page="page"
						size="small"
						layout="prev,pager,next"
						:pager-count="5"
						:page-size="size"
						:total="filtered.length"
					/>
				</template>
				<div v-if="!filtered.length" class="fw-message">{{ edges.length ? "没有匹配的关系" : "暂无直接关系" }}</div>
			</div>
		</template>
	</div>
</template>

<script setup lang="ts">
import EvidenceButton from "@/modules/fact-management/EvidenceButton.vue";
import MetricSlot from "@/modules/metrics/MetricSlot.vue";
import TimeHistory from "@/modules/temporal/TimeHistory.vue";
import SeriesExplorer from "@/modules/temporal/SeriesExplorer.vue";
import { computed, ref, shallowRef, watch, onBeforeUnmount } from "vue";
import ClassificationTags from "../../classification/ClassificationTags.vue";
import { OfficeBuilding, Share, Connection, Box, ArrowRight, ArrowDown, ArrowUp, List } from "@element-plus/icons-vue";
import { factApi } from "../api";
import { useObjectFactStore } from "../store";
import { countRecords, matchesNode } from "../network";
import { displayValue } from "../form";
import type { FactDetail, FactError, RelationRecordContext } from "../types";
const props = defineProps<{ id: string; compact?: boolean; center?: string; editing: boolean }>();
defineEmits<{
	open: [id: string];
	map: [id: string];
	records: [edge: RelationRecordContext];
	edit: [id: string];
	relations: [id: string];
	path: [];
}>();
const store = useObjectFactStore(),
	detail = shallowRef<FactDetail>(),
	error = ref("");
const historyPanel = ref<InstanceType<typeof TimeHistory>>();
const diagram = ref(true),
	expanded = ref(new Set<string>());
watch(diagram, () => (kind.value = ""));
const query = ref(""),
	direction = ref(0),
	kind = ref(""),
	page = ref(1),
	allFields = ref(false),
	showMarks = ref(false);
const limit = computed(() => (props.compact ? 6 : 0)),
	size = 10;
let turn = 0;
async function load() {
	const request = ++turn;
	detail.value = undefined;
	error.value = "";
	try {
		const data = await factApi.detail(props.id);
		if (request !== turn) return;
		if (data.revision !== store.revision) {
			error.value = "数据版本已变化，请刷新工作台";
			return;
		}
		detail.value = data;
	} catch (e) {
		if (request === turn) error.value = (e as FactError).message;
	}
}
watch(
	() => [props.id, store.revision],
	() => {
		direction.value = 0;
		expanded.value.clear();
		direction.value = 0;
		query.value = "";
		kind.value = "";
		showMarks.value = allFields.value = false;
		void load();
	},
	{ immediate: true }
);
onBeforeUnmount(() => turn++);
const fields = computed(() => {
	const n = detail.value;
	if (!n) return [];
	const defs = store.catalog.types.find(t => t.id === n.objectTypeRef)?.attributes ?? [];
	const values = Object.entries(n.propertyValues).map(([key, v]) => ({
		key,
		value: displayValue(
			v,
			defs.find(a => a.name === key)
		)
	}));
	return [
		...values,
		{ key: "实例标识", value: n.instanceId },
		{ key: "来源", value: n.sourceRef },
		{ key: "领域", value: n.domainName }
	];
});
const visibleFields = computed(() => (allFields.value ? fields.value : fields.value.slice(0, limit.value)));
const edges = computed(() => {
	const n = detail.value;
	return n ? [...n.outbound, ...n.inbound.filter(e => e.sourceInstanceId !== props.id)] : [];
});
const directionCounts = computed(() => [
	countRecords(edges.value),
	countRecords(edges.value.filter(e => e.sourceInstanceId === props.id)),
	countRecords(edges.value.filter(e => e.targetInstanceId === props.id))
]);
const candidates = computed(() =>
	edges.value.filter(e => {
		const q = query.value.toLowerCase();
		return (
			(!direction.value || (direction.value === 1 ? e.sourceInstanceId : e.targetInstanceId) === props.id) &&
			(matchesNode(e.other, q) || e.relationName.toLowerCase().includes(q))
		);
	})
);
const kinds = computed(() => {
	const m = new Map<string, { label: string; count: number }>();
	for (const e of candidates.value) {
		const row = m.get(e.relationTypeRef) ?? { label: e.relationName, count: 0 };
		row.count += e.recordCount;
		m.set(e.relationTypeRef, row);
	}
	return [...m];
});
const filtered = computed(() => candidates.value.filter(e => !kind.value || e.relationTypeRef === kind.value));
const branches = computed(() => {
	const groups = new Map<string, { out: boolean; name: string; type: string; items: typeof filtered.value }>();
	for (const edge of filtered.value) {
		const out = edge.sourceInstanceId === props.id;
		const key = JSON.stringify([out, edge.relationTypeRef, edge.relationName, edge.other.objectTypeRef]);
		const group = groups.get(key) ?? { out, name: edge.relationName, type: edge.other.typeName, items: [] };
		group.items.push(edge);
		groups.set(key, group);
	}
	return groups;
});
watch([query, direction], () => (kind.value = ""));
watch(filtered, () => (page.value = 1));
</script>
<style scoped>
.fact-inspector {
	flex: 1;
	min-width: 0;
	padding: 18px;
	container-type: inline-size;
	overflow: auto;
	background: #f5f7fb;
}

.fw-record {
	padding: 19px 22px;
	margin-bottom: 14px;
	background: white;
	border: 1px solid var(--line);
	border-radius: 11px;
}

.instance-actions {display:flex;align-items:center;gap:6px 18px;flex-wrap:wrap;margin-top:12px}
.instance-actions .fw-text {margin:0;font-size:13px;white-space:nowrap}
.instance-actions a.fw-text {margin-left:auto}
.fw-record h2 {
	font-size: 21px;
	font-weight: 650;
	line-height: 1.4;
	overflow-wrap: anywhere;
}

.fw-symbol {
	display: grid;
	place-items: center;
	width: 46px;
	height: 46px;
	font-size: 24px;
	color: white;
	background: linear-gradient(135deg, #5496ff, #2056ec);
	border-radius: 12px;
}

.fw-props {
	display: grid;
	grid-template-columns: repeat(auto-fit, minmax(min(195px, 100%), 1fr));
	gap: 15px;
	padding-top: 15px;
	margin: 16px 0 9px;
	border-top: 1px solid var(--line);
}

.fw-props dt {
	margin-bottom: 5px;
	font-size: 12px;
	color: #697d98;
}

.fw-props dd {
	margin: 0;
	font-size: 13px;
	line-height: 1.55;
	color: #243d5d;
	overflow-wrap: anywhere;
}

.fw-hint {
	padding: 7px 10px;
	margin-top: 12px;
	font-size: 12px;
	color: #a45c00;
	background: #fff8ea;
	border-radius: 6px;
}

.fw-hint ul {
	padding: 5px 12px;
	line-height: 1.7;
}

.local-tools {
	flex-wrap: wrap;
	margin: 14px 0;
}

.fw-kinds {
	display: flex;
	flex-wrap: wrap;
	gap: 7px;
	margin-bottom: 15px;
}

.fw-kinds button {
	padding: 6px 9px;
	font-size: 12px;
	color: #466487;
	background: #f3f6fb;
	border-radius: 6px;
}

.fw-kinds button.active {
	color: var(--blue);
	background: #e5efff;
}

.direct > .fw-row {
	flex-wrap: wrap;
}

.fact-inspector:not(.compact) .direct .local-tools input {
	max-width: 320px;
	margin-left: auto;
}

.direct-row {
	display: flex;
	gap: 14px;
	align-items: center;
	padding: 14px 0;
	border-top: 1px solid #e9eef6;
}

.direct-row .relation-name {
	min-width: 145px;
	color: #526d8d;
}

.direct-row .fw-fill {
	text-align: left;
	overflow-wrap: anywhere;
}

.compact {
	padding: 0;
	overflow: visible;
	background: #fff;
}

.compact .fw-record {
	padding: 13px 16px;
	margin: 0;
	border: none;
	border-bottom: 1px solid var(--line);
	border-radius: 0;
}

.compact .fw-record h2 {
	font-size: 16px;
}

.full-name {
	display: block;
	margin-top: 4px;
}

.field-heading {
	padding-top: 12px;
	margin-top: 16px;
	border-top: 1px solid var(--line);
}

.compact .fw-props {
	display: block;
	padding: 0;
	margin: 8px 0;
	border: none;
}

.compact .fw-props div {
	display: grid;
	grid-template-columns: 30% 1fr;
	gap: 8px;
	margin: 7px 0;
}

.compact .fw-props dt {
	overflow-wrap: anywhere;
}

.compact .direct-row {
	flex-wrap: nowrap;
	gap: 7px;
	font-size: 13px;
}

.compact .direct-row .relation-name {
	flex-basis: 30%;
	min-width: 0;
	overflow-wrap: anywhere;
}

.compact .direct-row small {
	display: none;
}

.relation-graph {
	display: grid;
	grid-template-columns: clamp(106px, 19%, 180px) 1fr;
	align-items: center;
	min-height: 210px;
	padding: 18px 0;
	background: radial-gradient(#e1ecff 1px, transparent 1px) 0 0/18px 18px;
	border-top: 1px solid var(--line);
}

.root-node {
	position: relative;
	display: flex;
	flex-direction: column;
	gap: 9px;
	align-items: center;
	padding: 18px 8px;
	font-size: 16px;
	font-weight: 650;
	color: white;
	overflow-wrap: anywhere;
	background: linear-gradient(135deg, #4687ff, #2055dc);
	border-radius: 13px;
	box-shadow: 0 0 0 5px #e2edff;
}

.root-node .el-icon {
	font-size: 24px;
}

.branches {
	min-width: 0;
	margin-left: 26px;
}

.root-node::after,
.branch::before,
.connector::before,
.connector::after {
	position: absolute;
	content: "";
}

.root-node::after {
	top: 50%;
	left: 100%;
	width: 27px;
	border-top: 1px solid #81a9e9;
}

.branch {
	position: relative;
	display: grid;
	grid-template-columns: clamp(94px, 24%, 220px) minmax(0, 1fr);
	align-items: center;
	padding: 6px 0;
}

.branch::before {
	inset: 0 auto 0 0;
	border-left: 1px solid #9fbeef;
}

.branch:first-child::before {
	top: 50%;
}

.branch:last-child::before {
	bottom: 50%;
}

.connector {
	position: relative;
	padding: 0 9px;
	font-size: 13px;
	color: #5779a9;
	text-align: center;
	overflow-wrap: anywhere;
}

.connector::before {
	top: 50%;
	left: 0;
	width: 100%;
	border-top: 1px solid #9fbeef;
}

.connector::after {
	top: calc(50% - 4px);
	left: 0;
	border-block: 4px solid transparent;
	border-right: 7px solid #86a9df;
}

.connector.outbound::after {
	right: 0;
	left: auto;
	border-right: none;
	border-left: 7px solid #558cff;
}

.connector span {
	position: relative;
	padding: 0 4px;
	background: white;
}

.endpoint {
	overflow: hidden;
	background: white;
	border: 1px solid var(--line);
	border-radius: 11px;
	box-shadow: 0 2px 6px #27529508;
}

.endpoint:hover {
	border-color: #8bb1f9;
}

.branch-head,
.member {
	display: flex;
	gap: 11px;
	align-items: center;
	width: 100%;
	padding: 13px;
	text-align: left;
}

.branch-head .el-icon:first-child {
	flex: none;
	width: 33px;
	height: 33px;
	font-size: 18px;
	color: #098b79;
	background: #e2f8f3;
	border-radius: 8px;
}

.branch-head span {
	flex: 1;
	min-width: 0;
	overflow-wrap: anywhere;
}

.branch-head b {
	padding: 2px 6px;
	font-size: 12px;
	color: var(--blue);
	background: #eaf2ff;
	border-radius: 5px;
}

.branch-head small {
	display: block;
	margin-top: 5px;
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
}

.member {
	justify-content: space-between;
	border-top: 1px solid var(--line);
}

.member button:first-child {
	min-width: 0;
	text-align: left;
	overflow-wrap: anywhere;
}

.member button:last-child {
	flex: none;
}

@container (max-width:520px) {
	.relation-graph {
		grid-template-columns: 76px minmax(0, 1fr);
	}

	.branches {
		margin-left: 10px;
	}

	.root-node {
		font-size: 13px;
	}

	.root-node::after {
		width: 11px;
	}

	.branch {
		grid-template-columns: 70px minmax(0, 1fr);
	}

	.branch-head .el-icon:first-child {
		display: none;
	}

	.branch-head,
	.member {
		flex-wrap: wrap;
		gap: 4px;
		padding: 8px;
	}

	.direct-row {
		flex-wrap: wrap;
		gap: 6px;
	}

	.direct-row .relation-name {
		flex-basis: 100%;
		font-size: 12px;
	}

	.local-tools input {
		flex-basis: 100%;
	}

	.fw-row {
		flex-wrap: wrap;
	}
}
</style>
