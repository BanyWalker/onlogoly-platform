<template>
	<div v-loading="busy" class="function-page ctff-content-page">
		<ElAlert v-if="failure" :title="failure" type="error" show-icon :closable="false" />
		<ElAlert
			title="实际运行沙箱暂未实现"
			description="当前可管理函数定义、源码、契约与用例，执行和发布暂不可用。静态检查不会生成执行结果。"
			type="warning"
			show-icon
			:closable="false"
		/>
		<ElAlert
			v-if="session && !session.storageAvailable"
			:title="session.storageMessage || '函数存储不可用'"
			type="error"
			:closable="false"
		/>
		<template v-if="!selected">
			<div class="page-heading ctff-page-heading">
				<div>
					<h1>函数服务</h1>
					<p>通过代码和脚本，定义可复用的业务动作。</p>
				</div>
				<ElButton data-testid="new-function" type="primary" :disabled="!canDevelop" @click="create">新建函数</ElButton>
			</div>
			<form class="filter-bar" @submit.prevent="search">
				<ElInput v-model="query.q" clearable placeholder="搜索名称或标识" aria-label="搜索函数" />
				<ElSelect v-model="query.language" clearable placeholder="全部语言" aria-label="语言筛选"
					><ElOption label="JavaScript" value="JAVASCRIPT" /><ElOption label="Python" value="PYTHON"
				/></ElSelect>
				<ElSelect v-model="query.effect" clearable placeholder="全部操作性质" aria-label="操作性质筛选"
					><ElOption label="纯计算" value="PURE" /><ElOption label="只读" value="READ" /><ElOption label="有副作用" value="WRITE"
				/></ElSelect>
				<ElSelect v-model="query.lifecycle" clearable placeholder="全部状态" aria-label="状态筛选"
					><ElOption label="草稿" value="ACTIVE" /><ElOption label="已归档" value="ARCHIVED"
				/></ElSelect>
				<ElButton native-type="submit" type="primary">查询</ElButton><ElButton @click="resetSearch">重置</ElButton>
			</form>
			<section class="surface">
				<ElTable :data="items" empty-text="暂无函数，可新建空白草稿" row-key="id">
					<ElTableColumn label="函数名称" min-width="200"
						><template #default="{ row }"
							><ElButton link type="primary" @click="open(row.id)">{{ row.name || "未命名函数" }}</ElButton>
							<div class="muted">{{ row.definition }}</div></template
						></ElTableColumn
					>
					<ElTableColumn prop="id" label="标识" min-width="230" show-overflow-tooltip /><ElTableColumn label="语言" width="120"
						><template #default="{ row }">{{ languageLabel(row.language) }}</template></ElTableColumn
					>
					<ElTableColumn label="操作性质" width="110"
						><template #default="{ row }">{{ effectLabel(row.effect) }}</template></ElTableColumn
					><ElTableColumn label="领域" min-width="120"><template #default="{ row }">{{ domainCatalog.label(row.domainId) }}</template></ElTableColumn>
					<ElTableColumn label="状态" width="100"
						><template #default="{ row }"
							><ElTag :type="row.lifecycle === 'ARCHIVED' ? 'info' : 'warning'">{{
								row.lifecycle === "ARCHIVED" ? "已归档" : "草稿"
							}}</ElTag></template
						></ElTableColumn
					>
					<ElTableColumn prop="ownerId" label="责任方" min-width="110" /><ElTableColumn label="操作" width="90" fixed="right"
						><template #default="{ row }"
							><ElButton link type="primary" @click="open(row.id)">查看</ElButton></template
						></ElTableColumn
					> </ElTable
				><ElPagination
					v-model:current-page="page"
					:page-size="20"
					:total="total"
					layout="total, prev, pager, next"
					@current-change="loadList"
				/>
			</section>
		</template>
		<template v-else>
			<div class="page-heading detail-heading ctff-page-heading">
				<div>
					<ElButton link @click="back">← 函数目录</ElButton>
					<h1>
						{{ selected.draft.name || "未命名函数" }} <ElTag v-if="dirty" type="warning">未保存</ElTag
						><ElTag v-else type="info">修订 {{ selected.revision }}</ElTag>
					</h1>
					<p class="mono">{{ selected.id }}</p>
				</div>
				<div class="actions">
					<ElButton @click="history">修订历史</ElButton><ElButton :disabled="!canDevelop" @click="copy">复制</ElButton
					><ElButton data-testid="save-function" type="primary" :disabled="!editable || !dirty" @click="save">保存草稿</ElButton
					><ElButton data-testid="check-function" :disabled="!editable || dirty" @click="check">静态检查</ElButton>
				</div>
			</div>
			<ElAlert
				v-if="selected.lifecycle === 'ARCHIVED'"
				title="函数已归档，当前为只读视图；历史定义仍保留。"
				type="info"
				:closable="false"
			/>
			<ElTabs v-model="tab" class="workbench">
				<ElTabPane label="概览与契约" name="overview"
					><ElForm label-position="top" :disabled="!editable"
						><div class="form-grid">
							<ElFormItem label="函数名称"><ElInput v-model="draft.name" /></ElFormItem
							><ElFormItem label="领域"><DomainSelect v-model="draft.domainId" aria-label="领域" /></ElFormItem
							><ElFormItem label="责任方"><ElInput v-model="draft.ownerId" /></ElFormItem
							><ElFormItem label="来源"><ElInput v-model="draft.source" /></ElFormItem>
							<ElFormItem label="业务定义" class="span-two"
								><ElInput v-model="draft.definition" type="textarea" :rows="2" /></ElFormItem
							><ElFormItem label="操作性质"
								><ElSelect v-model="draft.effect"
									><ElOption label="纯计算" value="PURE" /><ElOption label="只读" value="READ" /><ElOption
										label="有副作用"
										value="WRITE" /></ElSelect></ElFormItem
							><ElFormItem label="修改理由"><ElInput v-model="draft.changeReason" /></ElFormItem>
							<ElFormItem label="输入契约（JSON Schema）"
								><ElInput v-model="draft.inputSchemaText" class="mono" type="textarea" :rows="13" /></ElFormItem
							><ElFormItem label="输出契约（JSON Schema）"
								><ElInput v-model="draft.outputSchemaText" class="mono" type="textarea" :rows="13"
							/></ElFormItem>
						</div>
						<p class="muted">草稿允许契约缺失或格式不完整；静态检查定位问题。根类型为 object，默认拒绝未声明字段。</p></ElForm
					></ElTabPane
				>
				<ElTabPane label="代码与能力" name="code"
					><div class="code-toolbar">
						<label
							>语言
							<ElSelect :model-value="draft.language" :disabled="!editable" @change="switchLanguage"
								><ElOption label="JavaScript" value="JAVASCRIPT" /><ElOption label="Python" value="PYTHON" /></ElSelect></label
						><span class="mono">main(input, context)</span
						><ElButton :disabled="!editable" @click="loadSample">填入求和示例</ElButton>
					</div>
					<div v-if="selected.canViewSource" class="source-editor">
						<pre ref="codeGutter" class="code-gutter" aria-hidden="true">{{ lineNumbers }}</pre>
						<div class="code-body">
							<pre
								ref="codeMirror"
								class="code-mirror"
								aria-hidden="true"
							><span v-for="(token, index) in coloredSource" :key="index" :class="`syntax-${token.kind}`">{{ token.text }}</span>{{ '\n' }}</pre>
							<textarea
								v-model="draft.sourceText"
								aria-label="函数源码"
								spellcheck="false"
								wrap="off"
								:readonly="!editable"
								@scroll="syncSourceScroll"
							></textarea>
						</div>
					</div>
					<ElEmpty v-else description="当前身份无源码读取权限" />
					<ElForm label-position="top" :disabled="!editable"
						><div class="form-grid secondary-grid">
							<ElFormItem label="批准依赖清单（JSON 数组）"
								><ElInput v-model="dependenciesText" type="textarea" :rows="5" class="mono" /><span class="muted"
									>批准目录尚未接入；非空依赖清单会阻断候选。</span
								></ElFormItem
							><ElFormItem label="API / MCP 能力清单（JSON 数组）"
								><ElInput v-model="capabilitiesText" type="textarea" :rows="5" class="mono" /><span class="muted"
									>可保存能力声明，可信代理尚未实现，不能调用外部目标。</span
								></ElFormItem
							>
						</div>
						<div class="resource-fields">
							<ElFormItem label="超时预算（秒）"
								><ElInputNumber v-model="draft.resourcePolicy.timeoutSeconds" :min="1" :max="60" /></ElFormItem
							><ElFormItem label="内存预算（MiB）"
								><ElInputNumber v-model="draft.resourcePolicy.memoryMiB" :min="1" :max="512" /></ElFormItem
							><ElFormItem label="临时存储（MiB）"
								><ElInputNumber v-model="draft.resourcePolicy.tmpMiB" :min="1" :max="64"
							/></ElFormItem></div
					></ElForm>
				</ElTabPane>
				<ElTabPane label="调试与用例" name="debug"
					><div class="section-heading">
						<div>
							<h2>用例管理</h2>
							<p>维护成功、预期失败、边界或权限用例；用例保存不代表执行通过。</p>
						</div>
						<ElButton :disabled="!editable" @click="newCase">新增用例</ElButton>
					</div>
					<div class="case-grid">
						<ElTable :data="selected.cases || []" empty-text="暂无用例"
							><ElTableColumn prop="name" label="用例" min-width="140" /><ElTableColumn label="分类" min-width="130"
								><template #default="{ row }">{{ categoryLabel(row.category) }}</template></ElTableColumn
							><ElTableColumn label="操作" width="70"
								><template #default="{ row }"
									><ElButton link @click="editCase(row as FunctionCase)">查看</ElButton></template
								></ElTableColumn
							></ElTable
						>
						<ElForm label-position="top" :disabled="!editable"
							><h3>{{ caseItem ? "编辑用例" : "新建用例" }} <ElTag v-if="caseDirty" type="warning">未保存</ElTag></h3>
							<ElFormItem label="名称"><ElInput v-model="caseForm.name" /></ElFormItem
							><ElFormItem label="分类"
								><ElSelect v-model="caseForm.category"
									><ElOption label="成功路径" value="SUCCESS" /><ElOption label="预期失败" value="EXPECTED_ERROR" /><ElOption
										label="边界 / 权限"
										value="BOUNDARY_PERMISSION" /></ElSelect></ElFormItem
							><ElFormItem label="输入 JSON"
								><ElInput v-model="caseForm.inputText" class="mono" type="textarea" :rows="5" /></ElFormItem
							><ElFormItem label="预期类型"
								><ElSelect v-model="caseForm.kind"
									><ElOption label="JSON 值" value="JSON" /><ElOption label="错误类型" value="ERROR" /></ElSelect></ElFormItem
							><ElFormItem :label="caseForm.kind === 'JSON' ? '预期 JSON' : '预期错误类型'"
								><ElInput v-model="caseForm.expectedText" class="mono" type="textarea" :rows="3"
							/></ElFormItem>
							<div class="actions">
								<ElButton data-testid="save-case" type="primary" @click="saveCase">保存用例</ElButton
								><ElButton v-if="caseItem" type="danger" plain @click="deleteCase">删除用例</ElButton>
							</div></ElForm
						>
					</div>
					<div class="execution-gate">
						<ElButton disabled>执行调试（沙箱未实现）</ElButton><span>不会生成模拟运行或测试证据。</span>
					</div>
				</ElTabPane>
				<ElTabPane label="版本与发布" name="versions"
					><div class="section-heading">
						<div>
							<h2>候选检查</h2>
							<p>先保存草稿，再生成固定修订快照并检查。</p>
						</div>
						<ElButton :disabled="!editable || dirty" @click="check">生成候选并静态检查</ElButton>
					</div>
					<template v-if="latestCandidate"
						><ElAlert v-if="candidateStale" title="候选已过期：草稿修订已变化，请重新检查。" type="warning" :closable="false" />
						<dl class="candidate-summary">
							<dt>候选</dt>
							<dd class="mono">{{ latestCandidate.id }}</dd>
							<dt>草稿修订</dt>
							<dd>{{ latestCandidate.draftRevision }}</dd>
							<dt>定义 SHA-256</dt>
							<dd class="mono">{{ latestCandidate.definitionDigest }}</dd>
							<dt>静态检查</dt>
							<dd>
								<ElTag :type="latestCandidate.report?.staticStatus === 'PASS' ? 'success' : 'danger'">{{
									latestCandidate.report?.staticStatus || "未检查"
								}}</ElTag>
							</dd>
							<dt>运行检查</dt>
							<dd><ElTag type="warning">未实现</ElTag></dd>
						</dl>
						<ElTable :data="latestCandidate.report?.diagnostics || []" empty-text="静态检查未发现问题；源码语法和运行仍未验证"
							><ElTableColumn prop="location" label="位置" min-width="230" /><ElTableColumn
								prop="message"
								label="诊断"
								min-width="270" /></ElTable></template
					><ElEmpty v-else description="尚无候选检查" />
					<div class="release-gate">
						<h2>发布门禁</h2>
						<p>候选静态检查只是发布前置步骤。精确运行时、构建产物、隔离执行和同摘要三类测试证据尚未实现。</p>
						<div class="actions">
							<ElButton disabled type="primary">发布版本（门禁未满足）</ElButton
							><ElButton disabled>启用 / stable / 回滚</ElButton>
						</div>
					</div>
					<ElEmpty description="尚无发布版本" />
				</ElTabPane>
				<ElTabPane label="运行记录" name="runs"
					><ElEmpty description="实际运行沙箱未实现，当前没有运行记录" />
					<p class="muted center">后续记录真实运行状态、耗时、资源用量与回执；当前不生成演示数据。</p></ElTabPane
				>
			</ElTabs>
			<div v-if="canDevelop" class="governance-actions">
				<span class="muted">有候选证据或引用的函数仅可归档；归档后保留历史定义。</span
				><ElButton :disabled="selected.lifecycle === 'ARCHIVED'" @click="archive">归档</ElButton
				><ElButton type="danger" plain @click="remove">删除草稿</ElButton>
			</div>
		</template>
		<ElDrawer v-model="historyVisible" title="草稿修订历史" size="min(760px, 95vw)"
			><ElTable :data="revisions"
				><ElTableColumn prop="revision" label="修订" width="80" /><ElTableColumn
					prop="createdAt"
					label="时间"
					min-width="190"
				/><ElTableColumn prop="actor" label="修改者" min-width="150" /><ElTableColumn label="操作" width="90"
					><template #default="{ row }"
						><ElButton link :disabled="!editable" @click="loadRevision(row as Revision)">载入草稿</ElButton></template
					></ElTableColumn
				></ElTable
			>
			<p class="muted">载入仅修改本地草稿，需明确保存后生成新修订。</p></ElDrawer
		>
		<ElDialog v-model="conflictVisible" title="修订冲突 · 本地内容已保留" width="min(1000px, 95vw)"
			><p>远端已更新，当前草稿未覆盖。可复制内容比较后继续编辑，或载入远端版本。</p>
			<div class="form-grid">
				<div>
					<h3>本地草稿</h3>
					<pre class="compare">{{ JSON.stringify(draft, null, 2) }}</pre>
				</div>
				<div>
					<h3>远端修订 {{ conflictRemote?.revision }}</h3>
					<pre class="compare">{{ JSON.stringify(conflictRemote?.draft, null, 2) }}</pre>
				</div>
			</div>
			<template #footer
				><ElButton @click="conflictVisible = false">保留本地内容</ElButton
				><ElButton type="primary" @click="reloadRemote">放弃本地并载入远端</ElButton></template
			></ElDialog
		>
	</div>
