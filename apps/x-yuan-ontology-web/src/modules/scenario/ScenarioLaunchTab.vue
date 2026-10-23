<template>
	<div class="scenario-launch-page">
		<section class="scenario-panel scenario-launch-overview">
			<div class="scenario-panel-heading">
				<div>
					<div class="scenario-heading-with-tag">
						<h2>启动与触发</h2>
						<ElTag size="small" effect="plain">设计预览</ElTag>
					</div>
					<p>一个场景支持多个独立入口，统一进入同一套编排。入口启停与场景发布分别管理。</p>
				</div>
				<div class="scenario-launch-count">
					<strong>{{ enabledCount }}</strong
					><span>/ {{ localLaunchers.length }} 个入口已启用</span>
				</div>
			</div>
			<div class="scenario-launch-type-grid">
				<button
					v-for="item in launchTypeCards"
					:key="item.type"
					type="button"
					class="scenario-launch-type-card"
					@click="createLauncher(item.type)"
				>
					<span class="scenario-launch-type-icon">{{ item.icon }}</span>
					<span class="scenario-launch-type-copy"
						><strong>{{ item.label }}</strong
						><small>{{ item.description }}</small></span
					>
					<span class="scenario-launch-type-add">＋ 添加入口</span>
				</button>
			</div>
		</section>

		<section class="scenario-panel scenario-configured-launchers">
			<div class="scenario-panel-heading">
				<div>
					<h2>已配置入口</h2>
					<p>启用前固定发布版本；发布新版本不会自动切换入口。</p>
				</div>
				<ElTag type="info" effect="plain">{{ localLaunchers.length }} 个入口</ElTag>
			</div>
			<div v-if="localLaunchers.length" class="scenario-launcher-card-list">
				<article v-for="launcher in localLaunchers" :key="launcher.launcherId" class="scenario-launcher-card">
					<div class="scenario-launcher-card-head">
						<div class="scenario-launcher-card-title">
							<span class="scenario-launcher-card-icon">{{ typeMeta(launcher.type).icon }}</span>
							<div>
								<strong>{{ launcher.name }}</strong>
								<div class="scenario-row-meta">{{ typeMeta(launcher.type).label }} · {{ launcher.launcherId }}</div>
							</div>
						</div>
						<div class="scenario-launcher-card-actions">
							<ElSwitch v-model="launcher.enabled" inline-prompt active-text="启用" inactive-text="停用" @change="commit" />
							<ElButton text @click="openConfig(launcher)">配置</ElButton>
							<ElButton text type="primary" @click="openTest(launcher)">模拟启动</ElButton>
						</div>
					</div>
					<div class="scenario-launcher-card-body">
						<div class="scenario-launcher-condition">
							<span class="scenario-field-label">触发条件</span><strong>{{ conditionSummary(launcher) }}</strong>
						</div>
						<div class="scenario-launcher-version">
							<span class="scenario-field-label">运行版本</span><strong>{{ versionSummary(launcher) }}</strong
							><small>配置修订随草稿保存</small>
						</div>
					</div>
					<div v-if="launcher.type === 'SCHEDULE'" class="scenario-launcher-card-foot">
						<span>每轮按计划形成运行输入，空查询只记录“无待处理对象”</span><span>上一轮未结束则跳过本轮</span>
					</div>
				</article>
			</div>
			<ElEmpty v-else description="还没有启动入口，请从上方选择入口类型" />
		</section>

		<section class="scenario-panel scenario-launch-preview-note">
			<div class="scenario-note-icon">i</div>
			<div>
				<strong>入口模拟与计划预览</strong>
				<p>
					调用、事件和定时入口可在本页模拟验证，尚未连接外部调用、事件源或调度服务。事件和计划信号会创建新运行；运行中的等待与恢复另行设计。
				</p>
			</div>
		</section>

		<section class="scenario-panel scenario-launch-records">
			<div class="scenario-panel-heading">
				<div>
					<h2>启动测试记录</h2>
					<p>受理、重复、未匹配和拒绝分别记录。</p>
				</div>
				<ElTag size="small" effect="plain">{{ launchRecords.length }} 条</ElTag>
			</div>
			<ElTable v-if="launchRecords.length" :data="launchRecords" size="small">
				<ElTableColumn label="时间" width="170"
					><template #default="{ row }">{{ formatTime(row.createdAt) }}</template></ElTableColumn
				>
				<ElTableColumn label="启动入口" min-width="180"
					><template #default="{ row }"
						><strong>{{ row.launcherName }}</strong>
						<div class="scenario-row-meta">{{ typeMeta(row.type).label }}</div></template
					></ElTableColumn
				>
				<ElTableColumn label="处理结果" width="120"
					><template #default="{ row }"
						><ElTag size="small" :type="recordTagType(row.status)" effect="plain">{{
							recordStatusLabel(row.status)
						}}</ElTag></template
					></ElTableColumn
				>
				<ElTableColumn label="说明" min-width="280" prop="message" />
				<ElTableColumn label="关联运行" min-width="180"
					><template #default="{ row }"
						><code>{{ row.runId || "-" }}</code></template
					></ElTableColumn
				>
			</ElTable>
			<ElEmpty v-else description="尚无模拟启动记录" :image-size="70" />
		</section>

		<ElDialog v-model="dialogVisible" :title="dialogTitle" width="720px" destroy-on-close>
			<ElForm v-if="editingLauncher" label-position="top" class="scenario-launcher-dialog-form">
				<ElFormItem label="入口名称"><ElInput v-model="editingLauncher.name" maxlength="80" /></ElFormItem>
				<ElFormItem label="运行版本"
					><ElSelect v-model="editingLauncher.config.releaseRevision" class="scenario-full-control"
						><ElOption label="选择发布版本" value="choose" /><ElOption
							v-for="release in releases"
							:key="release.releaseRevision"
							:label="`发布版本 r${release.releaseRevision}`"
							:value="release.releaseRevision"
					/></ElSelect>
					<div class="scenario-field-help">入口固定使用所选发布修订；新发布版本不会自动切换。</div></ElFormItem
				>

				<template v-if="editingLauncher.type === 'SCHEDULE'">
					<div class="scenario-dialog-section-title">执行计划</div>
					<ElFormItem label="执行模式"
						><div class="scenario-segmented">
							<button
								type="button"
								:class="{ active: editingLauncher.config.executionMode === 'ONCE' }"
								@click="editingLauncher.config.executionMode = 'ONCE'"
							>
								单次执行</button
							><button
								type="button"
								:class="{ active: editingLauncher.config.executionMode !== 'ONCE' }"
								@click="editingLauncher.config.executionMode = 'REPEAT'"
							>
								重复执行
							</button>
						</div></ElFormItem
					>
					<div class="scenario-form-grid two">
						<ElFormItem label="开始日期"
							><ElDatePicker
								v-model="editingLauncher.config.startDate"
								type="date"
								value-format="YYYY-MM-DD"
								class="scenario-full-control"
						/></ElFormItem>
						<ElFormItem label="执行时间"
							><ElTimePicker
								v-model="editingLauncher.config.at"
								format="HH:mm"
								value-format="HH:mm"
								class="scenario-full-control"
						/></ElFormItem>
					</div>
					<template v-if="editingLauncher.config.executionMode !== 'ONCE'">
						<ElFormItem label="重复方式"
							><ElSelect v-model="editingLauncher.config.repeatRule" class="scenario-full-control"
								><ElOption label="每天" value="DAILY" /><ElOption label="每周" value="WEEKLY" /><ElOption
									label="每月"
									value="MONTHLY" /><ElOption label="固定间隔" value="INTERVAL" /></ElSelect
						></ElFormItem>
						<div v-if="editingLauncher.config.repeatRule === 'WEEKLY'" class="scenario-weekday-picker">
							<span class="scenario-field-label">执行日</span
							><label v-for="day in weekdays" :key="day.value" :class="{ active: isWeekdaySelected(day.value) }"
								><input type="checkbox" :checked="isWeekdaySelected(day.value)" @change="toggleWeekday(day.value)" />{{
									day.label
								}}</label
							>
						</div>
						<div v-if="editingLauncher.config.repeatRule === 'MONTHLY'" class="scenario-form-grid one">
							<ElFormItem label="每月几号"
								><ElInputNumber v-model="editingLauncher.config.monthDay" :min="1" :max="31" controls-position="right"
							/></ElFormItem>
						</div>
						<div v-if="editingLauncher.config.repeatRule === 'INTERVAL'" class="scenario-form-grid two">
							<ElFormItem label="间隔数值"
								><ElInputNumber
									v-model="editingLauncher.config.intervalValue"
									:min="1"
									controls-position="right"
									class="scenario-full-control" /></ElFormItem
							><ElFormItem label="间隔单位"
								><ElSelect v-model="editingLauncher.config.intervalUnit" class="scenario-full-control"
									><ElOption label="分钟" value="MINUTES" /><ElOption label="小时" value="HOURS" /><ElOption
										label="天"
										value="DAYS" /></ElSelect
							></ElFormItem>
						</div>
						<ElFormItem label="结束日期（可选）"
							><ElDatePicker
								v-model="editingLauncher.config.endDate"
								type="date"
								value-format="YYYY-MM-DD"
								class="scenario-full-control"
								placeholder="不设置则持续执行"
						/></ElFormItem>
					</template>
					<ElFormItem label="时区"
						><ElSelect v-model="editingLauncher.config.timezone" class="scenario-full-control"
							><ElOption label="上海 UTC+8" value="Asia/Shanghai" /><ElOption label="UTC" value="UTC" /></ElSelect
					></ElFormItem>
					<div class="scenario-runtime-block">
						<div><strong>运行输入</strong><span>每个计划时间形成一次输入</span></div>
						<p>{{ objectInputSummary }}</p>
						<ElInput
							v-model="editingLauncher.config.query"
							type="textarea"
							:rows="2"
							placeholder="对象查询条件，例如 status = OPEN"
						/>
						<div class="scenario-field-help">查询结果为空时记录“无待处理对象”，不会静默创建空运行；数量上限由输入契约定义。</div>
					</div>
					<div class="scenario-runtime-rule">
						<strong>运行规则</strong
						><span>上一轮未结束时跳过本轮；系统恢复后等待下一次计划时间；同一计划时间的重复信号复用原处理结果。</span>
					</div>
					<div class="scenario-schedule-preview">
						<div class="scenario-panel-heading">
							<div>
								<strong>计划预览</strong><span class="scenario-muted">{{ scheduleSummary(editingLauncher) }}</span>
							</div>
						</div>
						<div v-if="schedulePreview.length" class="scenario-preview-slots">
							<span v-for="slot in schedulePreview" :key="slot">{{ slot }}</span>
						</div>
						<div v-else class="scenario-field-help">补充开始日期、执行时间和重复规则后显示下次执行时间。</div>
					</div>
				</template>
				<template v-else-if="editingLauncher.type === 'INVOCATION'">
					<div class="scenario-dialog-section-title">调用约束</div>
					<div class="scenario-form-grid two">
						<ElFormItem label="调用通道"><ElInput v-model="editingLauncher.config.channel" placeholder="API" /></ElFormItem
						><ElFormItem label="允许调用方"
							><ElInput v-model="editingLauncher.config.caller" placeholder="ops-console"
						/></ElFormItem>
					</div>
					<ElFormItem label="并发策略"
						><div class="scenario-segmented">
							<button
								type="button"
								:class="{ active: editingLauncher.config.concurrency !== 'ALLOW' }"
								@click="editingLauncher.config.concurrency = 'REJECT'"
							>
								拒绝本次</button
							><button
								type="button"
								:class="{ active: editingLauncher.config.concurrency === 'ALLOW' }"
								@click="editingLauncher.config.concurrency = 'ALLOW'"
							>
								允许并发
							</button>
						</div></ElFormItem
					>
				</template>
				<template v-else-if="editingLauncher.type === 'EVENT'">
					<div class="scenario-dialog-section-title">事件约束</div>
					<div class="scenario-form-grid two">
						<ElFormItem label="事件类型"
							><ElInput v-model="editingLauncher.config.eventType" placeholder="ALERT_STATUS_CHANGED" /></ElFormItem
						><ElFormItem label="并发策略"
							><ElSelect v-model="editingLauncher.config.concurrency" class="scenario-full-control"
								><ElOption label="拒绝本次" value="REJECT" /><ElOption label="允许并发" value="ALLOW" /></ElSelect
						></ElFormItem>
					</div>
					<div class="scenario-form-grid two">
						<ElFormItem label="原状态"><ElInput v-model="editingLauncher.config.fromStatus" placeholder="OPEN" /></ElFormItem
						><ElFormItem label="目标状态"><ElInput v-model="editingLauncher.config.toStatus" placeholder="CLOSED" /></ElFormItem>
					</div>
				</template>
				<div v-else class="scenario-manual-entry-note">
					<strong>人工发起</strong><span>由使用者选择对象后主动运行，输入契约决定对象和上下文的合法性。</span>
				</div>
			</ElForm>
			<template #footer
				><ElButton
					v-if="editingExistingId"
					text
					type="danger"
					@click="
						removeLauncher(editingExistingId);
						dialogVisible = false;
					"
					>删除入口</ElButton
				><ElButton @click="dialogVisible = false">取消</ElButton
				><ElButton type="primary" @click="saveConfig">保存入口配置</ElButton></template
			>
		</ElDialog>

		<ElDialog v-model="testDialogVisible" title="模拟启动" width="560px" destroy-on-close>
			<ElForm v-if="testingLauncher" label-position="top">
				<div class="scenario-test-entry-summary">
					<span class="scenario-launcher-card-icon">{{ typeMeta(testingLauncher.type).icon }}</span>
					<div>
						<strong>{{ testingLauncher.name }}</strong
						><span>{{ conditionSummary(testingLauncher) }}</span>
					</div>
				</div>
				<template v-if="testingLauncher.type === 'INVOCATION'"
					><ElFormItem label="业务操作键"
						><ElInput v-model="testForm.operationKey" placeholder="同键请求会返回原运行"
					/></ElFormItem>
					<div class="scenario-field-help">调用入口仅在设计预览中模拟受理，不会连接外部调用方。</div></template
				>
				<template v-else-if="testingLauncher.type === 'EVENT'"
					><ElFormItem label="事件类型"><ElInput v-model="testForm.eventType" /></ElFormItem>
					<div class="scenario-form-grid two">
						<ElFormItem label="原状态"><ElInput v-model="testForm.fromStatus" /></ElFormItem
						><ElFormItem label="目标状态"><ElInput v-model="testForm.toStatus" /></ElFormItem></div
				></template>
				<template v-else-if="testingLauncher.type === 'SCHEDULE'"
					><ElFormItem label="计划时间"
						><ElSelect v-model="testForm.plannedSlot" class="scenario-full-control"
							><ElOption v-for="slot in schedulePreviewFor(testingLauncher)" :key="slot" :label="slot" :value="slot" /></ElSelect
					></ElFormItem>
					<div class="scenario-test-checkboxes">
						<label><input v-model="testForm.missed" type="checkbox" />模拟错过计划时间</label
						><label><input v-model="testForm.empty" type="checkbox" />模拟查询为空</label>
					</div></template
				>
				<div v-else class="scenario-field-help">人工入口将按照当前输入契约受理对象。</div>
			</ElForm>
			<template #footer
				><ElButton @click="testDialogVisible = false">取消</ElButton
				><ElButton type="primary" @click="runSimulation">记录模拟结果</ElButton></template
			>
		</ElDialog>
	</div>
