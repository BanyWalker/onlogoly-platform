<template>
	<section class="terminology-page ctff-content-page" aria-label="术语管理">
		<header class="tm-heading ctff-page-heading">
			<div>
				<h1>术语管理</h1>
				<p>维护术语名称与定义，管理领域并使用词表整理。</p>
			</div>
			<ElButton type="primary" :disabled="!canEdit" @click="openEditor()"
				><ElIcon><Plus /></ElIcon>新建{{ labels[active] }}</ElButton
			>
		</header>
		<ElTabs :model-value="active" class="tm-tabs" @update:model-value="switchTab">
			<ElTabPane v-for="kind in kinds" :key="kind" :name="kind"
				><template #label
					>{{ labels[kind] }}<span class="tm-tab-count">{{ catalog[kind].length }}</span></template
				></ElTabPane
			>
		</ElTabs>
		<ElAlert v-if="pageError" :title="pageError" type="error" :closable="false" show-icon class="tm-notice"
			><ElButton :loading="loading" @click="load">重新加载</ElButton></ElAlert
		>
		<form class="tm-query" aria-label="目录查询" @submit.prevent="applyQuery">
			<div class="tm-query-field">
				<label for="tm-keyword">关键词</label
				><ElInput
					id="tm-keyword"
					v-model="query.keyword"
					clearable
					:placeholder="active === 'terms' ? '名称、定义或别名' : active === 'domains' ? '名称、编码或说明' : '名称或说明'"
				/>
			</div>
			<template v-if="active === 'terms'">
				<div class="tm-query-field">
					<label for="tm-domain">所属领域</label
					><ElSelect id="tm-domain" v-model="query.domainId" clearable filterable placeholder="全部领域"
						><ElOption v-for="d in catalog.domains" :key="d.id" :label="d.name" :value="d.id"
					/></ElSelect>
				</div>
				<div class="tm-query-field">
					<label for="tm-vocabulary">所属词表</label
					><ElSelect id="tm-vocabulary" v-model="query.vocabularyId" clearable filterable placeholder="全部词表"
						><ElOption v-for="v in catalog.vocabularies" :key="v.id" :label="v.name" :value="v.id"
					/></ElSelect>
				</div>
			</template>
			<div class="tm-query-actions">
				<ElButton type="primary" native-type="submit" :disabled="!loaded">查询</ElButton
				><ElButton @click="resetQuery">重置</ElButton>
			</div>
		</form>
		<section v-loading="loading" class="tm-results" :aria-label="`${labels[active]}列表`" aria-live="polite">
			<div class="tm-toolbar">
				<div>
					<strong>{{ labels[active] }}列表</strong><span>共 {{ rows.length }} 条</span>
				</div>
				<ElButton text :loading="loading" :disabled="saving" @click="load">刷新</ElButton>
			</div>
			<div v-if="active === 'terms' && (applied.domainId || applied.vocabularyId)" class="tm-current-filter">
				<span v-if="applied.domainId">所属领域：{{ names([applied.domainId], "domains") }}</span
				><span v-if="applied.vocabularyId">所属词表：{{ names([applied.vocabularyId], "vocabularies") }}</span>
			</div>
			<div class="tm-table-region">
				<ElTable
					:key="active"
					:data="pageRows"
					row-key="id"
					empty-text="暂无匹配结果"
					class="tm-table"
					table-layout="fixed"
					height="100%"
					scrollbar-always-on
					:scrollbar-tabindex="0"
				>
					<ElTableColumn label="名称" :width="active === 'terms' ? undefined : 160" min-width="150"
						><template #default="{ row }"
							><ElButton link type="primary" class="tm-name" @click="showDetail(row.id)">{{ row.name }}</ElButton></template
						></ElTableColumn
					>
					<template v-if="active === 'terms'">
						<ElTableColumn label="定义" min-width="260"
							><template #default="{ row }"
								><span class="tm-text">{{ row.definition }}</span></template
							></ElTableColumn
						>
						<ElTableColumn label="别名" min-width="160"
							><template #default="{ row }"
								><span class="tm-text">{{ row.aliases.join("、") }}</span></template
							></ElTableColumn
						>
						<ElTableColumn label="所属领域" min-width="160"
							><template #default="{ row }">{{ names(row.domainIds, "domains") }}</template></ElTableColumn
						>
						<ElTableColumn label="所属词表" min-width="170"
							><template #default="{ row }">{{ names(row.vocabularyIds, "vocabularies") }}</template></ElTableColumn
						>
					</template>
					<template v-else>
						<ElTableColumn v-if="active === 'domains'" prop="code" label="编码" width="140" />
						<ElTableColumn label="说明" min-width="320"
							><template #default="{ row }"
								><span class="tm-text">{{ row.description }}</span></template
							></ElTableColumn
						>
						<ElTableColumn prop="termCount" label="术语数量" width="110" />
					</template>
					<ElTableColumn label="操作" :width="active === 'terms' ? 145 : 220" fixed="right"
						><template #default="{ row }">
							<ElButton v-if="active !== 'terms'" link type="primary" @click="browseTerms(row.id)">查看术语</ElButton>
							<ElButton link type="primary" :disabled="!canEdit" @click="openEditor(row.id)">编辑</ElButton
							><ElButton link type="danger" :disabled="!canEdit" @click="confirmDelete(row.id)">删除</ElButton>
						</template></ElTableColumn
					>
				</ElTable>
			</div>
			<div class="tm-pagination">
				<span>共 {{ rows.length }} 条</span
				><ElPagination
					v-model:current-page="page"
					v-model:page-size="pageSize"
					:total="rows.length"
					:page-sizes="[10, 20, 50]"
					layout="sizes, prev, pager, next"
					:pager-count="5"
					@size-change="page = 1"
				/>
			</div>
		</section>

		<ElDialog
			v-model="editorOpen"
			class="tm-dialog"
			:title="`${editingId ? '编辑' : '新建'}${labels[editorKind]}`"
			width="640px"
			:before-close="requestClose"
			:close-on-click-modal="false"
			destroy-on-close
			@opened="focusEditor"
		>
			<div ref="editorBody">
				<ElForm :model="form" label-position="top" :disabled="saving" @submit.prevent="save">
					<ElFormItem label="名称" required :error="errors.name"
						><ElInput v-model="form.name" aria-label="名称" placeholder="请输入名称"
					/></ElFormItem>
					<template v-if="editorKind === 'terms'">
						<ElFormItem label="定义" required :error="errors.definition"
							><ElInput
								v-model="form.definition"
								aria-label="定义"
								type="textarea"
								:rows="4"
								resize="vertical"
								placeholder="解释该术语的业务含义"
						/></ElFormItem>
						<ElFormItem label="别名" :error="errors.aliases"
							><ElInput
								v-model="form.aliasText"
								aria-label="别名"
								type="textarea"
								:rows="2"
								placeholder="用逗号、分号或换行分隔，最多50项"
						/></ElFormItem>
						<ElFormItem label="所属领域" required :error="errors.domainIds"
							><ElSelect v-model="form.domainIds" aria-label="所属领域" multiple filterable placeholder="请至少选择一个领域"
								><ElOption v-for="d in catalog.domains" :key="d.id" :label="d.name" :value="d.id" /></ElSelect
							><span v-if="!catalog.domains.length" class="tm-field-help">请先在领域页签新建领域。</span></ElFormItem
						>
						<ElFormItem label="所属词表" :error="errors.vocabularyIds"
							><ElSelect v-model="form.vocabularyIds" aria-label="所属词表" multiple filterable clearable placeholder="可不选"
								><ElOption v-for="v in catalog.vocabularies" :key="v.id" :label="v.name" :value="v.id" /></ElSelect
						></ElFormItem>
					</template>
					<template v-else>
						<ElFormItem v-if="editorKind === 'domains'" label="编码" required :error="errors.code"
							><ElInput v-model="form.code" aria-label="编码" placeholder="例如 OPS，2–32位大写字母、数字、下划线或短横线"
						/></ElFormItem>
						<ElFormItem label="说明" :error="errors.description"
							><ElInput v-model="form.description" aria-label="说明" type="textarea" :rows="4" placeholder="请输入说明，可留空"
						/></ElFormItem>
					</template>
					<ElAlert v-if="editorError" :title="editorError" type="error" show-icon :closable="false" class="tm-notice" />
					<div v-if="conflict" class="tm-conflict">
						<ElButton :loading="loading" @click="refreshEditor">刷新目录并核对</ElButton
						><span>保留本次输入，核对后再次保存。</span>
					</div>
					<details v-if="remoteContent" class="tm-remote">
						<summary>当前已保存内容</summary>
						<pre>{{ remoteContent }}</pre>
					</details>
					<div v-if="discardVisible" class="tm-discard" role="alert">
						<p>还有未保存的内容，是否放弃本次编辑？</p>
						<ElButton @click="discardVisible = false">继续编辑</ElButton
						><ElButton type="danger" @click="editorOpen = false">放弃并关闭</ElButton>
					</div>
					<div class="tm-dialog-footer">
						<ElButton :disabled="saving" @click="requestClose()">取消</ElButton
						><ElButton type="primary" native-type="submit" :loading="saving" :disabled="conflict || loading">保存</ElButton>
					</div>
				</ElForm>
			</div>
		</ElDialog>

		<ElDialog v-model="detailOpen" class="tm-dialog" :title="`${labels[detailKind]}详情`" width="640px" destroy-on-close>
			<dl v-if="detail" class="tm-detail">
				<dt>名称</dt>
				<dd>{{ detail.name }}</dd>
				<template v-if="detailKind === 'terms' && 'definition' in detail"
					><dt>定义</dt>
					<dd>{{ detail.definition }}</dd>
					<dt>别名</dt>
					<dd>{{ detail.aliases.join("、") }}</dd>
					<dt>所属领域</dt>
					<dd>{{ names(detail.domainIds, "domains") }}</dd>
					<dt>所属词表</dt>
					<dd>{{ names(detail.vocabularyIds, "vocabularies") }}</dd></template
				>
				<template v-else-if="'description' in detail"
					><template v-if="'code' in detail"
						><dt>编码</dt>
						<dd>{{ detail.code }}</dd></template
					>
					<dt>说明</dt>
					<dd>{{ detail.description }}</dd>
					<dt>术语数量</dt>
					<dd>{{ detail.termCount }}</dd></template
				>
			</dl>
			<template #footer><ElButton @click="detailOpen = false">关闭</ElButton></template>
		</ElDialog>
	</section>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from "vue";
