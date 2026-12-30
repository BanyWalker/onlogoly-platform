<template>
	<div class="attributes-editor">
		<template v-if="!editingAttribute">
			<div class="section-bar">
				<strong>属性清单 · {{ object.attributes.length }}</strong>
				<ElButton size="small" type="primary" plain @click="addAttribute">新增属性</ElButton>
			</div>
			<p class="hint">点击属性配置，修改后点击底部“保存”生效。</p>
			<ElAlert v-if="feedback" class="editor-feedback" :title="feedback" type="success" :closable="true" show-icon @close="feedback = ''" />
			<ElEmpty v-if="object.attributes.length === 0" description="暂无属性，点击“新增属性”开始定义" :image-size="70" />
			<div v-else class="attribute-list">
				<div v-for="row in object.attributes" :key="row.id" class="attribute-card" :title="attributeSummary(row)" @click="openEditor(row.id)">
					<div class="attribute-content">
						<span class="attribute-name">{{ row.name || '未命名属性' }}</span>
						<span class="attribute-meta">{{ row.id || '未设置标识' }}</span>
					</div>
					<span class="attribute-type">{{ typeLabel(row.dataType) }}</span>
					<ElTag v-if="row.required" type="danger" size="small" effect="plain">必填</ElTag>
					<div class="attribute-actions">
						<ElButton size="small" text type="primary" @click.stop="openEditor(row.id)">编辑</ElButton>
						<ElPopconfirm title="移除后需点击保存才会提交，确认移除？" confirm-button-text="移除" cancel-button-text="取消" @confirm="removeAttribute(row.id)">
							<template #reference><ElButton size="small" text type="danger" @click.stop>移除</ElButton></template>
						</ElPopconfirm>
					</div>
				</div>
			</div>
		</template>
		<template v-else>
			<div class="editor-toolbar">
				<ElButton size="small" text :icon="ArrowLeft" @click="backToList">返回属性清单</ElButton>
				<span class="editor-title">{{ isCreating ? '新增属性' : '编辑属性' }}</span>
			</div>
			<ElAlert v-if="feedback" class="editor-feedback" :title="feedback" type="success" :closable="true" show-icon @close="feedback = ''" />
			<ElAlert v-if="validationError" class="editor-feedback" :title="validationError" type="error" :closable="false" show-icon />
			<BindPlan v-if="!isCreating && enabled(editingAttribute, object.identitySpec.attributes)" :position="{target:ownerKind || 'object',typeId:object.id,attributeId:editingAttribute.id}" />
			<ElForm label-position="top" size="small" class="attribute-form">
				<ElFormItem label="属性标识" required>
					<ElInput :model-value="editingAttribute.id" @update:model-value="setAttributeId" />
					<div class="field-hint">稳定标识，保存后作为引用锚点；仅允许字母、数字、下划线、点或短横线。</div>
				</ElFormItem>
				<ElFormItem label="属性名" required><ElInput v-model="editingAttribute.name" placeholder="如 serviceCode" /></ElFormItem>
				<ElFormItem label="数据类型" required>
					<ElSelect class="full-width" :model-value="selectedDataType" @update:model-value="changeType">
						<ElOption v-for="type in DATA_TYPES" :key="type" :label="typeLabel(type)" :value="type" />
					</ElSelect>
					<div class="field-hint">{{ typeDescription(editingAttribute.dataType) }}</div>
				</ElFormItem>
				<ElFormItem v-if="isNumeric" label="单位" :required="unitEnabled">
					<div class="full-width">
						<ElCheckbox v-model="unitEnabled">设置单位</ElCheckbox>
						<ElInput v-if="unitEnabled" v-model.trim="editingAttribute.unit" placeholder="填写单位内容" aria-label="单位内容" />
						<div class="field-hint">勾选后填写单位，实例中会随数值显示。</div>
					</div>
				</ElFormItem>
				<ElFormItem v-else-if="editingAttribute.dataType === 'DateTime'" label="日期时间策略">
					<ElSelect v-model="editingAttribute.timeZonePolicy" class="full-width" placeholder="旧版兼容（允许无偏移）">
						<ElOption label="仅日期" value="DATE_ONLY" />
						<ElOption label="日期和时间（须带时区偏移）" value="OFFSET_REQUIRED" />
						<ElOption label="日期和时间（允许无偏移）" value="LEGACY" />
					</ElSelect>
					<div class="field-hint">{{ timeExample }}</div>
				</ElFormItem>
				<ElFormItem v-if="editingAttribute.dataType === 'String'" label="文本展示">
					<ElCheckbox :model-value="editingAttribute.textFormat === 'multiline'" @change="editingAttribute.textFormat = $event ? 'multiline' : 'singleline'">多行文本</ElCheckbox>
					<ElCheckbox v-model="editingAttribute.displayAsName">用作完整名称</ElCheckbox>
					<div class="field-hint">正文及说明可使用多行输入；完整名称读取该属性，实例的展示名称单独填写简称。</div>
				</ElFormItem>
				<div v-if="isEnumeration" class="config-block">
					<div class="section-bar"><strong>枚举取值</strong><ElButton size="small" text type="primary" @click="addEnumValue">新增取值</ElButton></div>
					<p class="hint">枚举类型必须提供取值集合，默认值须落在集合内。</p>
					<ElEmpty v-if="enumValues.length === 0" description="枚举类型至少需要一个取值" :image-size="54" />
					<div v-for="(value, index) in enumValues" :key="index" class="enum-row">
						<ElInput :model-value="enumValueCode(value)" placeholder="代码" @update:model-value="setEnumCode(index, $event)" />
						<ElInput :model-value="enumValueMeaning(value)" placeholder="业务含义" @update:model-value="setEnumMeaning(index, $event)" />
						<ElCheckbox :model-value="enumValueDeprecated(value)" @update:model-value="setEnumDeprecated(index, $event)">废弃</ElCheckbox>
						<ElInput v-if="enumValueDeprecated(value)" :model-value="enumValueReplacedBy(value)" placeholder="替代代码（可选）" @update:model-value="setEnumReplacedBy(index, $event)" />
						<ElButton text type="danger" @click="removeEnumValue(index)">移除</ElButton>
					</div>
				</div>
				<ElFormItem v-if="isReference" label="引用方式" required>
					<ElRadioGroup :model-value="editingAttribute.fieldReference ? 'field' : 'instance'" @update:model-value="changeReferenceMode">
						<ElRadioButton value="instance">对象实例</ElRadioButton>
						<ElRadioButton value="field">字段定义</ElRadioButton>
					</ElRadioGroup>
				</ElFormItem>
				<div v-if="isInstanceReference(editingAttribute)" class="config-block">
					<ElFormItem label="引用目标类型" required>
						<ElSelect v-model="editingAttribute.referenceTarget" class="full-width" multiple>
							<ElOption v-for="row in referenceCandidates" :key="row.id" :label="optionLabel(row)" :value="row.id" />
						</ElSelect>
						<div class="field-hint">引用类型必须声明目标对象类型，可包含本对象（自引用）。</div>
					</ElFormItem>
					<ElFormItem v-if="ownerKind !== 'relation'" label="复用业务关系">
						<ElSelect v-model="editingAttribute.relationRef" class="full-width" clearable placeholder="选择已有出向关系（可选）">
							<ElOption v-for="relation in outboundRelations" :key="relation.id" :label="relationOptionLabel(relation)" :value="relation.id" />
						</ElSelect>
						<div class="field-hint">表达已有业务关系时引用同一关系定义，目标对象需与本属性的目标类型一致。</div>
					</ElFormItem>
				</div>
				<div v-if="isReference && editingAttribute.fieldReference" class="config-block">
					<ElFormItem label="字段所属范围" required>
						<ElSelect v-model="editingAttribute.fieldReference.scope" class="full-width">
							<ElOption label="任意对象或关系字段" value="ANY" />
							<ElOption v-if="ownerKind === 'relation'" label="关系源对象字段" value="SOURCE" />
							<ElOption v-if="ownerKind === 'relation'" label="关系目标对象字段" value="TARGET" />
						</ElSelect>
					</ElFormItem>
					<ElFormItem label="允许的字段类型" required>
						<ElSelect v-model="editingAttribute.fieldReference.dataTypes" multiple class="full-width">
							<ElOption v-for="type in fieldTargetTypes" :key="type" :label="typeLabel(type) + ' · ' + type" :value="type" />
						</ElSelect>
					</ElFormItem>
				</div>
				<ElFormItem label="实例取值">
					<div class="value-rule-controls">
						<ElCheckbox v-model="editingAttribute.required" @change="requiredChanged">必填</ElCheckbox>
						<div v-if="!editingAttribute.required" class="null-meaning-control">
							<span class="null-meaning-label">空值含义</span>
							<ElSelect v-model="editingAttribute.nullMeaning" class="null-meaning-select" clearable placeholder="可选" aria-label="空值含义" @clear="editingAttribute.nullMeaning = null">
								<ElOption v-for="meaning in NULL_MEANINGS" :key="meaning" :label="nullMeaningLabel(meaning)" :value="meaning" />
							</ElSelect>
						</div>
					</div>
				</ElFormItem>
				<ElFormItem v-if="defaultKind !== 'none'" label="默认值">
					<ElSelect v-if="defaultKind === 'boolean'" v-model="booleanDefault" class="full-width">
						<ElOption label="不声明默认值" value="" />
						<ElOption label="真（true）" value="true" />
						<ElOption label="假（false）" value="false" />
					</ElSelect>
					<ElSelect v-else-if="defaultKind === 'enum'" v-model="enumDefault" class="full-width">
						<ElOption label="不声明默认值" value="" />
						<ElOption v-for="value in enumValues" :key="enumValueCode(value)" :label="enumOptionLabel(value)" :value="enumValueCode(value)" />
					</ElSelect>
					<ElInput v-else :model-value="defaultText" :placeholder="defaultPlaceholder" @update:model-value="setDefault" />
					<div v-if="defaultError" class="error-text">{{ defaultError }}</div>
					<div v-else class="field-hint">{{ defaultHint }}</div>
				</ElFormItem>
				<ElFormItem label="属性值含义"><ElInput v-model="editingAttribute.valueSemantics" type="textarea" :rows="2" placeholder="按类型解释取值口径，可后补" /></ElFormItem>
				<ElCheckbox :model-value="object.identitySpec.attributes.includes(editingAttribute.id)" :disabled="inheritsIdentity || (isReference && (!!editingAttribute.fieldReference || ownerKind === 'relation'))" @change="setIdentity">作为业务标识属性</ElCheckbox>
				<p v-if="inheritsIdentity" class="hint">业务标识继承自父类型，子类型不可另设。</p>
			</ElForm>
			<div class="editor-footer">
				<ElPopconfirm title="移除后需点击保存才会提交，确认移除？" confirm-button-text="移除" cancel-button-text="取消" @confirm="removeAttribute(editingAttribute.id)">
					<template #reference><ElButton text type="danger">移除该属性</ElButton></template>
				</ElPopconfirm>
				<ElButton size="small" type="primary" plain @click="backToList">返回属性清单</ElButton>
			</div>
		</template>
	</div>
