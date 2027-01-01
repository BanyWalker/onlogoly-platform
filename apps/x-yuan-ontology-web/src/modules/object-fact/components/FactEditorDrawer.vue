<template>
	<ElDrawer
		:model-value="modelValue" :append-to-body="!!business"
		:append-to="overlayTarget"
		:title="creating ? (business ? '新建'+business.name : '新建对象实例') : (detail?.displayName ?? '实例详情')"
		size="520px"
		class="fact-editor-drawer"
		:before-close="close"
		@closed="reset"
	>
		<template #header>
			<div>
				<div class="fact-drawer-heading">
					<i v-if="typeId" :style="{ background: headerColor }" aria-hidden="true" />
					<strong :title="detail?.fullName">{{ creating ? (business ? "新建"+business.name : "新建对象实例") : (detail?.displayName ?? "实例详情") }}</strong>
					<ElTag v-if="editing" size="small" type="warning">{{ creating ? "新建" : "编辑模式" }}</ElTag>
					<ElTag v-if="dirty" size="small" type="warning" effect="plain">有未保存修改</ElTag>
				</div>
				<div v-if="detail && !creating" class="fact-drawer-identity">
					{{ detail.businessIdentityText }} · {{ detail.instanceId }}
				</div>
				<div v-if="detail && !creating" class="fact-drawer-meta">
					<ElTag size="small" effect="plain">{{ detail.typeName }}</ElTag
					><ElTag size="small" type="info" effect="plain">{{ detail.domainName || "模型定义已失效" }}</ElTag>
				</div>
				<div v-if="detail && !creating && !workbench" class="fact-drawer-basics">
					<span v-if="detail.fullName && detail.fullName !== detail.displayName"><span>原始名称</span> {{ detail.fullName }}</span>
					<span><span>来源</span> {{ detail.sourceRef === "MANUAL" ? "手工创建" : detail.sourceRef }}</span>
					<span v-if="detail.batchId"><span>导入批次</span> {{ detail.batchId }}</span>
					<ElButton text type="primary" size="small" @click="emit('focus', detail.instanceId)">聚焦一跳邻域</ElButton>
				</div>
			</div>
		</template>
		<div v-loading="loading">
			<ElAlert v-if="error" :title="error.message" type="error" :closable="false" show-icon class="fact-drawer-alert">
				<div v-for="(item, index) in error.details ?? []" :key="index">{{ item.fieldPath }}：{{ item.message }}</div>
				<ElButton v-if="error.code === 'OF_REVISION_CONFLICT'" size="small" text type="primary" @click="emit('reload')"
					>重新加载实例</ElButton
				>
			</ElAlert>
			<ElAlert
				v-for="(mark, index) in detail?.marks ?? []"
				:key="index"
				:type="mark.markKind === 'invalidRef' ? 'error' : 'warning'"
				:title="`${mark.markKind === 'invalidRef' ? '引用失效' : '待复核'} · ${mark.reason}`"
				:closable="false"
				class="fact-drawer-alert"
			/>
			<ElForm v-if="creating || editing" label-position="top">
				<p v-if="catalog.constraintMode === 'EXPLORE'" class="fact-help">探索模式下可暂缺非标识必填属性。展示名称和业务标识仍须填写。</p>
				<p v-if="business" class="fact-help">按下方对象类型建档，保存时同时登记「{{business.name}}」的分类归属。若仅允许末级分类，请选择具体分支。</p>
				<ElFormItem v-if="creating" label="建档对象类型" required>
					<ElSelect
						v-model="typeId"
						:append-to="overlayTarget"
						filterable
						placeholder="选择已定义的对象类型"
						@change="changeType"
					>
						<ElOption
							v-for="objectType in availableTypes"
							:key="objectType.id"
							:value="objectType.id"
							:label="objectType.name + ' · ' + objectType.id"
						/>
					</ElSelect>
				</ElFormItem>
				<ElFormItem label="展示名称" required :error="displayNameError">
					<ElInput v-model="displayName" maxlength="80" show-word-limit placeholder="填写简称或约定俗称，短名称可与全称一致" aria-label="展示名称" />
				</ElFormItem>
				<ElFormItem v-for="dir in directories" :key="dir.dim.id" :label="dir.label" :required="dir.dim.id===business?.dimensionId" class="fact-classification">
					<ElSelect
						:aria-label="dir.label"
						:model-value="dir.dim.multi ? selections[dir.dim.id] : selections[dir.dim.id]?.[0]"
						:multiple="dir.dim.multi" :append-to="overlayTarget" :clearable="dir.dim.id!==business?.dimensionId" :disabled="dir.dim.id===business?.dimensionId && dir.rows.length===1" filterable
						:placeholder="dir.dim.multi ? '选择分类（可多选）' : '选择分类'"
						@update:model-value="chooseTerms(dir.dim.id, $event)">
						<ElOption
							v-for="t in dir.rows" :key="t.id" :value="t.id"
							:label="t.path + (t.code ? ' · ' + t.code : '')" />
					</ElSelect>
				</ElFormItem>
			</ElForm>
			<ClassificationTags v-else-if="detail" :id="detail.instanceId" :type-id="detail.objectTypeRef" :dimensions="catalog.classificationDimensions" />
			<ElTabs v-model="activeTab">
				<ElTabPane label="概要" name="overview">
					<template v-if="creating">
						<p class="fact-help">按类型填写业务标识与属性值。创建后可在属性、关系页签继续编辑，或从画布连接到其他实例。</p>
					</template>
					<template v-else-if="detail">
						<div v-if="overviewAttributes.length || overviewReferences.length || overviewUnknownFields.length" class="overview-values">
							<div v-for="attribute in overviewAttributes" :key="attribute.id" class="overview-value" :class="{ 'is-wide': isWideOverviewValue(displayValue(fields[attribute.name], attribute)) }">
								<div class="overview-label">{{ attribute.name }}</div>
								<div class="overview-text">{{ displayValue(fields[attribute.name], attribute) }}</div>
							</div>
							<div v-for="attribute in overviewReferences" :key="attribute.id" class="overview-value">
								<div class="overview-label">{{ attribute.name }}</div>
								<div class="overview-links"><ElButton v-for="instance in detail.referenceValues[attribute.name]" :key="instance.instanceId" text type="primary" size="small" @click="emit('select', instance.instanceId)">{{ instance.displayName }}</ElButton></div>
							</div>
							<div v-for="name in overviewUnknownFields" :key="name" class="overview-value" :class="{ 'is-wide': isWideOverviewValue(displayValue(fields[name])) }">
								<div class="overview-label">{{ name }} <ElTag size="small" type="warning" effect="plain">模型已移除属性</ElTag></div>
								<div class="overview-text">{{ displayValue(fields[name]) }}</div>
							</div>
						</div>
						<p v-else class="fact-help">暂无已填写的属性或关联实例，可在属性页查看和编辑。</p>
					</template>
					<template v-if="creating">
						<template v-for="attribute in scalarAttributes" :key="attribute.id">
							<FactPropertyField
								v-model="fields[attribute.name]"
								:attribute="attribute"
								:identity="isIdentity(attribute.id, attribute.name)"
								:editing="true"
								:creating="true"
								hide-null-choice
								:error="fieldError(attribute.name)"
							/>
							<div v-if="timeLinks.has(attribute.id)" class="av-extra">
								<button class="av-link" type="button" aria-haspopup="dialog" @click="historyPanel?.openField(attribute.name)">
									<ElIcon><Clock /></ElIcon>时序记录<ElIcon><ArrowRight /></ElIcon>
								</button>
							</div>
						</template>
					</template>
				</ElTabPane>
				<ElTabPane v-if="!creating" label="属性" name="properties">
					<template v-for="attribute in scalarAttributes" :key="attribute.id">
						<FactPropertyField
							v-model="fields[attribute.name]"
							:attribute="attribute"
							:identity="isIdentity(attribute.id, attribute.name)"
							:editing="editing"
							:creating="false"
							:error="fieldError(attribute.name)"
						/>
						<div v-if="editing && timeLinks.has(attribute.id)" class="av-extra">
							<button class="av-link" type="button" aria-haspopup="dialog" @click="historyPanel?.openField(attribute.name)">
								<ElIcon><Clock /></ElIcon>时序记录<ElIcon><ArrowRight /></ElIcon>
							</button>
						</div>
					</template>
					<div v-for="attribute in referenceAttributes" :key="attribute.id" class="derived-property">
						<div>{{ attribute.name }} <ElTag size="small" type="info" effect="plain">由关系派生</ElTag></div>
						<ElButton
							v-for="instance in detail?.referenceValues[attribute.name] ?? []"
							:key="instance.instanceId"
							size="small"
							text
							type="primary"
							@click="emit('select', instance.instanceId)"
							>{{ instance.displayName }}</ElButton
						>
						<span v-if="!detail?.referenceValues[attribute.name]?.length" class="fact-help">{{
							nullMeaningLabels[attribute.nullMeaning ?? ""] ?? "未关联实例"
						}}</span>
					</div>
					<div v-for="name in unknownFields" :key="name" class="derived-property">
						<ElTag size="small" type="warning">模型已移除属性</ElTag> {{ name }}：{{ displayValue(detail?.propertyValues[name]) }}
						<ElButton
							v-if="editing"
							text
							size="small"
							:type="removedProperties.has(name) ? 'primary' : 'danger'"
							@click="togglePropertyRemoval(name)"
							>{{ removedProperties.has(name) ? "恢复" : "移除失效属性" }}</ElButton
						>
					</div>
					<ElEmpty
						v-if="!scalarAttributes.length && !referenceAttributes.length && !unknownFields.length"
						description="该类型尚未定义属性"
					/>
				</ElTabPane>
				<ElTabPane v-if="!creating" label="关系" name="relations">
					<template v-for="direction in ['outbound', 'inbound'] as const" :key="direction">
						<div class="relation-section-heading">
							{{ direction === "outbound" ? "出向关系" : "入向关系" }}
							<span>{{ (detail?.[direction] ?? []).length }} 组 · {{ recordTotal(direction) }} 条记录</span>
						</div>
						<div
							v-for="relation in detail?.[direction] ?? []"
							:key="`${direction}:${relation.groupId}`"
							class="fact-relation-row"
							:class="{ 'is-removed': removed.has(relation.groupId) }"
							:title="relationTooltip(relation)"
						>
							<div>
								<ElTag v-if="relation.modelStatus === 'CUSTOM'" size="small">模型外</ElTag>
								<ElTag v-if="relation.modelStatus === 'DEVIATION'" type="warning" size="small">偏离模型</ElTag>
								<strong>{{ relation.relationName }}</strong
								><span class="fact-help">{{ direction === "outbound" ? "→" : "←" }}</span
								><ElButton text size="small" @click="emit('select', relation.other.instanceId)">{{
									relation.other.displayName
								}}</ElButton
								><ElTag v-if="relation.recordCount > 1" size="small" type="info" effect="plain">{{ relation.recordCount }} 条记录</ElTag>
							</div>
							<ElButton v-if="!editing" size="small" text type="primary" @click="emit('open-relation', relation)">关系记录</ElButton>
							<ElButton
								v-if="editing"
								size="small"
								text
								:type="removed.has(relation.groupId) ? 'primary' : 'danger'"
								@click="toggleRemove(relation.groupId)"
								>{{
									removed.has(relation.groupId) ? "恢复" : relation.recordCount > 1 ? `移除全部 ${relation.recordCount} 条` : "移除"
								}}</ElButton
							>
						</div>
						<div v-if="!detail?.[direction].length" class="relation-empty">
							暂无{{ direction === "outbound" ? "出向" : "入向" }}关系
						</div>
					</template>
					<p v-if="editing" class="fact-help">同一关系下相同两个对象的多条记录显示为一行；如需只删除其中一条，请使用“关系记录”。</p>
					<div v-for="(addition, index) in additions" :key="index" class="fact-relation-row is-added">
						<span
							><ElTag size="small" type="success">新增</ElTag> {{ addition.customName || relationName(addition.relationTypeRef ?? "") }} →
							{{ targetName(addition.targetInstanceId) }}</span
						><ElButton size="small" text type="danger" @click="additions.splice(index, 1)">撤销</ElButton>
					</div>
					<div v-if="editing" class="relation-add-form">
						<div class="relation-section-heading">新增出向关系</div>
						<FactRelationPicker v-model="newRelationType" v-model:draft="custom" :catalog="catalog" :recommended="outgoingTypes" />
						<ElSelect
							v-model="newTarget"
							:append-to="overlayTarget"
							remote
							filterable
							:remote-method="loadTargets"
							:loading="targetsLoading"
							:disabled="!newRelationType"
							placeholder="按业务标识或名称搜索目标实例"
							@visible-change="targetsVisible"
							><ElOption
								v-for="target in targetOptions"
								:key="target.instanceId"
								:value="target.instanceId"
								:label="`${target.displayName} · ${target.typeName} · ${target.businessIdentityText}`"
						/></ElSelect>
						<ElButton size="small" plain :disabled="!newRelationType || !newTarget || (newRelationType === '__custom__' && !custom.customName.trim())" @click="addRelation">加入修改集</ElButton>
						<p class="fact-help">{{ catalog.constraintMode === 'STRICT' ? '保存时按模型校验关系。' : '可搜索所有类型的实例。关系类型或数量不符时会提示复核。' }}</p>
					</div>
				</ElTabPane>
				<ElTabPane v-if="!creating && detail" label="指标" name="metrics">
					<MetricSlot v-if="activeTab === 'metrics'" :subject="detail.instanceId" :type-id="typeId" :role="writable ? 'MODELER' : 'VIEWER'" @saved="emit('reload')" />
					<p v-if="activeTab === 'metrics'" class="metric-tab-hint">指标在此单独保存，关闭抽屉后仍然保留。</p>
				</ElTabPane>
				<ElTabPane v-if="!creating" label="来源与引用" name="source">
					<ElDescriptions v-if="detail" :column="1" border
						><ElDescriptionsItem label="来源标识">{{ detail.sourceRef }}</ElDescriptionsItem
						><ElDescriptionsItem label="文件内标识">{{ detail.instanceKey ?? "—" }}</ElDescriptionsItem
						><ElDescriptionsItem label="导入批次">{{ detail.batchId ?? "—" }}</ElDescriptionsItem
						><ElDescriptionsItem label="创建时间">{{ detail.createdAt }}</ElDescriptionsItem
						><ElDescriptionsItem label="最近修改">{{ detail.updatedAt ?? "—" }}</ElDescriptionsItem></ElDescriptions
					>
					<p class="fact-help">双向引用可在关系页签查看并跳转。操作记录可从工作台右上角查阅。</p>
				</ElTabPane>
			</ElTabs>
			<TimeHistory
				v-if="modelValue && editing && timeLinks.size"
				ref="historyPanel"
				:key="typeId"
				target="object"
				:owner-id="creating ? '' : detail?.instanceId ?? ''"
				:type-id="typeId"
				:title="displayName.trim() || (creating ? '新建实例' : detail?.displayName ?? '实例')"
				:role="writable ? 'MODELER' : 'VIEWER'"
				:catalog="catalog"
				:values="fields"
				:drafts="timeDrafts"
				@stage="stageHistory"
			/>
		</div>
		<template #footer>
			<div class="fact-drawer-footer">
				<ElButton v-if="!creating && writable" type="danger" text :disabled="saving" @click="emit('delete')">删除实例</ElButton>
				<span class="footer-spacer" />
				<template v-if="editing"
					><ElButton :disabled="saving" @click="cancelEdit">取消</ElButton
					><ElButton type="primary" :loading="saving" :disabled="!type || (!creating && !dirty)" @click="save">{{
						creating ? "创建实例" : "保存"
					}}</ElButton></template
				>
				<template v-else
					><ElButton @click="close()">关闭</ElButton
					><ElButton v-if="writable" type="primary" :disabled="!type" @click="editing = true">编辑</ElButton></template
				>
			</div>
		</template>
	</ElDrawer>