</template>

<script setup lang="ts">
import DomainSelect from "@/components/domain/DomainSelect.vue";
import { useDomainCatalog } from "@/components/domain/catalog";
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
const domainCatalog = useDomainCatalog();
import { onBeforeRouteLeave } from "vue-router";
import {
	ElAlert,
	ElButton,
	ElDialog,
	ElDrawer,
	ElEmpty,
	ElForm,
	ElFormItem,
	ElInput,
	ElInputNumber,
	ElMessage,
	ElMessageBox,
	ElOption,
	ElPagination,
	ElSelect,
	ElTable,
	ElTableColumn,
	ElTabPane,
	ElTabs,
	ElTag,
	vLoading
} from "element-plus";
import { functionApi } from "./api";
import { normalizeDraft, parseArray, parseJson, sampleDraft, sampleSource, sourceTokens } from "./model";
import type {
	FunctionApiError,
	FunctionBundle,
	FunctionCase,
	FunctionDraft,
	FunctionSession,
	FunctionSummary,
	Revision
} from "./types";

const session = ref<FunctionSession>();
const selected = ref<FunctionBundle>();
const items = ref<FunctionSummary[]>([]);
const total = ref(0),
	page = ref(1),
	busy = ref(false),
	failure = ref("");
const query = ref({ q: "", language: "", effect: "", lifecycle: "" });
const draft = ref<FunctionDraft>(normalizeDraft());
const dependenciesText = ref("[]"),
	capabilitiesText = ref("[]"),
	baseline = ref("");
