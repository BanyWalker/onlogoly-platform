<template>
	<ElTabs v-model="activeTab">
		<ElTabPane label="概要" name="overview">
	<ElForm label-position="top" class="relation-editor">
		<ElAlert v-if="creating" title="关系端点已由画布连线预填，可继续调整后保存。" type="info" :closable="false" show-icon />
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
		<ElFormItem label="基数" required>
			<ElSelect v-model="cardinalityPreset" placeholder="请选择基数" class="cardinality-select">
				<ElOption v-for="range in cardinalityOptions" :key="range" :label="range" :value="range">
					<span>{{ range }}</span><span v-if="cardinalityDescriptions[range]" class="cardinality-description">{{ cardinalityDescriptions[range] }}</span>
				</ElOption>
			</ElSelect>
			<div class="field-hint">每个源对象可关联的目标数量。</div>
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
			<p class="field-hint">定义这类关系需要记录的信息，例如任职关系中的职务、开始日期和结束日期。</p>
			<template v-if="!draft.recordSchema">
				<ElButton type="primary" plain @click="enableRecords">启用关系属性</ElButton>
				<p class="field-hint">启用后默认允许相同两个对象之间保存多条关系记录，可在本页调整。</p>
			</template>
			<template v-else>
				<ElForm label-position="top" class="relation-editor">
					<ElFormItem label="相同两个对象之间的关系数量">
						<ElSelect v-model="recordMaximum"><ElOption label="最多一条" :value="1" /><ElOption label="允许多条" value="N" /></ElSelect>
						<div class="field-hint">同一关系下，允许为同一个源对象和目标对象保存的记录数。</div>
					</ElFormItem>
				</ElForm>
				<p class="field-hint">选择“允许多条”后，同一关系、同一源对象和目标对象的记录在实例画布中显示为一条线；点击可查看各条记录。不同对象之间的关系分别显示。</p>
				<AttributesEditor v-if="recordOwner" ref="attributesEditor" :object="recordOwner" :objects="objects" :relations="[]" owner-kind="relation" />
			</template>
		</ElTabPane>
	</ElTabs>
</template>

<script setup lang="ts">
import { computed, ref, watch } from "vue";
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
const recordOwner = computed<ObjectTypeDetail | null>(() => {
	if (!draft.recordSchema) return null;
	const schema = draft.recordSchema;
	schema.identitySpec ??= { attributes: [], mode: "SINGLE" };
	return {
		id: draft.id ?? "relation-record", name: draft.name ?? "关系记录", definition: draft.definition ?? "", domainId: draft.domainId ?? "",
		get attributes() { return schema.attributes; }, set attributes(value) { schema.attributes = value; },
		get identitySpec() { return schema.identitySpec!; }, set identitySpec(value) { schema.identitySpec = value; },
		staticConstraints: [], termRefs: [], completeness: "complete", status: "active", revision: draft.revision ?? 1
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
const cardinalityPreset = computed<string | undefined>({
	get: () => {
		return validCardinality(draft.sourceCardinality) ? cardinalityText(draft.sourceCardinality) : undefined;
	},
	set: value => {
		const match = value?.match(/^(\d+)\.\.(\d+|N)$/);
		if (!match) return;
		const cardinality: Cardinality = { min: Number(match[1]), max: match[2] === "N" ? "N" : Number(match[2]) };
		if (!validCardinality(cardinality)) return;
		draft.sourceCardinality = cardinality;
		validationError.value = "";
	}
});
const cardinalityDescriptions: Record<string, string> = {
	"1..1": "必须关联 1 个",
	"1..N": "至少关联 1 个",
	"0..1": "可以不关联，最多关联 1 个",
	"0..N": "可以不关联，也可以关联多个"
};
const cardinalityOptions = computed(() => {
	const ranges = ["1..1", "1..N", "0..1", "0..N"];
	const current = cardinalityPreset.value;
	return current && !ranges.includes(current) ? [...ranges, current] : ranges;
});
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
const crossDomainMismatch = computed(() => {
	const source = props.objects.find(item => item.id === draft.sourceType);
	const targets = Array.isArray(draft.targetType) ? draft.targetType : [draft.targetType];
	return Boolean(source && props.objects.some(item => targets.includes(item.id) && source.domainId !== item.domainId));
});

if (draft.compositionKind !== "Association" && !draft.wholePart) {
	draft.wholePart = { wholeEnd: "", partEnd: "", partIndependent: false };
}

function validCardinality(value: Cardinality | undefined): value is Cardinality {
	return Boolean(
		value &&
		Number.isInteger(value.min) &&
		value.min >= 0 &&
		(value.max === "N" || (Number.isInteger(value.max) && value.max >= value.min))
	);
}
function compositionChanged(value: string) {
	if (value !== "Association" && !draft.wholePart) draft.wholePart = { wholeEnd: "", partEnd: "", partIndependent: false };
}
function validate(): string | null {
	validationError.value = "";
	if (!draft.name?.trim()) return (validationError.value = "关系名称为必填项");
	if (!draft.sourceType) return (validationError.value = "请选择源对象");
	if (!targetIds.value.length) return (validationError.value = "请选择目标对象");
	if (!cardinalityPreset.value || !validCardinality(draft.sourceCardinality) || !validCardinality(draft.targetCardinality))
		return (validationError.value = "请选择有效基数，如 1..1 或 1..N");
	if (draft.compositionKind !== "Association" && (!wholePart.value.wholeEnd.trim() || !wholePart.value.partEnd.trim()))
		return (validationError.value = "聚合或组合关系需要填写整体端和部分端名称");
	const attributeError = attributesEditor.value?.validate();
	if (attributeError) { activeTab.value = "attributes"; return attributeError; }
	draft.crossDomainDeclared = crossDomainMismatch.value;
	draft.inverse = null;
	return null;
}

defineExpose({ validate });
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