</template>

<script setup lang="ts">
import MetricSlot from "@/modules/metrics/MetricSlot.vue";
import { ArrowRight, Clock } from "@element-plus/icons-vue";
import TimeHistory from "@/modules/temporal/TimeHistory.vue";
import { links, loadLibrary } from "@/modules/temporal/model";
import { historyPatch, type HistoryDraft } from "@/modules/temporal/history-draft";
import { computed, ref, watch } from "vue";
import { ElMessage, ElMessageBox } from "element-plus";
import { isInstanceReference, relationTargetIds } from "@/modules/object-model/types";
import { isSubtype } from "@/modules/object-model/type-hierarchy";
import { applies, businessChoices, choices, dimensionLabel, tree } from "../../classification/model";
import ClassificationTags from "../../classification/ClassificationTags.vue";
import { factApi } from "../api";
import FactRelationPicker from "./FactRelationPicker.vue";
import { emptyCustomRelation, relationFields, changedValues, displayValue, initialFields, nullMeaningLabels, propertyValues } from "../form";
import { useFactOverlay } from "../fullscreen";
import { factTypeColor } from "../presentation";
import type { FactCatalog, FactCreate, FactDetail, FactEdit, FactError, FactReferenceGroup, FactSummary, RelationOp } from "../types";
import FactPropertyField from "./FactPropertyField.vue";