</template>
<script setup lang="ts">
import BindPlan from "@/modules/temporal/BindPlan.vue";
import { enabled } from "@/modules/temporal/model";
/* eslint-disable vue/no-mutating-props */
import { ArrowLeft } from "@element-plus/icons-vue";
import { computed, ref, watch } from "vue";
import { enumValueCode, enumValueDeprecated, enumValueMeaning, enumValueReplacedBy, enumValueText, setEnumValueMeaning } from "../../enum-values";

import { DATA_TYPES, NULL_MEANINGS, isInstanceReference, type AllowedValue, type AttributeDef, type DataType, type GraphObject, type GraphRelation, type NullMeaning, type ObjectTypeDetail } from "../../types";

const props = defineProps<{ object: Pick<ObjectTypeDetail, "id" | "attributes" | "identitySpec" | "effective">; objects: GraphObject[]; relations: GraphRelation[]; ownerKind?: "object" | "relation" }>();

const editingId = ref<string | null>(null);
const isCreating = ref(false);
const validationError = ref("");
const defaultError = ref("");
const feedback = ref("");

const TYPE_META: Record<DataType, { label: string; description: string }> = {
	String: { label: "文本", description: "字符串类型：自由文本或受格式约束的业务编码。" },
	Integer: { label: "数值", description: "支持整数和小数，可配置计量单位。" },
	Decimal: { label: "数值", description: "支持整数和小数，可配置计量单位。" },
	Boolean: { label: "布尔", description: "仅取真或假，不参与枚举与引用配置。" },
	DateTime: { label: "日期时间", description: "按需要记录日历日期或精确到时间的值。" },
	Reference: { label: "引用", description: "引用对象实例，或指向对象或关系的固定版本字段定义。" },
	Enumeration: { label: "枚举", description: "取值限定在受控枚举集合内，必须提供枚举取值，默认值须落在集合内。" }
};
const NULL_LABELS: Record<NullMeaning, string> = { UNKNOWN: "未知", NOT_PROVIDED: "未提供", NOT_APPLICABLE: "不适用" };

