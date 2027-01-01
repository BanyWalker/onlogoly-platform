<template>
	<ElDrawer :model-value="modelValue" :append-to="overlayTarget" :title="`关系记录 · ${relationLabel}`" size="680px" :before-close="close" @closed="reset">
		<p class="endpoints">{{ instanceName(context?.sourceInstanceId) }} → {{ relationLabel }} → {{ instanceName(context?.targetInstanceId) }}</p>
		<ElAlert v-if="error" :title="error.message" type="error" :closable="false" show-icon>
			<div v-for="(item, index) in error.details ?? []" :key="index">{{ item.fieldPath }}：{{ item.message }}</div>
			<ElButton v-if="error.code === 'OF_REVISION_CONFLICT'" text @click="reload">重新加载记录</ElButton>
		</ElAlert>
		<div v-loading="loading || busy">
			<template v-if="editing">
				<ElAlert v-if="catalog.constraintMode !== 'STRICT'" type="info" :closable="false" title="除业务标识外，缺少必填关系属性时可先保存，稍后补齐。" />
				<p>{{ selected ? `编辑关系记录 ${selected.recordId}` : '新增关系记录' }}</p>
				<ElFormItem v-if="!selected && sourceRule" label="来源资料" :required="!!sourceRule.min">
					<ElSelect v-model="sourceId" filterable clearable placeholder="选择本条记录的来源资料">
						<ElOption v-for="(doc,key) in directory?.documents" :key="key" :label="doc.name" :value="key" />
					</ElSelect>
				</ElFormItem>
				<InlineTime :owner-id="selected?.recordId" :link="timeLinks.find(b => !b.attributeId)" :drafts="timeDrafts" @change="setTimes" />
				<template v-for="attribute in scalarAttributes" :key="attribute.id">
					<FactPropertyField v-model="fields[attribute.id]" :attribute="attribute" :editing="writable" :creating="!selected" :identity="definition?.recordSchema?.identitySpec?.attributes.includes(attribute.id)" :endpoint-type="fieldEndpointType(attribute)" />
					<InlineTime
						:owner-id="selected?.recordId"
						:previous="selected?.propertyValues?.[attribute.id]"
						:value="fields[attribute.id]"
						:link="timeLinks.find(b => b.attributeId === attribute.id)" :drafts="timeDrafts" @change="setTimes" />
				</template>
				<ElForm label-position="top">
					<ElFormItem v-for="attribute in referenceAttributes" :key="attribute.id" :label="attribute.name" :required="attribute.required">
						<ElSelect v-model="references[attribute.id]" :append-to="overlayTarget" multiple filterable remote :remote-method="(query: string) => loadTargets(attribute, query)" :disabled="!writable || (!!selected && !!attribute.readOnlyNature)" @visible-change="(visible: boolean) => visible && loadTargets(attribute, '')">
							<ElOption v-for="target in targetOptions[attribute.id] ?? []" :key="target.instanceId" :value="target.instanceId" :label="`${target.displayName} · ${target.instanceId}`" />
						</ElSelect>
					</ElFormItem>
				</ElForm>
				<ElEmpty v-if="!attributes.length" description="该关系未定义业务属性，仍可保存独立记录" :image-size="60" />
				<div class="actions"><ElButton :disabled="busy" @click="cancelEdit">取消编辑</ElButton><ElButton type="primary" :disabled="!writable" :loading="busy" @click="save">保存记录</ElButton></div>
			</template>
			<template v-else>
				<div class="actions"><span>关系记录（{{ total }}）</span><ElButton v-if="writable && canAdd" type="primary" plain @click="beginEdit()">新增关系记录</ElButton></div>
				<TimeHistory v-if="definition && records.length && timeLinks.some(b => !b.attributeId)" :records="records.filter(r => !r.customName).map(r => ({ id: r.recordId, name: recordTitle(r) }))" :group-id="groupId" :owner-id="groupId" target="relation" :title="relationLabel" :type-id="definition.id" :catalog="catalog" :role="historyRole ?? role" @saved="emit('saved');load()" />
				<ElEmpty v-if="!records.length" description="暂无关系记录" />
				<article v-for="record in records" :key="record.recordId" class="record-card">
					<div class="record-heading"><strong>{{ recordTitle(record) }}</strong><span>{{ record.recordId }}</span></div>
					<TimeHistory v-if="definition && !record.customName" :group-id="groupId" :single-record="total === 1" :values="record.propertyValues" :owner-id="record.recordId" target="relation" :title="relationLabel+' · '+record.recordId" :type-id="definition.id" :catalog="catalog" :role="historyRole ?? role" @saved="emit('saved');load()" />
					<MetricSlot compact v-if="definition && !record.customName" :subject="record.recordId" :type-id="definition.id" :role="historyRole ?? role" @saved="emit('saved');load()" />
					<SeriesExplorer v-if="definition && !record.customName" :owner-id="record.recordId" :role="historyRole ?? role" @saved="emit('saved');load()" />
					<p v-if="record.customName"><ElTag size="small">模型外关系</ElTag> {{ record.customName }}</p>
					<p v-if="record.note">{{ record.note }}</p>
					<dl><template v-for="attribute in scalarAttributes" :key="attribute.id"><dt>{{ attribute.name }}</dt><dd>{{ displayValue(record.propertyValues?.[attribute.id], attribute) }}</dd></template>
						<template v-for="attribute in referenceAttributes" :key="attribute.id"><dt>{{ attribute.name }}</dt><dd>{{ record.referenceValues[attribute.id]?.map(item => item.displayName).join('、') || '未关联' }}</dd></template></dl>
					<div class="actions"><EvidenceButton :target="'edge:'+record.recordId" /><ElButton v-if="writable && record.customName" text type="primary" @click="startPromotion(record)">提升为模型关系</ElButton><ElButton v-if="writable && definition?.recordSchema" text type="primary" @click="beginEdit(record)">编辑</ElButton><ElButton v-if="writable" text type="danger" @click="remove(record)">删除此记录</ElButton><ElButton text @click="showHistory(record)">修改历史</ElButton></div>
				</article>
				<ElPagination v-if="total > 50" v-model:current-page="page" :page-size="50" :total="total" layout="prev, pager, next, total" @current-change="load" />
			</template>
		</div>
		<ElDialog v-model="promoting" :append-to="overlayTarget" title="提升为模型关系" width="490px" :close-on-click-modal="false" :show-close="!busy">
			<p>{{ promotionSource?.typeName }} → {{ promotionRecord?.customName }} → {{ promotionTarget?.typeName }}</p>
			<ElSelect v-model="promotionType" :append-to="overlayTarget" filterable :disabled="busy" placeholder="选择正式关系">
				<ElOption v-for="r in matches" :key="r.id" :value="r.id" :label="r.name + ' · ' + r.id" />
				<ElOption v-if="!matches.some(r => r.name === promotionRecord?.customName)" value="__new__" label="新建同名模型关系" />
			</ElSelect>
			<p v-if="promotionType === '__new__'">将在对象建模中新建普通关联，出向和入向均为 0..N，再绑定这条记录。模型定义单独保存。</p>
			<p>仅更新这条记录，保留编号、来源和说明。其他同名关系不会自动变更。</p>
			<ElAlert v-if="promotionError" type="error" :title="promotionError" :closable="false" />
			<template #footer>
				<ElButton :disabled="busy" @click="promoting = false">取消</ElButton>
				<ElButton type="primary" :disabled="!promotionType" :loading="busy" @click="promote">确认提升</ElButton>
			</template>
		</ElDialog>
		<ElDialog v-model="historyVisible" :append-to="overlayTarget" title="关系记录修改历史" width="760px"><ElTable :data="historyRows" max-height="420"><ElTableColumn prop="time" label="时间" width="200" /><ElTableColumn prop="action" label="操作" width="80" /><ElTableColumn prop="actor" label="操作人" width="120" /><ElTableColumn prop="changes" label="变更内容" min-width="240" /></ElTable></ElDialog>
	</ElDrawer>
