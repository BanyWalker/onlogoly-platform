<template>
	<div class="scenario-trial-page">
		<section class="scenario-panel scenario-trial-input-panel">
			<div class="scenario-panel-heading">
				<div>
					<div class="scenario-heading-with-tag">
						<h2>核对输入契约</h2>
						<ElTag size="small" effect="plain">试运行</ElTag>
					</div>
					<p>按草稿检查输入类型、必填与未知值，不读取真实实例或执行规则。</p>
				</div>
				<ElButton v-if="hasBoundary" size="small" @click="loadBoundary">载入 79 / 80 边界示例</ElButton>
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
				同键同输入返回原检查记录，修改草稿或重新试验时请使用新键。这里只能检查草稿。
			</div>

			<div v-if="objectInput" class="scenario-object-input-block">
				<div class="scenario-object-input-heading">
					<div>
						<strong>{{ objectInput.name }}</strong
						><span class="scenario-row-meta"
							>{{ objectInput.key }} · {{ objectInput.shape === "MANY" ? "可选择多个对象" : "选择一个对象" }}</span
						>
					</div>
					<ElButton v-if="objectInput.shape === 'MANY'" size="small" @click="objectSamples.push(makeObject('', ''))"
						>新增输入行</ElButton
					>
				</div>
				<div class="scenario-object-cards">
					<article
						v-for="(object, i) in objectSamples"
						:key="i"
						class="scenario-object-card"
						:class="{ selected: object.selected }"
					>
						<div class="scenario-object-card-head">
							<label class="scenario-object-select"><input v-model="object.selected" type="checkbox" /><span></span></label>
							<div>
								<ElInput v-model.trim="object.ref" size="small" placeholder="填写业务标识" /><small>{{ object.name }}</small>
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
								/><small>可留空核对缺失项，集合使用 JSON 数组</small>
							</div>
						</div>
						<div v-else class="scenario-field-help">当前输入契约没有逐对象上下文，可直接选择对象运行。</div>
					</article>
				</div>
			</div>

			<div v-if="additionalObjects.length" class="scenario-trial-value-fields">
				<label v-for="item in additionalObjects" :key="item.key"
					>{{ item.name }} · {{ item.key }}
					<ElInput v-model="extraRefs[item.key]" :placeholder="item.shape === 'ONE' ? '业务标识' : '多个业务标识，用逗号分隔'" />
				</label>
			</div>
			<div v-if="valueInputs.length && !objectInput" class="scenario-trial-value-fields">
				<div v-for="input in valueInputs" :key="input.key" class="scenario-trial-value-field">
					<label
						>{{ input.name }}<code>{{ input.key }}</code></label
					><ElInput
						v-model="scalarValues[input.key]"
						:placeholder="input.unknownAllowed ? '可填 UNKNOWN；未提供请留空' : `填写${input.dataType || '值'}`"
					/><small>集合使用 JSON 数组，未提供请留空。</small>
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
					<p>运行完成只表示输入检查结束。没有调用外部服务或写入业务结果。</p>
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
			<ElAlert v-if="trialResult?.outputs?.inputCheckPassed === true" title="输入检查通过" type="success" :closable="false" />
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
const additionalObjects = computed(() => props.definition.inputs.filter(i => i.kind === "OBJECT").slice(1));
const extraRefs = reactive<Record<string, string>>({});
const valueInputs = computed(() => props.definition.inputs.filter(item => item.kind === "VALUE"));
const runDisabled = computed(
	() => props.dirty || !props.bundle || props.trialing || trialMode.value !== "TRIAL" || !props.definition.inputs.length
);
const hasBoundary = computed(
	() => props.definition.inputs.some(i => i.key === "maintenance") && props.definition.inputs.some(i => i.key === "severity")
);
const referenceText = computed(() => {
	const keys = props.definition.inputs.map(item => item.key);
	return keys.includes("maintenance") && keys.includes("severity")
		? "维护=false时：79→常规响应，80→紧急响应。"
		: "按当前场景输入契约填写独立参考预期；预期不会参与规则求值。";
});

watch(() => JSON.stringify(props.definition.inputs), initialize, { immediate: true });

function initialize() {
	for (const input of valueInputs.value) if (!(input.key in scalarValues)) scalarValues[input.key] = "";
	const currentKeys = new Set(valueInputs.value.map(item => item.key));
	for (const key of Object.keys(scalarValues)) if (!currentKeys.has(key)) delete scalarValues[key];
	objectSamples.value = [makeObject("", "")];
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
	for (const input of valueInputs.value) values[input.key] = "";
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
	objectSamples.value = [makeObject("OBS-A", "样例 A"), makeObject("OBS-B", "样例 B")].map((object, index) => ({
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
	if (input.shape === "MANY") {
		try {
			return JSON.parse(value);
		} catch {
			return value;
		}
	}
	if (input.dataType?.toLowerCase() === "boolean" && ["true", "false"].includes(value.toLowerCase()))
		return value.toLowerCase() === "true";
	if (value === "UNKNOWN") return "UNKNOWN";
	if ((input.dataType || "").toLowerCase().includes("int") && /^-?\d+$/.test(value)) return Number(value);
	if (["number", "decimal"].includes((input.dataType || "").toLowerCase()) && /^-?\d+(\.\d+)?$/.test(value)) return Number(value);
	return value;
}
function executeTrial() {
	if (runDisabled.value) return;
	const input: Record<string, unknown> = {};
	if (objectInput.value) {
		const selected = objectSamples.value
			.filter(item => item.selected)
			.map(item => ({
				...Object.fromEntries(valueInputs.value.map(v => [v.key, typedValue(v, item.values[v.key] || "")])),
				objectRef: item.ref
			}));
		input[objectInput.value.key] = objectInput.value.shape === "ONE" ? selected[0] || "NOT_PROVIDED" : selected;
		for (const item of additionalObjects.value) {
			const values = (extraRefs[item.key] ?? "")
				.split(/[,，]/)
				.map(x => x.trim())
				.filter(Boolean)
				.map(objectRef => ({ objectRef }));
			input[item.key] = item.shape === "MANY" ? values : (values[0] ?? "NOT_PROVIDED");
		}
	} else for (const item of valueInputs.value) input[item.key] = typedValue(item, scalarValues[item.key] || "");
	emit("run", { input, operationKey: operationKey.value, mode: trialMode.value });
}
function formatTime(value: string) {
	return new Intl.DateTimeFormat("zh-CN", { dateStyle: "short", timeStyle: "short", timeZone: "Asia/Shanghai" }).format(
		new Date(value)
	);
}
</script>