const editingAttribute = computed(() => props.object.attributes.find(row => row.id === editingId.value));
const selectedDataType = computed(() => (editingAttribute.value?.dataType === "Integer" ? "Decimal" : editingAttribute.value?.dataType));
const outboundRelations = computed(() => props.relations.filter(row => [props.object.id, ...(props.object.effective?.ancestorIds ?? [])].includes(row.sourceType)));
const inheritsIdentity = computed(() => props.object.effective?.identitySpec.attributes.some(id => props.object.effective?.attributes.some(attribute => attribute.id === id && attribute.inherited)) ?? false);
const referenceCandidates = computed(() => props.objects);
const enumValues = computed<AllowedValue[]>(() => editingAttribute.value?.allowedValues ?? []);
const isEnumeration = computed(() => editingAttribute.value?.dataType === "Enumeration");
const isReference = computed(() => editingAttribute.value?.dataType === "Reference");
const isNumeric = computed(() => editingAttribute.value?.dataType === "Integer" || editingAttribute.value?.dataType === "Decimal");
const fieldTargetTypes: DataType[] = ["String", "Integer", "Decimal", "Boolean", "DateTime", "Reference", "Enumeration"];
const unitEnabled = computed({
	get: () => isNumeric.value && typeof editingAttribute.value?.unit === "string",
	set: (enabled: boolean) => {
		const row = editingAttribute.value;
		if (row && isNumeric.value) row.unit = enabled ? (row.unit ?? "") : null;
	}
});
const defaultKind = computed<"none" | "text" | "number" | "boolean" | "enum">(() => {
	switch (editingAttribute.value?.dataType) {
		case undefined:
		case "Reference":
			return "none";
		case "Boolean":
			return "boolean";
		case "Enumeration":
			return "enum";
		case "Integer":
		case "Decimal":
			return "number";
		default:
			return "text";
	}
});
const defaultText = computed(() => {
	const value = editingAttribute.value?.defaultValue;
	if (value === undefined) return "";
	return typeof value === "string" ? value : JSON.stringify(value);
});
const timeExample = computed(() => {
	switch (editingAttribute.value?.timeZonePolicy) {
		case "DATE_ONLY":
			return "例如 2026-10-11";
		case "OFFSET_REQUIRED":
			return "例如 2026-10-11T09:30:00+08:00";
		default:
			return "例如 2026-10-11T09:30:00";
	}
});
const defaultPlaceholder = computed(() => {
	switch (editingAttribute.value?.dataType) {
		case "Integer":
		case "Decimal":
			return "数字，如 1 / 1.5；留空不声明默认值";
		case "DateTime":
			return timeExample.value;
		default:
			return "文本；留空不声明默认值";
	}
});
const defaultHint = computed(() => {
	switch (editingAttribute.value?.dataType) {
		case "Boolean":
			return "布尔属性默认值只能取真或假。";
		case "Enumeration":
			return "默认值须落在上方枚举取值集合内。";
		case "DateTime":
			return "默认值须符合上方选择的日期时间策略。";
		case "Integer":
		case "Decimal":
			return "数值默认值须与类型、单位相容。";
		default:
			return "未配置默认值表示定义不声明缺省事实，与显式空值不同。";
	}
});
const booleanDefault = computed({
	get: () => (editingAttribute.value?.defaultValue === true ? "true" : editingAttribute.value?.defaultValue === false ? "false" : ""),
	set: (value: string) => {
		const row = editingAttribute.value;
		if (!row) return;
		defaultError.value = "";
		if (!value) {
			delete row.defaultValue;
			return;
		}
		row.defaultValue = value === "true";
	}
});
const enumDefault = computed({
	get: () => (typeof editingAttribute.value?.defaultValue === "string" ? editingAttribute.value.defaultValue : ""),
	set: (value: string) => {
		const row = editingAttribute.value;
		if (!row) return;
		defaultError.value = "";
		if (!value) {
			delete row.defaultValue;
			return;
		}
		row.defaultValue = value;
	}
});

