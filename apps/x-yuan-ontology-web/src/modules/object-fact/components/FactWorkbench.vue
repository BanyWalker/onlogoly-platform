<template>
	<section class="fact-desk" aria-label="对象实例建模工作台">
		<header class="fw-bar">
			<button v-if="route.query.from === 'classifications'" class="fw-icon" title="返回多维分类" aria-label="返回多维分类" @click="backToDimensions"><ElIcon><Back/></ElIcon></button>
			<nav aria-label="实例建模视图">
				<button
					v-for="t in tabs"
					:key="t.key"
					:class="{ active: tab === t.key }"
					:aria-pressed="tab === t.key"
					@click="switchTab(t.key)"
				>
					<ElIcon><component :is="t.icon" /></ElIcon>{{ t.title }}
				</button>
			</nav>
			<SeriesExplorer ref="seriesExplorer" :role="store.role" @saved="store.refresh()" />
			<ElSelect
				ref="searchBox"
				class="desk-search"
				placeholder="搜索实例、编号或业务标识"
				filterable
				remote
				:remote-method="search"
				:model-value="undefined"
				@change="jump"
				@visible-change="(v: boolean) => v && search('')"
			>
				<template #prefix><ElIcon><Search /></ElIcon></template>
				<template #empty><ElButton link type="primary" @click="seriesExplorer?.open(searchText)">查找原指标、观测编号或时序版本</ElButton></template>
				<ElOption v-for="n in found" :key="n.instanceId" :label="n.displayName" :value="n.instanceId"
					>{{ n.displayName }} <small>{{ n.typeName }} · {{ n.businessIdentityText || n.instanceId }}</small></ElOption
				>
			</ElSelect>
			<button class="fw-icon" title="刷新" aria-label="刷新" :disabled="busy" @click="$emit('refresh')">
				<ElIcon><Refresh /></ElIcon>
			</button>
			<button
				class="fw-icon"
				:title="tab === 'collection' ? '导出集合明细' : tab === 'net' ? '导出当前拓扑' : '导出实例与直接关系'"
				aria-label="导出"
				:disabled="busy || !store.catalog.instanceCount"
				@click="download"
			>
				<ElIcon><Download /></ElIcon>
			</button>
			<ElDropdown trigger="click" @command="command">
				<button class="fw-icon" title="数据管理" aria-label="数据管理">
					<ElIcon><MoreFilled /></ElIcon>
				</button>
				<template #dropdown
					><ElDropdownMenu>
						<ElDropdownItem command="import" :disabled="!store.writable || busy">导入拓扑</ElDropdownItem>
						<ElDropdownItem command="export" :disabled="busy || !store.catalog.instanceCount">导出完整拓扑</ElDropdownItem>
						<ElDropdownItem command="check" :disabled="!store.writable || busy">一致性检查</ElDropdownItem>
						<ElDropdownItem command="history">操作记录</ElDropdownItem>
						<ElDropdownItem command="manual" divided :disabled="busy">手动画布</ElDropdownItem>
					</ElDropdownMenu></template
				>
			</ElDropdown>
			<template v-if="editing">
				<ElDropdown trigger="click" @command="command">
					<button class="fw-button">
						<ElIcon><Plus /></ElIcon>新增<ElIcon><ArrowDown /></ElIcon>
					</button>
					<template #dropdown
						><ElDropdownMenu>
							<ElDropdownItem command="create" :disabled="busy">新增实例</ElDropdownItem>
							<ElDropdownItem command="relation" :disabled="busy || !current">新增关系</ElDropdownItem>
						</ElDropdownMenu></template
					>
				</ElDropdown>
				<button class="fw-button primary" @click="editing = false">
					<ElIcon><Check /></ElIcon>完成编辑
				</button>
			</template>
			<button v-else-if="store.writable" class="fw-button primary" :disabled="busy" @click="editing = true">
				<ElIcon><EditPen /></ElIcon>编辑实例
			</button>
			<span v-else class="fw-badge">只读</span>
		</header>
		<div v-loading="busy" :aria-busy="busy" class="desk-body" element-loading-text="正在加载实例和关系…">
			<ElResult v-if="store.error" icon="warning" title="无法加载实例拓扑" :sub-title="store.error.message">
				<template #extra><ElButton @click="$emit('refresh')">重新加载</ElButton></template>
			</ElResult>
			<div v-else-if="!current" class="desk-empty">
				<template v-if="!busy">
					<span class="empty-icon"
						><ElIcon><Share /></ElIcon
					></span>
					<h2>当前工作空间暂无实例</h2>
					<p>
						{{
							store.writable
								? "导入实例拓扑，或选择已定义的对象类型创建第一个实例。"
								: "建模人员导入或创建实例后，即可浏览拓扑与关系。"
						}}
					</p>
					<div v-if="store.writable" class="fw-row">
						<button class="fw-button primary" @click="command('import')">
							<ElIcon><Upload /></ElIcon>导入拓扑
						</button>
						<button class="fw-button" @click="command('create')">
							<ElIcon><Plus /></ElIcon>新建实例
						</button>
					</div>
				</template>
			</div>
			<template v-else>
				<div v-if="tab !== 'collection'" class="desk-split" :class="{ collapsed }">
					<aside class="inventory">
						<div class="inventory-head">
							<div class="fw-row">
								<h3>实例列表</h3>
								<span class="fw-badge">{{ results.length.toLocaleString() }}</span>
								<div class="fw-row fw-end history-modes">
									<button class="fw-button" aria-label="收藏" title="收藏" :aria-pressed="mode === 'stars'" @click="toggleMode('stars')">
										<ElIcon><Star /></ElIcon><span>收藏</span>
									</button>
									<button class="fw-button" aria-label="最近" title="最近" :aria-pressed="mode === 'recent'" @click="toggleMode('recent')">
										<ElIcon><Clock /></ElIcon><span>最近</span>
									</button>
								</div>
								<button class="fw-icon" title="收起列表" aria-label="收起列表" @click="collapsed = true">
									<ElIcon><Fold /></ElIcon>
								</button>
							</div>
							<input
								v-model.trim="q"
								type="search"
								class="fw-input"
								placeholder="筛选实例名称或编号"
								aria-label="筛选实例列表"
								@keydown.enter="results[0] && toggleChoice(results[0].instanceId)"
							/>
							<div class="fw-row">
								<select v-model="type" class="fw-input fw-fill" aria-label="实例类型">
									<option value="">全部类型</option>
									<option v-for="t in types" :key="t.key" :value="t.key">{{ t.title }} · {{ t.count }}</option>
								</select>
								<button class="fw-button facet-button" :class="{ marked: chips.length }" @click="filterDrawer?.show()">
									<ElIcon><Filter /></ElIcon>筛选{{ chips.length || "" }}
								</button>
								<button v-if="hasReview" class="fw-icon" :class="{ marked: mode === 'review' }" title="仅显示待复核或引用失效的实例" aria-label="待复核或引用失效" :aria-pressed="mode === 'review'" @click="toggleMode('review')">
									<ElIcon><Warning /></ElIcon>
								</button>
							</div>
							<div v-if="chips.length || includeChildren || crossDimension" class="facet-chips">
								<ElTag v-if="crossDimension" size="small" closable @close="crossId = ''">{{crossDimension.name}} · 适用范围</ElTag>
								<ElTag v-if="includeChildren" size="small" closable @close="includeChildren = false">含已启用的子类型</ElTag>
								<ElTag v-for="chip in chips" :key="chip.key" :title="chip.title" size="small" closable @close="dropChip(chip.dim, chip.id)">{{chip.name}}</ElTag>
								<button class="fw-text" @click="crossId = '';applyFilters(type, {})">清除</button>
							</div>
						</div>
						<div v-if="tab === 'net'" class="inventory-scope fw-row">
							<button :class="{ on: listScope === 'all' }" @click="listScope = 'all'">全部实例</button>
							<button
								v-if="!network?.globalView || network.mode === 'rel' || listScope === 'graph'"
								:class="{ on: listScope === 'graph' }"
								@click="listScope = 'graph'"
							>
								图内实例 {{ network?.net.nodes.length.toLocaleString() }}
							</button>
							<button
								v-if="(network?.globalView && network.mode !== 'rel') || listScope === 'isolated'"
								:class="{ on: listScope === 'isolated' }"
								@click="listScope = 'isolated'"
							>
								未关联 {{ isolatedCount.toLocaleString() }}
							</button>
						</div>
						<div ref="list" class="instance-list" @scroll="loadOnScroll">
							<button
								v-for="n in shown"
								:key="n.instanceId"
								:title="n.displayName + ' · ' + n.instanceId"
								:class="{ selected: highlighted.has(n.instanceId) }"
								:aria-pressed="tab === 'net' ? highlighted.has(n.instanceId) : undefined"
								@click="toggleChoice(n.instanceId)"
							>
								<span v-if="tab === 'net'" class="entry-icon topology-icon" :style="{ '--c': cardAppearance(n).color }">
									<ElIcon><component :is="cardAppearance(n).mark ?? cardAppearance(n).icon" /></ElIcon>
								</span>
								<span v-else class="entry-icon" :style="{ '--c': appearance(n).color }"
									><ElIcon><component :is="appearance(n).icon" /></ElIcon
								></span>
								<span class="fw-fill"
									><b>{{ n.displayName }}</b
									><small class="fw-cut">{{ n.typeName }} · {{ n.businessIdentityText || n.instanceId }}</small></span
								>
								<ElIcon v-if="stars.has(n.instanceId)" color="#ebad26" aria-label="已收藏"><StarFilled /></ElIcon>
								<ElIcon v-if="n.marks?.length" color="#c5680a" aria-label="需核对"><Warning /></ElIcon>
								<small
									v-if="tab === 'net' && counts.get(n.instanceId)"
									class="relation-count"
									:title="counts.get(n.instanceId) + ' 条关系'"
									>{{ counts.get(n.instanceId) }}</small
								>
								<ElIcon v-if="tab !== 'net' && highlighted.has(n.instanceId)"><ArrowRight /></ElIcon>
							</button>
							<div v-if="!results.length" class="fw-message">
								没有匹配的实例<br /><button class="fw-text" @click="clearFilters">清除条件</button>
							</div>
						</div>
						<div v-if="tab === 'net' && canClear" class="fw-row inventory-selection">
							<span v-if="highlighted.size" aria-live="polite">已选 {{ highlighted.size.toLocaleString() }} 个</span>
							<button class="fw-button fw-end clear-inventory" @click="clearInventory">
								<ElIcon><Refresh /></ElIcon>清除筛选
							</button>
						</div>
						<div v-if="tab === 'net'" class="fw-row inv-foot">
							<small>已加载 {{ shown.length.toLocaleString() }} / {{ results.length.toLocaleString() }}</small>
							<button v-if="shown.length < results.length" class="fw-text fw-end" @click="limit = results.length">
								加载全部
							</button>
						</div>
						<div v-else class="fw-row inv-foot">
							<small
								>{{ results.length ? (page - 1) * size + 1 : 0 }}–{{ Math.min(page * size, results.length) }} /
								{{ results.length.toLocaleString() }}</small
							>
							<small class="fw-end">{{ page }} / {{ last }} 页</small>
							<button class="fw-icon" :disabled="page === 1" aria-label="上一页" @click="page--">
								<ElIcon><ArrowLeft /></ElIcon>
							</button>
							<button class="fw-icon" :disabled="page >= last" aria-label="下一页" @click="page++">
								<ElIcon><ArrowRight /></ElIcon>
							</button>
						</div>
					</aside>
					<div v-if="!collapsed" class="desk-veil" @click="collapsed = true"></div>
					<div class="stage">
						<div class="stage-buttons">
							<button v-if="collapsed" class="fw-icon" title="打开实例列表" aria-label="打开实例列表" @click="collapsed = false">
								<ElIcon><Expand /></ElIcon>
							</button>
							<button v-if="previous.length&&!network?.globalView" class="fw-icon" title="返回上一个实例" aria-label="返回上一个实例" @click="back">
								<ElIcon><Back /></ElIcon>
							</button>
							<button
								v-if="!network?.globalView" class="fw-icon"
								:class="{ marked: stars.has(current.instanceId) }"
								:title="stars.has(current.instanceId) ? '取消收藏' : '收藏此实例'"
								aria-label="切换收藏"
								@click="toggleStar"
							>
								<ElIcon><component :is="stars.has(current.instanceId) ? StarFilled : Star" /></ElIcon>
							</button>
						</div>
						<FactNetwork
							v-if="tab === 'net'"
							ref="network"
							v-model:scope="scope"
							:start-in-overview="startInOverview"
							:index="index"
							:revision="store.graph.revision"
							:root="current"
							:appearance="appearance"
							:card-appearance="cardAppearance"
							:editing="editing"
							@download="download"
							@isolated="showIsolated"
							@open="open"
							@center="center"
							@edit="edit"
							@records="$emit('records', $event)"
						/>
						<FactInspector
							v-else
							:id="current.instanceId"
							:editing="editing"
							@open="open"
							@map="center"
							@relations="$emit('edit', $event, true)"
							@path="pathDialog?.show()"
							@edit="edit"
							@records="$emit('records', $event)"
						/>
					</div>
				</div>
				<FactCollection
					v-if="collectionReady"
					v-show="tab === 'collection'"
					ref="collection"
					:index="index"
					:type-nodes="store.catalog.types"
					:graph="store.graph"
					:dimensions="dimensions"
					:types="types"
					@open="open"
					@center="center"
					@records="$emit('records', $event)"
				/>
			</template>
		</div>
		<FactPath v-if="current" ref="pathDialog" :index="index" :start="id" @open="open" @records="$emit('records', $event)"/>
		<ClassificationFilter
			ref="filterDrawer" :type="type" :selection="facets" :nodes="base" :types="filterTypes" :cross="!!crossDimension || (!type && chips.length>0)"
			:dimensions="filterDimensions" :current-type="current?.objectTypeRef" :type-nodes="store.catalog.types" :children="includeChildren" :scope-dimension="scopeDimension" @apply="applyFilters"/>
	</section>
