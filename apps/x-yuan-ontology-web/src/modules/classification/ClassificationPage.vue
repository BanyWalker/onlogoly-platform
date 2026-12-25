<template>
	<section v-loading="loading" class="ctff-content-page class-page" aria-label="多维分类">
		<header class="ctff-page-heading">
			<div>
				<h1>多维分类</h1>
				<p v-if="allDims.length">
					共 {{ allDims.length }} 个维度，已关联 {{ linkedCount }} 个，未关联 {{ allDims.length - linkedCount }} 个
				</p>
			</div>
			<ElButton v-if="facts.writable && catalog && !error && allDims.length" type="primary" :icon="Plus" @click="createDimension"
				>新建维度</ElButton
			>
		</header>
		<ElAlert v-if="error" :title="error" type="error" show-icon :closable="false">
			<ElButton link type="primary" @click="load">重新加载</ElButton>
		</ElAlert>
		<template v-else-if="catalog">
			<div v-if="!allDims.length" class="panel blank">
				<ElEmpty description="暂无分类维度" :image-size="64">
					<template #image
						><ElIcon class="empty-symbol"><CollectionTag /></ElIcon
					></template>
					<p v-if="facts.writable">可先创建分类目录，稍后再关联对象。</p>
					<ElButton v-if="facts.writable" type="primary" :icon="Plus" @click="createDimension">新建分类维度</ElButton>
				</ElEmpty>
			</div>
			<div v-else class="class-layout">
				<aside class="panel dimension-list">
					<div class="line panel-heading">
						<h3>分类维度</h3>
						<span class="count">{{ dims.length }}</span>
					</div>
					<div class="scope-box">
						<ElInput v-model="dimQuery" clearable :prefix-icon="Search" placeholder="搜索维度" aria-label="搜索维度" />
						<ElSelect
							v-if="catalog.types.length"
							v-model="scope"
							filterable
							:empty-values="[null, undefined]"
							placeholder="全部维度"
							aria-label="按关联对象筛选"
						>
							<ElOption value="" label="全部维度" />
							<ElOption value=":free" label="未关联" />
							<ElOptionGroup label="关联对象">
								<ElOption v-for="t in catalog.types" :key="t.id" :value="t.id" :label="t.name" />
							</ElOptionGroup>
						</ElSelect>
					</div>
					<div class="scroll">
						<button
							v-for="item in dims"
							:key="item.id"
							class="dim-row"
							:class="{ active: dim?.id === item.id }"
							:aria-pressed="dim?.id === item.id"
							@click="pickDim(item.id)"
						>
							<ElIcon><CollectionTag /></ElIcon>
							<span
								><strong>{{ dimensionLabel(item, allDims) }}</strong>
								<small>{{ item.linked ? typeNames.get(item.objectTypeRef) : "未关联" }} · {{ item.terms.length }} 项</small>
							</span>
							<ElIcon v-if="dim?.id === item.id"><ArrowRight /></ElIcon>
						</button>
					</div>
				</aside>
				<div v-if="!dim || !dir" class="panel blank">
					<ElEmpty description="没有匹配的分类维度" :image-size="70">
						<ElButton @click="resetFilters">清除筛选</ElButton>
					</ElEmpty>
				</div>
				<div v-else class="manager">
					<header class="line panel dim-heading">
						<div class="intro">
							<h2>{{ dim.name }} <ElTag v-if="!dim.linked" type="info">未关联</ElTag></h2>
							<small
								>{{ dim.linked && type ? type.name + " · " : "" }}{{ dim.multi ? "多选" : "单选" }}{{ dim.leaf ? " · 仅末级" : ""
								}}{{ dim.linked && dim.filter ? " · 可筛选" : "" }}{{ dim.linked && dim.summary ? " · 摘要优先" : "" }}</small
							>
						</div>
						<ElPopover v-if="dim.linked" trigger="click" width="280">
							<template #reference
								><ElButton text>适用类型 · {{ 1 + (dim.inheritedTypeRefs?.length ?? 0) }}</ElButton></template
							>
							<div v-for="id in [dim.objectTypeRef, ...(dim.inheritedTypeRefs ?? [])]" :key="id">
								<ElButton link type="primary" @click="scope = id"
									>{{ typeNames.get(id) }} · {{ id === dim.objectTypeRef ? "定义" : "继承" }}</ElButton
								>
							</div>
						</ElPopover>
						<ElSelect v-if="applicable.length > 1" v-model="includeChildren" style="width: 184px" aria-label="分类统计范围">
							<ElOption :value="false" label="仅本类型" />
							<ElOption :value="true" label="含已启用的子类型" />
						</ElSelect>
						<ElButton v-if="inherited" link type="primary" @click="scope = dim.objectTypeRef"
							>来源 · {{ typeNames.get(dim.objectTypeRef) }}</ElButton
						>
						<ElButton v-if="facts.writable && !inherited" :icon="Setting" @click="editor?.show(typeId, dim)">配置维度</ElButton>
						<ElButton v-if="dim.linked && dim.filter" type="primary" :icon="Filter" :disabled="!total" @click="browse()"
							>筛选实例</ElButton
						>
						<ElButton v-if="facts.writable && !dim.linked && catalog.types.length" :icon="Connection" @click="openLink"
							>关联对象</ElButton
						>
						<ElDropdown trigger="click" @command="menu">
							<ElButton :icon="MoreFilled" aria-label="更多操作" />
							<template #dropdown
								><ElDropdownMenu>
									<ElDropdownItem command="history">变更记录</ElDropdownItem>
									<ElDropdownItem v-if="facts.writable && dim.linked && !inherited" command="unlink">移除关联</ElDropdownItem>
									<ElDropdownItem v-if="facts.writable && !inherited" command="delete" divided>删除维度</ElDropdownItem>
								</ElDropdownMenu></template
							>
						</ElDropdown>
					</header>
					<section v-if="!dim.linked" class="panel free-catalog">
						<div class="line panel-heading">
							<h3>分类目录</h3>
							<span class="count">{{ dir.rows.length }}</span>
							<ElInput
								v-model="termQuery"
								class="instance-search"
								clearable
								:prefix-icon="Search"
								placeholder="搜索分类名称或编码"
							/>
							<ElButton v-if="facts.writable" type="primary" plain :icon="Plus" @click="termDialog?.show()">新增分类项</ElButton>
						</div>
						<ElTable :data="visible" row-key="id" height="100%" :empty-text="termQuery ? '没有匹配的分类项' : '暂无分类项'">
							<ElTableColumn label="分类名称" min-width="215">
								<template #default="{ row }">
									<div
										class="term-label"
										:style="{ paddingLeft: Math.min(row.ancestors.length, 8) * 18 + 'px' }"
										:title="row.path"
									>
										<button
											v-if="row.branch && !termQuery.trim()"
											class="caret"
											:aria-expanded="!folded.has(row.id)"
											:aria-label="(folded.has(row.id) ? '展开 ' : '收起 ') + row.name"
											@click="toggleBranch(row.id)"
										>
											<ElIcon><component :is="folded.has(row.id) ? ArrowRight : ArrowDown" /></ElIcon>
										</button>
										<ElIcon v-else><PriceTag /></ElIcon>
										<span>{{ row.name }}</span>
									</div>
								</template>
							</ElTableColumn>
							<ElTableColumn label="分类编码" min-width="120" show-overflow-tooltip>
								<template #default="{ row }">{{ row.code || "—" }}</template>
							</ElTableColumn>
							<ElTableColumn v-if="facts.writable" label="操作" width="200" fixed="right">
								<template #default="{ row }">
									<ElButton link type="primary" @click="termDialog?.show(row.id)">新增子项</ElButton>
									<ElButton link type="primary" @click="termDialog?.show(row.parentId, row)">编辑</ElButton>
									<ElButton link type="danger" @click="removeTerm(row.id)">删除</ElButton>
								</template>
							</ElTableColumn>
						</ElTable>
						<footer v-if="dir.rows.some(row => row.branch) && !termQuery.trim()">
							<ElButton link @click="folded.clear()">全部展开</ElButton>
							<ElButton link @click="folded = new Set(dir.rows.filter(t => t.branch).map(t => t.id))">全部收起</ElButton>
						</footer>
					</section>
					<div v-else-if="type" class="panes">
						<section class="panel directory">
							<div class="line panel-heading">
								<h3>分类目录</h3>
								<span class="count">{{ dir.rows.length }}</span>
								<ElButton v-if="facts.writable && !inherited" type="primary" link :icon="Plus" @click="termDialog?.show()"
									>新增</ElButton
								>
							</div>
							<div class="tree-query">
								<ElInput v-model="termQuery" clearable :prefix-icon="Search" placeholder="搜索分类名称或编码" />
							</div>
							<div class="scroll">
								<button :class="{ active: !selected }" class="tree-row" @click="selected = ''">
									<ElIcon><Files /></ElIcon>全部分类<small>{{ nodes.length }}</small>
								</button>
								<div
									v-for="row in visible"
									:key="row.id"
									class="tree-row"
									:class="{ active: selected === row.id }"
									:style="{ paddingLeft: 10 + Math.min(row.ancestors.length, 7) * 15 + 'px' }"
								>
									<button
										v-if="row.branch && !termQuery.trim()"
										class="caret"
										:aria-label="folded.has(row.id) ? '展开 ' + row.name : '收起 ' + row.name"
										:aria-expanded="!folded.has(row.id)"
										@click="toggleBranch(row.id)"
									>
										<ElIcon><component :is="folded.has(row.id) ? ArrowRight : ArrowDown" /></ElIcon>
									</button>
									<ElIcon v-else><PriceTag /></ElIcon>
									<button class="name" :title="row.path" @click="selected = row.id">{{ row.name }}</button>
									<small>{{ counts.get(row.id) || 0 }}</small>
								</div>
								<ElEmpty v-if="!visible.length" :image-size="48" :description="termQuery ? '无匹配分类' : '暂无分类项'" />
								<button class="tree-row" :class="{ active: selected === missing }" @click="selected = missing">
									<ElIcon><FolderDelete /></ElIcon>未归类<small>{{ counts.get(missing) || 0 }}</small>
								</button>
							</div>
							<footer>
								<ElButton link @click="folded.clear()">全部展开</ElButton
								><ElButton link @click="folded = new Set(dir.rows.filter(t => t.branch).map(t => t.id))">全部收起</ElButton>
							</footer>
						</section>
						<section v-loading="nodesLoading" class="panel preview">
							<div class="preview-heading">
								<small class="crumb"
									>{{ dim.name }} / {{ term?.ancestors.map(id => dir?.byId.get(id)?.name).join(" / ") || "全部层级" }}</small
								>
								<div class="line">
									<h2>{{ term?.name || (selected === missing ? "未归类" : "全部分类") }}</h2>
									<ElTag v-if="term?.code" type="info">{{ term.code }}</ElTag>
									<div v-if="term && facts.writable && !inherited" class="line term-actions">
										<ElButton link type="primary" @click="termDialog?.show(term.id)">新增子项</ElButton
										><ElButton link @click="termDialog?.show(term.parentId, term)">编辑</ElButton
										><ElButton link type="danger" @click="removeTerm(term.id)">删除</ElButton>
									</div>
								</div>
							</div>
							<div class="line panel-heading">
								<h3>{{ selected === missing ? "未归类实例" : "关联实例" }}</h3>
								<span class="count">{{ total }}</span>
								<ElInput v-model="q" :prefix-icon="Search" clearable placeholder="搜索实例或代码" class="instance-search" />
								<ElButton
									v-if="facts.writable && dim.linked"
									type="primary"
									plain
									:disabled="!nodes.length || !dir.rows.length || !!nodeError"
									@click="assignDialog?.show(selected)"
									>批量调整</ElButton
								>
							</div>
							<div v-if="nodeError" class="main-empty">
								<ElResult icon="warning" :sub-title="nodeError"
									><template #extra><ElButton @click="load">刷新</ElButton></template></ElResult
								>
							</div>
							<div v-else class="scroll table-box">
								<table>
									<thead>
										<tr>
											<th>
												<button @click="sort = sort === 1 ? -1 : 1">
													{{ type.name }} <ElIcon><Sort /></ElIcon>
												</button>
											</th>
											<th>分类归属</th>
											<th>操作</th>
										</tr>
									</thead>
									<tbody>
										<tr v-for="n in slice" :key="n.instanceId">
											<td>
												<button class="node-link" @click="browse(n.instanceId)">{{ n.displayName }}</button
												><small>{{ n.typeName }} · {{ n.businessIdentityText || n.instanceId }}</small>
											</td>
											<td>
												<div class="tags">
													<ElTag v-for="id in dim.links[n.instanceId]" :key="id" effect="light" :title="dir.byId.get(id)?.path">{{
														dir.byId.get(id)?.name
													}}</ElTag
													><small v-if="!dim.links[n.instanceId]?.length">未归类</small>
												</div>
											</td>
											<td>
												<ElButton link type="primary" @click="browse(n.instanceId)">查看实例</ElButton
												><ElButton
													v-if="facts.writable && dim.linked"
													link
													type="primary"
													@click="assignDialog?.show('', n.instanceId)"
													>调整归属</ElButton
												>
											</td>
										</tr>
									</tbody>
								</table>
								<ElEmpty v-if="!total" :image-size="82" :description="q ? '没有匹配的实例' : '暂无实例'" />
							</div>
							<footer>
								<ElPagination
									v-model:current-page="page"
									v-model:page-size="size"
									:page-sizes="[20, 50, 100]"
									size="small"
									layout="sizes,prev,pager,next"
									:pager-count="5"
									:total="total"
								/>
							</footer>
						</section>
					</div>
					<TermDialog :key="'term' + reloadKey" ref="termDialog" :dir="dir" :saving="saving" :save="saveTerms" />
					<AssignmentDialog
						v-if="dim.linked"
						:key="'assign' + reloadKey"
						ref="assignDialog"
						:dir="dir"
						:nodes="nodes"
						:saving="saving"
						:commit="commit"
					/>
				</div>
			</div>
			<ElDialog
				v-model="linkOpen"
				class="classification-dialog"
				align-center
				title="关联对象"
				width="min(460px,94vw)"
				append-to-body
				destroy-on-close
			>
				<ElForm v-if="dim" label-position="top" @submit.prevent="linkDimension">
					<ElFormItem label="分类维度">{{ dim.name }}</ElFormItem>
					<ElFormItem label="适用对象" required>
						<ElSelect v-model="target" filterable placeholder="请选择对象" aria-label="适用对象">
							<ElOption v-for="t in targets" :key="t.id" :value="t.id" :label="t.name" />
						</ElSelect>
					</ElFormItem>
					<p v-if="hasStoredLinks">重新关联后将恢复 {{ Object.keys(dim.links).length }} 个实例的分类归属。</p>
				</ElForm>
				<template #footer>
					<ElButton @click="linkOpen = false">取消</ElButton>
					<ElButton type="primary" :loading="saving" :disabled="!target" @click="linkDimension">确认关联</ElButton>
				</template>
			</ElDialog>
			<DimensionDialog
				:key="reloadKey"
				ref="editor"
				:types="catalog.types"
				:saving="saving"
				:commit="commit"
				@select="focusDimension"
			/>
			<ElDrawer v-model="historyOpen" :title="(dim?.name ?? '') + ' · 变更记录'" append-to-body size="min(450px,96vw)">
				<ElTimeline v-if="events.length"
					><ElTimelineItem
						v-for="event in events"
						:key="event.operationId"
						:timestamp="new Date(event.operatedAt).toLocaleString()"
						>{{ event.label }} · {{ event.operatedBy }}</ElTimelineItem
					></ElTimeline
				>
				<ElEmpty v-else description="暂无变更记录" />
			</ElDrawer>
		</template>
	</section>