watch(
	() => props.object.id,
	() => {
		editingId.value = null;
		isCreating.value = false;
		validationError.value = "";
		defaultError.value = "";
		feedback.value = "";
	}
);
watch(editingAttribute, () => {
	validationError.value = "";
	defaultError.value = "";
});

function typeLabel(type: DataType) {
	return TYPE_META[type]?.label ?? type;
}
function typeDescription(type: DataType | undefined) {
	return type ? TYPE_META[type]?.description ?? "" : "";
}
function nullMeaningLabel(meaning: NullMeaning | null | undefined) {
	if (!meaning) return "未声明";
	return NULL_LABELS[meaning] ?? meaning;
}
function enumOptionLabel(value: AllowedValue) {
	return enumValueText(value);
}
function optionLabel(row: GraphObject) {
	return row.name + "（" + row.id + "）";
}
function relationOptionLabel(relation: GraphRelation) {
	return relation.name + "（" + relation.id + "）";
}
function referenceSummary(row: AttributeDef) {
	if (row.fieldReference) return "字段定义（" + row.fieldReference.dataTypes.map(typeLabel).join("、") + "）";
	const targets = row.referenceTarget ?? [];
	if (!targets.length) return "未声明目标";
	return targets.map(id => props.objects.find(item => item.id === id)?.name ?? id).join("、");
}
function attributeSummary(row: AttributeDef) {
	const details = [row.name || "未命名属性", "标识：" + (row.id || "未设置"), typeLabel(row.dataType), row.required ? "必填" : "可选"];
	if (row.dataType === "Enumeration") details.push("枚举 " + (row.allowedValues ?? []).length + " 项");
	else if (row.dataType === "DateTime" && row.timeZonePolicy === "DATE_ONLY") details.push("仅日期");
	else if (row.dataType === "Reference") details.push("引用：" + referenceSummary(row));
	else if (row.unit) details.push("单位：" + row.unit);
	if (row.nullable) details.push("空值：" + nullMeaningLabel(row.nullMeaning));
	return details.join(" · ");
}
function defaultValueError(row: AttributeDef): string | null {
	const value = row.defaultValue;
	if (value === undefined) return null;
	switch (row.dataType) {
		case "Reference":
			return "引用类型不支持声明默认值";
		case "Integer":
			return Number.isInteger(value) ? null : "默认值须为整数";
		case "Decimal":
			return typeof value === "number" && Number.isFinite(value) ? null : "默认值须为数值";
		case "Boolean":
			return typeof value === "boolean" ? null : "默认值须为 true 或 false";
		case "Enumeration":
			return typeof value === "string" ? null : "默认值须为枚举代码";
		default:
			return typeof value === "string" ? null : "默认值须为文本";
	}
}
function openEditor(id: string) {
	const row = props.object.attributes.find(item => item.id === id);
	if (!row) return;
	editingId.value = id;
	isCreating.value = false;
	validationError.value = "";
	defaultError.value = "";
}
function backToList() {
	editingId.value = null;
	isCreating.value = false;
	validationError.value = "";
	defaultError.value = "";
}
function addAttribute() {
	const id = "ATTR-" + crypto.randomUUID().slice(0, 8).toUpperCase();
	props.object.attributes.push({ id, name: "", dataType: "String", required: false, nullable: true, nullMeaning: null, cardinality: { min: 0, max: 1 }, termRefs: [] });
	editingId.value = id;
	isCreating.value = true;
	validationError.value = "";
	defaultError.value = "";
	feedback.value = "属性 " + id + " 已添加，填写完成后保存生效";
}
function setAttributeId(value: string) {
	const row = editingAttribute.value;
	if (!row) return;
	row.id = value;
	editingId.value = value;
}
function changeType(next: DataType) {
	const row = editingAttribute.value;
	if (!row || selectedDataType.value === next) return;
	row.timeZonePolicy = next === "DateTime" ? "OFFSET_REQUIRED" : null;
	delete row.fieldReference;
	const previous = row.dataType;
	row.dataType = next;
	if (next !== "String") {
		delete row.textFormat;
		delete row.displayAsName;
	}
	delete row.defaultValue;
	if (next === "Enumeration") row.allowedValues ??= [];
	else delete row.allowedValues;
	if (next === "Reference") {
		row.referenceTarget ??= [];
		if (props.ownerKind === "relation") setIdentity(false);
	}
	else {
		delete row.referenceTarget;
		delete row.relationRef;
	}
	if (previous === "DateTime" || next === "DateTime" || (next !== "Integer" && next !== "Decimal")) row.unit = null;
	defaultError.value = "";
	validationError.value = "";
	feedback.value = "类型已由" + typeLabel(previous) + "调整为" + typeLabel(next) + "，不相关配置已清空";
}
function changeReferenceMode(mode: unknown) {
	const row = editingAttribute.value;
	if (row?.dataType !== "Reference") return;
	if (mode === "field") {
		delete row.referenceTarget;
		delete row.relationRef;
		row.fieldReference = { scope: "ANY", dataTypes: ["Integer", "Decimal"] };
		setIdentity(false);
	} else {
		delete row.fieldReference;
		row.referenceTarget = [];
	}
	validationError.value = "";
}
function requiredChanged() {
	const row = editingAttribute.value;
	if (!row) return;
	syncValueRules(row);
	row.cardinality.min = row.required ? Math.max(1, row.cardinality.min) : 0;
	if (typeof row.cardinality.max === "number" && row.cardinality.max < row.cardinality.min) row.cardinality.max = row.cardinality.min;
}
function syncValueRules(row: AttributeDef) {
	row.nullable = !row.required;
	if (row.required) row.nullMeaning = null;
}
function addEnumValue() {
	const row = editingAttribute.value;
	if (!row) return;
	row.allowedValues = row.allowedValues ?? [];
	row.allowedValues.push({ code: "", meaning: "", deprecated: false, replacedBy: null });
}
function editableEnumValue(index: number): Exclude<AllowedValue, string> | undefined {
	const row = editingAttribute.value;
	if (!row?.allowedValues || !row.allowedValues[index]) return undefined;
	const value = row.allowedValues[index];
	if (typeof value === "string") {
		const converted = { code: value };
		row.allowedValues[index] = converted;
		return converted;
	}
	return value;
}
function setEnumCode(index: number, code: string) {
	const value = editableEnumValue(index);
	if (value) value.code = code;
}
function setEnumMeaning(index: number, meaning: string) {
	const value = editableEnumValue(index);
	if (value) setEnumValueMeaning(value, meaning);
}
function setEnumDeprecated(index: number, deprecated: boolean) {
	const value = editableEnumValue(index);
	if (value) value.deprecated = deprecated;
}
function setEnumReplacedBy(index: number, replacedBy: string) {
	const value = editableEnumValue(index);
	if (value) value.replacedBy = replacedBy || null;
}
function removeEnumValue(index: number) {
	const row = editingAttribute.value;
	if (!row?.allowedValues) return;
	row.allowedValues.splice(index, 1);
}
function setDefault(value: string) {
	const row = editingAttribute.value;
	if (!row) return;
	defaultError.value = "";
	if (!value) {
		delete row.defaultValue;
		return;
	}
	if (defaultKind.value === "text") {
		row.defaultValue = value;
		return;
	}
	try {
		const parsed = JSON.parse(value) as unknown;
		if (defaultKind.value === "number" && (typeof parsed !== "number" || !Number.isFinite(parsed))) throw new Error("not a finite number");
		if (row.dataType === "Integer" && !Number.isInteger(parsed)) row.dataType = "Decimal";
		row.defaultValue = parsed;
	}
	catch {
		defaultError.value = "默认值不是合法数值";
	}
}
function setIdentity(checked: unknown) {
	const row = editingAttribute.value;
	if (!row) return;
	const ids = props.object.identitySpec.attributes;
	props.object.identitySpec.attributes = checked ? [...new Set([...ids, row.id])] : ids.filter(id => id !== row.id);
	props.object.identitySpec.mode = props.object.identitySpec.attributes.length > 1 ? "COMPOSITE" : "SINGLE";
}
function removeAttribute(id: string) {
	if (!props.object.attributes.some(item => item.id === id)) return;
	props.object.attributes = props.object.attributes.filter(item => item.id !== id);
	props.object.identitySpec.attributes = props.object.identitySpec.attributes.filter(value => value !== id);
	if (editingId.value === id) {
		editingId.value = null;
		isCreating.value = false;
	}
	defaultError.value = "";
	feedback.value = "属性 " + id + " 已移除，保存后生效";
}
function validate(): string | null {
	validationError.value = "";
	const fail = (row: AttributeDef, message: string) => {
		editingId.value = row.id;
		isCreating.value = false;
		return (validationError.value = message);
	};
	const seen = new Set<string>();
	let displayNames = props.object.effective?.attributes.filter(row => row.inherited && row.displayAsName).length ?? 0;
	for (const row of props.object.attributes) {
		if (!row.id.trim()) return fail(row, "属性标识不能为空");
		if (seen.has(row.id)) return fail(row, "属性标识重复：" + row.id);
		seen.add(row.id);
		if (!row.name.trim()) return fail(row, "属性 " + row.id + " 的属性名不能为空");
		if ((row.dataType === "Integer" || row.dataType === "Decimal") && typeof row.unit === "string" && !row.unit.trim())
			return fail(row, "属性 " + row.name + " 勾选单位后须填写单位内容");
		if (row.displayAsName && (row.dataType !== "String" || row.cardinality.max !== 1)) return fail(row, "完整名称须使用单值文本属性");
		if (row.displayAsName && ++displayNames > 1) return fail(row, "含继承属性在内只能指定一个完整名称属性");
		if (row.fieldReference && !row.fieldReference.dataTypes.length) return fail(row, "字段引用须选择允许的字段类型");
		const valueError = defaultValueError(row);
		if (valueError) return fail(row, "属性 " + row.name + "：" + valueError);
		if (row.dataType === "Enumeration") {
			const values = (row.allowedValues ?? []).filter(value => enumValueCode(value).trim());
			if (!values.length) return fail(row, "枚举属性 " + row.name + " 至少需要一个枚举取值");
			if (values.length !== new Set(values.map(value => enumValueCode(value).trim())).size) return fail(row, "属性 " + row.name + " 的枚举代码重复");
			if (row.defaultValue !== undefined && !values.some(value => enumValueCode(value).trim() === row.defaultValue)) return fail(row, "属性 " + row.name + " 的默认值不在枚举集合内");
		}
		if (isInstanceReference(row)) {
			const targets = row.referenceTarget ?? [];
			if (!targets.length) return fail(row, "引用属性 " + row.name + " 必须声明目标对象类型");
			const missing = targets.find(target => !props.objects.some(object => object.id === target));
			if (missing) return fail(row, "引用属性 " + row.name + " 的目标对象不存在：" + missing);
			if (row.relationRef && !outboundRelations.value.some(relation => relation.id === row.relationRef)) return fail(row, "属性 " + row.name + " 复用的业务关系不是本对象的出向关系");
		}
	}
	return null;
}
defineExpose({ validate, addAttribute });
</script>
<style scoped>
.attributes-editor { padding: 4px 0; }
.section-bar { display: flex; align-items: center; justify-content: space-between; margin-bottom: 10px; }
.hint { margin: 0 0 12px; color: var(--ctff-text-color-tertiary); font-size: 12px; line-height: 1.6; }
.editor-feedback { margin-bottom: 14px; }