</template>

<script setup lang="ts">
import { computed, ref, shallowRef, watch, nextTick, onMounted, onBeforeUnmount } from "vue";
import {
	ArrowDown,
	ArrowLeft,
	ArrowRight,
	Back,
	Box,
	Clock,
	Check,
	Filter,
	DataAnalysis,
	Download,
	EditPen,
	Expand,
	Fold,
	MoreFilled,
	Plus,
	Postcard,
	Refresh,
	Search,
	Share,
	Star,
	StarFilled,
	Warning,
	Upload
} from "@element-plus/icons-vue";
import { ElMessage } from "element-plus";
import { factApi } from "../api";
import { useObjectFactStore } from "../store";
import { countRecords, indexFacts, initialFocus, matchesNode } from "../network";
import { objectModelApi } from "../../object-model/api";
import { graphIcons } from "../../object-model/graph-icons";
import { palette } from "../../object-model/graph-colors";
import type { GraphData } from "../../object-model/types";
import { factTypeColor } from "../presentation";
import { cardVariant, instanceMarks, type CardStyle } from "../topology-symbols";
import type { FactSummary, RelationRecordContext } from "../types";
import { useRoute, useRouter } from "vue-router";
import { applies, directTypes, detachedTypes, filterScope, tree, missing, predicate, restoreFacets, type Facets } from "../../classification/model";
import ClassificationFilter from "../../classification/ClassificationFilter.vue";
import FactPath from "./FactPath.vue";
import FactNetwork from "./FactNetwork.vue";
import FactInspector from "./FactInspector.vue";
import SeriesExplorer from "@/modules/temporal/SeriesExplorer.vue";
const seriesExplorer = ref<InstanceType<typeof SeriesExplorer>>();
const searchText = ref("");
import FactCollection from "./FactCollection.vue";

