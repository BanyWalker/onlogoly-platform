<template>
	<ElTabs v-model="activeTab">
		<ElTabPane label="概要" name="overview">
	<ElForm label-position="top" class="relation-editor">
		<ElAlert v-if="creating" title="选择同一模型中的源对象和一个或多个目标对象。" type="info" :closable="false" show-icon />
		<ElAlert v-if="validationError" :title="validationError" type="error" :closable="false" show-icon />
		<ElFormItem label="关系名称" required>
			<ElInput v-model="draft.name" placeholder="如：支撑、归属、备份于" />
		</ElFormItem>
		<ElFormItem label="业务定义">
			<ElInput v-model="draft.definition" type="textarea" :rows="2" />
		</ElFormItem>
		<div class="endpoint-grid">
			<ElFormItem label="源对象" required>
				<ElSelect v-model="draft.sourceType">
					<ElOption v-for="item in objects" :key="item.id" :label="item.name" :value="item.id" />
				</ElSelect>
			</ElFormItem>
			<ElFormItem label="目标对象" required>
				<ElSelect v-model="targetIds" multiple>
					<ElOption v-for="item in objects" :key="item.id" :label="item.name" :value="item.id" />
				</ElSelect>
			</ElFormItem>
		</div>
		<ElFormItem v-for="end in cardinalityEnds" :key="end.field" :label="end.label" required>
			<ElSelect v-model="end.preset" :aria-label="end.label" placeholder="请选择基数" class="cardinality-select">
				<ElOption v-for="(description, range) in cardinalityDescriptions" :key="range" :label="range" :value="range">
					<span>{{ range }}</span><span class="cardinality-description">{{ description }}</span>
				</ElOption>
				<ElOption value="custom" :label="end.customLabel">自定义范围</ElOption>
			</ElSelect>
			<template v-if="end.preset === 'custom'">
				<div class="custom-range">
					<ElInput v-model="end.inputs.min" inputmode="numeric" :aria-label="end.label + '最小值'" placeholder="最小值">
						<template #prepend>最少</template>
					</ElInput>
					<ElInput
						:model-value="end.inputs.unbounded ? 'N' : end.inputs.max"
						:disabled="end.inputs.unbounded"
						inputmode="numeric"
						:aria-label="end.label + '最大值'"
						placeholder="最大值"
						@update:model-value="end.inputs.max = $event"
					>
						<template #prepend>最多</template>
					</ElInput>
					<ElCheckbox v-model="end.inputs.unbounded" :aria-label="end.label + '无上限'">无上限</ElCheckbox>
				</div>
				<div v-if="end.error" class="range-error" role="alert">{{ end.error }}</div>
			</template>
			<div class="field-hint">{{ end.hint }}</div>
		</ElFormItem>
		<ElFormItem label="关系类型">
			<ElRadioGroup v-model="draft.compositionKind" class="relation-type-options" @change="compositionChanged">
				<ElRadio v-for="kind in relationKinds" :key="kind.value" :value="kind.value" class="relation-type-option">
					<span class="relation-type-label">{{ kind.label }}</span>
					<span class="relation-type-description">{{ kind.description }}</span>
				</ElRadio>
			</ElRadioGroup>
		</ElFormItem>
		<div v-if="draft.compositionKind !== 'Association'" class="whole-part-block">
			<div class="endpoint-grid">
				<ElFormItem label="整体端名称" required>
					<ElInput v-model="wholePart.wholeEnd" placeholder="例如：拥有" />
				</ElFormItem>
				<ElFormItem label="部分端名称" required>
					<ElInput v-model="wholePart.partEnd" placeholder="例如：包含" />
				</ElFormItem>
			</div>
			<ElCheckbox v-model="wholePart.partIndependent">部分可独立存在</ElCheckbox>
		</div>
	</ElForm>
		</ElTabPane>
		<ElTabPane label="关系属性" name="attributes">
			<BindPlan v-if="!creating && draft.id" :position="{target:'relation',typeId:draft.id,attributeId:''}" />
			<p class="field-hint">定义这类关系需要记录的信息，例如任职关系中的职务、开始日期和结束日期。</p>
			<template v-if="!draft.recordSchema">
				<ElButton type="primary" plain @click="enableRecords">启用关系属性</ElButton>
				<p class="field-hint">启用后默认允许相同两个对象之间保存多条关系记录，可在本页调整。</p>
			</template>
			<template v-else>
				<ElForm label-position="top" class="relation-editor">
					<ElFormItem label="相同两个对象之间的关系数量">
						<ElSelect v-model="recordMaximum">
							<ElOption label="最多一条" :value="1" />
							<ElOption v-if="typeof recordMaximum === 'number' && recordMaximum > 1" :label="'最多 ' + recordMaximum + ' 条'" :value="recordMaximum" />
							<ElOption label="允许多条" value="N" />
						</ElSelect>
						<div class="field-hint">同一关系下，允许为同一个源对象和目标对象保存的记录数。</div>
					</ElFormItem>
				</ElForm>
				<p class="field-hint">选择“允许多条”后，同一关系、同一源对象和目标对象的记录在实例画布中显示为一条线；点击可查看各条记录。不同对象之间的关系分别显示。</p>
				<AttributesEditor v-if="recordOwner" ref="attributesEditor" :object="recordOwner" :objects="objects" :relations="[]" owner-kind="relation" />
			</template>
		</ElTabPane>
	<ElTabPane v-if="!creating && draft.id" label="指标" name="metrics">
		<MetricSlot v-if="activeTab === 'metrics'" :type-id="draft.id" />
		<p v-if="activeTab === 'metrics'" class="metric-tab-hint">指标在此单独保存，关闭抽屉后仍然保留。</p>
	</ElTabPane>
	</ElTabs>