</template>

<script setup lang="ts">
import EvidenceButton from "@/modules/fact-management/EvidenceButton.vue";
import { sources, type EvidenceIndex } from "@/modules/fact-management/evidence";
import MetricSlot from "@/modules/metrics/MetricSlot.vue";
import InlineTime from "@/modules/temporal/InlineTime.vue";
import { links, loadLibrary, changes, type Values } from "@/modules/temporal/model";
import TimeHistory from "@/modules/temporal/TimeHistory.vue";
import SeriesExplorer from "@/modules/temporal/SeriesExplorer.vue";
import { isInstanceReference } from "@/modules/object-model/types";
import { computed, ref, watch } from "vue";
import { ElMessage, ElMessageBox } from "element-plus";
import type { AttributeDef } from "@/modules/object-model/types";
import { factApi } from "../api";
import { objectModelApi } from "@/modules/object-model/api";
import { displayValue, propertyValues, matchingRelations } from "../form";
import { useFactOverlay } from "../fullscreen";
import type { FactCatalog, FactError, FactRole, FactSummary, RelationRecordContext, RelationRecordDetail } from "../types";
import FactPropertyField from "./FactPropertyField.vue";

const props = defineProps<{ modelValue: boolean; context: RelationRecordContext | null; catalog: FactCatalog; role: FactRole; historyRole?: FactRole; revision: number; nodes: FactSummary[] }>();
const emit = defineEmits<{ (event: "update:modelValue", value: boolean): void; (event: "saved"): void }>();
const overlayTarget = useFactOverlay();
const records = ref<RelationRecordDetail[]>([]), total = ref(0), page = ref(1), snapshotRevision = ref(0);
const loading = ref(false), busy = ref(false), editing = ref(false), selected = ref<RelationRecordDetail | null>(null), error = ref<FactError | null>(null);
const fields = ref<Record<string, unknown>>({}), references = ref<Record<string, string[]>>({}), targetOptions = ref<Record<string, FactSummary[]>>({});
const groupId = ref(""), historyVisible = ref(false), history = ref<{ items: { operatedAt: string; operatedBy: string; recordKind: string; before?: { propertyValues?: Record<string, unknown> }; after?: { propertyValues?: Record<string, unknown> } }[] }>({ items: [] });
const historyRows = computed(() => history.value.items.map(item => ({
	time: item.operatedAt ? new Date(item.operatedAt).toLocaleString() : "—", actor: item.operatedBy,
	action: ({ RELATION_PROMOTE: "提升", RELATION_RECORD_CREATE: "创建", RELATION_RECORD_UPDATE: "修改", RELATION_RECORD_DELETE: "删除" } as Record<string, string>)[item.recordKind] ?? item.recordKind,
	changes: scalarAttributes.value.filter(attribute => JSON.stringify(item.before?.propertyValues?.[attribute.id]) !== JSON.stringify(item.after?.propertyValues?.[attribute.id])).map(attribute => `${attribute.name}：${displayValue(item.before?.propertyValues?.[attribute.id], attribute)} → ${displayValue(item.after?.propertyValues?.[attribute.id], attribute)}`).join("；") || "引用或记录信息变更"
})));
let requestKey = "", requestBody = "", generation = 0, baseline = "";
const definition = computed(() => props.catalog.relations.find(type => type.id === props.context?.relationTypeRef));
const relationLabel = computed(() => definition.value?.name ?? records.value[0]?.relationName ?? "关系");
const promoting = ref(false), promotionType = ref(""), promotionError = ref("");
const promotionSource = ref<FactSummary>(), promotionTarget = ref<FactSummary>(), promotionRecord = ref<RelationRecordDetail>();
const matches = computed(() => promotionSource.value && promotionTarget.value
	? matchingRelations(props.catalog.relations, promotionSource.value, promotionTarget.value, props.catalog.types) : []);