const route = useRoute(), router = useRouter();
function backToDimensions() {
	const {type,dim,term,search,children} = route.query;
	void router.push({name:"classifications",query:{type,dim,term,search,children}});
}
const props = defineProps<{ busy: boolean; focus?: string }>();
const editing = defineModel<boolean>("editing", { required: true });
const emit = defineEmits<{
	refresh: [];
	import: [];
	export: [];
	check: [];
	history: [];
	create: [];
	manual: [];
	edit: [id: string, relations: boolean];
	records: [edge: RelationRecordContext];
}>();
const store = useObjectFactStore();
const tabs = [
	{ key: "net", title: "总拓扑", icon: Share },
	{ key: "browse", title: "实例浏览", icon: Postcard },
	{ key: "collection", title: "集合分析", icon: DataAnalysis }
] as const;
type Tab = (typeof tabs)[number]["key"];
const tab = ref<Tab>(route.query.from === "classifications" || route.query.from === "temporal" ? "browse" : "net"),
	collectionReady = ref(false);
const index = computed(() => indexFacts(store.graph));
const start = computed(() => initialFocus(index.value));
const inventory = computed(() => {
	const firstType = index.value.nodes.get(start.value)?.objectTypeRef;
	const primary: FactSummary[] = [], others: FactSummary[] = [];
	for (const n of store.graph.nodes) (n.objectTypeRef === firstType ? primary : others).push(n);
	return primary.concat(others);
});
// Presentation metadata is optional: the fact index alone is enough to browse.
const presentation = shallowRef<GraphData>();
// Keep the topology legend consistent for types which share a domain default.
// Explicit object presentation settings take precedence.
const legend = new Map([
	["building", "#d97918"],
	["users", "#c87812"],
	["globe", "#237bc1"],
	["database", "#267fc8"],
	["gauge", "#3a68cd"],
	["file-text", "#00879e"],
	["clipboard-check", "#8055d1"]
]);
const marks = computed(() => instanceMarks(store.graph.nodes));
const styles = computed(() => {
	const ordinals = new Map<string, number>();
	const model = presentation.value;
	const packages = new Map(model?.packages?.map(p => [p.id, p]));
	return new Map(store.catalog.types.map(t => {
		const pkg = packages.get(t.packageId ?? "");
		const domain = pkg?.domains.find(d => d.domainId === t.domainId);
		const defaults = pkg?.appearance?.domainDefaults?.find(d => d.id === domain?.id);
		const override = (pkg ?? model?.workspacePresentation)?.appearance?.objectOverrides?.find(o => o.id === t.id);
		const key = override?.iconKey ?? defaults?.iconKey ?? "";
		const ordinal = ordinals.get(key) ?? 0;
		const inherited = !override?.iconKey && !override?.colorKey && !!t.instanceCount;
		if (inherited) ordinals.set(key, ordinal + 1);
		return [t.id, {
			variant: inherited ? cardVariant(key, ordinal) : undefined,
			marked: override?.iconKey === "building",
			icon: graphIcons.get(key) ?? Box,
			color: palette.get(override?.colorKey ?? "") ?? legend.get(key) ?? palette.get(defaults?.colorKey ?? "") ?? factTypeColor(t.id)
		}];
	}));
});
function appearance(n: FactSummary) {
	return styles.value.get(n.objectTypeRef) ?? { color: factTypeColor(n.objectTypeRef), icon: Box };
}
function cardAppearance(n: FactSummary): CardStyle {
	const style = styles.value.get(n.objectTypeRef);
	if (!style) return appearance(n);
	if (!style.marked) return style.variant ?? style;
	return { icon: style.icon, color: style.color, mark: marks.value.get(n.instanceId) };
}
const types = computed(() => {
	const counts = new Map<string, { key: string; title: string; count: number }>();
	for (const n of store.graph.nodes) {
		const key = n.objectTypeRef;
		const t = counts.get(key) ?? { key, title: n.typeName, count: 0 };
		t.count++;
		counts.set(key, t);
	}
	for (const t of store.catalog.types) {
		if (!counts.has(t.id) && dimensions.value.some(d => applies(d, t.id) && d.inheritedTypeRefs?.length))
			counts.set(t.id, { key: t.id, title: t.name, count: 0 });
	}
	return [...counts.values()];
});
const network = ref<InstanceType<typeof FactNetwork>>(),
	collection = ref<InstanceType<typeof FactCollection>>();