</template>

<script setup lang="ts">
import { computed, reactive, ref, toRaw, watch } from "vue";
import {
	ElButton,
	ElDatePicker,
	ElDialog,
	ElEmpty,
	ElForm,
	ElFormItem,
	ElInput,
	ElInputNumber,
	ElMessage,
	ElOption,
	ElSelect,
	ElSwitch,
	ElTable,
	ElTableColumn,
	ElTag,
	ElTimePicker
} from "element-plus";

import { newId } from "./model";
import type {
	LauncherType,
	ScenarioDefinition,
	ScenarioLaunchRecord,
	ScenarioLauncher,
	ScenarioLauncherConfig,
	ScenarioRelease
} from "./types";

const props = defineProps<{ definition: ScenarioDefinition; modelValue: ScenarioLauncher[]; releases: ScenarioRelease[] }>();
const emit = defineEmits<{ "update:modelValue": [value: ScenarioLauncher[]]; change: [] }>();

const localLaunchers = ref<ScenarioLauncher[]>([]);
const dialogVisible = ref(false);
const editingLauncher = ref<ScenarioLauncher>();
const editingExistingId = ref("");
const testDialogVisible = ref(false);
const testingLauncher = ref<ScenarioLauncher>();
const launchRecords = ref<ScenarioLaunchRecord[]>([]);
const weekdays = [
	{ value: "1", label: "一" },
	{ value: "2", label: "二" },
	{ value: "3", label: "三" },
	{ value: "4", label: "四" },
	{ value: "5", label: "五" },
	{ value: "6", label: "六" },
	{ value: "7", label: "日" }
];
const testForm = reactive({
	operationKey: `op-${Date.now()}`,
	eventType: "ALERT_STATUS_CHANGED",
	fromStatus: "OPEN",
	toStatus: "CLOSED",
	plannedSlot: "",
	missed: false,
	empty: false
});
const launchTypeCards = [
	{ type: "MANUAL" as LauncherType, label: "人工发起", description: "选择对象，主动运行", icon: "↗" },
	{ type: "INVOCATION" as LauncherType, label: "调用启动", description: "系统或 Agent 请求执行", icon: "⇄" },
	{ type: "EVENT" as LauncherType, label: "事件触发", description: "事件到达或状态发生转换", icon: "◉" },
	{ type: "SCHEDULE" as LauncherType, label: "定时触发", description: "按执行计划形成运行输入", icon: "◷" }
];