.attribute-list {
	display: flex;
	flex-direction: column;
	gap: 6px;
}

.attribute-card {
	display: flex;
	gap: 8px;
	align-items: center;
	padding: 6px 10px;
	cursor: pointer;
	background: var(--ctff-bg-color-container);
	border: 1px solid var(--ctff-border-color-grid);
	border-radius: 6px;
	transition: border-color 0.15s ease, background-color 0.15s ease;
}

.attribute-card:hover {
	background: var(--ctff-brand-color-background);
	border-color: var(--ctff-brand-color);
}

.attribute-content {
	display: flex;
	flex: 1;
	gap: 8px;
	align-items: center;
	min-width: 0;
}

.attribute-name {
	min-width: 0;
	max-width: 60%;
	overflow: hidden;
	text-overflow: ellipsis;
	font-weight: 600;
	color: var(--ctff-text-color-primary);
	white-space: nowrap;
}

.attribute-type {
	flex-shrink: 0;
	font-size: 12px;
	color: var(--ctff-text-color-secondary);
}

.attribute-meta {
	flex: 1;
	min-width: 0;
	overflow: hidden;
	text-overflow: ellipsis;
	font-size: 12px;
	color: var(--ctff-text-color-tertiary);
	white-space: nowrap;
}

.attribute-card :deep(.el-tag) {
	flex-shrink: 0;
}