const media = window.matchMedia("(max-width: 1100px)");
const collapsed = ref(media.matches);
const id = ref(""),
	current = computed(() => index.value.nodes.get(id.value));
const scope = ref<"local" | "connected">("local");
const previous = ref<{ id: string; tab: Tab; scope: "local" | "connected" }[]>([]);
const q = ref(""),
	mode = ref(""),
	type = ref(""),
	page = ref(1),
	size = 25,
	list = ref<HTMLDivElement>();
const storageKey = "fact-browser:" + location.pathname + ":";
function read(key: string): string[] {
	try {
		const v: unknown = JSON.parse(localStorage.getItem(storageKey + key) ?? "[]");
		if (Array.isArray(v)) return v.filter(item => typeof item === "string");
	} catch {
		/* Optional preference storage. */
	}
	return [];
}
function persist(key: string, ids: string[]) {
	try {
		localStorage.setItem(storageKey + key, JSON.stringify(ids));
	} catch {
		/* Keep selection in memory. */
	}
}
const stars = ref(new Set(read("stars"))),
	recent = ref(read("recent"));
function toggleStar() {
	if (stars.value.has(id.value)) stars.value.delete(id.value);
	else stars.value.add(id.value);
	persist("stars", [...stars.value]);
	nextTick(align);
}
function note(k: string) {
	recent.value = [k, ...recent.value.filter(v => v !== k)].slice(0, 50);
	persist("recent", recent.value);
}
function toggleMode(key: string) {
	mode.value = mode.value === key ? "" : key;
}
function clearFilters() {
	crossId.value = "";
	mode.value = type.value = q.value = "";
	facets.value = {};
}
const pathDialog = ref<InstanceType<typeof FactPath>>();
const filterDrawer = ref<InstanceType<typeof ClassificationFilter>>();
const facets = ref<Facets>({});
const includeChildren = ref(false);
const hasReview = computed(() => store.graph.nodes.some(n => n.marks?.length));
const dimensions = computed(() => (store.catalog.classificationDimensions ?? []).filter(d => d.linked && d.filter));
const crossId = ref("");
const crossDimension = computed(() => store.catalog.classificationDimensions?.find(d => d.linked && d.id === crossId.value));
const filterTypes = computed(() => !crossDimension.value ? types.value : types.value.filter(t => applies(crossDimension.value!, t.key)));
const filterDimensions = computed(() => {
	if (!crossDimension.value) return dimensions.value;
	return dimensions.value
		.filter(d => filterTypes.value.some(t => applies(d, t.key)))
		.sort((a, b) => Number(b.id === crossId.value) - Number(a.id === crossId.value));
});
const hasFacets = computed(() => Object.keys(facets.value).length > 0);
const directories = computed(() => {
	if (!type.value && !crossDimension.value && !hasFacets.value) return [];
	return filterDimensions.value.filter(d => !type.value || applies(d, type.value)).map(tree);
});
const chips = computed(() => directories.value.flatMap(dir => (facets.value[dir.dim.id] ?? []).map(id => ({
	key:dir.dim.id + "/" + id, dim:dir.dim.id, id,
	name: id === missing ? dir.dim.name + " · 未归类" : dir.byId.get(id)?.name,
	title: dir.dim.name + " · " + (dir.byId.get(id)?.path ?? "未归类")
}))));
function matchesInventory(n: FactSummary, q: string) {
	return matchesNode(n, q) || !!network.value?.evidence.terms.get(n.instanceId)?.includes(q);
}
const base = computed(() => {
	const search = q.value.toLowerCase();
	const nodes = mode.value === "recent"
		? recent.value.map(k => index.value.nodes.get(k)).filter((n): n is FactSummary => !!n)
		: inventory.value;
	return nodes.filter(n => (!crossDimension.value || applies(crossDimension.value, n.objectTypeRef)) &&
		(mode.value !== "review" || n.marks?.length) && (mode.value !== "stars" || stars.value.has(n.instanceId)) && matchesInventory(n, search));
});
const scopeDimension = computed(() => crossId.value || (route.query.from === "classifications" && route.query.type === type.value && typeof route.query.dim === "string" ? route.query.dim : ""));
const startInOverview = ref(!props.focus);
const listScope = ref<"all" | "graph" | "isolated">("all"),
	limit = ref(40);