import { onBeforeRouteLeave } from "vue-router";
import {
	ElAlert,
	ElButton,
	ElDialog,
	ElForm,
	ElFormItem,
	ElIcon,
	ElInput,
	ElMessage,
	ElMessageBox,
	ElOption,
	ElPagination,
	ElSelect,
	ElTabPane,
	ElTable,
	ElTableColumn,
	ElTabs,
	vLoading
} from "element-plus";
import { Plus } from "@element-plus/icons-vue";
import { terminologyApi } from "./api";
import { blankForm, blankQuery, payload, queryRows, validateForm } from "./model";
import type { ApiFailure, Catalog, DirectoryKind, Domain, Session, Term, Vocabulary } from "./types";

const kinds: DirectoryKind[] = ["terms", "vocabularies", "domains"];
const labels = { terms: "术语", vocabularies: "词表", domains: "领域" };
const active = ref<DirectoryKind>("terms");
const catalog = ref<Catalog>({ schemaVersion: 1, revision: 0, terms: [], vocabularies: [], domains: [] });
const session = ref<Session>();
const loading = ref(false),
	loaded = ref(false),
	saving = ref(false),
	pageError = ref("");
const query = reactive(blankQuery()),
	applied = ref(blankQuery());
const page = ref(1),
	pageSize = ref(10);