const enabledCount = computed(() => localLaunchers.value.filter(item => item.enabled).length);
const dialogTitle = computed(() =>
	editingLauncher.value
		? `${editingExistingId.value ? "编辑" : "新增"}${typeMeta(editingLauncher.value.type).label}入口`
		: "入口配置"
);
const objectInputs = computed(() => props.definition.inputs.filter(item => item.kind === "OBJECT"));
const objectInputSummary = computed(() =>
	objectInputs.value.length
		? objectInputs.value.map(item => `${item.name}（${item.key}）${item.max ? `，最多 ${item.max} 个` : ""}`).join("、")
		: "当前场景没有对象集合输入，请在输入契约中添加对象输入。"
);
const schedulePreview = computed(() =>
	editingLauncher.value?.type === "SCHEDULE" ? schedulePreviewFor(editingLauncher.value) : []
);

watch(
	() => props.modelValue,
	value => {
		localLaunchers.value = structuredClone(toRaw(value || []));
	},
	{ immediate: true, deep: true }
);

function typeMeta(type: string) {
	return launchTypeCards.find(item => item.type === type) || { type, label: "其他入口", description: "类型化输入", icon: "•" };
}
function dateString(date: Date) {
	return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}
function defaultScheduleConfig(): ScenarioLauncherConfig {
	return {
		releaseRevision: "choose",
		executionMode: "REPEAT",
		repeatRule: "DAILY",
		frequency: "DAILY",
		startDate: dateString(new Date()),
		endDate: "",
		at: "09:00",
		timezone: "Asia/Shanghai",
		timeZone: "Asia/Shanghai",
		weekdays: "1,2,3,4,5",
		monthDay: 1,
		intervalValue: 5,
		intervalUnit: "MINUTES",
		inputMode: "QUERY",
		query: "status = OPEN",
		missed: "SKIP",
		concurrency: "REJECT"
	};
}
function defaultConfig(type: LauncherType): ScenarioLauncherConfig {
	if (type === "SCHEDULE") return defaultScheduleConfig();
	if (type === "INVOCATION") return { releaseRevision: "choose", channel: "API", caller: "ops-console", concurrency: "REJECT" };
	if (type === "EVENT")
		return {
			releaseRevision: "choose",
			eventType: "ALERT_STATUS_CHANGED",
			fromStatus: "OPEN",
			toStatus: "CLOSED",
			concurrency: "REJECT"
		};
	return { releaseRevision: "choose" };
}
function createLauncher(type: LauncherType) {
	editingExistingId.value = "";
	editingLauncher.value = {
		launcherId: newId("LAUNCH"),
		type,
		name: type === "MANUAL" ? "人工研判" : typeMeta(type).label,
		enabled: type === "MANUAL",
		config: defaultConfig(type)
	};
	dialogVisible.value = true;
}
function openConfig(launcher: ScenarioLauncher) {
	editingExistingId.value = launcher.launcherId;
	const copy = structuredClone(toRaw(launcher));
	editingLauncher.value = {
		...copy,
		config: {
			...defaultConfig(launcher.type as LauncherType),
			...copy.config,
			timezone: copy.config.timezone || copy.config.timeZone || "Asia/Shanghai"
		}
	};
	dialogVisible.value = true;
}
function commit() {
	emit("update:modelValue", structuredClone(toRaw(localLaunchers.value)));
	emit("change");
}
function saveConfig() {
	if (!editingLauncher.value || !editingLauncher.value.name.trim()) {
		ElMessage.warning("请填写入口名称");
		return;
	}
	const item = structuredClone(toRaw(editingLauncher.value));
	if (item.type === "SCHEDULE") {
		item.config = {
			...defaultScheduleConfig(),
			...item.config,
			timeZone: item.config.timezone || item.config.timeZone || "Asia/Shanghai"
		};
	}
	if (editingExistingId.value) {
		const index = localLaunchers.value.findIndex(item => item.launcherId === editingExistingId.value);
		if (index >= 0) localLaunchers.value[index] = item;
	} else localLaunchers.value.push(item);
	commit();
	dialogVisible.value = false;
	ElMessage.success("入口配置已更新");
}
function removeLauncher(launcherId: string) {
	const index = localLaunchers.value.findIndex(item => item.launcherId === launcherId);
	if (index < 0) return;
	localLaunchers.value.splice(index, 1);
	commit();
}
function isWeekdaySelected(value: string) {
	return String(editingLauncher.value?.config.weekdays || "1,2,3,4,5")
		.split(",")
		.includes(value);
}
function toggleWeekday(value: string) {
	if (!editingLauncher.value) return;
	const current = String(editingLauncher.value.config.weekdays || "")
		.split(",")
		.filter(Boolean);
	editingLauncher.value.config.weekdays = (current.includes(value) ? current.filter(item => item !== value) : [...current, value])
		.sort()
		.join(",");
}
function scheduleRule(config: ScenarioLauncherConfig) {
	return config.executionMode === "ONCE"
		? "单次执行"
		: ({ DAILY: "每天", WEEKLY: "每周", MONTHLY: "每月", INTERVAL: "固定间隔" } as Record<string, string>)[
				String(config.repeatRule || config.frequency || "DAILY")
			] || "重复执行";
}
function scheduleSummary(launcher: ScenarioLauncher) {
	const config = launcher.config;
	const date = config.startDate || "未设置开始日期";
	const time = config.at || "未设置时间";
	return `${scheduleRule(config)} · ${date} ${time} · ${config.timezone || config.timeZone || "Asia/Shanghai"}`;
}
function conditionSummary(launcher: ScenarioLauncher) {
	const config = launcher.config;
	if (launcher.type === "MANUAL") return "用户选择对象后主动运行";
	if (launcher.type === "INVOCATION") return `${config.channel || "API"} · 允许调用方 ${config.caller || "未配置"} · 异步受理`;
	if (launcher.type === "EVENT")
		return `${config.eventType || "事件到达"} · ${config.fromStatus || "任意"} → ${config.toStatus || "任意"}`;
	return `${scheduleSummary(launcher)} · 查询对象后形成运行输入`;
}
function versionSummary(launcher: ScenarioLauncher) {
	const revision = launcher.config.releaseRevision;
	return typeof revision === "number" ? `发布版本 r${revision}` : "待绑定已发布版本";
}
function parseDateTime(date: string, at: string) {
	const value = new Date(`${date || dateString(new Date())}T${at || "09:00"}:00`);
	return Number.isNaN(value.getTime()) ? undefined : value;
}
function schedulePreviewFor(launcher: ScenarioLauncher) {
	const config = launcher.config;
	const start = parseDateTime(String(config.startDate || dateString(new Date())), String(config.at || "09:00"));
	if (!start) return [];
	if (config.executionMode === "ONCE") return [formatPreviewTime(start)];
	const rule = String(config.repeatRule || config.frequency || "DAILY");
	const result: string[] = [];
	const end = config.endDate ? new Date(`${config.endDate}T23:59:59`) : undefined;
	if (rule === "INTERVAL") {
		const unit = String(config.intervalUnit || "MINUTES");
		const amount =
			Number(config.intervalValue || 5) * (unit === "HOURS" ? 60 * 60 * 1000 : unit === "DAYS" ? 24 * 60 * 60 * 1000 : 60 * 1000);
		for (
			let cursor = start;
			result.length < 3 && cursor.getTime() <= start.getTime() + 365 * 24 * 60 * 60 * 1000;
			cursor = new Date(cursor.getTime() + amount)
		) {
			if (end && cursor > end) break;
			result.push(formatPreviewTime(cursor));
		}
		return result;
	}
	const selectedWeekdays = String(config.weekdays || "1,2,3,4,5")
		.split(",")
		.filter(Boolean);
	for (let offset = 0; result.length < 3 && offset < 370; offset += 1) {
		const cursor = new Date(start.getTime() + offset * 24 * 60 * 60 * 1000);
		if (end && cursor > end) break;
		const weekday = String(cursor.getDay() === 0 ? 7 : cursor.getDay());
		const matches =
			rule === "DAILY" ||
			(rule === "WEEKLY" && selectedWeekdays.includes(weekday)) ||
			(rule === "MONTHLY" && cursor.getDate() === Number(config.monthDay || 1));
		if (matches) result.push(formatPreviewTime(cursor));
	}
	return result;
}
function formatPreviewTime(value: Date) {
	return new Intl.DateTimeFormat("zh-CN", {
		month: "2-digit",
		day: "2-digit",
		weekday: "short",
		hour: "2-digit",
		minute: "2-digit",
		hour12: false
	}).format(value);
}
function openTest(launcher: ScenarioLauncher) {
	testingLauncher.value = structuredClone(toRaw(launcher));
	testForm.operationKey = `op-${Date.now()}`;
	testForm.eventType = String(launcher.config.eventType || "ALERT_STATUS_CHANGED");
	testForm.fromStatus = String(launcher.config.fromStatus || "OPEN");
	testForm.toStatus = String(launcher.config.toStatus || "CLOSED");
	testForm.plannedSlot = schedulePreviewFor(launcher)[0] || "";
	testForm.missed = false;
	testForm.empty = false;
	testDialogVisible.value = true;
}
function runSimulation() {
	const launcher = testingLauncher.value;
	if (!launcher) return;
	let status: ScenarioLaunchRecord["status"] = "ACCEPTED";
	let message = "信号已受理，形成新的场景运行。";
	if (!launcher.enabled) {
		status = "REJECTED";
		message = "入口未启用，未受理本次信号。";
	} else if (launcher.type !== "MANUAL" && typeof launcher.config.releaseRevision !== "number") {
		status = "REJECTED";
		message = "入口尚未绑定已发布版本。";
	} else if (
		launcher.type === "EVENT" &&
		(testForm.eventType !== String(launcher.config.eventType || "") ||
			testForm.fromStatus !== String(launcher.config.fromStatus || "") ||
			testForm.toStatus !== String(launcher.config.toStatus || ""))
	) {
		status = "FILTERED";
		message = "事件内容未匹配入口条件。";
	} else if (
		launcher.type === "INVOCATION" &&
		testForm.operationKey &&
		launchRecords.value.some(record => record.launcherId === launcher.launcherId && record.operationKey === testForm.operationKey)
	) {
		status = "DUPLICATE";
		message = "同一业务操作键已受理，返回原运行。";
	} else if (launcher.type === "SCHEDULE" && testForm.empty) {
		status = "EMPTY";
		message = "查询没有待处理对象，本轮不创建运行。";
	} else if (launcher.type === "SCHEDULE" && testForm.missed) {
		status = "SKIPPED";
		message = "模拟错过计划时间，按规则跳过，不执行补跑。";
	} else if (launcher.type === "SCHEDULE") message = `${testForm.plannedSlot || "计划时间"} 已形成运行输入。`;
	const previous = launchRecords.value.find(
		record => record.launcherId === launcher.launcherId && record.operationKey === testForm.operationKey
	);
	launchRecords.value = [
		{
			recordId: newId("LAUNCH-TEST"),
			launcherId: launcher.launcherId,
			launcherName: launcher.name,
			type: launcher.type as LauncherType,
			status,
			message,
			createdAt: new Date().toISOString(),
			runId: status === "ACCEPTED" ? newId("RUN") : status === "DUPLICATE" ? previous?.runId : undefined,
			operationKey: launcher.type === "INVOCATION" ? testForm.operationKey : undefined
		},
		...launchRecords.value
	].slice(0, 12);
	testDialogVisible.value = false;
	ElMessage.success("已记录模拟启动结果");
}
function formatTime(value: string) {
	return new Intl.DateTimeFormat("zh-CN", { dateStyle: "short", timeStyle: "short", timeZone: "Asia/Shanghai" }).format(
		new Date(value)
	);
}
function recordStatusLabel(status: ScenarioLaunchRecord["status"]) {
	return (
		{
			ACCEPTED: "已受理",
			DUPLICATE: "重复信号",
			CONFLICT: "内容冲突",
			FILTERED: "未匹配",
			SKIPPED: "已跳过",
			EMPTY: "无待处理对象",
			REJECTED: "已拒绝"
		} as Record<string, string>
	)[status];
}
function recordTagType(status: ScenarioLaunchRecord["status"]) {
	return status === "ACCEPTED" ? "success" : status === "REJECTED" || status === "CONFLICT" ? "danger" : "warning";
}
</script>