const counts = computed(() => new Map([...index.value.adjacent].map(([key, edges]) => [key, countRecords(edges)])));
const isolatedCount = computed(() => index.value.nodes.size - index.value.adjacent.size);
function showIsolated() {
	clearFilters();
	includeChildren.value = false;
	listScope.value = "isolated";
	collapsed.value = false;
}
const highlighted = computed(() =>
	tab.value === "net" ? (network.value?.selectedIds ?? new Set<string>()) : new Set([id.value])
);
const canClear = computed(
	() =>
		network.value?.hasSelection ||
		listScope.value !== "all" ||
		q.value ||
		type.value ||
		mode.value ||
		crossId.value ||
		hasFacets.value ||
		includeChildren.value
);
function clearInventory() {
	listScope.value = "all";
	includeChildren.value = false;
	clearFilters();
	network.value?.clearSelection();
}
function toggleChoice(k: string) {
	if (tab.value === "net" && network.value) {
		network.value.toggleListNode(k);
		if (media.matches) collapsed.value = true;
	} else choose(k);
}
const included = computed(() =>
	tab.value === "net" && listScope.value === "graph" && network.value
		? new Set(network.value.net.nodes.map(n => n.instanceId))
		: undefined
);
const results = computed(() => {
	const ids = filterScope(directories.value, store.catalog.types, type.value, includeChildren.value, scopeDimension.value);
	const test = predicate(directories.value, facets.value);
	const rows = base.value.filter(
		n =>
			(tab.value !== "net" || listScope.value !== "isolated" || !counts.value.has(n.instanceId)) &&
			(!included.value || included.value.has(n.instanceId)) &&
			(!type.value || ids.has(n.objectTypeRef)) &&
			test(n)
	);
	if (mode.value === "recent") return rows;
	const term = q.value.toLowerCase();
	const rank = (n: FactSummary) =>
		term && [n.displayName, n.instanceId, n.instanceKey, n.businessIdentityText].some(s => s?.toLowerCase() === term)
			? 2
			: Number(stars.value.has(n.instanceId));
	return rows.sort((a, b) => rank(b) - rank(a));
});
watch(type, () => { if (type.value && crossDimension.value && !applies(crossDimension.value,type.value)) crossId.value = ""; facets.value = {}; includeChildren.value = false; }, { flush:"sync" });
function applyFilters(key:string,selection:Facets, children = false) {
	type.value = key;
	includeChildren.value = children;
	facets.value = selection;
	page.value = 1;
	list.value?.scrollTo(0,0);
	if (tab.value !== "net" && results.value[0] && !results.value.some(n => n.instanceId === id.value))
		choose(results.value[0].instanceId);
}
function dropChip(dim:string,key:string) {
	applyFilters(type.value,{...facets.value,[dim]:(facets.value[dim] ?? []).filter(v => v !== key)}, includeChildren.value);
}
const shown = computed(() =>
	tab.value === "net" ? results.value.slice(0, limit.value) : results.value.slice((page.value - 1) * size, page.value * size)
);
function loadOnScroll() {
	const el = list.value;
	if (
		el &&
		tab.value === "net" &&
		shown.value.length < results.value.length &&
		el.scrollTop + el.clientHeight >= el.scrollHeight - 65
	)
		limit.value += 40;
}
watch([q, mode, type, listScope, facets], () => {
	limit.value = 40;
	list.value?.scrollTo(0, 0);
});
let entered = false;
const last = computed(() => Math.max(1, Math.ceil(results.value.length / size)));
watch([q, mode, type], () => (page.value = 1), { flush: "sync" });
watch(last, n => (page.value = Math.min(page.value, n)));
watch(page, () => list.value?.scrollTo(0, 0));
function align() {
	if (tab.value === "net" && network.value?.globalView && network.value.mode !== "rel") return;
	const i = results.value.findIndex(n => n.instanceId === id.value);
	if (i >= 0) {
		if (tab.value === "net") limit.value = Math.max(limit.value, Math.ceil((i + 1) / 40) * 40);
		else page.value = Math.floor(i / size) + 1;
		nextTick(() => list.value?.querySelector(".selected")?.scrollIntoView({ block: "nearest" }));
	}
}
function switchTab(next: Tab, overview = true) {
	if (next === "net" && tab.value === "net" && overview) {
		clearInventory();
		network.value?.home();
	}
	if (next === "net" && tab.value !== "net") {
		startInOverview.value = overview;
		if (overview) listScope.value = "all";
	}
	tab.value = next;
	if (next === "collection") collectionReady.value = true;
	else nextTick(align);
}
function visit(k: string, next: Tab, fromList = false) {
	if (!index.value.nodes.has(k)) return;
	if (id.value && (k !== id.value || next !== tab.value)) {
		previous.value.push({ id: id.value, tab: tab.value, scope: scope.value });
		if (previous.value.length > 40) previous.value.shift();
	}
	if (id.value !== k) scope.value = "local";
	id.value = k;
	note(k);
	if (!fromList && !results.value.some(n => n.instanceId === k)) clearFilters();
	switchTab(next, false);
	if (media.matches) collapsed.value = true;
}
function choose(k: string) {
	if (tab.value === "net" && network.value) {
		network.value.selectFromList(k);
		return;
	}
	visit(k, tab.value, true);
}
function open(k: string) {
	visit(k, "browse");
}
function center(k: string) {
	if (network.value) network.value.globalView = false;
	visit(k, "net");
}
function jump(k: string) {
	if (tab.value === "net" && network.value) {
		network.value.selectFromList(k);
		return;
	}
	visit(k, tab.value === "collection" ? "browse" : tab.value);
}
function back() {
	const last = previous.value.pop();
	if (last) {
		id.value = last.id;
		scope.value = last.scope;
		if (!results.value.some(n => n.instanceId === last.id)) clearFilters();
		switchTab(last.tab, false);
	}
}
function edit(k: string) {
	if (editing.value && store.writable) emit("edit", k, false);
}
function command(c: string) {
	if (c === "create" || c === "relation") {
		if (!store.writable || props.busy) return;
		editing.value = true;
		if (c === "create") emit("create");
		else if (current.value) emit("edit", current.value.instanceId, true);
	} else if (c === "manual") emit("manual");
	else if (c === "history") emit("history");
	else if (c === "check") emit("check");
	else if (c === "export") emit("export");
	else if (c === "import") emit("import");
}
async function download() {
	if (tab.value === "collection" && collection.value) {
		collection.value.csv();
		return;
	}
	const center = current.value;
	if (!center) return;
	const graph = store.graph,
		selected = network.value?.net;
	const ids = new Set(selected ? selected.nodes.map(n => n.instanceId) : [center.instanceId]);
	const references = network.value?.activeRefs.map(e => ({
		sourceInstanceId: e.sourceInstanceId,
		targetInstanceId: e.targetInstanceId
	}));
	const groups = selected?.edges ?? index.value.adjacent.get(center.instanceId) ?? [];
	for (const edge of groups) {
		ids.add(edge.sourceInstanceId);
		ids.add(edge.targetInstanceId);
	}
	const records = new Set(groups.flatMap(g => g.recordIds));
	try {
		const data = await factApi.export();
		const { instances, relations } = data;
		if (!Array.isArray(instances) || !Array.isArray(relations)) throw Error("实例拓扑格式不完整");
		const nodes = instances.filter(n => ids.has(n.instanceKey)),
			edges = relations.filter(r => records.has(r.recordId));
		if (
			graph !== store.graph ||
			nodes.length !== ids.size ||
			edges.length !== records.size ||
			graph.revision !== (await factApi.catalog()).revision
		)
			throw Error("数据版本已变化，请刷新后重试");
		if (Array.isArray(data.classificationDimensions)) {
			const typesInGraph = new Set(nodes.map(node => node.objectTypeRef));
			data.classificationDimensions = data.classificationDimensions
				.filter(d => [...directTypes(d), ...detachedTypes(d), ...(d.inheritedTypeRefs ?? [])].some(id => typesInGraph.has(id)))
				.map(d => ({ ...d, links: Object.fromEntries(Object.entries(d.links).filter(([key]) => ids.has(key))) }));
		}
		const link = document.createElement("a");
		link.href = URL.createObjectURL(
			new Blob(
				[JSON.stringify({ ...data, instances: nodes, relations: edges, ...(references?.length ? { references } : {}) }, null, 2)],
				{ type: "application/json" }
			)
		);
		const title = network.value?.globalView ? "全库总览" : center.displayName;
		link.download = title + (selected ? "_实例拓扑" : "_直接关系") + ".json";
		link.click();
		setTimeout(() => URL.revokeObjectURL(link.href), 1000);
	} catch (e) {
		ElMessage.error((e as Error).message);
	}
}
const searchBox = ref<{ focus: () => void }>(),
	found = shallowRef<FactSummary[]>([]);