const rows = computed(() => queryRows(catalog.value, active.value, applied.value));
const pageRows = computed(() => rows.value.slice((page.value - 1) * pageSize.value, page.value * pageSize.value));
const canEdit = computed(() => !!session.value?.canEdit && loaded.value && !loading.value && !saving.value);
watch(
	() => rows.value.length,
	total => {
		page.value = Math.min(page.value, Math.max(1, Math.ceil(total / pageSize.value)));
	}
);
function names(ids: string[], kind: "domains" | "vocabularies") {
	return ids
		.map(id => catalog.value[kind].find(v => v.id === id)?.name ?? "")
		.filter(Boolean)
		.join("、");
}
function applyQuery() {
	applied.value = { ...query };
	page.value = 1;
}
function resetQuery() {
	Object.assign(query, blankQuery());
	applyQuery();
}
function switchTab(value: string | number) {
	active.value = value as DirectoryKind;
	resetQuery();
}
function browseTerms(id: string) {
	const kind = active.value;
	active.value = "terms";
	Object.assign(query, blankQuery(), kind === "domains" ? { domainId: id } : { vocabularyId: id });
	applyQuery();
}
async function load() {
	if (loading.value) return;
	loading.value = true;
	pageError.value = "";
	try {
		session.value = await terminologyApi.session();
		if (!session.value.canView) throw { message: "当前身份没有术语管理查看权限" };
		if (!session.value.storageAvailable) throw { message: session.value.storageMessage };
		catalog.value = await terminologyApi.read(session.value.workspaceId);
		loaded.value = true;
	} catch (e) {
		pageError.value = (e as ApiFailure).message;
		loaded.value = false;
	} finally {
		loading.value = false;
	}
}