const tab = ref("overview"),
	revisions = ref<Revision[]>([]),
	historyVisible = ref(false);
const conflictVisible = ref(false),
	conflictRemote = ref<FunctionBundle>();
const canDevelop = computed(() => !!session.value?.canDevelop && !!session.value.storageAvailable);
const editable = computed(() => canDevelop.value && selected.value?.lifecycle === "ACTIVE");
const fingerprint = () => JSON.stringify([draft.value, dependenciesText.value, capabilitiesText.value]);
const dirty = computed(() => !!selected.value && fingerprint() !== baseline.value);
const latestCandidate = computed(() => selected.value?.candidates?.at(-1));
const candidateStale = computed(() => latestCandidate.value?.draftRevision !== selected.value?.revision);
const lineNumbers = computed(() =>
	draft.value.sourceText
		.split("\n")
		.map((_, i) => i + 1)
		.join("\n")
);
const coloredSource = computed(() => sourceTokens(draft.value.sourceText));
const codeGutter = ref<HTMLElement>(),
	codeMirror = ref<HTMLElement>();
function syncSourceScroll(event: Event) {
	const source = event.target as HTMLTextAreaElement;
	if (codeGutter.value) codeGutter.value.scrollTop = source.scrollTop;
	if (codeMirror.value) {
		codeMirror.value.scrollTop = source.scrollTop;
		codeMirror.value.scrollLeft = source.scrollLeft;
	}
}
const emptyCase = () => ({
	name: "",
	category: "SUCCESS" as FunctionCase["category"],
	inputText: "{}",
	kind: "JSON" as "JSON" | "ERROR",
	expectedText: "{}"
});
const caseItem = ref<FunctionCase>(),
	caseForm = ref(emptyCase()),
	caseBaseline = ref(JSON.stringify(emptyCase()));