function search(value: string) {
	searchText.value = value.trim();
	const query = value.trim().toLowerCase(),
		hits: FactSummary[] = [];
	for (const n of store.graph.nodes) {
		if (!matchesInventory(n, query)) continue;
		if (query && [n.displayName,n.instanceId,n.instanceKey,n.businessIdentityText].some(s => s?.toLowerCase() === query)) hits.unshift(n);
		else if (hits.length < 50) hits.push(n);
		if (!query && hits.length === 50) break;
	}
	found.value = hits.slice(0,50);
}
function key(e: KeyboardEvent) {
	if (
		(e.ctrlKey || e.metaKey) &&
		e.key.toLowerCase() === "k" &&
		!document.querySelector(".el-overlay:not([style*='display: none'])")
	) {
		e.preventDefault();
		if (network.value) network.value.wide = false;
		searchBox.value?.focus();
	}
	if (e.key === "Escape" && media.matches) collapsed.value = true;
}
function responsive() {
	collapsed.value = media.matches;
}
onMounted(() => {
	void objectModelApi.fetchGraph().then(model => { presentation.value = model; }).catch(() => { /* use type defaults */ });
	window.addEventListener("keydown", key);
	media.addEventListener("change", responsive);
});
onBeforeUnmount(() => {
	window.removeEventListener("keydown", key);
	media.removeEventListener("change", responsive);
});
watch(
	() => store.graph,
	() => {
		const keys = index.value.nodes;
		previous.value = previous.value.filter(e => keys.has(e.id));
		found.value = [];
		if (!keys.size) {
			id.value = "";
			clearFilters();
			return;
		}
		if (!keys.has(id.value)) {
			clearFilters();
			const focus = props.focus;
			startInOverview.value = !focus || !keys.has(focus);
			id.value = (focus && keys.has(focus) ? focus : recent.value.find(k => keys.has(k))) ?? start.value;
			if (focus && !keys.has(focus)) void nextTick(() => seriesExplorer.value?.open(focus));
			if (tab.value !== "net" || !startInOverview.value) note(id.value);
		}
		if (!props.busy) enterFromRoute();
		align();
	},
	{ immediate: true }
);
function enterFromRoute() {
	if (entered || !store.graph.nodes.length) return;
	if (route.query.from === "temporal") {
		entered = true;
		if (props.focus && index.value.nodes.has(props.focus)) id.value = props.focus;
		if (typeof route.query.record === "string") {
			const edge = store.graph.edges.find(g => g.recordIds?.includes(String(route.query.record)));
			if (edge) emit("records", edge);
		} else if (typeof route.query.group === "string") {
			const edge = store.graph.edges.find(g => g.groupId === route.query.group && g.sourceInstanceId === props.focus);
			if (edge) emit("records", edge);
			else ElMessage.warning("未找到对应关系明细，请重新选择");
		}
		return;
	}
	if (route.query.from !== "classifications") return;
	entered = true;
	const {dim,term,type:target} = route.query;
	if(route.query.filter && typeof target === "string") {
		if (typeof route.query.search === "string") q.value = route.query.search;
		const d = dimensions.value.find(row => row.id === dim && applies(row, target));
		if (typeof route.query.facets === "string" && typeof dim === "string") {
			crossId.value = dim;
			type.value = target;
			applyFilters(target, restoreFacets(route.query.facets, directories.value), route.query.children === "1");
		} else applyFilters(target, d && typeof term === "string" && (term === missing || d.terms.some(t => t.id === term)) ? {[d.id]:[term]} : {}, route.query.children === "1");
	}
	if(props.focus && index.value.nodes.has(props.focus)) id.value=props.focus;
	align();
}
watch(() => props.busy, busy => {if(!busy)enterFromRoute()});
watch(directories, dirs => {
	const valid: Facets = {};
	for (const dir of dirs) {
		const keys = (facets.value[dir.dim.id] ?? []).filter(key => key === missing || dir.byId.has(key));
		if (keys.length) valid[dir.dim.id] = keys;
	}
	facets.value = valid;
});
watch(hasReview, available => { if (!available && mode.value === "review") mode.value = ""; });
watch(
	() => props.focus,
	v => {
		if (v && index.value.nodes.has(v)) center(v);
		else if (v) void seriesExplorer.value?.open(v);
	}
);
watch(
	() => store.writable,
	w => {
		if (!w) editing.value = false;
	}
);
function afterSave(key: string) {
	if (key !== id.value) visit(key, tab.value === "collection" ? "browse" : tab.value);
	else align();
}
defineExpose({ center, open, afterSave });
</script>