const overlayTarget = useFactOverlay();

const props = defineProps<{
	modelValue: boolean;
	creating: boolean;
	workbench?: boolean;
	business?: {owner:string;dimensionId:string;termId:string;name:string};
	detail: FactDetail | null;
	catalog: FactCatalog;
	writable: boolean;
	saving: boolean;
	loading: boolean;
	error: FactError | null;
}>();
const emit = defineEmits<{
	(event: "update:modelValue", value: boolean): void;
	(event: "save", body: FactCreate | FactEdit): void;
	(event: "delete"): void;
	(event: "reload"): void;
	(event: "select", id: string): void;
	(event: "focus", id: string): void;
	(event: "open-relation", context: import("../types").RelationRecordContext): void;
}>();
const activeTab = ref("overview"),
	typeId = ref("");
const editing = ref(false);
const fields = ref<Record<string, unknown>>({});
const displayName = ref("");
const nameBaseline = ref("");
const nameError = ref("");
const displayNameError = computed(() => nameError.value || props.error?.details?.filter(item => item.fieldPath === "displayName").map(item => item.message).join("；"));
const baseline = ref("{}");
const removed = ref(new Set<string>());
const removedProperties = ref(new Set<string>());
const additions = ref<Extract<RelationOp, { op: "add" }>[]>([]);
const custom = ref(emptyCustomRelation());
const newRelationType = ref(""),
	newTarget = ref("");
