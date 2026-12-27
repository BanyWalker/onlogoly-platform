<template>
	<ElForm label-position="top" :disabled="!writable">
		<template v-if="tab === 'basic'">
			<div class="form-grid">
				<ElFormItem label="名称"><ElInput v-model="model.meta.name" placeholder="规则名称" /></ElFormItem>
				<ElFormItem label="业务标识"><ElInput v-model="model.meta.id" placeholder="如 RULE-ALERT-CORRELATION" /></ElFormItem>
				<ElFormItem v-if="kind === 'RULE'" label="规则类型"
					><ElSelect :model-value="model.category" @update:model-value="changeCategory"
						><ElOption v-for="(label, key) in categories" :key="key" :label="label" :value="key" /></ElSelect
				></ElFormItem>
				<ElFormItem label="所属领域"
					><DomainSelect v-model="model.meta.domainId" :bindings="catalog.domains" clearable aria-label="所属领域"
				/></ElFormItem>
			</div>
			<p v-if="kind === 'RULE'" class="muted">{{ categoryHelp[model.category] }}</p>
			<ElFormItem label="业务说明"
				><ElInput v-model="model.meta.description" type="textarea" :rows="4" placeholder="说明这条规则解决的业务问题"
			/></ElFormItem>
			<div class="section-heading"><h3>执行与复核约定</h3></div>
			<p class="muted">以下约定随定义保存。发布只固定版本，静态检查不会求值或阻断实际操作。</p>
			<div class="form-grid">
				<ElFormItem label="维护责任人"><ElInput v-model="model.meta.owner" placeholder="团队或责任人" /></ElFormItem>
				<ElFormItem label="检查阶段">
					<ElSelect v-model="model.meta.checkStage" clearable>
						<ElOption v-for="stage in ['创建', '补全', '分析', '发布', '动作前', '状态转换前']" :key="stage" :value="stage" />
					</ElSelect>
				</ElFormItem>
				<ElFormItem label="执行位置"
					><ElInput v-model="model.meta.executionSite" placeholder="服务、流程节点或人工复核岗位"
				/></ElFormItem>
				<ElFormItem label="违反时的处理">
					<ElSelect v-model="model.meta.severity" clearable>
						<ElOption v-for="level in ['阻断', '警告', '提示']" :key="level" :value="level" />
					</ElSelect>
				</ElFormItem>
				<ElFormItem label="信息缺失或冲突"
					><ElInput v-model="model.meta.conflictHandling" type="textarea" placeholder="未知、矛盾证据与待补材料如何处理"
				/></ElFormItem>
				<ElFormItem label="例外与复核"
					><ElInput v-model="model.meta.exceptionHandling" type="textarea" placeholder="谁可批准例外，如何留证与重新检查"
				/></ElFormItem>
			</div>
		</template>
		<template v-if="tab === 'inputs'">
			<div class="section-heading">
				<h3>
					输入声明 <small>{{ model.common.inputs.length }} 项</small>
				</h3>
				<ElButton size="small" type="primary" plain @click="openInput()">＋新增输入</ElButton>
			</div>
			<p class="muted">对象、对象集合及有类型的上下文值可以组合使用，同一对象类型可声明不同角色。</p>
			<ElEmpty v-if="!model.common.inputs.length" description="添加第一项输入" :image-size="65" />
			<div v-for="(input, index) in model.common.inputs" :key="input.inputKey" class="input-card">
				<span class="input-index">{{ index + 1 }}</span>
				<div class="input-description">
					<strong>{{ input.name || "未命名输入" }}</strong
					><code>{{ input.alias }}</code>
					<p>
						{{ input.kind === "OBJECT" ? objectLabel(input) : input.dataType }} ·
						{{ input.mode === "MANY" ? `集合 [${input.min}..${input.max}]` : "单个" }}
					</p>
				</div>
				<ElButton size="small" text @click="openInput(index)">编辑</ElButton
				><ElButton size="small" text type="danger" @click="removeInput(index)">移除</ElButton>
			</div>
			<ElFormItem label="跨领域引用理由（存在跨领域输入时填写）"
				><ElInput v-model="model.common.crossDomainReason" type="textarea" :rows="2"
			/></ElFormItem>
		</template>
		<template v-if="tab === 'logic'">
			<template v-if="model.category === 'Constraint'">
				<div class="form-grid">
					<ElFormItem label="约束对象"
						><ElSelect v-model="config.targetInputKey"
							><ElOption
								v-for="input in model.common.inputs.filter(i => i.kind === 'OBJECT' && i.mode === 'ONE')"
								:key="input.inputKey"
								:value="input.inputKey"
								:label="input.name || input.alias" /></ElSelect></ElFormItem
					><ElFormItem label="约束位置"
						><ElSelect v-model="config.location"><ElOption label="对象整体" value="OBJECT" /></ElSelect
					></ElFormItem>
				</div>
				<div class="section-heading">
					<h3>适用前提</h3>
					<ElSwitch :model-value="!!config.precondition" @update:model-value="config.precondition = $event ? group() : null" />
				</div>
				<ConditionEditor v-if="config.precondition" v-model="config.precondition" :rule="model" :catalog="catalog" />
				<h3>业务断言</h3>
				<ConditionEditor v-if="config.assertion" v-model="config.assertion" :rule="model" :catalog="catalog" />
				<ElFormItem label="违反说明"><ElInput v-model="config.violationDescription" type="textarea" :rows="2" /></ElFormItem>
				<p class="muted">断言满足 → 满足；不满足 → 违反；未知 → 需复核。前提不成立时不适用。</p>
			</template>
			<template v-else-if="['Decision', 'Classification'].includes(model.category)">
				<div v-if="model.category === 'Classification'" class="form-grid">
					<ElFormItem label="类别来源"
						><ElSelect :model-value="config.categorySource?.kind"
							><ElOption label="当前规则自定义类别" value="CUSTOM" /></ElSelect></ElFormItem
					><ElFormItem label="匹配方式"
						><ElSelect v-model="config.policy"
							><ElOption label="单类别 · 首个匹配" value="SINGLE_FIRST" /><ElOption
								label="多类别 · 全部收集"
								value="MULTI" /></ElSelect
					></ElFormItem>
				</div>
				<div class="section-heading">
					<h3>{{ model.category === "Decision" ? "业务结论" : "自定义类别" }}</h3>
					<ElButton size="small" plain @click="addResult">＋新增结果</ElButton>
				</div>
				<div v-for="(result, index) in results" :key="resultKey(result)" class="result-row">
					<ElInput v-model="result.name" placeholder="业务名称" /><ElInput v-model="result.code" placeholder="系统代码" /><ElInput
						v-model="result.meaning"
						placeholder="业务含义"
					/><ElButton text type="danger" @click="removeResult(index)">移除</ElButton>
				</div>
				<div class="section-heading">
					<h3>{{ config.policy === "MULTI" ? "分类条件" : "判断分支" }}</h3>
					<ElButton size="small" type="primary" plain @click="addStep">＋新增分支</ElButton>
				</div>
				<ElEmpty v-if="!config.steps?.length" description="新增分支并配置条件和结果" :image-size="65" />
				<section v-for="(step, index) in config.steps" :key="step.stepId" class="step-card">
					<div class="step-header">
						<span>{{ index + 1 }}</span
						><ElInput v-model="step.name" placeholder="分支名称" /><ElSelect
							v-if="config.policy !== 'MULTI'"
							v-model="step.kind"
							style="width: 105px"
							><ElOption label="普通" value="normal" /><ElOption label="例外" value="exception" /></ElSelect
						><ElButton size="small" text :disabled="index === 0" @click="moveStep(index, -1)">上移</ElButton
						><ElButton size="small" text :disabled="index === (config.steps?.length ?? 0) - 1" @click="moveStep(index, 1)"
							>下移</ElButton
						><ElButton size="small" text type="danger" @click="removeStep(index)">移除</ElButton>
					</div>
					<ConditionEditor v-model="step.when" :rule="model" :catalog="catalog" />
					<div class="step-result">
						<strong>则返回</strong
						><ElSelect v-model="step.resultRef" placeholder="选择业务结果"
							><ElOption
								v-for="result in results"
								:key="resultKey(result)"
								:value="resultKey(result)"
								:label="`${result.name || '未命名'} · ${result.code}`"
						/></ElSelect>
					</div>
				</section>
				<ElFormItem v-if="model.category === 'Decision'" label="全部未命中时"
					><ElSelect v-model="config.defaultRef" placeholder="默认结论"
						><ElOption
							v-for="result in results"
							:key="resultKey(result)"
							:value="resultKey(result)"
							:label="result.name || result.code" /></ElSelect
				></ElFormItem>
				<template v-else
					><ElFormItem label="全部未命中时"
						><ElSelect v-model="config.unmatchedOutcome"
							><ElOption label="未分类" value="UNCLASSIFIED" /><ElOption
								label="使用默认类别"
								value="DEFAULT" /></ElSelect></ElFormItem
					><ElSelect v-if="config.unmatchedOutcome === 'DEFAULT'" v-model="config.defaultCategoryRef" placeholder="选择默认类别"
						><ElOption
							v-for="result in results"
							:key="resultKey(result)"
							:value="resultKey(result)"
							:label="result.name || result.code" /></ElSelect
				></template>
			</template>
			<template v-else-if="model.category === 'Eligibility'">
				<ElAlert title="活动术语目录尚未接入，可先配置并保存资格规则；正式发布需固定术语来源。" :closable="false" type="info" />
				<ElFormItem label="活动术语引用（待接入）"
					><ElInput v-model="config.activityRef" placeholder="保留计划绑定的活动引用"
				/></ElFormItem>
				<h3>准入条件</h3>
				<ConditionEditor v-if="config.admission" v-model="config.admission" :rule="model" :catalog="catalog" />
				<div class="section-heading">
					<h3>排除条件</h3>
					<ElButton size="small" plain @click="config.exclusions?.push(group())">＋新增排除组</ElButton>
				</div>
				<div v-for="(exclusion, index) in config.exclusions" :key="exclusion.nodeId" class="step-card">
					<ConditionEditor
						:model-value="exclusion"
						:rule="model"
						:catalog="catalog"
						@update:model-value="config.exclusions![index] = $event"
					/><ElButton text type="danger" @click="config.exclusions?.splice(index, 1)">移除此排除组</ElButton>
				</div>
				<p class="muted">准入条件满足且所有排除均不成立 → 具备资格；必要条件未知 → 需复核。</p>
			</template>
		</template>
		<template v-if="tab === 'parameters'">
			<div class="section-heading">
				<h3>静态参数</h3>
				<ElButton size="small" type="primary" plain @click="addParameter">＋新增参数</ElButton>
			</div>
			<p class="muted">数值以十进制字符串保存，避免精度损失。参数变化会使原语义签认过期。</p>
			<div v-for="(parameter, index) in model.common.parameters" :key="parameter.parameterKey" class="step-card">
				<div class="form-grid">
					<ElFormItem label="名称"><ElInput v-model="parameter.name" /></ElFormItem
					><ElFormItem label="类型"
						><ElSelect v-model="parameter.dataType"
							><ElOption v-for="type in scalarTypes" :key="type" :value="type" :label="type" /></ElSelect></ElFormItem
					><ElFormItem label="取值方式"
						><ElSelect v-model="parameter.mode"
							><ElOption label="固定值" value="FIXED" /><ElOption
								label="外部值约束"
								value="PROVIDER_CONSTRAINT" /></ElSelect></ElFormItem
					><ElFormItem label="单位"><ElInput v-model="parameter.unit" placeholder="如 s、ms、min" /></ElFormItem
					><ElFormItem v-if="parameter.mode === 'FIXED'" label="固定值"
						><ElSelect v-if="parameter.dataType === 'Boolean'" v-model="parameter.value"
							><ElOption label="true" :value="true" /><ElOption label="false" :value="false" /></ElSelect
						><ElInput
							v-else
							:model-value="String(parameter.value ?? '')"
							@update:model-value="parameter.value = $event" /></ElFormItem
					><ElFormItem label="最小值"><ElInput v-model="parameter.min" /></ElFormItem
					><ElFormItem label="最大值"><ElInput v-model="parameter.max" /></ElFormItem
					><ElFormItem label="业务含义"><ElInput v-model="parameter.meaning" /></ElFormItem>
				</div>
				<ElFormItem label="固定版本依据"
					><ElSelect
						:model-value="parameter.evidenceRefs.map(r => `${r.evidenceKey}:${r.evidenceRevision}`)"
						multiple
						placeholder="先在案例与复核中登记依据"
						@update:model-value="parameter.evidenceRefs = decodeEvidence($event)"
						><ElOption
							v-for="e in evidence"
							:key="e.evidenceKey"
							:value="`${e.evidenceKey}:${e.revision}`"
							:label="`${e.payload.title || '未命名依据'} · v${e.revision}`" /></ElSelect
				></ElFormItem>
				<ElButton text type="danger" @click="model.common.parameters.splice(index, 1)">移除参数</ElButton>
			</div>
			<ElFormItem label="未知值策略"
				><ElSelect v-model="model.common.unknownPolicy"><ElOption label="三值逻辑 TRI_STATE_V1" value="TRI_STATE_V1" /></ElSelect
			></ElFormItem>
		</template>
		<template v-if="tab === 'members'">
			<ElFormItem label="组织方式"
				><ElSelect v-model="model.compositionType"
					><ElOption label="无序规则集" value="UNORDERED" /><ElOption label="有序规则集" value="ORDERED" /></ElSelect
			></ElFormItem>
			<ElFormItem label="固定发布成员"
				><ElSelect
					:model-value="model.members?.map(m => `${m.resourceKey}:${m.releaseRevision}`)"
					multiple
					filterable
					placeholder="选择规则及其固定发布版本"
					@update:model-value="setMembers"
					><ElOption
						v-for="p in catalog.publications.filter(p => p.resourceKind === 'RULE')"
						:key="`${p.resourceKey}:${p.releaseRevision}`"
						:value="`${p.resourceKey}:${p.releaseRevision}`"
						:label="`${p.meta.name} · r${p.releaseRevision}`" /></ElSelect
			></ElFormItem>
			<p class="muted">规则集只组织固定版本的规则。执行次序边可在原文中配置，不合并业务结果。</p>
			<ElFormItem label="冲突说明"
				><ElInput
					:model-value="String(model.conflictNotes ?? '')"
					type="textarea"
					:rows="3"
					@update:model-value="model.conflictNotes = $event"
			/></ElFormItem>
		</template>
	</ElForm>
	<ElDialog
		v-model="inputVisible"
		class="rule-dialog"
		title="输入声明"
		width="600px"
		:close-on-click-modal="false"
		append-to-body
	>
		<ElForm v-if="inputDraft" label-position="top"
			><div class="form-grid">
				<ElFormItem label="名称"><ElInput v-model="inputDraft.name" /></ElFormItem
				><ElFormItem label="别名"><ElInput v-model="inputDraft.alias" placeholder="如 sourceAlert" /></ElFormItem
				><ElFormItem label="种类"
					><ElSelect v-model="inputDraft.kind"
						><ElOption label="对象定义" value="OBJECT" /><ElOption label="有类型上下文值" value="VALUE" /></ElSelect
				></ElFormItem>
				<ElFormItem v-if="inputDraft.kind === 'OBJECT'" label="对象及固定版本"
					><ElSelect
						:model-value="inputDraft.typeRef ? `${inputDraft.typeRef.ownerKey}:${inputDraft.typeRef.ownerRevision}` : ''"
						filterable
						@update:model-value="setInputObject"
						><ElOption
							v-for="object in catalog.objects"
							:key="`${object.elementKey}:${object.revision}`"
							:value="`${object.elementKey}:${object.revision}`"
							:label="`${object.name} · r${object.revision}${object.historical ? '（历史）' : ''}`" /></ElSelect></ElFormItem
				><ElFormItem v-else label="类型"
					><ElSelect v-model="inputDraft.dataType"
						><ElOption v-for="type in scalarTypes" :key="type" :value="type" :label="type" /></ElSelect></ElFormItem
				><ElFormItem v-if="inputDraft.kind === 'OBJECT'" label="形态"
					><ElSelect v-model="inputDraft.mode"
						><ElOption label="单个" value="ONE" /><ElOption label="集合" value="MANY" /></ElSelect></ElFormItem
				><ElFormItem label="最小数量"><ElInputNumber v-model="inputDraft.min" :min="0" :controls="false" /></ElFormItem
				><ElFormItem label="最大数量（N表示无限）"
					><ElInput
						:model-value="String(inputDraft.max)"
						@update:model-value="inputDraft.max = $event === 'N' ? 'N' : Number($event)" /></ElFormItem
				><ElFormItem v-if="inputDraft.kind === 'VALUE'" label="单位"><ElInput v-model="inputDraft.unit" /></ElFormItem></div
		></ElForm>
		<template #footer
			><ElButton @click="inputVisible = false">取消</ElButton
			><ElButton type="primary" @click="applyInput">应用到当前草稿</ElButton></template
		>
	</ElDialog>
