<script setup lang="ts">
import { computed, ref, onMounted } from "vue";
import { eventApi } from "../event-modeling/api";
import { ruleApi } from "../rule-modeling/api";
import { scenarioApi } from "../scenario/api";
import { functionApi } from "../function-service/api";
import { flowApi } from "./api";
import { download, pending, time, type Model } from "./model";
import "./state-flow.css";

interface Row {
	category: string;
	name: string;
	version: string;
	scope: string;
	status: "通过" | "待复核" | "未检查";
	notes: string[];
	url: string;
	example?: boolean;
}
const rows = ref<Row[]>([]),
	busy = ref(false),
	errors = ref<string[]>([]),
	at = ref("");
const mode = ref("工作空间"),
	query = ref(""),
	filter = ref("全部");
const scoped = computed(() => rows.value.filter(r => !!r.example === (mode.value === "示例验收")));
const shown = computed(() =>
	scoped.value.filter(
		r =>
			(filter.value === "全部" || filter.value === r.status) &&
			[r.category, r.name, r.scope, ...r.notes].join(" ").toLowerCase().includes(query.value.trim().toLowerCase())
	)
);
async function inspectFlow(model: Model, url: string, version: string, example = false): Promise<Row> {
	const report = await flowApi.check(model);
	const steps = report.results.reduce((sum, r) => sum + r.checks.length, 0);
	return {
		category: "状态流转",
		name: model.name,
		version,
		scope: "定义检查与案例实测",
		status: report.passed ? "通过" : "待复核",
		notes: report.passed
			? [
					report.results.length +
						" 个案例 · " +
						steps +
						" 步符合预期" +
						(report.coverage ? " · 命中 " + report.coverage.hit + "/" + report.coverage.total + " 条路径" : "")
				]
			: report.issues,
		url,
		example
	};
}
async function lifecycles() {
	const catalog = await flowApi.catalog();
	errors.value.push(...catalog.warnings);
	const list: Row[] = [];
	for (const flow of catalog.flows)
		list.push(await inspectFlow(flow.draft, "/state-transitions?flow=" + flow.id, "草稿 r" + flow.revision));
	for (const model of catalog.examples)
		list.push(await inspectFlow(model, "/state-transitions?sample=" + encodeURIComponent(model.code), "参考示例", true));
	for (const run of catalog.runs) {
		const todo = run.entries.filter(pending);
		list.push({
			category: "独立活动",
			name: run.subject + " · " + run.id,
			version: "方案 r" + run.version,
			scope: "事件复核进度",
			status: todo.length ? "待复核" : run.entries.length ? "通过" : "未检查",
			notes: todo.length
				? todo.map(e => e.input.eventId + " · " + e.message)
				: [run.entries.length ? "无待复核报文" : "暂无事件"],
			url: "/state-transitions?view=ledger&run=" + encodeURIComponent(run.id)
		});
	}
	return list;
}
async function events() {
	const list: Row[] = [];
	for (const resource of (await eventApi.list()).items) {
		const report = await eventApi.check(resource);
		list.push({
			category: resource.kind === "EVENT_TYPE" ? "事件定义" : "对象状态机",
			name: resource.payload?.name || "未命名",
			version: "草稿 r" + resource.revision,
			scope: "定义与案例结构",
			status: report.issues.length ? "待复核" : "通过",
			notes: report.issues.length ? report.issues.map(i => i.message) : ["结构检查通过，未执行案例"],
			url: "/event-modeling?resource=" + resource.resourceKey
		});
	}
	return list;
}
async function rules() {
	const list: Row[] = [];
	for (const kind of ["RULE", "RULESET"]) {
		let offset = 0;
		while (true) {
			const page = await ruleApi.list({ kind, offset, limit: 50 });
			for (const item of page.items) {
				const bundle = await ruleApi.bundle(item.resourceKey);
				const r = bundle.reports.at(-1);
				const valid = r && !r.stale && r.sourceDraftRevision === bundle.draftRevision;
				list.push({
					category: kind === "RULE" ? "规则" : "规则集",
					name: item.name,
					version: "草稿 r" + bundle.draftRevision,
					scope: "最近发布检查",
					status: valid ? (r.passed ? "通过" : "待复核") : "未检查",
					notes: valid
						? r.issues.length
							? r.issues.map(i => i.message)
							: ["静态报告通过，未执行求值"]
						: [r ? "已有报告已过期" : "暂无发布报告"],
					url: "/rule-modeling?resource=" + item.resourceKey + "&kind=" + kind
				});
			}
			offset += page.items.length;
			if (!page.items.length || offset >= page.total) break;
		}
	}
	return list;
}
async function scenarios() {
	const list: Row[] = [];
	for (const item of (await scenarioApi.list()).items) {
		const result = item.latestRun?.result;
		const current = result?.definitionRevision === item.draftRevision;
		list.push({
			category: "场景",
			name: item.name,
			version: "草稿 r" + item.draftRevision,
			scope: "最新试运行输入",
			status: !current || result?.inputCheckPassed === undefined ? "未检查" : result.inputCheckPassed ? "通过" : "待复核",
			notes: [current ? "仅检查输入，未执行节点或动作" : "暂无当前修订的试运行记录"],
			url: "/scenario-editor?tab=trial&id=" + encodeURIComponent(item.scenarioId)
		});
	}
	return list;
}
async function functions() {
	const list: Row[] = [];
	const session = await functionApi.session();
	if (!session.canView) throw new Error("当前身份无权查看函数");
	while (true) {
		const page = await functionApi.list({ offset: list.length, limit: 20 });
		for (const item of page.items) {
			const b = await functionApi.get(item.id);
			const r = b.candidates?.find(c => c.draftRevision === b.revision && c.report)?.report;
			list.push({
				category: "函数",
				name: item.name || item.id,
				version: "草稿 r" + b.revision,
				scope: "静态契约报告",
				status: !r ? "未检查" : r.staticStatus === "PASS" ? "通过" : "待复核",
				notes: r ? [r.message, ...r.diagnostics.map(d => d.message)] : ["当前修订暂无报告"],
				url: "/function-service"
			});
		}
		if (!page.items.length || list.length >= page.total) break;
	}
	return list;
}
async function refresh() {
	busy.value = true;
	errors.value = [];
	const tasks = [lifecycles, events, rules, scenarios, functions];
	const results = await Promise.allSettled(tasks.map(f => f()));
	rows.value = results.flatMap((result, i) => {
		if (result.status === "fulfilled") return result.value;
		errors.value.push(["状态流转", "事件与状态机", "规则", "场景", "函数"][i] + " · " + (result.reason?.message || "无法读取"));
		return [];
	});
	at.value = new Date().toISOString();
	busy.value = false;
}
onMounted(refresh);
</script>
<template>
	<section v-loading="busy" class="ctff-content-page sf-page">
		<header class="ctff-page-heading">
			<div>
				<h1>检查报告</h1>
				<p>{{ at ? time(at) : "读取中" }} · 按各模块的检查范围核对结果</p>
			</div>
			<div class="sf-actions">
				<ElButton @click="download({ at, errors, rows: shown }, '建模检查报告')">导出当前结果</ElButton
				><ElButton type="primary" @click="refresh">重新检查</ElButton>
			</div>
		</header>
		<main>
			<ElAlert v-for="msg in errors" :key="msg" type="warning" :title="msg" />
			<nav class="sf-tabs">
				<button
					v-for="m in ['工作空间', '示例验收']"
					:key="m"
					:class="{ active: mode === m }"
					@click="
						mode = m;
						filter = '全部';
						query = '';
					"
				>
					{{ m }} · {{ rows.filter(r => !!r.example === (m === "示例验收")).length }}
				</button>
			</nav>
			<p v-if="mode === '工作空间'" class="sf-note">
				重新检查会试跑独立流转案例、校验事件与状态机定义，并读取活动异常、规则、场景和函数的现有报告。不会发布定义或写入事实。
			</p>
			<p v-else class="sf-note">逐步核对处理结果、状态、命中路径和字段变更。示例试跑只读，结果与工作空间分别统计。</p>
			<div class="sf-row">
				<div class="sf-switch">
					<button
						v-for="status in ['全部', '待复核', '未检查', '通过']"
						:key="status"
						:class="{ on: filter === status }"
						@click="filter = status"
					>
						{{ status }} {{ scoped.filter(r => status === "全部" || status === r.status).length }}
					</button>
				</div>
				<ElInput v-model="query" clearable placeholder="按模块、名称或问题搜索" style="width: min(300px, 100%)" />
			</div>
			<div v-if="shown.length" class="sf-scroll">
				<table>
					<thead>
						<tr>
							<th>模块</th>
							<th>名称</th>
							<th>版本</th>
							<th>检查范围</th>
							<th>结果</th>
							<th>依据或问题</th>
							<th>操作</th>
						</tr>
					</thead>
					<tbody>
						<tr v-for="(row, i) in shown" :key="i">
							<td>{{ row.category }}</td>
							<td>{{ row.name }}</td>
							<td>{{ row.version }}</td>
							<td>{{ row.scope }}</td>
							<td>
								<ElTag :type="row.status === '通过' ? 'success' : row.status === '待复核' ? 'warning' : 'info'">{{
									row.status
								}}</ElTag>
							</td>
							<td>
								<div v-for="(n, j) in row.notes" :key="j">{{ n }}</div>
							</td>
							<td><RouterLink :to="row.url">打开 →</RouterLink></td>
						</tr>
					</tbody>
				</table>
			</div>
			<ElEmpty v-else-if="!busy" :description="scoped.length ? '没有符合条件的记录' : '当前范围暂无记录'">
				<ElButton
					v-if="mode === '工作空间'"
					@click="
						mode = '示例验收';
						filter = '全部';
						query = '';
					"
					>查看示例验收</ElButton
				>
			</ElEmpty>
		</main>
	</section>
</template>
<style scoped>
main {
	padding: 0 var(--page-gutter) 20px;
	min-width: 0;
}
.sf-switch {
	flex-wrap: wrap;
}
</style>