const targetOptions = ref<FactSummary[]>([]);
const targetsLoading = ref(false);
let targetRequest = 0;
const type = computed(() => props.catalog.types.find(value => value.id === typeId.value));
const historyPanel = ref<InstanceType<typeof TimeHistory>>();
const timeDrafts = ref<Record<string, HistoryDraft>>({});
function stageHistory(draft: HistoryDraft) {
	if (JSON.stringify(draft.rows) === JSON.stringify(draft.original)) delete timeDrafts.value[draft.bindingId];
	else timeDrafts.value[draft.bindingId] = draft;
	const current = draft.rows.find(row => row.current);
	if (current) fields.value[draft.name] = current.value;
}
const timeLinks = computed(() => new Set(links(props.catalog, "object", typeId.value).map(link => link.attributeId)));
const typeGraph = computed(() => props.catalog.types.map(value => ({ ...value, identityAttrNames: [], layout: { x: 0, y: 0 } })));
watch(newRelationType, () => { newTarget.value = ""; targetOptions.value = []; targetRequest++; targetsLoading.value = false; });
const headerColor = computed(() => factTypeColor(typeId.value));
const availableTypes = computed(() => {
	const b=props.business;
	const dim=props.catalog.classificationDimensions?.find(d=>d.id===b?.dimensionId);
	const dir=dim && tree(dim);
	return props.catalog.types.filter(value=>value.status!=="deprecated"&&!value.isAbstract&&!value.creationDisabled&&value.lifecycle!=="RETIRED"&&
		(!b || (dir && businessChoices(dir,props.catalog.types,value.id,b.owner,b.termId).length)));
});
const scalarAttributes = computed(() => type.value?.attributes.filter(value => !isInstanceReference(value)) ?? []);
const referenceAttributes = computed(() => type.value?.attributes.filter(isInstanceReference) ?? []);
const outgoingTypes = computed(() =>
	props.catalog.relations.filter(value => isSubtype(typeGraph.value, typeId.value, value.sourceType) && value.status !== "deprecated")
);
const unknownFields = computed(() =>
	Object.keys(props.detail?.propertyValues ?? {}).filter(name => !type.value?.attributes.some(value => value.name === name))
);
function hasOverviewValue(value: unknown) {
	return value !== undefined && value !== "" && (!Array.isArray(value) || value.length > 0);
}
function isWideOverviewValue(value: string) {
	return value.length > 60 || value.includes("\n");
}
const overviewAttributes = computed(() => scalarAttributes.value.filter(attribute => hasOverviewValue(fields.value[attribute.name])));
const overviewReferences = computed(() => referenceAttributes.value.filter(attribute => (props.detail?.referenceValues[attribute.name]?.length ?? 0) > 0));
const overviewUnknownFields = computed(() => unknownFields.value.filter(name => !removedProperties.value.has(name) && hasOverviewValue(fields.value[name])));
const directories = computed(() => {
	const effective = (props.catalog.classificationDimensions ?? []).filter(d => applies(d, typeId.value));
	const b=props.business;
	if(b) effective.sort((a,d)=>Number(d.id===b.dimensionId)-Number(a.id===b.dimensionId));
	return effective.map(dim => ({dim,rows:b?.dimensionId===dim.id?businessChoices(tree(dim),props.catalog.types,typeId.value,b.owner,b.termId):choices(tree(dim),props.catalog.types,typeId.value),label:dimensionLabel(dim,effective)}));
});
const selections = ref<Record<string, string[]>>({});
function assigned(id: string) {
	return props.creating || !props.detail ? [] : props.catalog.classificationDimensions?.find(d=>d.id===id)?.links[props.detail.instanceId] ?? [];
}
const presetTerms=ref("");
function resetSelections() {
	selections.value = Object.fromEntries(directories.value.map(({dim}) => [dim.id, [...assigned(dim.id)]]));
	const b=props.business;
	if (b) {
		const rows=directories.value.find(d=>d.dim.id===b.dimensionId)?.rows??[];
		const target=rows.find(t=>t.id===b.termId)??(rows.length===1?rows[0]:undefined);
		if(target) selections.value[b.dimensionId]=[target.id];
	}
	presetTerms.value=JSON.stringify(selections.value);
}
function chooseTerms(id: string, value?: string | string[]) {
	selections.value[id] = Array.isArray(value) ? value : value ? [value] : [];
}
const changedTerms = computed(() => Object.fromEntries(Object.entries(selections.value).filter(([id,values]) => {
	const old = assigned(id);
	return old.length !== values.length || old.some(t=>!values.includes(t));
})));
const dirty = computed(
	() =>
		(props.business?JSON.stringify(selections.value)!==presetTerms.value:Object.keys(changedTerms.value).length > 0) ||
		Object.keys(timeDrafts.value).length > 0 ||
		JSON.stringify(fields.value) !== baseline.value ||
		displayName.value !== nameBaseline.value ||
		removed.value.size > 0 ||
		additions.value.length > 0 ||
		removedProperties.value.size > 0
);