const caseDirty = computed(() => JSON.stringify(caseForm.value) !== caseBaseline.value);
const languageLabel = (v?: string) => (v === "PYTHON" ? "Python" : v === "JAVASCRIPT" ? "JavaScript" : "待填写");
const effectLabel = (v?: string) => ({ PURE: "纯计算", READ: "只读", WRITE: "有副作用" })[v ?? ""] || "待填写";
const categoryLabel = (v: string) =>
	({ SUCCESS: "成功路径", EXPECTED_ERROR: "预期失败", BOUNDARY_PERMISSION: "边界 / 权限" })[v] || v;
function showError(error: unknown) {
	const e = error as FunctionApiError;
	ElMessage.error(e.message || "操作失败");
	if (e.code === "FS_REVISION_CONFLICT" && e.details?.draft) {
		conflictRemote.value = e.details;
		conflictVisible.value = true;
	}
}
async function run(work: () => Promise<void>) {
	if (busy.value) return;
	busy.value = true;
	try {
		await work();
	} catch (e) {
		showError(e);
	} finally {
		busy.value = false;
	}
}
async function confirm(message: string) {
	try {
		await ElMessageBox.confirm(message, "请确认", { type: "warning", confirmButtonText: "确认", cancelButtonText: "取消" });
		return true;
	} catch {
		return false;
	}
}
async function canLeave() {
	return !(dirty.value || caseDirty.value) || (await confirm("有未保存的函数或用例内容，是否放弃并离开？"));
}
function install(value: FunctionBundle, resetCase = true) {
	selected.value = value;
	draft.value = normalizeDraft(value.draft);
	dependenciesText.value = JSON.stringify(draft.value.dependencies, null, 2);
	capabilitiesText.value = JSON.stringify(draft.value.capabilities, null, 2);
	baseline.value = fingerprint();
	if (resetCase) resetCaseForm();
}
function resetCaseForm(item?: FunctionCase) {
	caseItem.value = item;
	caseForm.value = item
		? {
				name: item.name,
				category: item.category,
				inputText: JSON.stringify(item.input, null, 2),
				kind: item.expected.kind,
				expectedText: item.expected.kind === "JSON" ? JSON.stringify(item.expected.value, null, 2) : item.expected.errorType || ""
			}
		: emptyCase();
	caseBaseline.value = JSON.stringify(caseForm.value);
}
async function loadList() {
	if (!session.value?.canView) return;
	await run(async () => {
		const result = await functionApi.list({ ...query.value, offset: (page.value - 1) * 20, limit: 20 });
		items.value = result.items;
		total.value = result.total;
	});
}
async function search() {
	page.value = 1;
	await loadList();
}
async function resetSearch() {
	query.value = { q: "", language: "", effect: "", lifecycle: "" };
	await search();
}
async function open(id: string) {
	if (!(await canLeave())) return;
	await run(async () => {
		install(await functionApi.get(id));
		tab.value = "overview";
	});
}
async function create() {
	await run(async () => {
		const f = await functionApi.create();
		install(await functionApi.get(f.id));
		tab.value = "overview";
	});
}
async function back() {
	if (!(await canLeave())) return;
	selected.value = undefined;
	resetCaseForm();
	await loadList();
}
async function save() {
	if (!selected.value) return;
	await run(async () => {
		const body = {
			...draft.value,
			dependencies: parseArray(dependenciesText.value, "依赖清单"),
			capabilities: parseArray(capabilitiesText.value, "能力清单")
		};
		await functionApi.save(selected.value!.id, selected.value!.revision, body);
		install(await functionApi.get(selected.value!.id), false);
		ElMessage.success("草稿已保存");
	});
}
async function copy() {
	if (!selected.value || !(await canLeave())) return;
	await run(async () => {
		const f = await functionApi.copy(selected.value!.id, selected.value!.revision);
		install(await functionApi.get(f.id));
		ElMessage.success("已从保存的修订创建副本");
	});
}
async function check() {
	if (!selected.value || dirty.value) return;
	await run(async () => {
		const c = await functionApi.candidate(selected.value!.id, selected.value!.revision);
		await functionApi.check(selected.value!.id, c.id);
		selected.value = await functionApi.get(selected.value!.id);
		tab.value = "versions";
		ElMessage.info("静态检查已完成；运行检查尚未实现，发布仍被阻断");
	});
}
async function switchLanguage(value: FunctionDraft["language"]) {
	if (value === draft.value.language) return;
	if (draft.value.sourceText && !(await confirm("切换语言将替换当前源码为对应语言的入口示例，是否继续？"))) return;
	draft.value.language = value;
	draft.value.sourceText = sampleSource(value);
}
async function loadSample() {
	if (!(await confirm("将函数定义、契约、源码及清单替换为纯计算求和示例，是否继续？"))) return;
	draft.value = sampleDraft(draft.value.language);
	dependenciesText.value = "[]";
	capabilitiesText.value = "[]";
}
async function newCase() {
	if (caseDirty.value && !(await confirm("放弃尚未保存的用例内容？"))) return;
	resetCaseForm();
}
async function editCase(item: FunctionCase) {
	if (caseDirty.value && !(await confirm("放弃尚未保存的用例内容？"))) return;
	resetCaseForm(item);
}
async function saveCase() {
	if (!selected.value) return;
	await run(async () => {
		const form = caseForm.value;
		const expected =
			form.kind === "JSON"
				? { kind: "JSON" as const, value: parseJson(form.expectedText, "预期值") }
				: { kind: "ERROR" as const, errorType: form.expectedText };
		const value = await functionApi.saveCase(
			selected.value!.id,
			{ name: form.name, category: form.category, input: parseJson(form.inputText, "输入"), expected, dataScope: "ISOLATED" },
			caseItem.value
		);
		selected.value!.cases = await functionApi.get(selected.value!.id).then(f => f.cases);
		resetCaseForm(value);
		ElMessage.success("用例已保存，尚未执行");
	});
}
async function deleteCase() {
	if (!selected.value || !caseItem.value || !(await confirm("删除当前用例？"))) return;
	await run(async () => {
		await functionApi.deleteCase(selected.value!.id, caseItem.value!);
		selected.value!.cases = await functionApi.get(selected.value!.id).then(f => f.cases);
		resetCaseForm();
	});
}
async function history() {
	if (!selected.value) return;
	await run(async () => {
		revisions.value = await functionApi.revisions(selected.value!.id);
		historyVisible.value = true;
	});
}
async function loadRevision(row: Revision) {
	if (dirty.value && !(await confirm("放弃本地函数改动并载入选定修订？"))) return;
	draft.value = normalizeDraft(row.draft);
	dependenciesText.value = JSON.stringify(draft.value.dependencies, null, 2);
	capabilitiesText.value = JSON.stringify(draft.value.capabilities, null, 2);
	historyVisible.value = false;
}
async function reloadRemote() {
	if (!selected.value || !(await confirm("放弃本地函数与用例改动，重新读取远端版本？"))) return;
	await run(async () => {
		install(await functionApi.get(selected.value!.id));
		conflictVisible.value = false;
	});
}
async function archive() {
	if (!selected.value || !(await canLeave()) || !(await confirm("归档后停止编辑，保留定义和检查历史，是否继续？"))) return;
	await run(async () => {
		await functionApi.archive(selected.value!.id, selected.value!.revision);
		install(await functionApi.get(selected.value!.id));
	});
}
async function remove() {
	if (!selected.value || !(await canLeave())) return;
	await run(async () => {
		const refs = await functionApi.references(selected.value!.id);
		if (refs.length) {
			ElMessage.warning(`存在 ${refs.length} 个直接引用，仅可归档`);
			return;
		}
		if (!(await confirm("确认删除这个未引用草稿？有候选证据时仍会被服务端拒绝。"))) return;
		await functionApi.remove(selected.value!.id, selected.value!.revision);
		selected.value = undefined;
		resetCaseForm();
	});
	if (!selected.value) await loadList();
}
function beforeUnload(event: BeforeUnloadEvent) {
	if (dirty.value || caseDirty.value) {
		event.preventDefault();
		event.returnValue = "";
	}
}
onBeforeRouteLeave(canLeave);
onMounted(async () => {
	window.addEventListener("beforeunload", beforeUnload);
	try {
		session.value = await functionApi.session();
		if (!session.value.canView) failure.value = "当前身份无函数管理权限";
		else await loadList();
	} catch (e) {
		failure.value = (e as FunctionApiError).message;
	}
});
onBeforeUnmount(() => window.removeEventListener("beforeunload", beforeUnload));
</script>

<style scoped src="./function-service.css"></style>