</template>

<script setup lang="ts">
import MetricSlot from "@/modules/metrics/MetricSlot.vue";
import BindPlan from "@/modules/temporal/BindPlan.vue";
import { computed, reactive, ref, watch } from "vue";
import { cardinalityText } from "../../types";
import type { Cardinality, CompositionKind, GraphObject, ObjectTypeDetail, RelationDetail } from "../../types";
import AttributesEditor from "./AttributesEditor.vue";

const props = defineProps<{ relation: Partial<RelationDetail>; objects: GraphObject[]; creating: boolean }>();
const draft = props.relation;
const activeTab = ref("overview");
const attributesEditor = ref<InstanceType<typeof AttributesEditor>>();
function enableRecords() {
	draft.recordSchema = { attributes: [], identitySpec: { attributes: [], mode: "SINGLE" } };
	draft.recordPolicy = { maxRecordsPerPair: "N" };
}
const recordMaximum = computed({ get: () => draft.recordPolicy?.maxRecordsPerPair ?? "N", set: value => { draft.recordPolicy = { maxRecordsPerPair: value }; } });
const recordOwner = computed<Pick<ObjectTypeDetail, "id" | "attributes" | "identitySpec"> | null>(() => {
	if (!draft.recordSchema) return null;
	const schema = draft.recordSchema;
	schema.identitySpec ??= { attributes: [], mode: "SINGLE" };
	return {
		id: draft.id ?? "relation-record",
		get attributes() { return schema.attributes; }, set attributes(value) { schema.attributes = value; },
		get identitySpec() { return schema.identitySpec!; }, set identitySpec(value) { schema.identitySpec = value; }
	};
});
const validationError = ref("");
watch(
	() => draft.id,
	() => {
		validationError.value = "";
	}
);
const relationKinds: { value: CompositionKind; label: string; description: string }[] = [
	{ value: "Association", label: "关联", description: "对象之间存在业务联系，各自独立，没有整体与部分的从属关系。" },
	{ value: "Aggregation", label: "聚合", description: "整体由部分构成，部分可以脱离整体独立存在。" },
	{ value: "Composition", label: "组合", description: "整体由部分构成，部分依赖整体，不能脱离整体独立存在。" }
];
const cardinalityDescriptions = {
	"1..1": "必须关联 1 个",
	"1..N": "至少关联 1 个",
	"0..1": "可以不关联，最多关联 1 个",
	"0..N": "可以不关联，也可以关联多个"
};
// The model package importer uses signed 32-bit integers.
const maxCount = 2_147_483_647;
function countError(text: string, name: string) {
	if (!/^\d+$/.test(text)) return `${name}须为非负整数`;
	return Number(text) > maxCount ? `${name}不能超过 ${maxCount}` : "";
}

function boundsFor(field: "sourceCardinality" | "targetCardinality", label: string, hint: string) {
	const inputs = reactive({ min: "", max: "", unbounded: false });
	const custom = ref(false);
	const error = computed(() => {
		if (!custom.value) return "";
		const minError = countError(inputs.min, "最小值");
		if (minError || inputs.unbounded) return minError;
		if (!inputs.max) return "最大值不能为空，请填写上限或勾选无上限";
		const maxError = countError(inputs.max, "最大值");
		if (maxError) return maxError;
		return Number(inputs.max) < Number(inputs.min) ? "最大值不能小于最小值" : "";
	});
	function load(bounds: Cardinality | undefined) {
		custom.value = false;
		inputs.min = String(bounds?.min ?? "");
		inputs.max = bounds?.max === "N" ? "" : String(bounds?.max ?? "");
		inputs.unbounded = bounds?.max === "N";
		custom.value = !!bounds && !Object.hasOwn(cardinalityDescriptions, cardinalityText(bounds));
		validationError.value = "";
	}
	// Reload external replacements (save/undo), but keep the inputs open while typing through a preset.
	let lastEdit: Cardinality | undefined;
	watch(
		() => draft[field],
		bounds => {
			if (bounds !== lastEdit) load(bounds);
		},
		{ immediate: true }
	);
	watch(
		inputs,
		() => {
			if (!custom.value) return;
			draft[field] = error.value ? undefined : { min: Number(inputs.min), max: inputs.unbounded ? "N" : Number(inputs.max) };
			lastEdit = draft[field];
			validationError.value = "";
		},
		{ flush: "sync" }
	);
	const preset = computed({
		get: () => custom.value ? "custom" : cardinalityText(draft[field]),
		set: (value: string) => {
			if (value === "custom") {
				custom.value = true;
				return;
			}
			if (!Object.hasOwn(cardinalityDescriptions, value)) return;
			const [min, max] = value.split("..");
			draft[field] = { min: Number(min), max: max === "N" ? "N" : Number(max) };
			load(draft[field]);
		}
	});
	const customLabel = computed(() => custom.value && !error.value ? `自定义范围（${cardinalityText(draft[field])}）` : "自定义范围");
	return reactive({ field, label, hint, preset, inputs, error, customLabel });
}
const cardinalityEnds = [
	boundsFor("sourceCardinality", "出向基数", "每个源实例可关联多少个不同的目标实例。"),
	boundsFor("targetCardinality", "入向基数", "每个目标实例可关联多少个不同的源实例。同一对实例的记录上限在“关系属性”中设置。")
];
const targetIds = computed<string[]>({
	get: () => (Array.isArray(draft.targetType) ? draft.targetType : draft.targetType ? [draft.targetType] : []),
	set: value => {
		draft.targetType = value.length === 1 ? value[0] : value;
	}
});
const wholePart = computed({
	get: () => draft.wholePart ?? { wholeEnd: "", partEnd: "", partIndependent: false },
	set: value => {
		draft.wholePart = value;
	}
});
if (draft.compositionKind !== "Association" && !draft.wholePart) {
	draft.wholePart = { wholeEnd: "", partEnd: "", partIndependent: false };
}