function isIdentity(id: string, name: string) {
	return type.value?.identitySpec.attributes.some(reference => reference === id || reference === name);
}
function fieldError(name: string) {
	return props.error?.details
		?.filter(item => item.fieldPath === `propertyValues.${name}`)
		.map(item => item.message)
		.join("；");
}
function reset() {
	timeDrafts.value = {};
	void loadLibrary();
	typeId.value = props.creating ? (availableTypes.value.find(t=>t.id===props.business?.owner)?.id ?? availableTypes.value[0]?.id ?? "") : (props.detail?.objectTypeRef ?? "");
	resetSelections();
	fields.value = initialFields(type.value, props.creating ? undefined : props.detail?.propertyValues);
	baseline.value = JSON.stringify(fields.value);
	displayName.value = props.creating ? "" : (props.detail?.displayName ?? "");
	nameBaseline.value = displayName.value;
	nameError.value = "";
	removed.value = new Set();
	removedProperties.value = new Set();
	additions.value = [];
	editing.value = props.creating;
	custom.value = emptyCustomRelation();
	newRelationType.value = "";
	newTarget.value = "";
	targetOptions.value = [];
}
watch(
	() => [props.modelValue, props.detail, props.creating],
	() => {
		if (props.modelValue) {
			reset();
			activeTab.value = "overview";
		}
	}
);
function changeType() {
	timeDrafts.value = {};
	resetSelections();
	fields.value = initialFields(type.value);
	baseline.value = "";
}
function toggleRemove(id: string) {
	const next = new Set(removed.value);
	if (next.has(id)) next.delete(id);
	else next.add(id);
	removed.value = next;
}
function relationGroups() {
	return [...(props.detail?.outbound ?? []), ...(props.detail?.inbound ?? [])];
}
function recordTotal(direction: "outbound" | "inbound") {
	return (props.detail?.[direction] ?? []).reduce((total, relation) => total + (relation.recordCount ?? 1), 0);
}
function relationTooltip(relation: FactReferenceGroup) {
	if ((relation.recordCount ?? 1) <= 1) return "";
	const previews = (relation.recordPreview ?? []).map(record => record.recordId ?? record.relationId ?? "").filter(Boolean);
	return `${relation.relationName} · ${relation.recordCount} 条记录${previews.length ? `\n${previews.join("\n")}` : ""}`;
}
/** A group removal expands to every record it holds; record-level deletes stay in the record drawer. */
function removalOps() {
	return [...removed.value].flatMap(groupId => {
		const group = relationGroups().find(item => item.groupId === groupId);
		const recordIds = group?.recordIds?.length ? group.recordIds : group?.relationId ? [group.relationId] : [];
		return recordIds.map(relationId => ({ op: "remove" as const, relationId }));
	});
}
function togglePropertyRemoval(name: string) {
	const next = new Set(removedProperties.value);
	if (next.has(name)) next.delete(name);
	else next.add(name);
	removedProperties.value = next;
}
function relationName(id: string) {
	return props.catalog.relations.find(value => value.id === id)?.name ?? id;
}
function targetName(id: string) {
	return targetOptions.value.find(value => value.instanceId === id)?.displayName ?? id;
}
function targetsVisible(visible: boolean) {
	if (visible) void loadTargets("");
}
async function loadTargets(query: string) {
	const relation = outgoingTypes.value.find(value => value.id === newRelationType.value);
	if (!newRelationType.value || (!relation && props.catalog.constraintMode === "STRICT")) return;
	const token = ++targetRequest;
	targetsLoading.value = true;
	try {
		const result = await factApi.list({ type: relation && props.catalog.constraintMode === "STRICT" ? relationTargetIds(relation).join(",") : undefined, q: query, pageSize: 100, includeSubtypes: true });
		if (token === targetRequest) {
			const preferred = (target: FactSummary) => relation && relationTargetIds(relation).some(id => isSubtype(typeGraph.value, target.objectTypeRef, id));
			targetOptions.value = result.items.sort((a, b) => Number(!!preferred(b)) - Number(!!preferred(a)));
		}
	} catch (error) {
		ElMessage.error({ message: (error as FactError).message, appendTo: overlayTarget.value });
	} finally {
		if (token === targetRequest) targetsLoading.value = false;
	}
}
function addRelation() {
	if (!props.detail || !newTarget.value || !newRelationType.value) return;
	const definition = props.catalog.relations.find(value => value.id === newRelationType.value);
	if (definition?.recordSchema) {
		// Record-enabled relations keep one entry per record; an existing pair must add a record, never a duplicate edge.
		const existing = (props.detail.outbound ?? []).find(
			group => group.relationTypeRef === newRelationType.value && group.targetInstanceId === newTarget.value
		);
		emit("open-relation", {
			relationTypeRef: newRelationType.value,
			sourceInstanceId: props.detail.instanceId,
			targetInstanceId: newTarget.value,
			groupId: existing?.groupId,
			createRecord: true
		});
		newTarget.value = "";
		return;
	}
	additions.value.push({
		op: "add",
		...relationFields(newRelationType.value, custom.value),
		sourceInstanceId: props.detail.instanceId,
		targetInstanceId: newTarget.value
	});
	custom.value = emptyCustomRelation();
	newTarget.value = "";
}
async function canLeave() {
	if (props.saving) return false;
	if (!dirty.value) return true;
	try {
		await ElMessageBox.confirm("当前修改尚未保存，是否放弃修改？", "未保存修改", {
			appendTo: overlayTarget.value,
			confirmButtonText: "放弃修改",
			cancelButtonText: "继续编辑",
			type: "warning"
		});
		return true;
	} catch {
		return false;
	}
}
async function close(done?: () => void) {
	if (await canLeave()) {
		done?.();
		emit("update:modelValue", false);
	}
}
async function cancelEdit() {
	if (!(await canLeave())) return;
	if (props.creating || props.workbench) emit("update:modelValue", false);
	else reset();
}
function save() {
	if (!props.writable || props.saving) return;
	if (props.creating && !availableTypes.value.some(t => t.id === typeId.value)) {
		ElMessage.warning("请选择可新建实例的对象类型");
		return;
	}
	nameError.value = !displayName.value.trim() ? "请填写展示名称" : [...displayName.value.trim()].length > 80 ? "展示名称最多80个字符" : "";
	if (nameError.value) return;
	const b=props.business;
	if(b){
		const values=selections.value[b.dimensionId]??[];
		const rows=directories.value.find(d=>d.dim.id===b.dimensionId)?.rows??[];
		if(!values.length||!values.every(id=>rows.some(row=>row.id===id))) {
			ElMessage.warning("请选择「"+b.name+"」范围内的有效分类");
			return;
		}
	}
	try {
		const values = propertyValues(type.value, fields.value);
		const recordPatch = Object.keys(changedTerms.value).length ? { classifications: changedTerms.value } : {};
		if (props.creating) {
			emit("save", {
				...recordPatch,
				objectTypeRef: typeId.value,
				displayName: displayName.value.trim(),
				...historyPatch(values, timeDrafts.value)
			});
		} else {
			const previous = { ...props.detail?.propertyValues };
			for (const name of unknownFields.value) delete previous[name];
			emit("save", {
				...recordPatch,
				...(displayName.value !== nameBaseline.value ? { displayName: displayName.value.trim() } : {}),
				...historyPatch(changedValues(previous, values, type.value), timeDrafts.value),
				unsetProperties: [...removedProperties.value],
				relationOps: [...removalOps(), ...additions.value]
			});
		}
	} catch (error) {
		ElMessage.error({ message: (error as Error).message, appendTo: overlayTarget.value });
	}
}
function showRelations() {
	activeTab.value = "relations";
}
function startEditing(relations: boolean) {
	if (!props.writable || !type.value || props.saving) return;
	editing.value = true;
	if (relations) showRelations();
	else activeTab.value = "properties";
}
defineExpose({ canLeave, showRelations, startEditing });
</script>