const editorOpen = ref(false),
	editorKind = ref<DirectoryKind>("terms"),
	editingId = ref("");
const form = reactive(blankForm()),
	initialForm = ref(""),
	editorRevision = ref(0);
const editorBody = ref<HTMLDivElement>();
const errors = ref<Record<string, string>>({}),
	editorError = ref(""),
	conflict = ref(false),
	remoteContent = ref("");
const discardVisible = ref(false);
const dirty = computed(() => editorOpen.value && JSON.stringify(form) !== initialForm.value);
function openEditor(id?: string) {
	if (!canEdit.value) return;
	const row = catalog.value[active.value].find(v => v.id === id);
	editorKind.value = active.value;
	editingId.value = row?.id ?? "";
	editorRevision.value = catalog.value.revision;
	Object.assign(form, blankForm());
	if (row) {
		form.name = row.name;
		if ("definition" in row)
			Object.assign(form, {
				definition: row.definition,
				aliasText: row.aliases.join("\n"),
				domainIds: [...row.domainIds],
				vocabularyIds: [...row.vocabularyIds]
			});
		else {
			form.description = row.description;
			if ("code" in row) form.code = row.code;
		}
	}
	initialForm.value = JSON.stringify(form);
	errors.value = {};
	editorError.value = "";
	remoteContent.value = "";
	conflict.value = false;
	discardVisible.value = false;
	editorOpen.value = true;
}
function focusEditor() {
	editorBody.value?.querySelector<HTMLInputElement>("input")?.focus();
}
function requestClose(done?: () => void) {
	if (saving.value) return;
	if (dirty.value) {
		discardVisible.value = true;
		void nextTick(() => editorBody.value?.querySelector(".tm-discard")?.scrollIntoView({ block: "nearest" }));
		return;
	}
	if (done) done();
	else editorOpen.value = false;
}
async function focusError() {
	await nextTick();
	editorBody.value?.querySelector<HTMLInputElement>(".is-error input, .is-error textarea")?.focus();
}
async function refreshEditor() {
	await load();
	if (!loaded.value) {
		editorError.value = pageError.value;
		return;
	}
	const current = catalog.value[editorKind.value].find(v => v.id === editingId.value);
	if (editingId.value && !current) {
		editorError.value = "此条目已被删除，本次输入已保留";
		return;
	}
	remoteContent.value = current
		? "definition" in current
			? `名称：${current.name}\n定义：${current.definition}\n别名：${current.aliases.join("、")}\n所属领域：${names(current.domainIds, "domains")}\n所属词表：${names(current.vocabularyIds, "vocabularies")}`
			: `名称：${current.name}\n${"code" in current ? `编码：${current.code}\n` : ""}说明：${current.description}`
		: "";
	editorRevision.value = catalog.value.revision;
	conflict.value = false;
	editorError.value = "目录已刷新，请核对本次输入后再次保存";
}
async function save() {
	if (saving.value || conflict.value || !session.value?.canEdit || !loaded.value) return;
	errors.value = validateForm(editorKind.value, form, catalog.value, editingId.value);
	if (Object.keys(errors.value).length) {
		await focusError();
		return;
	}
	saving.value = true;
	editorError.value = "";
	try {
		catalog.value = await terminologyApi.save(
			session.value.workspaceId,
			editorKind.value,
			editingId.value,
			editorRevision.value,
			payload(editorKind.value, form)
		);
		pageError.value = "";
		editorOpen.value = false;
		ElMessage.success("保存成功");
	} catch (e) {
		const error = e as ApiFailure;
		editorError.value = error.message;
		if (error.field) {
			errors.value[error.field] = error.message;
			await focusError();
		}
		conflict.value = error.code === "TM_REVISION_CONFLICT";
	} finally {
		saving.value = false;
	}
}
async function confirmDelete(id: string) {
	if (!canEdit.value || !session.value) return;
	const row = catalog.value[active.value].find(v => v.id === id);
	if (!row) return;
	const kind = active.value,
		revision = catalog.value.revision;
	if (kind === "domains" && "termCount" in row && row.termCount > 0) {
		await ElMessageBox.alert(`“${row.name}”被${row.termCount}个术语使用，请先调整术语所属领域。`, "无法删除领域", {
			type: "warning",
			confirmButtonText: "知道了"
		});
		return;
	}
	const description =
		kind === "vocabularies" && "termCount" in row
			? `删除词表“${row.name}”将移除${row.termCount}个术语的分组关系，保留全部术语。`
			: `确定删除${labels[kind]}“${row.name}”？`;
	try {
		await ElMessageBox.confirm(description, `删除${labels[kind]}`, {
			type: "warning",
			confirmButtonText: "确认删除",
			cancelButtonText: "取消"
		});
	} catch {
		return;
	}
	saving.value = true;
	try {
		catalog.value = await terminologyApi.remove(session.value.workspaceId, kind, row.id, revision);
		pageError.value = "";
		for (const field of ["domainId", "vocabularyId"] as const)
			if (query[field] === row.id || applied.value[field] === row.id) {
				query[field] = "";
				applied.value[field] = "";
			}
		ElMessage.success("删除成功");
	} catch (e) {
		pageError.value = (e as ApiFailure).message;
	} finally {
		saving.value = false;
	}
}
const detailOpen = ref(false),
	detailKind = ref<DirectoryKind>("terms"),
	detail = ref<Term | Vocabulary | Domain>();
