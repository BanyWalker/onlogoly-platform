<template>
	<section class="scenario-page ctff-content-page">
		<header class="scenario-page__heading ctff-page-heading">
			<div>
				<div class="scenario-eyebrow">业务场景</div>
				<h1>场景管理</h1>
				<p>设计输入、处理步骤和输出，检查定义并只读试运行。独立业务流转可在「状态流转」中验收。</p>
			</div>
			<div class="scenario-actions">
				<ElButton :loading="loading" @click="load">刷新</ElButton>
				<ElButton type="primary" :icon="Plus" @click="openCreate">新建场景</ElButton>
			</div>
		</header>

		<ElAlert v-if="error" type="error" :title="error" :closable="false" show-icon />

		<div class="scenario-stats">
			<div><span>全部场景</span><strong>{{ summaries.length }}</strong></div>
			<div><span>已发布</span><strong>{{ publishedCount }}</strong></div>
			<div><span>待发布修改</span><strong>{{ changedCount }}</strong></div>
			<div><span>最近运行</span><strong>{{ runCount }}</strong></div>
		</div>

		<section class="scenario-surface">
			<div class="scenario-filter-bar">
				<ElInput v-model="query" clearable placeholder="搜索场景名称、业务目标或场景标识" :prefix-icon="Search" />
				<ElSelect v-model="status" clearable placeholder="发布状态" class="scenario-filter-select">
					<ElOption label="未发布" value="DRAFT" />
					<ElOption label="已发布" value="PUBLISHED" />
					<ElOption label="有未发布修改" value="CHANGED" />
				</ElSelect>
				<ElSelect v-model="launchType" clearable placeholder="启动方式" class="scenario-filter-select">
					<ElOption label="人工发起" value="MANUAL" />
					<ElOption label="接口调用" value="INVOCATION" />
					<ElOption label="事件触发" value="EVENT" />
					<ElOption label="定时触发" value="SCHEDULE" />
				</ElSelect>
				<ElButton text @click="resetFilters">重置</ElButton>
			</div>

			<ElTable v-loading="loading" :data="filteredSummaries" row-key="scenarioId" class="scenario-table">
				<ElTableColumn label="场景" min-width="280">
					<template #default="{ row }">
						<button type="button" class="scenario-name-button" @click="openEditor(row.scenarioId)">{{ row.name }}</button>
						<div class="scenario-row-meta"><code>{{ row.scenarioId }}</code><span>{{ row.goal }}</span></div>
					</template>
				</ElTableColumn>
				<ElTableColumn label="发布状态" width="150">
					<template #default="{ row }"><ElTag :type="statusTag(row.status)" effect="plain">{{ statusLabel(row.status) }}</ElTag><div class="scenario-revision">草稿 r{{ row.draftRevision }}<span v-if="row.releaseRevision"> · 发布 r{{ row.releaseRevision }}</span></div></template>
				</ElTableColumn>
				<ElTableColumn label="启动配置" width="180">
					<template #default="{ row }"><div>{{ enabledLaunchers(row) }} 个启用入口</div><div class="scenario-row-meta">{{ launcherLabels(row) || "未配置入口" }}</div></template>
				</ElTableColumn>
				<ElTableColumn label="最近运行" width="160">
					<template #default="{ row }"><template v-if="row.latestRun"><ElTag size="small" :type="runTag(row.latestRun.status)" effect="plain">{{ runLabel(row.latestRun.status) }}</ElTag><div class="scenario-row-meta">{{ formatTime(row.latestRun.acceptedAt) }}</div></template><span v-else class="scenario-muted">暂无运行</span></template>
				</ElTableColumn>
				<ElTableColumn label="更新时间" width="160"><template #default="{ row }">{{ formatTime(row.updatedAt) }}</template></ElTableColumn>
				<ElTableColumn label="操作" width="240" fixed="right" class-name="ctff-table-action-column" :show-overflow-tooltip="false">
					<template #default="{ row }">
						<div class="ctff-table-action ctff-table-action--plain">
							<ElButton text type="primary" @click="openEditor(row.scenarioId)">编排</ElButton>
							<ElButton text @click="openEditor(row.scenarioId, 'launch')">启动配置</ElButton>
							<ElButton text @click="openEditor(row.scenarioId, 'runs')">运行日志</ElButton>
						</div>
					</template>
				</ElTableColumn>
				<template #empty><ElEmpty v-if="!loading" :image-size="90" :description="summaries.length ? '没有符合条件的场景' : '暂无场景'" /></template>
			</ElTable>
		</section>

		<ElDialog v-model="createVisible" title="新建场景" width="540px" destroy-on-close>
			<ElForm ref="formRef" :model="form" :rules="rules" label-width="92px">
				<ElFormItem label="场景名称" prop="name"><ElInput v-model="form.name" maxlength="80" show-word-limit placeholder="例如：夜间告警巡检" /></ElFormItem>
				<ElFormItem label="业务目标" prop="goal"><ElInput v-model="form.goal" type="textarea" :rows="3" maxlength="240" show-word-limit placeholder="说明场景要解决的业务问题和结果" /></ElFormItem>
			</ElForm>
			<template #footer><ElButton @click="createVisible = false">取消</ElButton><ElButton type="primary" :loading="creating" @click="create">创建并进入编辑</ElButton></template>
		</ElDialog>
	</section>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref } from "vue";