<style>
.fact-editor-drawer .el-drawer__header {
	margin-bottom: 0;
}

.fact-editor-drawer .el-drawer__body {
	padding-top: 8px;
}
</style>

<style scoped>
.fact-drawer-heading,
.fact-drawer-footer {
	display: flex;
	gap: 8px;
	align-items: center;
}

.fact-drawer-heading strong {
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
}

.fact-drawer-heading > i {
	flex-shrink: 0;
	width: 10px;
	height: 10px;
	border-radius: 50%;
}

.fact-drawer-identity {
	margin-top: 5px;
	font-family: Consolas, Menlo, monospace;
	font-size: 11px;
	color: var(--el-text-color-secondary);
	overflow-wrap: anywhere;
}

.fact-drawer-meta {
	display: flex;
	flex-wrap: wrap;
	gap: 6px;
	margin-top: 8px;
}

.fact-drawer-basics {
	display: flex;
	flex-wrap: wrap;
	gap: 4px 16px;
	align-items: center;
	margin-top: 10px;
	font-size: 12px;
	line-height: 1.6;
	color: var(--el-text-color-regular);
	overflow-wrap: anywhere;
}

.fact-drawer-basics > span > span {
	color: var(--el-text-color-secondary);
}

.footer-spacer {
	flex: 1;
}