</template>
<script setup lang="ts">
import { computed, ref, shallowRef, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { ElMessage, ElMessageBox } from "element-plus";
import {
	Plus,
	CollectionTag,
	ArrowRight,
	ArrowDown,
	Connection,
	Setting,
	Filter,
	MoreFilled,
	Search,
	Files,
	PriceTag,
	FolderDelete,
	Sort
} from "@element-plus/icons-vue";
import { factApi } from "../object-fact/api";
import { matchesNode } from "../object-fact/network";
import type { FactSummary, FactError } from "../object-fact/types";
import { applicableTypes, applies, dimensionLabel, missing, tree, type Term } from "./model";
import { useDimensions } from "./useDimensions";
import DimensionDialog from "./DimensionDialog.vue";
import TermDialog from "./TermDialog.vue";
import AssignmentDialog from "./AssignmentDialog.vue";

const router = useRouter(),
	route = useRoute();
const { catalog, loading, error, load, commit, saving, facts, reloadKey } = useDimensions();
const editor = ref<InstanceType<typeof DimensionDialog>>(),
	termDialog = ref<InstanceType<typeof TermDialog>>(),
	assignDialog = ref<InstanceType<typeof AssignmentDialog>>();
const scope = ref(""),
	dimQuery = ref(""),
	dimId = ref(""),
	selected = ref(""),
	termQuery = ref(""),
	folded = ref(new Set<string>());
const q = ref(""),
	page = ref(1),
	size = ref(20),
	sort = ref(0);
const allDims = computed(() => catalog.value?.classificationDimensions ?? []);
const typeNames = computed(() => new Map(catalog.value?.types.map(t => [t.id, t.name])));
const dims = computed(() => {
	const keyword = dimQuery.value.trim().toLowerCase();
	return allDims.value.filter(
		d =>
			(!scope.value || (scope.value === ":free" ? !d.linked : applies(d, scope.value))) &&
			(d.name + " " + d.id).toLowerCase().includes(keyword)
	);
});
const linkedCount = computed(() => allDims.value.filter(d => d.linked).length);
const dim = computed(() => dims.value.find(d => d.id === dimId.value) ?? dims.value[0]);
const includeChildren = ref(false);
const typeId = computed(() =>
	dim.value?.linked ? (applies(dim.value, scope.value) ? scope.value : dim.value.objectTypeRef) : ""
);
const inherited = computed(() => !!dim.value?.linked && typeId.value !== dim.value.objectTypeRef);
const applicable = computed(() => (dim.value ? applicableTypes(dim.value, catalog.value?.types ?? [], typeId.value) : []));
const queryTypes = computed(() =>
	includeChildren.value && applicable.value.length > 1 ? applicable.value.join(",") : typeId.value
);
const type = computed(() => catalog.value?.types.find(t => t.id === typeId.value));
const dir = computed(() => (dim.value ? tree(dim.value) : undefined));
const term = computed(() => dir.value?.byId.get(selected.value));
const visible = computed(() => dir.value?.visible(termQuery.value, folded.value) ?? []);
const nodes = shallowRef<FactSummary[]>([]),
	nodesLoading = ref(false),
	nodeError = ref("");
const counts = computed(() => dir.value?.counts(nodes.value) ?? new Map<string, number>());
const filtered = computed(() => {
	const query = q.value.trim().toLowerCase(),
		d = dir.value;
	const result = nodes.value.filter(
		n => (!selected.value || d?.matches(n.instanceId, [selected.value])) && matchesNode(n, query)
	);
	return sort.value ? result.sort((a, b) => sort.value * a.displayName.localeCompare(b.displayName, "zh-CN")) : result;
});
const total = computed(() => filtered.value.length);
const slice = computed(() => filtered.value.slice((page.value - 1) * size.value, page.value * size.value));
watch([q, selected, size, sort], () => (page.value = 1));
watch(total, n => (page.value = Math.max(1, Math.min(page.value, Math.ceil(n / size.value)))));
function pickDim(id: string) {
	dimId.value = id;
	selected.value = termQuery.value = q.value = "";
	folded.value.clear();
	page.value = 1;
}
function resetFilters() {
	scope.value = dimQuery.value = "";
}
function focusDimension(id: string) {
	if (!dims.value.some(d => d.id === id)) resetFilters();
	pickDim(id);
}
function createDimension() {
	editor.value?.show(scope.value === ":free" ? "" : scope.value);
}
function toggleBranch(id: string) {
	if (folded.value.has(id)) folded.value.delete(id);
	else folded.value.add(id);
}
watch(
	[scope, dimQuery],
	() => {
		if (!dims.value.some(d => d.id === dimId.value)) pickDim(dims.value[0]?.id ?? "");
	},
	{ flush: "sync" }
);
let first = true;
watch(catalog, current => {
	if (!current) return;
	if (first) {
		const requested =
			allDims.value.find(d => d.id === route.query.dim) ?? allDims.value.find(d => applies(d, String(route.query.type ?? "")));
		if (requested && typeof route.query.type === "string" && applies(requested, route.query.type)) scope.value = route.query.type;
		includeChildren.value = route.query.children === "1";
		pickDim(requested?.id ?? allDims.value[0]?.id ?? "");
		if (typeof route.query.term === "string") selected.value = route.query.term;
		if (typeof route.query.search === "string") q.value = route.query.search;
		first = false;
	}
	if (selected.value !== missing && !term.value) selected.value = "";
});
watch([queryTypes, () => catalog.value?.revision], async ([id, revision], _, onCleanup) => {
	let active = true;
	onCleanup(() => {
		active = false;
	});
	if (!id) {
		nodes.value = [];
		nodesLoading.value = false;
		nodeError.value = "";
		return;
	}
	nodes.value = [];
	nodeError.value = "";
	nodesLoading.value = true;
	try {
		const data: FactSummary[] = [];
		for (let p = 1; ; p++) {
			const result = await factApi.list({ type: id, page: p, pageSize: 1000 });
			if (!active) return;
			if (result.revision !== revision) throw new Error("实例已发生变更，请刷新后重试");
			data.push(...result.items);
			if (data.length >= result.total || !result.items.length) break;
		}
		nodes.value = [...new Map(data.map(n => [n.instanceId, n])).values()];
	} catch (e) {
		if (active) {
			nodes.value = [];
			nodeError.value = (e as Error).message;
		}
	} finally {
		if (active) nodesLoading.value = false;
	}
});
async function confirmAction(message: string, action: string) {
	try {
		await ElMessageBox.confirm(message, action, { type: "warning", confirmButtonText: action, cancelButtonText: "取消" });
		return true;
	} catch {
		return false;
	}
}
const linkOpen = ref(false),
	target = ref("");
const hasStoredLinks = computed(() => !!dim.value && Object.keys(dim.value.links).length > 0);
const targets = computed(() =>
	(catalog.value?.types ?? []).filter(t => !hasStoredLinks.value || t.id === dim.value?.objectTypeRef)
);
watch(reloadKey, () => (linkOpen.value = false));
function openLink() {
	target.value = dim.value?.objectTypeRef || "";
	linkOpen.value = true;
}
async function linkDimension() {
	const d = dim.value;
	if (!d || !target.value) return;
	if (await commit({ op: "link", ids: [d.id], linked: true, objectTypeRef: target.value })) {
		linkOpen.value = false;
		focusDimension(d.id);
	}
}
async function unlinkDimension() {
	const d = dim.value!;
	if (await commit({ op: "link", ids: [d.id], linked: false })) focusDimension(d.id);
}
async function saveTerms(terms: Term[], key: string) {
	const d = dim.value!;
	const { id, name, objectTypeRef, linked, multi, leaf, summary, filter } = d;
	const definition = { id, name, objectTypeRef, linked, multi, leaf, summary, filter };
	if (!(await commit({ op: "configure", id: d.id, dimension: { ...definition, terms } }))) return false;
	termQuery.value = "";
	selected.value = key;
	for (const ancestor of term.value?.ancestors ?? []) folded.value.delete(ancestor);
	return true;
}
async function removeTerm(key: string) {
	const t = dir.value?.byId.get(key);
	if (!t) return;
	if (t.branch || Object.values(dim.value!.links).some(ids => ids.includes(key)))
		return ElMessage.warning("请先移走子项和已关联的实例");
	if (await confirmAction("确认删除「" + t.name + "」？", "删除分类项"))
		await saveTerms(
			dim.value!.terms.filter(item => item.id !== t.id),
			t.parentId
		);
}
const historyOpen = ref(false);
const events = ref<{ operationId: string; operatedAt: string; operatedBy: string; label: string }[]>([]);
async function menu(command: string) {
	const d = dim.value!;
	if (command === "unlink") return unlinkDimension();
	if (command === "delete") {
		if (await commit({ op: "delete", id: d.id })) {
			if (!allDims.value.length) resetFilters();
			pickDim("");
		}
		return;
	}
	try {
		events.value = [];
		for (let p = 1; ; p++) {
			const result = await factApi.batches(p, d.id);
			for (const item of result.items) {
				const event = item as typeof item & {
					dimensionId?: string;
					ids?: string[];
					action?: string;
					linked?: boolean;
					count?: number;
					classifications?: Record<string, string[]>;
				};
				if (event.dimensionId !== d.id && !event.ids?.includes(d.id) && !event.classifications?.[d.id]) continue;
				const label =
					event.action === "inherit"
						? (event.linked ? "启用继承" : "取消继承") + " · " + ((item as { targetType?: string }).targetType ?? "")
						: event.action === "link"
							? event.linked
								? "关联对象"
								: "移除关联"
							: event.action === "create"
								? "创建维度"
								: event.action === "configure"
									? "更新维度或目录"
									: "调整归属 · " + (event.count ?? 1) + " 个实例";
				events.value.push({ operationId: item.operationId, operatedAt: item.operatedAt, operatedBy: item.operatedBy, label });
			}
			if (!result.items.length || p * 30 >= result.total) break;
		}
		if (dim.value?.id === d.id) historyOpen.value = true;
	} catch (e) {
		ElMessage.error((e as FactError).message);
	}
}
function browse(id?: string) {
	void router.push({
		name: "object-instance-modeling",
		query: {
			from: "classifications",
			type: typeId.value,
			children: includeChildren.value && applicable.value.length > 1 ? "1" : undefined,
			dim: dim.value!.id,
			term: selected.value || undefined,
			search: q.value || undefined,
			focus: id,
			filter: id ? undefined : "1"
		}
	});
}
</script>
<style scoped src="./classification.css"></style>
<style>
.el-dialog.classification-dialog {
	display: flex;
	flex-direction: column;
	max-height: calc(100dvh - 40px);
	padding: 0;
	overflow: hidden;
	background: var(--ctff-bg-color-container);
}

.classification-dialog .el-dialog__body {
	min-height: 0;
	overflow-y: auto;
}

.classification-dialog .el-dialog__header,
.classification-dialog .el-dialog__footer {
	flex-shrink: 0;
}

.classification-dialog .el-form-item:last-child {
	margin-bottom: 0;
}
</style>
