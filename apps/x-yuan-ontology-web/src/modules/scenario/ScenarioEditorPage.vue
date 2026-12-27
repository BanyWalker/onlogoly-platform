<template>
	<section class="scenario-editor-page ctff-content-page">
		<header class="scenario-editor-heading">
			<div class="scenario-breadcrumb">
				<ElButton text :icon="ArrowLeft" @click="backToCatalog">场景管理</ElButton><span>/</span
				><span>{{ bundle?.name || "加载场景" }}</span>
			</div>
			<div class="scenario-editor-title ctff-page-heading">
				<div>
					<h1>
						{{ bundle?.name || "场景编辑器" }} <ElTag v-if="dirty" type="warning" effect="plain">未保存</ElTag
						><ElTag
							v-else-if="bundle"
							:type="bundle.status === 'PUBLISHED' ? 'success' : bundle.status === 'CHANGED' ? 'warning' : 'info'"
							effect="plain"
							>{{ statusLabel(bundle.status) }}</ElTag
						>
					</h1>
					<p v-if="bundle">
						<code>{{ bundle.scenarioId }}</code
						><span> · 草稿 r{{ bundle.draftRevision }}</span
						><span v-if="bundle.releaseRevision"> · 发布 r{{ bundle.releaseRevision }}</span>
					</p>
				</div>
				<div class="scenario-editor-actions">
					<ElButton :loading="loading" @click="load">刷新</ElButton
					><ElButton :disabled="!bundle || !dirty" :loading="saving" @click="save">保存草稿</ElButton
					><ElButton :disabled="!bundle || dirty" :loading="validating" @click="validate">检查定义</ElButton
					><ElButton type="primary" :disabled="!bundle || dirty || !report?.passed" :loading="publishing" @click="publish"
						>发布版本</ElButton
					>
				</div>
			</div>
		</header>
		<ElAlert v-if="error" type="error" :title="error" :closable="false" show-icon />
		<ElAlert
			v-if="report && !report.passed"
			type="warning"
			title="检查发现问题，请按定位修正后重新检查"
			:closable="false"
			show-icon
		/>

		<ElTabs v-model="tab" class="scenario-editor-tabs">
			<ElTabPane label="编排设计" name="design">
				<div v-if="bundle && definition" class="scenario-panel scenario-basic-panel">
					<div class="scenario-panel-heading">
						<div>
							<h2>场景基本信息</h2>
							<span class="scenario-muted">定义业务目标和完成标准，发布检查会将它们固化到版本。</span>
						</div>
					</div>
					<ElForm label-position="top" class="scenario-basic-form"
						><ElFormItem label="场景名称"><ElInput v-model="bundle.name" maxlength="80" @input="markDirty" /></ElFormItem
						><ElFormItem label="业务目标"
							><ElInput v-model="definition.goal" type="textarea" :rows="2" maxlength="240" @input="markDirty" /></ElFormItem
						><ElFormItem label="完成标准"
							><ElInput
								v-model="definition.completionCriteria"
								type="textarea"
								:rows="2"
								maxlength="240"
								@input="markDirty" /></ElFormItem
						><ElFormItem label="所属领域"
							><DomainSelect v-model="definition.domainRef" aria-label="所属领域" @change="markDirty" /></ElFormItem
						><ElFormItem label="失败处理约定">
							<ElInput
								v-model="definition.failureHandling"
								type="textarea"
								:rows="2"
								placeholder="说明失败后如何停止、重试或恢复"
								@input="markDirty"
							/> </ElFormItem
						><ElFormItem label="人工复核约定">
							<ElInput
								v-model="definition.manualReview"
								type="textarea"
								:rows="2"
								placeholder="记录介入条件、责任岗位及验收依据"
								@input="markDirty"
							/> </ElFormItem
					></ElForm>
				</div>
				<div v-if="definition" class="scenario-design-grid">
					<aside class="scenario-palette scenario-panel">
						<div class="scenario-panel-heading">
							<h2>节点库</h2>
							<span>{{ definition.nodes.length }}/20</span>
						</div>
						<p>先放置节点，再在右侧绑定固定输入和发布依赖。</p>
						<button
							v-for="type in addableTypes"
							:key="type"
							type="button"
							class="scenario-palette-item"
							:disabled="definition.nodes.length >= 20"
							@click="addNode(type)"
						>
							<span class="scenario-node-glyph" :class="`is-${type.toLowerCase()}`">{{ nodeTypeLabels[type].slice(0, 1) }}</span
							><span
								><strong>{{ nodeTypeLabels[type] }}</strong
								><small>{{ nodeHelp[type] }}</small></span
							><ElIcon><Plus /></ElIcon>
						</button>
						<div class="scenario-design-notice">
							<ElIcon><InfoFilled /></ElIcon
							><span>控制线与数据绑定分开保存；缺少映射可以先保存草稿，检查和发布会给出具体定位。</span>
						</div>
					</aside>
					<main class="scenario-canvas scenario-panel">
						<div class="scenario-panel-heading">
							<div>
								<h2>场景流程</h2>
								<span class="scenario-muted">控制线表示预定顺序，试运行只检查输入</span>
							</div>
							<ElButton size="small" text @click="autoConnect">按当前顺序连接</ElButton>
						</div>
						<div class="scenario-flow">
							<template v-for="(item, index) in definition.nodes" :key="item.id"
								><button
									type="button"
									class="scenario-node-card"
									:class="{ 'is-selected': selectedNodeId === item.id, 'has-error': nodeIssues(item.id).length }"
									@click="selectedNodeId = item.id"
								>
									<span class="scenario-node-card__top"
										><span class="scenario-node-glyph" :class="`is-${item.type.toLowerCase()}`">{{
											nodeTypeLabels[item.type].slice(0, 1)
										}}</span
										><span
											><strong>{{ item.name }}</strong
											><small>{{ nodeTypeLabels[item.type] }} · {{ item.id }}</small></span
										><ElTag v-if="nodeIssues(item.id).length" size="small" type="danger" effect="plain">{{
											nodeIssues(item.id).length
										}}</ElTag></span
									><span class="scenario-node-card__summary">{{ nodeSummary(item) }}</span>
								</button>
								<div v-if="index < definition.nodes.length - 1" class="scenario-flow-arrow"><span></span></div></template
							><ElEmpty v-if="!definition.nodes.length" description="从左侧添加第一个节点" />
						</div>
					</main>
					<aside class="scenario-inspector scenario-panel">
						<div class="scenario-panel-heading">
							<h2>属性与绑定</h2>
							<ElTag v-if="selectedNode" size="small" effect="plain">{{ selectedNode.type }}</ElTag>
						</div>
						<ElForm v-if="selectedNode" label-position="top" class="scenario-form"
							><ElFormItem label="节点名称"><ElInput v-model="selectedNode.name" @input="markDirty" /></ElFormItem
							><ElFormItem label="节点标识"><ElInput :model-value="selectedNode.id" disabled /></ElFormItem
							><template v-if="selectedNode.type === 'FACT_READ'"
								><ElFormItem label="固定事实计划"
									><ElInput
										v-model="selectedNode.config.factPlan"
										type="textarea"
										:rows="3"
										placeholder="例如：Alert.status, Alert.severity"
										@input="markDirty" /></ElFormItem
								><ElFormItem label="运行内只读取一次"
									><ElSwitch v-model="selectedNode.config.readOnce" @change="markDirty" /></ElFormItem></template
							><template v-else-if="selectedNode.type === 'FOR_EACH'"
								><ElFormItem label="集合输入绑定"
									><ElInput
										v-model="selectedNode.config.collectionBinding"
										placeholder="例如：inputs.objects"
										@input="markDirty" /></ElFormItem
								><ElFormItem label="循环项名称"
									><ElInput v-model="selectedNode.config.itemKey" placeholder="例如：objectRef" @input="markDirty"
								/></ElFormItem>
								<div class="scenario-field-help">不允许嵌套循环；循环项会保留原始对象身份。</div></template
							><template v-else-if="selectedNode.type === 'RULE_CALL'"
								><ElFormItem label="已发布规则引用"
									><ElInput
										v-model="selectedNode.config.ruleRef"
										placeholder="例如：RULE-DEMO-ALERT-RESPONSE"
										@input="markDirty" /></ElFormItem
								><ElFormItem label="规则发布修订"
									><ElInputNumber
										v-model="selectedNode.config.releaseRevision"
										:min="1"
										controls-position="right"
										@change="markDirty" /></ElFormItem
								><ElFormItem label="输入绑定 JSON"
									><ElInput
										:model-value="jsonText(selectedNode.config.inputBindings)"
										type="textarea"
										:rows="4"
										@change="setNodeJson('inputBindings', $event)" /></ElFormItem></template
							><template v-else-if="selectedNode.type === 'ROUTE'"
								><ElFormItem label="路由判断字段"
									><ElInput
										v-model="selectedNode.config.routeField"
										placeholder="例如：rule.outcome.code"
										@input="markDirty" /></ElFormItem
								><ElFormItem label="兜底分支"
									><ElInput v-model="selectedNode.config.fallback" @input="markDirty" /></ElFormItem></template
							><template v-else-if="selectedNode.type === 'OUTPUT'"
								><ElFormItem label="结果绑定（每行一项）"
									><ElInput
										:model-value="arrayText(selectedNode.config.resultBindings)"
										type="textarea"
										:rows="5"
										@change="setNodeArray('resultBindings', $event)"
								/></ElFormItem>
								<ElFormItem label="证据绑定（每行一项）">
									<ElInput
										:model-value="arrayText(selectedNode.config.evidenceBindings)"
										type="textarea"
										:rows="3"
										@change="setNodeArray('evidenceBindings', $event)"
									/>
								</ElFormItem>
								<div class="scenario-field-help">输出节点记录预期结果和证据来源，试运行不生成业务结论。</div></template
							>
							<div class="scenario-inspector-actions">
								<ElButton size="small" :disabled="selectedNode.type === 'START'" @click="removeSelectedNode">删除节点</ElButton>
							</div></ElForm
						><ElEmpty v-else description="请选择一个节点" />
					</aside>
				</div>
				<div v-if="definition" class="scenario-contract-grid">
					<section class="scenario-panel">
						<div class="scenario-panel-heading">
							<div>
								<h2>输入契约</h2>
								<span class="scenario-muted">人工、接口和事件入口都必须映射到这里</span>
							</div>
							<ElButton size="small" text :icon="Plus" @click="addInput">新增输入</ElButton>
						</div>
						<ElTable :data="definition.inputs" size="small"
							><ElTableColumn label="键" min-width="140"
								><template #default="{ row }"
									><ElInput v-model="row.key" size="small" @input="markDirty" /></template></ElTableColumn
							><ElTableColumn label="名称" min-width="150"
								><template #default="{ row }"
									><ElInput v-model="row.name" size="small" @input="markDirty" /></template></ElTableColumn
							><ElTableColumn label="类型" width="110"
								><template #default="{ row }"
									><ElSelect v-model="row.kind" size="small" @change="markDirty"
										><ElOption label="对象" value="OBJECT" /><ElOption
											label="值"
											value="VALUE" /></ElSelect></template></ElTableColumn
							><ElTableColumn label="数据类型" min-width="130">
								<template #default="{ row }">
									<ElSelect v-if="row.kind === 'VALUE'" v-model="row.dataType" size="small" @change="markDirty">
										<ElOption v-for="type in ['String', 'Number', 'Integer', 'Boolean']" :key="type" :value="type" />
									</ElSelect>
									<span v-else>对象标识</span>
								</template>
							</ElTableColumn>
							<ElTableColumn label="必填" width="68">
								<template #default="{ row }"><ElSwitch v-model="row.required" size="small" @change="markDirty" /></template>
							</ElTableColumn>
							<ElTableColumn label="允许未知" width="90">
								<template #default="{ row }"><ElSwitch v-model="row.unknownAllowed" size="small" @change="markDirty" /></template>
							</ElTableColumn>
							<ElTableColumn label="形态" width="100"
								><template #default="{ row }"
									><ElSelect v-model="row.shape" size="small" @change="markDirty"
										><ElOption label="单个" value="ONE" /><ElOption
											label="集合"
											value="MANY" /></ElSelect></template></ElTableColumn
							><ElTableColumn label="操作" width="70"
								><template #default="{ $index }"
									><ElButton
										text
										type="danger"
										@click="
											definition.inputs.splice($index, 1);
											markDirty();
										"
										>移除</ElButton
									></template
								></ElTableColumn
							></ElTable
						>
					</section>
					<section class="scenario-panel">
						<div class="scenario-panel-heading">
							<div>
								<h2>输出契约</h2>
								<span class="scenario-muted">结果字段、状态语义和证据绑定</span>
							</div>
							<ElButton size="small" text :icon="Plus" @click="addOutput">新增输出</ElButton>
						</div>
						<ElTable :data="definition.outputs" size="small"
							><ElTableColumn label="键" min-width="140"
								><template #default="{ row }"
									><ElInput v-model="row.key" size="small" @input="markDirty" /></template></ElTableColumn
							><ElTableColumn label="名称" min-width="150"
								><template #default="{ row }"
									><ElInput v-model="row.name" size="small" @input="markDirty" /></template></ElTableColumn
							><ElTableColumn label="类型" width="110"
								><template #default="{ row }"
									><ElSelect v-model="row.kind" size="small" @change="markDirty"
										><ElOption label="状态" value="STATUS" /><ElOption label="值" value="VALUE" /><ElOption
											label="对象"
											value="OBJECT" /></ElSelect></template></ElTableColumn
							><ElTableColumn label="操作" width="70"
								><template #default="{ $index }"
									><ElButton
										text
										type="danger"
										@click="
											definition.outputs.splice($index, 1);
											markDirty();
										"
										>移除</ElButton
									></template
								></ElTableColumn
							></ElTable
						>
					</section>
				</div>
			</ElTabPane>
			<ElTabPane label="启动与触发" name="launch">
				<ScenarioLaunchTab
					v-if="definition"
					v-model="launchers"
					:definition="definition"
					:releases="bundle?.releases || []"
					@change="markDirty"
				/>
			</ElTabPane>
			<ElTabPane label="输入与试运行" name="trial">
				<ScenarioTrialTab
					v-if="definition"
					:definition="definition"
					:bundle="bundle"
					:releases="bundle?.releases || []"
					:dirty="dirty"
					:trial-result="trialResult"
					:trialing="trialing"
					@run="trial"
				/>
			</ElTabPane>
			<ElTabPane label="发布版本" name="versions"
				><div class="scenario-panel">
					<div class="scenario-panel-heading">
						<div>
							<h2>不可变发布版本</h2>
							<p>发布版本绑定当次检查报告、节点定义和依赖修订。</p>
						</div>
						<ElTag v-if="report" :type="report.passed ? 'success' : 'warning'" effect="plain">{{
							report.passed ? "检查通过" : "检查未通过"
						}}</ElTag>
					</div>
					<div v-if="report" class="scenario-report">
						<strong>检查报告 {{ report.reportId }}</strong
						><span>{{ formatTime(report.checkedAt) }} · {{ report.issues.length }} 个问题</span>
						<div
							v-for="issue in report.issues"
							:key="`${issue.code}-${issue.nodeId}-${issue.fieldPath}`"
							class="scenario-issue"
							:class="`is-${issue.severity.toLowerCase()}`"
						>
							<ElTag size="small" :type="issue.severity === 'ERROR' ? 'danger' : 'warning'" effect="plain">{{
								issue.severity
							}}</ElTag
							><span>{{ issue.message }}</span
							><code v-if="issue.nodeId">{{ issue.nodeId }}</code>
						</div>
					</div>
					<ElEmpty v-else description="保存草稿后执行定义检查" />
					<div class="scenario-release-list">
						<div v-for="release in bundle?.releases || []" :key="release.releaseRevision" class="scenario-release-row">
							<div>
								<strong>发布版本 r{{ release.releaseRevision }}</strong>
								<div class="scenario-row-meta">{{ formatTime(release.publishedAt) }} · {{ release.publishedBy }}</div>
							</div>
							<code>{{ release.definitionHash.slice(0, 16) }}…</code>
						</div>
						<ElEmpty v-if="!bundle?.releases.length" description="尚无发布版本" :image-size="60" />
					</div></div
			></ElTabPane>
			<ElTabPane label="运行记录" name="runs"
				><div class="scenario-panel">
					<div class="scenario-panel-heading">
						<div>
							<h2>当前场景运行记录</h2>
							<p>运行记录始终绑定受理时的场景版本和入口。</p>
						</div>
						<ElButton size="small" @click="loadRuns">刷新</ElButton>
					</div>
					<ElTable :data="runs" size="small"
						><ElTableColumn label="运行 ID" min-width="200"
							><template #default="{ row }"
								><code>{{ row.runId }}</code></template
							></ElTableColumn
						><ElTableColumn label="来源" width="110"
							><template #default="{ row }">{{
								row.mode === "TRIAL" ? "试运行" : row.mode === "SCHEDULE" ? "定时" : "人工"
							}}</template></ElTableColumn
						><ElTableColumn label="状态" width="110"
							><template #default="{ row }"
								><ElTag
									size="small"
									:type="row.status === 'COMPLETED' ? 'success' : row.status === 'FAILED' ? 'danger' : 'warning'"
									effect="plain"
									>{{ runLabel(row.status) }}</ElTag
								></template
							></ElTableColumn
						><ElTableColumn label="受理时间" width="170"
							><template #default="{ row }">{{ formatTime(row.acceptedAt) }}</template></ElTableColumn
						><ElTableColumn label="消息" min-width="220"
							><template #default="{ row }">{{ row.message || "-" }}</template></ElTableColumn
						></ElTable
					><ElEmpty v-if="!runs.length" description="暂无运行记录" /></div
			></ElTabPane>
		</ElTabs>
	</section>