</template>

<script setup lang="ts">
import DomainSelect from "@/components/domain/DomainSelect.vue";
import { computed, ref } from "vue";
import {
	ElAlert,
	ElButton,
	ElDialog,
	ElEmpty,
	ElForm,
	ElFormItem,
	ElInput,
	ElInputNumber,
	ElOption,
	ElSelect,
	ElSwitch,
	ElMessageBox
} from "element-plus";
import ConditionEditor from "./ConditionEditor.vue";
import type { Catalog, RulePayload, InputDefinition, Evidence, ResultDefinition } from "../types";
import { categories, categoryHelp, blankConfig, group, uid } from "../model";
const model = defineModel<RulePayload>({ required: true });
const props = defineProps<{ tab: string; kind: string; writable: boolean; catalog: Catalog; evidence: Evidence[] }>();
const config = computed(() => model.value.categoryConfig);
const results = computed(() =>
	model.value.category === "Decision" ? (config.value.conclusions ?? []) : (config.value.customCategories ?? [])
);
const scalarTypes = ["String", "Integer", "Decimal", "Boolean", "Date", "DateTime"];
const inputVisible = ref(false),
	inputIndex = ref(-1),
	inputDraft = ref<InputDefinition>();
function changeCategory(category: string) {
	const previous = model.value.category;
	model.value.conversionStash ??= {};
	model.value.conversionStash[previous] = model.value.categoryConfig;
	model.value.category = category;
	model.value.categoryConfig = model.value.conversionStash[category] ?? blankConfig(category);
}
function resultKey(result: ResultDefinition) {
	return result.conclusionKey ?? result.categoryKey ?? "";
}
function addResult() {
	const value = {
		name: "",
		code: "",
		meaning: "",
		[model.value.category === "Decision" ? "conclusionKey" : "categoryKey"]: uid()
	};
	if (model.value.category === "Decision") {
		config.value.conclusions ??= [];
		config.value.conclusions.push(value);
	} else {
		config.value.customCategories ??= [];
		config.value.customCategories.push(value);
	}
}
async function removeResult(index: number) {
	if (await confirm("删除结果后，引用它的分支和案例需要重新选择。")) results.value.splice(index, 1);
}
function addStep() {
	config.value.steps ??= [];
	config.value.steps.push({
		stepId: uid(),
		name: "",
		kind: config.value.policy === "MULTI" ? "category" : "normal",
		when: group(),
		resultRef: ""
	});
}
function moveStep(index: number, delta: number) {
	const steps = config.value.steps!;
	const item = steps.splice(index, 1)[0]!;
	steps.splice(index + delta, 0, item);
}
async function removeStep(index: number) {
	if (await confirm("移除此分支？相关案例覆盖目标需重新核对。")) config.value.steps?.splice(index, 1);
}
async function confirm(message: string) {
	try {
		await ElMessageBox.confirm(message, "确认变更", { confirmButtonText: "确认", cancelButtonText: "取消" });
		return true;
	} catch {
		return false;
	}
}
function openInput(index = -1) {
	inputIndex.value = index;
	inputDraft.value =
		index >= 0
			? JSON.parse(JSON.stringify(model.value.common.inputs[index]))
			: { inputKey: uid(), name: "", alias: "", kind: "OBJECT", mode: "ONE", min: 1, max: 1, dataType: "String", unit: "" };
	inputVisible.value = true;
}
function setInputObject(value: string) {
	const [ownerKey, revision] = value.split(":");
	if (inputDraft.value) inputDraft.value.typeRef = { ownerKey: ownerKey!, ownerRevision: Number(revision) };
}
function applyInput() {
	if (!inputDraft.value) return;
	if (inputDraft.value.kind === "VALUE") {
		inputDraft.value.mode = "ONE";
		inputDraft.value.min = 1;
		inputDraft.value.max = 1;
	}
	if (inputIndex.value >= 0) model.value.common.inputs[inputIndex.value] = inputDraft.value;
	else model.value.common.inputs.push(inputDraft.value);
	inputVisible.value = false;
}
async function removeInput(index: number) {
	if (await confirm("移除输入后，相关条件和案例保留原引用，请重新核对。")) model.value.common.inputs.splice(index, 1);
}
function objectLabel(input: InputDefinition) {
	const object = props.catalog.objects.find(
		o => o.elementKey === input.typeRef?.ownerKey && o.revision === input.typeRef?.ownerRevision
	);
	return object ? `${object.name} · r${object.revision}` : "对象引用待修复";
}
function addParameter() {
	model.value.common.parameters.push({
		parameterKey: uid(),
		name: "",
		meaning: "",
		dataType: "Integer",
		mode: "FIXED",
		value: "",
		unit: "",
		evidenceRefs: []
	});
}
function decodeEvidence(values: string[]) {
	return values.map(v => {
		const [evidenceKey, revision] = v.split(":");
		return { evidenceKey: evidenceKey!, evidenceRevision: Number(revision) };
	});
}
function setMembers(values: string[]) {
	model.value.members = values.map(v => {
		const [resourceKey, releaseRevision] = v.split(":");
		return { resourceKey: resourceKey!, releaseRevision: Number(releaseRevision) };
	});
}
</script>