.fact-drawer-alert {
	margin-bottom: 10px;
}

.fact-help,
.relation-empty {
	font-size: 12px;
	line-height: 1.7;
	color: var(--el-text-color-secondary);
}

p.fact-help {
	margin: 12px 0;
}

.overview-values {
	display: grid;
	grid-template-columns: repeat(2, minmax(0, 1fr));
	gap: 10px;
}

.overview-value {
	min-width: 0;
	padding: 12px 14px;
	background: var(--el-fill-color-light);
	border-radius: 6px;
}

.overview-value.is-wide {
	grid-column: 1 / -1;
}

.overview-label {
	margin-bottom: 6px;
	font-size: 12px;
	color: var(--el-text-color-secondary);
	overflow-wrap: anywhere;
}

.overview-text {
	font-size: 13px;
	line-height: 1.7;
	color: var(--el-text-color-primary);
	overflow-wrap: anywhere;
	white-space: pre-wrap;
}

.overview-links {
	display: flex;
	flex-wrap: wrap;
	gap: 4px 10px;
}

.overview-links :deep(.el-button) {
	height: auto;
	padding: 0;
	margin: 0;
	text-align: left;
	overflow-wrap: anywhere;
	white-space: normal;
}

.relation-section-heading {
	display: flex;
	gap: 8px;
	margin: 18px 0 8px;
	font-size: 13px;
	font-weight: 600;
}

.relation-section-heading span {
	color: var(--el-text-color-placeholder);
}

.fact-relation-row {
	display: flex;
	gap: 8px;
	align-items: center;
	justify-content: space-between;
	padding: 8px 0;
	font-size: 12px;
	border-bottom: 1px solid var(--el-border-color-lighter);
}

.fact-relation-row > div {
	display: flex;
	gap: 8px;
	align-items: center;
	min-width: 0;
}

.fact-relation-row.is-removed > div {
	text-decoration: line-through;
	opacity: 0.45;
}

.fact-relation-row.is-added {
	color: var(--el-color-success);
}

.relation-add-form {
	display: flex;
	flex-direction: column;
	gap: 10px;
	padding-top: 8px;
	margin-top: 14px;
	border-top: 1px solid var(--el-border-color);
}

.derived-property {
	padding: 12px 0;
	font-size: 13px;
	border-bottom: 1px solid var(--el-border-color-lighter);
}

.derived-property > div {
	margin-bottom: 5px;
}

.el-select {
	width: 100%;
}
</style>