</template>

<script setup lang="ts">
import DomainSelect from "@/components/domain/DomainSelect.vue";
import { computed, onMounted, ref, watch } from "vue";
import { onBeforeRouteLeave, useRoute, useRouter } from "vue-router";
import { ArrowLeft, InfoFilled, Plus } from "@element-plus/icons-vue";
import {
	ElAlert,
	ElButton,
	ElEmpty,
	ElForm,
	ElFormItem,
	ElIcon,
	ElInput,
	ElInputNumber,
	ElMessage,
	ElMessageBox,
	ElOption,
	ElSelect,
	ElSwitch,
	ElTable,
	ElTableColumn,
	ElTabs,
	ElTabPane,
	ElTag
} from "element-plus";

import { scenarioApi } from "./api";
import { node, nodeTypeLabels } from "./model";
import ScenarioLaunchTab from "./ScenarioLaunchTab.vue";
import ScenarioTrialTab, { type ScenarioTrialRequest } from "./ScenarioTrialTab.vue";
import type {
	ScenarioBundle,
	ScenarioDefinition,
	ScenarioLauncher,
	ScenarioNode,
	ScenarioNodeType,
	ScenarioRun,
	ScenarioTrialResult,
	ScenarioValidationReport
} from "./types";

const router = useRouter();
const route = useRoute();
const id = computed(() => String(route.query.id || ""));
const tab = ref(String(route.query.tab || "design"));
const bundle = ref<ScenarioBundle>();
const definition = ref<ScenarioDefinition>();
const launchers = ref<ScenarioLauncher[]>([]);
const runs = ref<ScenarioRun[]>([]);
const generation = ref(0);
const selectedNodeId = ref("");
const dirty = ref(false);
const loading = ref(false);
const saving = ref(false);
const validating = ref(false);
const publishing = ref(false);
const trialing = ref(false);
const error = ref("");
const report = ref<ScenarioValidationReport>();
const trialResult = ref<ScenarioTrialResult>();
const addableTypes: ScenarioNodeType[] = ["FACT_READ", "FOR_EACH", "RULE_CALL", "ROUTE", "OUTPUT"];
const nodeHelp: Record<ScenarioNodeType, string> = {
	START: "唯一入口",
	FACT_READ: "固定计划读取事实",
	FOR_EACH: "有界逐对象处理",
	RULE_CALL: "调用已发布规则",
	ROUTE: "按结果分支",
	OUTPUT: "组装交付结果"
};
const selectedNode = computed(() => definition.value?.nodes.find(item => item.id === selectedNodeId.value));
const nodeIssueMap = computed(
	() => new Map((report.value?.issues || []).filter(item => item.nodeId).map(item => [item.nodeId!, [item]]))
);