async function startPromotion(record: RelationRecordDetail) {
	busy.value = true;
	try {
		const [source, target] = await Promise.all([factApi.detail(record.sourceInstanceId), factApi.detail(record.targetInstanceId)]);
		if (source.revision !== snapshotRevision.value || target.revision !== source.revision) throw new Error("实例已更新，请刷新后重试");
		promotionSource.value = source;
		promotionTarget.value = target;
		promotionRecord.value = record;
		promotionType.value = matches.value.find(r => r.name === record.customName)?.id ?? "__new__";
		promotionError.value = "";
		promoting.value = true;
	} catch (failure) {
		ElMessage.error((failure as Error).message);
	} finally {
		busy.value = false;
	}
}
async function promote() {
	const record = promotionRecord.value, source = promotionSource.value, target = promotionTarget.value;
	if (!record || !source || !target || !writable.value || busy.value) return;
	busy.value = true;
	promotionError.value = "";
	let created = false;
	try {
		if (promotionType.value === "__new__") {
			const relation = await objectModelApi.createRelation({
				name: record.customName, sourceType: source.objectTypeRef, targetType: target.objectTypeRef,
				compositionKind: "Association",
				sourceCardinality: { min: 0, max: "N" }, targetCardinality: { min: 0, max: "N" }
			});
			promotionType.value = relation.id;
			created = true;
		}
		const result = await factApi.promote(record.recordId, promotionType.value, props.role, snapshotRevision.value);
		promoting.value = false;
		emit("update:modelValue", false);
		emit("saved");
		if (result.warnings?.length) ElMessage.warning("已提升，仍有待复核项。" + result.warnings[0].message);
		else ElMessage.success("已提升为模型关系，原记录编号保留");
	} catch (failure) {
		promotionError.value = (created ? "模型定义已创建，原记录尚未绑定。请刷新后选择已有关系。" : "") + (failure as Error).message;
		if (created) emit("saved");
	} finally {
		busy.value = false;
	}
}
const attributes = computed(() => definition.value?.recordSchema?.attributes ?? []);
const scalarAttributes = computed(() => attributes.value.filter(attribute => !isInstanceReference(attribute)));
const referenceAttributes = computed(() => attributes.value.filter(isInstanceReference));
const writable = computed(() => props.role === "MODELER");
const canAdd = computed(() => !total.value || (!!definition.value?.recordSchema && (props.catalog.constraintMode !== "STRICT" || definition.value.recordPolicy?.maxRecordsPerPair === undefined || definition.value.recordPolicy.maxRecordsPerPair === "N" || total.value < definition.value.recordPolicy.maxRecordsPerPair)));
const timeDrafts = ref<Record<string, Values>>({});
function setTimes(id: string, times: Values) {
	timeDrafts.value[id] = times;
}
const timeLinks = computed(() => links(props.catalog, "relation", props.context?.relationTypeRef || ""));
const sourceId=ref(""), directory=ref<EvidenceIndex>();
const sourceRule=computed(()=>directory.value?.requirements?.[props.context?.relationTypeRef || ""]);
const draftText = () => JSON.stringify({ sourceId:sourceId.value,fields: fields.value, references: references.value, times: timeDrafts.value });
function clone<T>(value: T): T { return JSON.parse(JSON.stringify(value)) as T; }
function instanceName(id?: string) { return props.nodes.find(node => node.instanceId === id)?.displayName ?? id ?? ""; }
function fieldEndpointType(attribute: AttributeDef) {
	const id = attribute.fieldReference?.scope === "SOURCE" ? props.context?.sourceInstanceId : props.context?.targetInstanceId;
	return props.nodes.find(node => node.instanceId === id)?.objectTypeRef;
}
function recordTitle(record: RelationRecordDetail) {
	const title = attributes.value.find(attribute => attribute.displayAsName);
	return title ? displayValue(record.propertyValues?.[title.id], title) : `${definition.value?.name ?? '关系'}记录`;
}
function beginEdit(record?: RelationRecordDetail) {
	sourceId.value="";
	if (!record) sources().then(index=>{directory.value=index;}).catch(()=>ElMessage.warning("来源资料暂时不可用"));
	timeDrafts.value = {};
	selected.value = record ?? null; error.value = null;
	fields.value = record ? clone(record.propertyValues ?? {}) : Object.fromEntries(scalarAttributes.value.filter(attribute => attribute.defaultValue !== undefined).map(attribute => [attribute.id, clone(attribute.defaultValue)]));
	references.value = clone(record?.referenceLinks ?? {});
	for (const attribute of referenceAttributes.value) targetOptions.value[attribute.id] = record?.referenceValues[attribute.id] ?? [];
	requestKey = crypto.randomUUID(); requestBody = ""; editing.value = true; baseline = draftText();
}
async function load() {
	if (!groupId.value) { records.value = []; total.value = 0; return; }
	const token = ++generation; loading.value = true;
	try { const result = await factApi.relationRecords(groupId.value, page.value); if (token !== generation) return; records.value = result.items; total.value = result.total; snapshotRevision.value = result.revision; }
	catch (caught) { if (token === generation) error.value = caught as FactError; }
	finally { if (token === generation) loading.value = false; }
}
async function loadTargets(attribute: AttributeDef, query: string) {
	try {
		const result = await factApi.list({ type: attribute.referenceTarget?.join(","), q: query, pageSize: 100, includeSubtypes: true });
		const selectedTargets = (targetOptions.value[attribute.id] ?? []).filter(target => references.value[attribute.id]?.includes(target.instanceId));
		targetOptions.value[attribute.id] = [...new Map([...selectedTargets, ...result.items].map(target => [target.instanceId, target])).values()];
	} catch (caught) { error.value = caught as FactError; }
}
async function save() {
	if (!props.context || busy.value || !writable.value) return;
	error.value = null; busy.value = true;
	try {
		const values = propertyValues({ attributes: scalarAttributes.value.map(attribute => ({ ...attribute, name: attribute.id })) }, fields.value);
		const referenceLinks = Object.fromEntries(referenceAttributes.value.filter(attribute => !selected.value || !attribute.readOnlyNature || selected.value.referenceLinks?.[attribute.id] !== undefined).map(attribute => [attribute.id, references.value[attribute.id] ?? []]));
		const timePatch = Object.keys(timeDrafts.value).length ? { temporalChanges: changes(timeDrafts.value) } : {};
		if (!selected.value && sourceRule.value?.min && !sourceId.value) { ElMessage.warning("请为该关系记录选择来源资料"); return; }
		const body = { propertyValues: values, referenceLinks, ...timePatch, ...(!selected.value && sourceId.value ? {evidenceIds:[sourceId.value]} : {}) };
		const revision = snapshotRevision.value;
		let result: RelationRecordDetail;
		if (selected.value) result = await factApi.updateRelationRecord(selected.value.recordId, { ...body, unsetProperties: Object.keys(selected.value.propertyValues ?? {}).filter(id => !(id in values)) }, props.role, revision);
		else {
			const serialized = JSON.stringify(body); if (requestBody && requestBody !== serialized) requestKey = crypto.randomUUID(); requestBody = serialized;
			const { relationTypeRef, sourceInstanceId, targetInstanceId } = props.context;
			result = await factApi.createRelationRecord({ relationTypeRef, sourceInstanceId, targetInstanceId, ...(definition.value?.recordSchema ? body : timePatch) }, props.role, revision, requestKey);
		}
		if (result.warnings?.length) ElMessage.warning("已保存，仍有待复核项。" + result.warnings[0].message);
		groupId.value = result.groupId ?? ""; snapshotRevision.value = result.revision; editing.value = false; selected.value = null; page.value = 1;
		emit("saved"); await load();
	} catch (caught) { error.value = (caught as FactError).code ? caught as FactError : { code: "VALUE_INVALID", message: (caught as Error).message, details: [], retryable: false }; }
	finally { busy.value = false; }
}
async function remove(record: RelationRecordDetail) {
	try { await ElMessageBox.confirm("仅删除这条关系记录；其他记录保留。", "删除关系记录", { appendTo: overlayTarget.value, type: "warning", confirmButtonText: "确定", cancelButtonText: "取消" }); }
	catch { return; }
	busy.value = true; error.value = null;
	try {
		const result = await factApi.deleteRelationRecord(record.recordId, props.role, snapshotRevision.value); snapshotRevision.value = result.revision;
		if (result.warnings?.length) ElMessage.warning("已删除，仍有待复核项。" + result.warnings[0].message);
		total.value--; if (!total.value) { records.value = []; groupId.value = ""; } else { page.value = Math.min(page.value, Math.ceil(total.value / 50)); await load(); }
		emit("saved");
	} catch (caught) { error.value = caught as FactError; }
	finally { busy.value = false; }
}
async function showHistory(record: RelationRecordDetail) { try { history.value = await factApi.relationRecordHistory(record.recordId); historyVisible.value = true; } catch (caught) { error.value = caught as FactError; } }
async function allowLeave() {
	if (busy.value) return false;
	if (!editing.value || baseline === draftText()) return true;
	try { await ElMessageBox.confirm("放弃未保存的关系记录修改？", "未保存修改", { appendTo: overlayTarget.value, type: "warning", confirmButtonText: "放弃修改", cancelButtonText: "继续编辑" }); return true; } catch { return false; }
}
async function close(done: () => void) { if (await allowLeave()) { emit("update:modelValue", false); done(); } }
async function cancelEdit() { if (!(await allowLeave())) return; editing.value = false; error.value = null; }
async function reload() { if (!(await allowLeave())) return; editing.value = false; error.value = null; snapshotRevision.value = (await factApi.catalog()).revision; await load(); }
function reset() { promoting.value = false; generation++; records.value = []; total.value = 0; editing.value = false; error.value = null; historyVisible.value = false; }
watch(() => [props.modelValue, props.context] as const, async ([visible]) => {
	if (!visible) return;
	reset(); void loadLibrary(); snapshotRevision.value = props.revision; groupId.value = props.context?.groupId ?? ""; page.value = 1;
	if (groupId.value) await load();
	if (writable.value && (!groupId.value || props.context?.createRecord)) beginEdit();
});
defineExpose({ canLeave: allowLeave });
</script>

<style scoped>
.endpoints { color: var(--el-text-color-secondary); line-height: 1.7; }
.actions, .record-heading { display: flex; gap: 10px; align-items: center; margin: 16px 0; }
.actions > span, .record-heading > strong { flex: 1; }
.record-heading > span { color: var(--el-text-color-secondary); font-size: 12px; }
.record-card { padding: 0 16px; margin: 14px 0; border: 1px solid var(--el-border-color); border-radius: 6px; }
dl { display: grid; grid-template-columns: 130px 1fr; gap: 10px; font-size: 13px; }
dt { color: var(--el-text-color-secondary); }
dd { margin: 0; overflow-wrap: anywhere; white-space: pre-wrap; }
.history { max-height: 400px; overflow: auto; white-space: pre-wrap; }
</style>
