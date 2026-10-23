<template>
	<div class="scenario-trial-page">
		<section class="scenario-panel scenario-trial-input-panel">
			<div class="scenario-panel-heading">
				<div>
					<div class="scenario-heading-with-tag">
						<h2>选择输入并发起研判</h2>
						<ElTag size="small" effect="plain">试运行</ElTag>
					</div>
					<p>每个对象使用自己的上下文。合法未知、未提供和非法值分别处理。</p>
				</div>
				<ElButton size="small" @click="loadBoundary">载入 79 / 80 边界示例</ElButton>
			</div>
			<div class="scenario-trial-settings">
				<div class="scenario-trial-setting">
					<span class="scenario-field-label">执行定义</span
					><ElSelect v-model="trialMode" class="scenario-full-control"
						><ElOption label="当前草稿（试运行）" value="TRIAL" /><ElOption
							v-for="release in releases"
							:key="release.releaseRevision"
							:label="`发布版本 r${release.releaseRevision}`"
							:value="String(release.releaseRevision)"
					/></ElSelect>
				</div>
				<div class="scenario-trial-setting">
					<span class="scenario-field-label">业务操作键</span>
					<div class="scenario-key-input">
						<ElInput v-model="operationKey" /><ElButton @click="newOperationKey">新键</ElButton>
					</div>
				</div>
			</div>
			<div class="scenario-field-help scenario-trial-key-help">
				同键同请求返回原运行；有意发起新判断请生成新键。重放使用原运行的事实观测。{{
					trialMode !== "TRIAL" ? "正式运行请从已启用入口受理，当前页只支持草稿试运行。" : ""
				}}
			</div>

			<div v-if="objectInput" class="scenario-object-input-block">
				<div class="scenario-object-input-heading">
					<div>
						<strong>{{ objectInput.name }}</strong
						><span class="scenario-row-meta"
							>{{ objectInput.key }} · {{ objectInput.shape === "MANY" ? "可选择多个对象" : "选择一个对象" }}</span
						>
					</div>
					<ElTag size="small" effect="plain">对象输入</ElTag>
				</div>
				<div class="scenario-object-cards">
					<article
						v-for="object in objectSamples"
						:key="object.ref"
						class="scenario-object-card"
						:class="{ selected: object.selected }"
					>
						<div class="scenario-object-card-head">
							<label class="scenario-object-select"><input v-model="object.selected" type="checkbox" /><span></span></label>
							<div>
								<strong>{{ object.ref }}</strong
								><small>{{ object.name }}</small>
							</div>
							<ElTag v-if="object.selected" size="small" type="success" effect="plain">已选</ElTag>
						</div>
						<div v-if="valueInputs.length" class="scenario-object-fields">
							<div v-for="input in valueInputs" :key="input.key" class="scenario-object-field">
								<label
									>{{ input.name }}<code>{{ input.key }}</code></label
								><ElInput
									v-model="object.values[input.key]"
									size="small"
									:placeholder="input.unknownAllowed ? '可填 UNKNOWN' : `填写${input.dataType || '值'}`"
								/><small>支持 UNKNOWN、未提供；输入 abc 可验证类型非法</small>
							</div>
						</div>
						<div v-else class="scenario-field-help">当前输入契约没有逐对象上下文，可直接选择对象运行。</div>
					</article>
				</div>
			</div>

			<div v-if="valueInputs.length && !objectInput" class="scenario-trial-value-fields">
				<div v-for="input in valueInputs" :key="input.key" class="scenario-trial-value-field">
					<label
						>{{ input.name }}<code>{{ input.key }}</code></label
					><ElInput
						v-model="scalarValues[input.key]"
						:placeholder="input.unknownAllowed ? '可填 UNKNOWN；未提供请留空' : `填写${input.dataType || '值'}`"
					/><small>合法未知、未提供和非法值会分别记录。</small>
				</div>
			</div>
			<ElEmpty v-if="definition && !definition.inputs.length" description="请先在编排设计中添加输入契约" />

			<div class="scenario-trial-reference">
				<div><strong>独立参考预期</strong><span>只用于辅助观察边界，不参与求值。</span></div>
				<p>{{ referenceText }}</p>
			</div>
			<div class="scenario-trial-actions">
				<ElButton type="primary" :disabled="runDisabled" :loading="trialing" @click="executeTrial">冻结输入并试运行</ElButton
				><span v-if="dirty" class="scenario-field-help">请先保存当前草稿，再试运行。</span>
			</div>
		</section>

		<section class="scenario-panel scenario-trial-result-panel">
			<div class="scenario-panel-heading">
				<div>
					<h2>试运行结果</h2>
					<p>结果包含受理运行、输入问题和交付输出。</p>
				</div>
				<ElTag v-if="trialResult" :type="trialResult.run.status === 'COMPLETED' ? 'success' : 'danger'" effect="plain">{{
					trialResult.run.status
				}}</ElTag>
			</div>
			<div v-if="trialResult" class="scenario-trial-result-summary">
				<span>运行 ID</span><code>{{ trialResult.run.runId }}</code
				><span>受理时间</span><span>{{ formatTime(trialResult.run.acceptedAt) }}</span>
			</div>
			<div v-if="trialResult?.inputIssues?.length" class="scenario-trial-issues">
				<ElTag v-for="issue in trialResult.inputIssues" :key="issue" size="small" type="warning" effect="plain">{{
					issue
				}}</ElTag>
			</div>
			<pre v-if="trialResult" class="scenario-json">{{ JSON.stringify(trialResult, null, 2) }}</pre>
			<ElEmpty v-else description="尚未执行试运行" />
		</section>
	</div>