function compositionChanged(value: string) {
	if (value !== "Association" && !draft.wholePart) draft.wholePart = { wholeEnd: "", partEnd: "", partIndependent: false };
}
function validate(): string | null {
	validationError.value = "";
	if (!draft.name?.trim()) return (validationError.value = "关系名称为必填项");
	if (!draft.sourceType) return (validationError.value = "请选择源对象");
	if (!targetIds.value.length) return (validationError.value = "请选择目标对象");
	for (const end of cardinalityEnds) {
		const bounds = draft[end.field];
		if (end.error || !bounds || !Number.isInteger(bounds.min) || (bounds.max !== "N" && !Number.isInteger(bounds.max))) {
			activeTab.value = "overview";
			return (validationError.value = end.error ? `${end.label}的${end.error}` : `请重新设置${end.label}`);
		}
	}
	if (draft.compositionKind !== "Association" && (!wholePart.value.wholeEnd.trim() || !wholePart.value.partEnd.trim()))
		return (validationError.value = "聚合或组合关系需要填写整体端和部分端名称");
	const attributeError = attributesEditor.value?.validate();
	if (attributeError) { activeTab.value = "attributes"; return attributeError; }
	draft.inverse = null;
	return null;
}

defineExpose({ validate, showMetrics() { activeTab.value = "metrics"; } });
</script>

<style scoped>
.relation-editor {
	padding: 4px 0;
}

.endpoint-grid {
	display: grid;
	grid-template-columns: 1fr 1fr;
	gap: 12px;
}

.whole-part-block {
	padding: 12px;
	margin-bottom: 16px;
	background: var(--ctff-brand-color-background);
	border: 1px solid var(--ctff-border-color-grid);
	border-radius: 6px;
}

.relation-editor :deep(.el-alert) {
	margin-bottom: 16px;
}

.cardinality-select {
	width: 100%;
}

.cardinality-description {
	margin-left: 16px;
	color: var(--el-text-color-secondary);
}

.custom-range {
	display: grid;
	grid-template-columns: repeat(2, minmax(0, 1fr)) auto;
	gap: 10px;
	align-items: center;
	width: 100%;
	margin-top: 8px;
}

.custom-range :deep(.el-input-group__prepend) {
	padding: 0 10px;
}

.range-error {
	margin-top: 4px;
	font-size: 12px;
	line-height: 1.5;
	color: var(--el-color-danger);
}

.field-hint {
	width: 100%;
	margin-top: 6px;
	font-size: 12px;
	line-height: 1.6;
	color: var(--ctff-text-color-secondary, var(--el-text-color-secondary));
}

.relation-type-options {
	display: flex;
	flex-direction: column;
	gap: 8px;
	align-items: stretch;
	width: 100%;
}

.relation-type-option {
	align-items: flex-start;
	height: auto;
	padding: 10px 12px;
	margin-right: 0;
	white-space: normal;
	border: 1px solid var(--ctff-border-color-grid);
	border-radius: 6px;
}

.relation-type-option.is-checked {
	background: var(--ctff-brand-color-background);
	border-color: var(--el-color-primary);
}

.relation-type-option :deep(.el-radio__input) {
	margin-top: 3px;
}

.relation-type-option :deep(.el-radio__label) {
	min-width: 0;
	line-height: 1.5;
}

.relation-type-label,
.relation-type-description {
	display: block;
}

.relation-type-label {
	font-weight: 500;
}

.relation-type-description {
	margin-top: 3px;
	font-size: 12px;
	color: var(--ctff-text-color-secondary, var(--el-text-color-secondary));
}
</style>
