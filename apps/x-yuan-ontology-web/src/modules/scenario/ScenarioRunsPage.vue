<template>
	<section class="scenario-page ctff-content-page">
		<header class="scenario-page__heading ctff-page-heading"><div><div class="scenario-eyebrow">业务场景</div><h1>运行记录</h1><p>跨场景查看已受理运行，进入详情前会切换到所属场景。</p></div><ElButton :loading="loading" @click="load">刷新</ElButton></header>
		<ElAlert v-if="error" type="error" :title="error" :closable="false" show-icon />
		<section class="scenario-surface"><div class="scenario-filter-bar"><ElSelect v-model="scenarioFilter" clearable placeholder="全部场景" class="scenario-filter-select"><ElOption v-for="item in scenarios" :key="item.scenarioId" :label="item.name" :value="item.scenarioId" /></ElSelect><ElSelect v-model="statusFilter" clearable placeholder="执行状态" class="scenario-filter-select"><ElOption label="排队中" value="PENDING" /><ElOption label="运行中" value="RUNNING" /><ElOption label="已完成" value="COMPLETED" /><ElOption label="失败" value="FAILED" /><ElOption label="已取消" value="CANCELLED" /></ElSelect></div><ElTable v-loading="loading" :data="filteredRuns" class="scenario-table"><ElTableColumn label="所属场景" min-width="220"><template #default="{ row }"><button type="button" class="scenario-name-button" @click="open(row)">{{ row.scenarioName }}</button><div class="scenario-row-meta"><code>{{ row.scenarioId }}</code></div></template></ElTableColumn><ElTableColumn label="运行 ID" min-width="210"><template #default="{ row }"><code>{{ row.runId }}</code></template></ElTableColumn><ElTableColumn label="来源" width="120"><template #default="{ row }">{{ modeLabel(row.mode) }}</template></ElTableColumn><ElTableColumn label="执行状态" width="120"><template #default="{ row }"><ElTag size="small" :type="runTag(row.status)" effect="plain">{{ runLabel(row.status) }}</ElTag></template></ElTableColumn><ElTableColumn label="受理时间" width="170"><template #default="{ row }">{{ formatTime(row.acceptedAt) }}</template></ElTableColumn><ElTableColumn label="操作" width="100"><template #default="{ row }"><ElButton text type="primary" @click="open(row)">查看详情</ElButton></template></ElTableColumn>
				<template #empty><ElEmpty v-if="!loading" :image-size="90" :description="rows.length ? '没有符合条件的运行记录' : '暂无跨场景运行记录'" /></template>
			</ElTable>
		</section>
	</section>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { useRouter } from "vue-router";
import { ElAlert, ElButton, ElEmpty, ElOption, ElSelect, ElTable, ElTableColumn, ElTag } from "element-plus";

import { scenarioApi } from "./api";
import type { ScenarioRun, ScenarioSummary } from "./types";

const router = useRouter();
const loading = ref(false);
const error = ref("");
const scenarios = ref<ScenarioSummary[]>([]);
const rows = ref<Array<ScenarioRun & { scenarioName: string }>>([]);
const scenarioFilter = ref("");
const statusFilter = ref("");
const filteredRuns = computed(() => rows.value.filter(row => (!scenarioFilter.value || row.scenarioId === scenarioFilter.value) && (!statusFilter.value || row.status === statusFilter.value)));

async function load() {
	loading.value = true;
	error.value = "";
	try {
		scenarios.value = (await scenarioApi.list()).items;
		const bundles = await Promise.all(scenarios.value.map(item => scenarioApi.runs(item.scenarioId).then(runs => runs.map(run => ({ ...run, scenarioName: item.name })))));
		rows.value = bundles.flat().sort((left, right) => right.acceptedAt.localeCompare(left.acceptedAt));
	} catch (cause) { error.value = cause instanceof Error ? cause.message : "运行记录加载失败"; } finally { loading.value = false; }
}
function open(value: unknown) { const row = value as ScenarioRun; void router.push({ name: "scenario-editor", query: { id: row.scenarioId, tab: "runs" } }); }
function modeLabel(value: ScenarioRun["mode"]) { return value === "TRIAL" ? "试运行" : value === "SCHEDULE" ? "定时触发" : value === "INVOCATION" ? "接口调用" : value === "EVENT" ? "事件触发" : "人工发起"; }
function runTag(value: ScenarioRun["status"]) { return value === "COMPLETED" ? "success" : value === "FAILED" ? "danger" : value === "RUNNING" ? "warning" : "info"; }
function runLabel(value: ScenarioRun["status"]) { return value === "COMPLETED" ? "已完成" : value === "FAILED" ? "失败" : value === "RUNNING" ? "运行中" : value === "CANCELLED" ? "已取消" : "排队中"; }
function formatTime(value: string) { return value ? new Intl.DateTimeFormat("zh-CN", { dateStyle: "short", timeStyle: "short", timeZone: "Asia/Shanghai" }).format(new Date(value)) : "-"; }
onMounted(() => void load());
</script>

<style src="./scenario.css" />