async function load() {
	if (!id.value) {
		void router.replace({ name: "scenario-management" });
		return;
	}
	loading.value = true;
	error.value = "";
	try {
		const loaded = await scenarioApi.bundle(id.value);
		bundle.value = loaded;
		definition.value = structuredClone(loaded.definition);
		launchers.value = structuredClone(loaded.launchers);
		runs.value = structuredClone(loaded.runs);
		generation.value = loaded.generation;
		dirty.value = false;
		report.value = undefined;
		selectedNodeId.value = loaded.definition.nodes[0]?.id || "";
		trialResult.value = undefined;
	} catch (cause) {
		error.value = cause instanceof Error ? cause.message : "场景加载失败，请返回场景管理重试";
	} finally {
		loading.value = false;
	}
}

function markDirty() {
	dirty.value = true;
	report.value = undefined;
	trialResult.value = undefined;
}
function addNode(type: ScenarioNodeType) {
	if (!definition.value || definition.value.nodes.length >= 20) return;
	const item = node(type);
	definition.value.nodes.push(item);
	selectedNodeId.value = item.id;
	markDirty();
}
function removeSelectedNode() {
	if (!definition.value || !selectedNode.value || selectedNode.value.type === "START") return;
	const removeId = selectedNode.value.id;
	definition.value.nodes = definition.value.nodes.filter(item => item.id !== removeId);
	definition.value.controlEdges = definition.value.controlEdges.filter(edge => edge.from !== removeId && edge.to !== removeId);
	selectedNodeId.value = definition.value.nodes.at(-1)?.id || "";
	markDirty();
}
function autoConnect() {
	if (!definition.value) return;
	definition.value.controlEdges = definition.value.nodes
		.slice(0, -1)
		.map((item, index) => ({ from: item.id, to: definition.value!.nodes[index + 1].id }));
	markDirty();
}
function addInput() {
	if (!definition.value) return;
	definition.value.inputs.push({
		key: `input_${definition.value.inputs.length + 1}`,
		name: "新输入",
		kind: "VALUE",
		shape: "ONE",
		dataType: "String",
		required: false
	});
	markDirty();
}
function addOutput() {
	if (!definition.value) return;
	definition.value.outputs.push({
		key: `output_${definition.value.outputs.length + 1}`,
		name: "新输出",
		kind: "VALUE",
		shape: "ONE",
		dataType: "String"
	});
	markDirty();
}
function nodeSummary(item: ScenarioNode) {
	if (item.type === "FACT_READ") return String(item.config.factPlan || "未配置事实计划");
	if (item.type === "FOR_EACH") return String(item.config.collectionBinding || "未绑定集合");
	if (item.type === "RULE_CALL") return String(item.config.ruleRef || "未绑定规则");
	if (item.type === "ROUTE") return String(item.config.routeField || "未配置路由字段");
	if (item.type === "OUTPUT") return ((item.config.resultBindings as string[]) || []).join("、") || "未配置结果绑定";
	return "受理类型化输入";
}
function nodeIssues(nodeId: string) {
	return nodeIssueMap.value.get(nodeId) || [];
}
function jsonText(value: unknown) {
	return JSON.stringify(value || {}, null, 2);
}
function arrayText(value: unknown) {
	return Array.isArray(value) ? value.join("\n") : "";
}
function setNodeJson(key: string, value: string) {
	if (!selectedNode.value) return;
	try {
		selectedNode.value.config[key] = JSON.parse(value);
		markDirty();
	} catch {
		ElMessage.warning("请输入合法 JSON");
	}
}
function setNodeArray(key: string, value: string) {
	if (!selectedNode.value) return;
	selectedNode.value.config[key] = value
		.split("\n")
		.map(item => item.trim())
		.filter(Boolean);
	markDirty();
}