</template>

<script setup lang="ts">
import { computed, reactive, ref, watch } from "vue";
import { ElButton, ElEmpty, ElInput, ElMessage, ElOption, ElSelect, ElTag } from "element-plus";

import type { ScenarioBundle, ScenarioDefinition, ScenarioInput, ScenarioRelease, ScenarioTrialResult } from "./types";

export interface ScenarioTrialRequest {
	input: Record<string, unknown>;
	operationKey: string;
	mode: "TRIAL" | string;
}
interface TrialObject {
	ref: string;
	name: string;
	selected: boolean;
	values: Record<string, string>;
}

const props = defineProps<{
	definition: ScenarioDefinition;
	bundle?: ScenarioBundle;
	releases: ScenarioRelease[];
	dirty: boolean;
	trialResult?: ScenarioTrialResult;
	trialing: boolean;
}>();
const emit = defineEmits<{ run: [request: ScenarioTrialRequest] }>();
const trialMode = ref("TRIAL");
const operationKey = ref(`trial-${Date.now()}`);
const scalarValues = reactive<Record<string, string>>({});
const objectSamples = ref<TrialObject[]>([]);
const objectInput = computed(() => props.definition.inputs.find(item => item.kind === "OBJECT"));
const valueInputs = computed(() => props.definition.inputs.filter(item => item.kind === "VALUE"));
const runDisabled = computed(
	() => props.dirty || !props.bundle || props.trialing || trialMode.value !== "TRIAL" || !props.definition.inputs.length
);
const referenceText = computed(() => {
	const keys = props.definition.inputs.map(item => item.key);
	return keys.includes("maintenance") && keys.includes("severity")
		? "维护=false时：79→常规响应，80→紧急响应。"
		: "按当前场景输入契约填写独立参考预期；预期不会参与规则求值。";
});

watch(() => props.definition.inputs.map(item => item.key).join("|"), initialize, { immediate: true });

function initialize() {
	for (const input of valueInputs.value) if (!(input.key in scalarValues)) scalarValues[input.key] = defaultValue(input);
	const currentKeys = new Set(valueInputs.value.map(item => item.key));
	for (const key of Object.keys(scalarValues)) if (!currentKeys.has(key)) delete scalarValues[key];
	objectSamples.value = [makeObject("OBS-A", "支付服务告警"), makeObject("OBS-B", "订单服务告警")];
}
function defaultValue(input: ScenarioInput) {
	const key = input.key.toLowerCase();
	if (key.includes("maintenance")) return "false";
	if (key.includes("severity")) return "79";
	if (key.includes("environment")) return "production";
	if (key.includes("critical")) return "true";
	return "";
}
function makeObject(ref: string, name: string): TrialObject {
	const values: Record<string, string> = {};
	for (const input of valueInputs.value) values[input.key] = defaultValue(input);
	return { ref, name, selected: true, values };
}
function loadBoundary() {
	for (const input of valueInputs.value) {
		const key = input.key.toLowerCase();
		if (key.includes("severity")) scalarValues[input.key] = "79";
		else if (key.includes("maintenance")) scalarValues[input.key] = "false";
		else if (key.includes("environment")) scalarValues[input.key] = "production";
		else if (key.includes("critical")) scalarValues[input.key] = "true";
	}
	objectSamples.value = objectSamples.value.map((object, index) => ({
		...object,
		selected: true,
		values: Object.fromEntries(
			valueInputs.value.map(input => [
				input.key,
				input.key.toLowerCase().includes("severity") ? (index ? "80" : "79") : defaultValue(input)
			])
		)
	}));
	ElMessage.success("已载入边界示例");
}
function newOperationKey() {
	operationKey.value = `trial-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`;
}
function typedValue(input: ScenarioInput, value: string): unknown {
	if (!value) return "NOT_PROVIDED";
	if (value === "UNKNOWN") return "UNKNOWN";
	if ((input.dataType || "").toLowerCase().includes("int") && /^-?\d+$/.test(value)) return Number(value);
	if ((input.dataType || "").toLowerCase().includes("number") && /^-?\d+(\.\d+)?$/.test(value)) return Number(value);
	return value;
}
function executeTrial() {
	if (runDisabled.value) return;
	const input: Record<string, unknown> = {};
	if (objectInput.value) {
		const selected = objectSamples.value.filter(item => item.selected).map(item => item.ref);
		input[objectInput.value.key] = objectInput.value.shape === "ONE" ? selected[0] || "NOT_PROVIDED" : selected;
		for (const item of valueInputs.value)
			input[item.key] = objectSamples.value
				.filter(object => object.selected)
				.map(object => ({ objectRef: object.ref, value: typedValue(item, object.values[item.key] || "") }));
	} else for (const item of valueInputs.value) input[item.key] = typedValue(item, scalarValues[item.key] || "");
	emit("run", { input, operationKey: operationKey.value, mode: trialMode.value });
}
function formatTime(value: string) {
	return new Intl.DateTimeFormat("zh-CN", { dateStyle: "short", timeStyle: "short", timeZone: "Asia/Shanghai" }).format(
		new Date(value)
	);
}
</script>