import { useRouter } from "vue-router";
import { Plus, Search } from "@element-plus/icons-vue";
import { ElAlert, ElButton, ElDialog, ElEmpty, ElForm, ElFormItem, ElInput, ElMessage, ElOption, ElSelect, ElTable, ElTableColumn, ElTag } from "element-plus";

import { scenarioApi } from "./api";
import { defaultLaunchers, demoDefinition, launcherTypeLabels } from "./model";
import type { ScenarioSummary } from "./types";

const router = useRouter();
const summaries = ref<ScenarioSummary[]>([]);
const loading = ref(false);
const error = ref("");
const query = ref("");
const status = ref("");
const launchType = ref("");
const createVisible = ref(false);
const creating = ref(false);
const formRef = ref<InstanceType<typeof ElForm>>();
const form = reactive({ name: "", goal: "" });
const rules = { name: [{ required: true, message: "请输入场景名称", trigger: "blur" }], goal: [{ required: true, message: "请输入业务目标", trigger: "blur" }] };

const filteredSummaries = computed(() => {
	const needle = query.value.trim().toLowerCase();
	return summaries.value.filter(item => {
		const matchesQuery = !needle || `${item.scenarioId} ${item.name} ${item.goal}`.toLowerCase().includes(needle);
		const matchesStatus = !status.value || item.status === status.value;
		const matchesLaunch = !launchType.value || item.launchers.some(launcher => launcher.type === launchType.value);
		return matchesQuery && matchesStatus && matchesLaunch;
	});
});
const publishedCount = computed(() => summaries.value.filter(item => item.status === "PUBLISHED").length);
const changedCount = computed(() => summaries.value.filter(item => item.status === "CHANGED").length);
const runCount = computed(() => summaries.value.filter(item => item.latestRun).length);

async function load() {
	loading.value = true;
	error.value = "";
	try {
		summaries.value = (await scenarioApi.list()).items;
	} catch (cause) {
		error.value = cause instanceof Error ? cause.message : "场景列表加载失败，请稍后重试";
	} finally {
		loading.value = false;
	}
}

function openEditor(value: unknown, tab = "design") {
	const id = typeof value === "string" ? value : (value as ScenarioSummary).scenarioId;
	void router.push({ name: "scenario-editor", query: { id, tab } });
}

function openCreate() {
	form.name = "";
	form.goal = "";
	createVisible.value = true;
}

async function create() {
	if (!formRef.value) return;
	const valid = await formRef.value.validate().catch(() => false);
	if (!valid) return;
	creating.value = true;
	try {
		const created = await scenarioApi.create({ name: form.name.trim(), definition: { ...demoDefinition(), goal: form.goal.trim() }, launchers: defaultLaunchers() });
		createVisible.value = false;
		ElMessage.success("场景已创建");
		openEditor(created.scenarioId);
	} catch (cause) {
		ElMessage.error(cause instanceof Error ? cause.message : "场景创建失败");
	} finally {
		creating.value = false;
	}
}

function resetFilters() {
	query.value = "";
	status.value = "";
	launchType.value = "";
}

function statusLabel(value: unknown) { return value === "PUBLISHED" ? "已发布" : value === "CHANGED" ? "有未发布修改" : "未发布"; }
function statusTag(value: unknown) { return value === "PUBLISHED" ? "success" : value === "CHANGED" ? "warning" : "info"; }
function enabledLaunchers(value: unknown) { return (value as ScenarioSummary).launchers.filter(item => item.enabled).length; }
function launcherLabels(value: unknown) { return (value as ScenarioSummary).launchers.filter(item => item.enabled).map(item => launcherTypeLabels[item.type]).join("、"); }
function runTag(value: unknown) { return value === "COMPLETED" ? "success" : value === "FAILED" ? "danger" : value === "RUNNING" ? "warning" : "info"; }
function runLabel(value: unknown) { return value === "COMPLETED" ? "已完成" : value === "FAILED" ? "失败" : value === "RUNNING" ? "运行中" : value === "CANCELLED" ? "已取消" : "排队中"; }
function formatTime(value: string) { return value ? new Intl.DateTimeFormat("zh-CN", { dateStyle: "short", timeStyle: "short", timeZone: "Asia/Shanghai" }).format(new Date(value)) : "-"; }

onMounted(() => void load());
</script>

<style src="./scenario.css" />