async function save() {
	if (!definition.value || !bundle.value) return;
	saving.value = true;
	try {
		const saved = await scenarioApi.save(
			bundle.value.scenarioId,
			generation.value,
			bundle.value.name,
			definition.value,
			launchers.value
		);
		bundle.value = saved;
		definition.value = structuredClone(saved.definition);
		launchers.value = structuredClone(saved.launchers);
		generation.value = saved.generation;
		dirty.value = false;
		ElMessage.success("草稿已保存");
	} catch (cause) {
		ElMessage.error(cause instanceof Error ? cause.message : "草稿保存失败");
	} finally {
		saving.value = false;
	}
}
async function validate() {
	if (!bundle.value || dirty.value) return;
	validating.value = true;
	try {
		report.value = await scenarioApi.validate(bundle.value.scenarioId, generation.value);
		if (report.value.passed) ElMessage.success("定义检查通过");
		else ElMessage.warning(`检查发现 ${report.value.issues.length} 个问题`);
	} catch (cause) {
		ElMessage.error(cause instanceof Error ? cause.message : "定义检查失败");
	} finally {
		validating.value = false;
	}
}
async function publish() {
	if (!bundle.value || !report.value?.passed || dirty.value) return;
	publishing.value = true;
	try {
		await scenarioApi.publish(bundle.value.scenarioId, generation.value, report.value.reportId);
		ElMessage.success("场景已发布");
		await load();
		tab.value = "versions";
	} catch (cause) {
		ElMessage.error(cause instanceof Error ? cause.message : "发布失败");
	} finally {
		publishing.value = false;
	}
}
async function trial(request: ScenarioTrialRequest) {
	if (!bundle.value || dirty.value || request.mode !== "TRIAL") return;
	trialing.value = true;
	try {
		trialResult.value = await scenarioApi.trial(bundle.value.scenarioId, generation.value, request.input, {
			operationKey: request.operationKey,
			mode: request.mode
		});
		await loadRuns();
	} catch (cause) {
		ElMessage.error(cause instanceof Error ? cause.message : "试运行失败");
	} finally {
		trialing.value = false;
	}
}
async function loadRuns() {
	if (!bundle.value) return;
	try {
		runs.value = await scenarioApi.runs(bundle.value.scenarioId);
	} catch (cause) {
		ElMessage.error(cause instanceof Error ? cause.message : "运行记录加载失败");
	}
}
function backToCatalog() {
	if (dirty.value) {
		void ElMessageBox.confirm("当前草稿尚未保存，返回后修改会丢失。", "离开编辑器", {
			confirmButtonText: "返回",
			cancelButtonText: "继续编辑"
		})
			.then(() => router.push({ name: "scenario-management" }))
			.catch(() => undefined);
		return;
	}
	void router.push({ name: "scenario-management" });
}
function statusLabel(value: ScenarioBundle["status"]) {
	return value === "PUBLISHED" ? "已发布" : value === "CHANGED" ? "有未发布修改" : "未发布";
}
function runLabel(value: ScenarioRun["status"]) {
	return value === "COMPLETED"
		? "已完成"
		: value === "FAILED"
			? "失败"
			: value === "RUNNING"
				? "运行中"
				: value === "CANCELLED"
					? "已取消"
					: "排队中";
}
function formatTime(value: string) {
	return value
		? new Intl.DateTimeFormat("zh-CN", { dateStyle: "short", timeStyle: "short", timeZone: "Asia/Shanghai" }).format(
				new Date(value)
			)
		: "-";
}

watch(
	() => route.query.tab,
	value => {
		if (typeof value === "string" && value) tab.value = value;
	}
);
watch(tab, value => {
	if (route.query.tab !== value) void router.replace({ query: { ...route.query, tab: value } });
});
watch(id, () => void load());
onMounted(() => void load());
onBeforeRouteLeave(async () => {
	if (!dirty.value) return true;
	try {
		await ElMessageBox.confirm("当前草稿尚未保存，离开后修改会丢失。", "离开编辑器", {
			confirmButtonText: "离开",
			cancelButtonText: "留下"
		});
		return true;
	} catch {
		return false;
	}
});
</script>

<style src="./scenario.css" />