function showDetail(id: string) {
	const row = catalog.value[active.value].find(v => v.id === id);
	if (!row) return;
	detail.value = row;
	detailKind.value = active.value;
	detailOpen.value = true;
}
function beforeUnload(e: BeforeUnloadEvent) {
	if (dirty.value || saving.value) {
		e.preventDefault();
		e.returnValue = "";
	}
}
onBeforeRouteLeave(async () => {
	if (saving.value) return false;
	if (!dirty.value) return true;
	try {
		await ElMessageBox.confirm("还有未保存的内容，离开后将放弃本次编辑。", "离开术语管理", {
			confirmButtonText: "放弃并离开",
			cancelButtonText: "继续编辑",
			type: "warning"
		});
		return true;
	} catch {
		return false;
	}
});
onMounted(() => {
	void load();
	window.addEventListener("beforeunload", beforeUnload);
});
onBeforeUnmount(() => window.removeEventListener("beforeunload", beforeUnload));
</script>

<style scoped>
.terminology-page {
	height: 100%;
	min-height: 0;
}

.tm-heading {
	display: flex;
	gap: 16px;
	align-items: center;
	justify-content: space-between;
}

.tm-heading .el-button {
	flex-shrink: 0;
	gap: 6px;
}

.tm-tabs {
	flex-shrink: 0;
	padding-inline: var(--page-gutter);
	border-bottom: var(--page-line);
}

.tm-tabs :deep(.el-tabs__header) {
	margin-bottom: 0;
}

.tm-tabs :deep(.el-tabs__nav-wrap::after),
.tm-tabs :deep(.el-tabs__content) {
	display: none;
}

.tm-tab-count {
	padding: 1px 7px;
	margin-left: 8px;
	font-size: 12px;
	color: var(--el-text-color-secondary);
	background: var(--el-fill-color);
	border-radius: 10px;
}

.tm-query,
.tm-results {
	background: var(--el-bg-color);
}