.attribute-actions {
	display: flex;
	flex-shrink: 0;
	gap: 2px;
	align-items: center;
}

.attribute-actions :deep(.el-button) {
	padding: 4px 6px;
	margin-left: 0;
}

.editor-toolbar { display: flex; align-items: center; gap: 8px; margin-bottom: 10px; }
.editor-title { font-weight: 600; color: var(--ctff-text-color-primary); }
.attribute-form { padding-bottom: 4px; }
.config-block { padding: 12px; margin-bottom: 16px; border: 1px solid var(--ctff-border-color-grid); border-radius: 6px; background: var(--ctff-brand-color-background); }
.config-block .section-bar { margin-bottom: 8px; }
.config-block :deep(.el-form-item:last-child) { margin-bottom: 0; }
.full-width { width: 100%; }

.value-rule-controls {
	display: flex;
	flex-wrap: wrap;
	gap: 8px 16px;
	align-items: center;
}

.null-meaning-control {
	display: inline-flex;
	gap: 8px;
	align-items: center;
}

.null-meaning-label {
	color: var(--ctff-text-color-secondary);
	white-space: nowrap;
}

.null-meaning-select {
	width: 150px;
}

.enum-row { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; margin-bottom: 8px; }
.enum-row .el-input { width: 130px; }
.field-hint { margin-top: 6px; color: var(--ctff-text-color-secondary); font-size: 12px; line-height: 1.6; }
.error-text { margin-top: 6px; color: var(--ctff-error-color); font-size: 12px; }
.editor-footer { display: flex; align-items: center; justify-content: space-between; margin-top: 10px; }
</style>