<style lang="scss">
.fact-desk {
	--line: #dce5f2;
	--blue: #2463e9;
	--ink: #193251;

	display: flex;
	flex: 1;
	flex-direction: column;
	min-width: 0;
	min-height: 0;
	container: desk / inline-size;
	font-size: 13px;
	color: var(--ink);
	background: #fff;

	:where(button) {
		padding: 0;
		font: inherit;
		color: inherit;
		cursor: pointer;
		background: none;
		border: 0;
	}

	button:disabled {
		cursor: not-allowed;
		opacity: 0.45;
	}

	button:focus-visible {
		outline: 2px solid #6d9bff;
		outline-offset: -2px;
	}

	h3 {
		font-size: 16px;
		font-weight: 650;
	}

	small {
		font-size: 12px;
		color: #7386a0;
	}

	.fw-cut {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.fw-fill {
		flex: 1;
		min-width: 0;
	}

	.fw-row,
	.fw-bar,
	.fw-bar nav,
	.fw-button,
	.fw-icon,
	.fw-bar nav button,
	.fw-seg {
		display: flex;
		gap: 9px;
		align-items: center;
	}

	.fw-end {
		margin-left: auto;
	}

	.fw-text {
		color: var(--blue);
	}

	.fw-text:hover {
		text-decoration: underline;
	}

	.fw-button,
	.fw-icon {
		gap: 6px;
		justify-content: center;
		font-size: 13px;
		white-space: nowrap;
		border-radius: 6px;
	}

	.fw-button {
		height: 33px;
		padding: 0 11px;
		color: #34557e;
		background: #fff;
		border: 1px solid #d6e1f2;
	}

	.fw-icon {
		flex: none;
		width: 29px;
		height: 31px;
		font-size: 16px;
		color: #506987;
	}

	.fw-icon:hover,
	.fw-button:hover,
	.marked {
		color: var(--blue);
		background: #edf4ff;
	}

	.fw-button.primary {
		color: white;
		background: var(--blue);
		border-color: var(--blue);
	}

	.fw-button.primary:hover {
		background: #1558db;
	}

	.fw-input {
		box-sizing: border-box;
		min-width: 0;
		height: 33px;
		padding: 0 9px;
		font: inherit;
		color: #304e73;
		outline: none;
		background: #fff;
		border: 1px solid #d9e3f2;
		border-radius: 6px;
	}

	.fw-input::placeholder {
		color: #93a4bf;
	}

	.fw-input:focus {
		border-color: #73a3fe;
		box-shadow: 0 0 0 2px #e8f1ff;
	}

	.fw-seg {
		flex: none;
		gap: 2px;
		padding: 3px;
		background: white;
		border: 1px solid var(--line);
		border-radius: 7px;
	}

	.fw-seg button {
		height: 26px;
		padding: 0 11px;
		font-size: 13px;
		color: #46648a;
		white-space: nowrap;
		border-radius: 5px;
	}

	.fw-seg button.active,
	.fw-seg button:hover {
		color: var(--blue);
		background: #eaf2ff;
	}

	.fw-seg button.active {
		font-weight: 600;
	}

	.fw-badge {
		padding: 2px 7px;
		font-size: 12px;
		color: #537196;
		background: #edf2fa;
		border-radius: 5px;
	}

	.fw-message {
		padding: 24px 10px;
		line-height: 2.1;
		color: #7387a7;
		text-align: center;
	}

	.fw-bar {
		flex: none;
		gap: 8px;
		min-height: 56px;
		padding: 0 18px;
		overflow-x: auto;
		background: #fff;
		border-bottom: 1px solid var(--line);
	}

	.fw-bar nav {
		flex: none;
		gap: 16px;
		margin-right: auto;
	}

	.fw-bar nav button {
		gap: 6px;
		height: 54px;
		font-size: 14px;
		color: #536782;
		white-space: nowrap;
		border-bottom: 2px solid transparent;
		border-radius: 0;
	}

	.fw-bar nav button.active {
		font-weight: 600;
		color: var(--blue);
		border-color: var(--blue);
	}

	.fw-bar nav button:hover {
		color: var(--blue);
	}

	.fw-bar .el-icon {
		font-size: 16px;
	}

	.desk-search {
		flex: 1;
		min-width: 160px;
		max-width: 350px;
	}

	.desk-search .el-select__wrapper:not(.is-focused)::after {
		flex: none;
		padding: 2px 5px;
		font: 11px "Segoe UI", sans-serif;
		color: #657e9f;
		content: "Ctrl K";
		background: white;
		border: 1px solid #d9e3f2;
		border-radius: 4px;
	}

	.desk-search .el-select__wrapper {
		min-height: 35px;
		background: #f6f8fc;
		border-radius: 7px;
		box-shadow: 0 0 0 1px #dfe8f4 inset;
	}

	.desk-body,
	.desk-split,
	.stage {
		position: relative;
		display: flex;
		flex: 1;
		min-width: 0;
		min-height: 0;
		overflow: hidden;
	}

	.inventory {
		display: flex;
		flex: none;
		flex-direction: column;
		width: clamp(248px, 18.8cqw, 306px);
		background: #fff;
		border-right: 1px solid var(--line);
	}

	.inventory-selection {
		flex: none;
		margin: 8px 14px 10px;
		font-size: 13px;
		font-weight: 500;
		color: var(--blue);
	}

	.clear-inventory {
		color: var(--blue);
		background: #f0f5ff;
		border-color: #cfdefd;
	}

	.inventory-scope {
		margin: 4px 13px 5px;
		border-bottom: 1px solid #e5ecf6;
	}

	.inventory-scope button {
		flex: 1;
		padding: 5px 0 7px;
		font-size: 12px;
		color: #677f9d;
	}

	.inventory-scope button.on {
		font-weight: 600;
		color: var(--blue);
		box-shadow: inset 0 -2px var(--blue);
	}

	.inventory-head {
		padding: 16px 15px 12px;
		border-bottom: 1px solid #ebeff7;
	}

	.inventory-head .fw-row {
		gap: 5px;
	}

	.history-modes .fw-button {
		gap: 3px;
		height: 30px;
		padding: 0 2px;
		font-size: 12px;
		border: 0;
	}

	.history-modes [aria-pressed="true"] {
		color: var(--blue);
		background: #edf4ff;
	}

	.facet-button {
		flex: none;
		padding-inline: 8px;
	}

	.facet-button.marked {
		color: var(--blue);
		background: #edf4ff;
	}

	.facet-chips {
		display: flex;
		flex-wrap: wrap;
		gap: 5px;
		max-height: 112px;
		margin-top: 10px;
		overflow: auto;
	}

	.facet-chips .el-tag { max-width: 100%; }

	.facet-chips .el-tag__content {
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.inventory-head input {
		width: 100%;
		margin: 11px 0;
	}

	.instance-list {
		flex: 1;
		min-height: 0;
		padding: 9px;
		overflow: auto;
		scrollbar-width: thin;
	}

	.instance-list button {
		display: flex;
		gap: 10px;
		align-items: center;
		width: 100%;
		min-height: 62px;
		padding: 9px 8px;
		margin: 0 0 3px;
		line-height: 1.45;
		text-align: left;
		border: 1px solid transparent;
		border-radius: 9px;
	}

	.instance-list button:hover {
		background: #f2f6ff;
	}

	.instance-list button.selected {
		color: #155ee8;
		background: #ebf2ff;
		border-color: #d3e3ff;
	}

	.entry-icon {
		display: grid;
		flex: none;
		place-items: center;
		width: 32px;
		height: 32px;
		font-size: 17px;
		color: var(--c);
		background: color-mix(in srgb, var(--c) 12%, white);
		border-radius: 9px;
	}

	.entry-icon.topology-icon {
		width: 30px;
		height: 30px;
		font-size: 18px;
		color: color-mix(in srgb, var(--c) 70%, #7287a4);
		background: color-mix(in srgb, var(--c) 6%, white);
		border-radius: 8px;
	}

	.instance-list button:has(.topology-icon) {
		min-height: 61px;
		padding: 9px;
		margin-bottom: 0;
		border-color: transparent;
		border-radius: 6px;

		b {
			display: block;
			overflow: hidden;
			text-overflow: ellipsis;
			font-size: 14px;
			white-space: nowrap;
		}
	}

	.instance-list .selected .entry-icon {
		color: var(--blue);
		background: #fff;
	}

	.instance-list b {
		display: -webkit-box;
		overflow: hidden;
		-webkit-line-clamp: 2;
		font-size: 13px;
		font-weight: 600;
		overflow-wrap: anywhere;
		-webkit-box-orient: vertical;
	}

	.instance-list small {
		display: block;
		margin-top: 4px;
	}

	.instance-list .relation-count {
		flex: none;
		margin: 0;
		font-variant-numeric: tabular-nums;
	}

	.inv-foot {
		gap: 5px;
		padding: 8px 14px;
		border-top: 1px solid var(--line);
	}

	.collapsed .inventory {
		display: none;
	}

	.stage {
		--actions: 35px;
	}

	.stage:has(.stage-buttons:empty) { --actions: 7px; }

 .stage:has(.stage-buttons button:nth-child(2)) {
		--actions: 66px;
	}

	.stage:has(.stage-buttons button:nth-child(3)) {
		--actions: 97px;
	}

	.stage-buttons {
		position: absolute;
		top: 21px;
		left: 10px;
		z-index: 1;
		display: flex;
		gap: 2px;
	}

	.stage:has(.wide) .stage-buttons {
		display: none;
	}

	.stage .fact-network:not(.wide) .net-head {
		padding-left: calc(12px + var(--actions));
	}

	.stage:has(> .fact-inspector) .stage-buttons {
		top: 43px;
		left: 29px;
	}

	.stage > .fact-inspector .fw-record:first-child > .fw-row:first-child {
		padding-left: var(--actions);
	}

	.desk-empty,
	.desk-body > .el-result {
		display: flex;
		flex-direction: column;
		gap: 15px;
		align-items: center;
		max-width: 90%;
		margin: auto;
		text-align: center;
	}

	.desk-empty h2 {
		font-size: 21px;
		font-weight: 650;
	}

	.desk-empty p {
		margin-bottom: 6px;
		font-size: 14px;
		color: #657895;
	}

	.empty-icon {
		display: grid;
		place-items: center;
		width: 62px;
		height: 62px;
		font-size: 30px;
		color: var(--blue);
		background: #ecf3ff;
		border-radius: 18px;
	}
}

@container desk (max-width:1380px) {
	.fact-desk .history-modes span {
		display: none;
	}

	.fact-desk .history-modes .fw-button {
		width: 23px;
		font-size: 15px;
	}
}

@container desk (max-width:890px) {
	.fact-desk .inventory {
		position: absolute;
		inset: 0 auto 0 0;
		z-index: 5;
		width: min(300px, 88%);
	}

	.fact-desk .desk-veil {
		position: absolute;
		inset: 0;
		z-index: 4;
		background: #17325334;
	}

	.fact-desk .fw-bar {
		gap: 4px;
		padding: 0 10px;
	}

	.fact-desk .fw-bar nav {
		gap: 13px;
	}

	.fact-desk .desk-search {
		min-width: 130px;
	}

	.fact-desk .desk-search .el-select__wrapper::after {
		display: none;
	}
}

@container desk (max-width:725px) {
	.fact-desk .fw-bar nav .el-icon,
	.fact-desk .desk-search {
		display: none;
	}

	.fact-desk .fw-bar nav button {
		font-size: 13px;
	}

	.fact-desk .fw-bar .fw-button {
		padding: 0 7px;
	}

	.fact-desk .fw-bar {
		min-height: 48px;
	}

	.fact-desk .fw-bar nav button {
		height: 47px;
	}

	.fact-desk .fw-bar .fw-icon {
		width: 24px;
	}

	.fact-desk .fw-bar .fw-button .el-icon {
		display: none;
	}
}

@container desk (max-width:490px) {
	.fact-desk .fw-bar {
		flex-wrap: wrap;
		padding-bottom: 5px;
	}

	.fact-desk .fw-bar nav {
		flex-basis: 100%;
		gap: 9px;
	}

	.fact-desk .fw-bar nav button {
		height: 32px;
	}

	.fact-desk .fw-bar > .el-button {
		padding: 0 8px;
		margin-right: auto;
	}

	.fact-desk .fw-bar button[aria-label="导出"] {
		display: none;
	}

	.fact-desk .fw-bar .fw-button {
		padding: 0 5px;
		font-size: 12px;
	}

	.fact-desk .fw-bar nav button {
		font-size: 12px;
	}
}
</style>