.tm-results {
	display: flex;
	flex: 1;
	flex-direction: column;
	min-height: 320px;
	overflow: hidden;
}

.tm-table-region {
	flex: 1;
	min-height: 0;
}

.tm-query {
	display: flex;
	flex-shrink: 0;
	flex-wrap: wrap;
	gap: 16px;
	align-items: end;
	padding: 14px var(--page-gutter);
	border-bottom: var(--page-line);
}

.tm-query-field {
	display: flex;
	flex: 1 1 180px;
	flex-direction: column;
	gap: 8px;
	min-width: 0;
	max-width: 320px;
}

.tm-query-field label {
	font-size: 14px;
}

.tm-query-actions {
	display: flex;
	padding-bottom: 1px;
}

.tm-toolbar {
	display: flex;
	flex-shrink: 0;
	align-items: center;
	justify-content: space-between;
	padding: 12px var(--page-gutter);
}

.tm-toolbar span {
	margin-left: 12px;
	font-size: 13px;
	color: var(--el-text-color-secondary);
}

.tm-current-filter {
	display: flex;
	flex-shrink: 0;
	flex-wrap: wrap;
	gap: 16px;
	padding: 0 16px 12px;
	font-size: 13px;
	color: var(--el-color-primary);
	overflow-wrap: anywhere;
}

.tm-table {
	width: 100%;
}

.tm-table :deep(.cell) {
	overflow-wrap: anywhere;
	white-space: normal;
}

.tm-table :deep(td.el-table__cell) {
	padding-block: 10px;
	vertical-align: top;
}

.tm-name {
	display: inline;
	height: auto;
	line-height: 1.6;
	text-align: left;
	overflow-wrap: anywhere;
	white-space: normal;
}

.tm-text {
	display: block;
	white-space: pre-wrap;
}

.tm-pagination {
	display: flex;
	flex-shrink: 0;
	gap: 12px;
	align-items: center;
	justify-content: space-between;
	padding: 12px var(--page-gutter);
	font-size: 13px;
	color: var(--el-text-color-secondary);
}

.tm-notice {
	flex-shrink: 0;
}

.tm-detail {
	margin: 0;
}

.tm-detail dt {
	margin-bottom: 6px;
	font-size: 13px;
	color: var(--el-text-color-secondary);
}

.tm-detail dd {
	min-height: 22px;
	margin: 0 0 20px;
	overflow-wrap: anywhere;
	white-space: pre-wrap;
}

.tm-dialog-footer {
	display: flex;
	gap: 8px;
	justify-content: flex-end;
	padding-top: 16px;
	border-top: 1px solid var(--el-border-color-light);
}

.tm-field-help {
	font-size: 12px;
	color: var(--el-text-color-secondary);
}

.tm-discard {
	padding: 12px;
	margin: 12px 0;
	background: var(--el-color-warning-light-9);
	border-radius: 4px;
}

.tm-discard p {
	margin: 0 0 10px;
}

.tm-conflict {
	display: flex;
	flex-wrap: wrap;
	gap: 8px;
	align-items: center;
	margin: 12px 0;
}

.tm-remote {
	margin-bottom: 16px;
}

.tm-remote pre {
	overflow-wrap: anywhere;
	white-space: pre-wrap;
}

@media (width <= 640px) {
	.terminology-page {
		height: auto;
		min-height: 100%;
	}

	.tm-results {
		flex: none;
		height: 540px;
	}

	.tm-heading {
		flex-direction: column;
		align-items: flex-start;
	}

	.tm-query {
		padding: 16px;
	}

	.tm-query-field {
		flex-basis: 100%;
		max-width: none;
	}

	.tm-pagination {
		flex-direction: column;
		align-items: flex-start;
		padding: 14px 12px;
	}

	.tm-pagination :deep(.el-pagination) {
		flex-wrap: wrap;
		gap: 8px 0;
	}
}
</style>

<style>
.el-dialog.tm-dialog {
	max-width: calc(100vw - 24px);
	margin-top: 5vh;
	margin-bottom: 5vh;
	background: var(--el-bg-color);
}

.tm-dialog .el-dialog__body {
	max-height: 72vh;
	overflow-y: auto;
}

.tm-dialog .el-select {
	width: 100%;
}
</style>
