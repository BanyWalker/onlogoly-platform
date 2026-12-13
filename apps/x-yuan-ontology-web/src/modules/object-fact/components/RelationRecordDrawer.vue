<template>
	<ElDrawer :model-value="modelValue" :append-to="overlayTarget" :title="`关系记录 · ${definition?.name ?? '关系'}`" size="680px" :before-close="close" @closed="reset">
		<p class="endpoints">{{ instanceName(context?.sourceInstanceId) }} → {{ definition?.name }} → {{ instanceName(context?.targetInstanceId) }}</p>
		<ElAlert v-if="error" :title="error.message" type="error" :closable="false" show-icon>
			<div v-for="(item, index) in error.details ?? []" :key="index">{{ item.fieldPath }}：{{ item.message }}</div>
			<ElButton v-if="error.code === 'OF_REVISION_CONFLICT'" text @click="reload">重新加载记录</ElButton>
		</ElAlert>
		<div v-loading="loading || busy">
			<template v-if="editing">
				<p>{{ selected ? `编辑关系记录 ${selected.recordId}` : '新增关系记录' }}</p>
				<FactPropertyField v-for="attribute in scalarAttributes" :key="attribute.id" v-model="fields[attribute.id]" :attribute="attribute" :editing="writable" :creating="!selected" :identity="definition?.recordSchema?.identitySpec?.attributes.includes(attribute.id)" />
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
				<ElEmpty v-if="!records.length" description="暂无关系记录" />
				<article v-for="record in records" :key="record.recordId" class="record-card">
					<div class="record-heading"><strong>{{ recordTitle(record) }}</strong><span>{{ record.recordId }}</span></div>
					<dl><template v-for="attribute in scalarAttributes" :key="attribute.id"><dt>{{ attribute.name }}</dt><dd>{{ displayValue(record.propertyValues?.[attribute.id], attribute) }}</dd></template>
						<template v-for="attribute in referenceAttributes" :key="attribute.id"><dt>{{ attribute.name }}</dt><dd>{{ record.referenceValues[attribute.id]?.map(item => item.displayName).join('、') || '未关联' }}</dd></template></dl>
					<div class="actions"><span>来源：{{ record.sourceRef }}</span><ElButton v-if="writable && definition?.recordSchema" text type="primary" @click="beginEdit(record)">编辑</ElButton><ElButton v-if="writable" text type="danger" @click="remove(record)">删除此记录</ElButton><ElButton text @click="showHistory(record)">修改历史</ElButton></div>
				</article>
				<ElPagination v-if="total > 50" v-model:current-page="page" :page-size="50" :total="total" layout="prev, pager, next, total" @current-change="load" />
			</template>
		</div>
		<ElDialog v-model="historyVisible" :append-to="overlayTarget" title="关系记录修改历史" width="760px"><ElTable :data="historyRows" max-height="420"><ElTableColumn prop="time" label="时间" width="200" /><ElTableColumn prop="action" label="操作" width="80" /><ElTableColumn prop="actor" label="操作人" width="120" /><ElTableColumn prop="changes" label="变更内容" min-width="240" /></ElTable></ElDialog>
	</ElDrawer>
</template>

<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { ElMessageBox } from "element-plus";
import type { AttributeDef } from "@/modules/object-model/types";
import { factApi } from "../api";
import { displayValue, propertyValues } from "../form";
import { useFactOverlay } from "../fullscreen";
import type { FactCatalog, FactError, FactRole, FactSummary, RelationRecordContext, RelationRecordDetail } from "../types";
import FactPropertyField from "./FactPropertyField.vue";

const props = defineProps<{ modelValue: boolean; context: RelationRecordContext | null; catalog: FactCatalog; role: FactRole; revision: number; nodes: FactSummary[] }>();
const emit = defineEmits<{ (event: "update:modelValue", value: boolean): void; (event: "saved"): void }>();
const overlayTarget = useFactOverlay();
const records = ref<RelationRecordDetail[]>([]), total = ref(0), page = ref(1), snapshotRevision = ref(0);
const loading = ref(false), busy = ref(false), editing = ref(false), selected = ref<RelationRecordDetail | null>(null), error = ref<FactError | null>(null);
const fields = ref<Record<string, unknown>>({}), references = ref<Record<string, string[]>>({}), targetOptions = ref<Record<string, FactSummary[]>>({});
const groupId = ref(""), historyVisible = ref(false), history = ref<{ items: { operatedAt: string; operatedBy: string; recordKind: string; before?: { propertyValues?: Record<string, unknown> }; after?: { propertyValues?: Record<string, unknown> } }[] }>({ items: [] });
const historyRows = computed(() => history.value.items.map(item => ({
	time: item.operatedAt ? new Date(item.operatedAt).toLocaleString() : "—", actor: item.operatedBy,
	action: ({ RELATION_RECORD_CREATE: "创建", RELATION_RECORD_UPDATE: "修改", RELATION_RECORD_DELETE: "删除" } as Record<string, string>)[item.recordKind] ?? item.recordKind,
	changes: scalarAttributes.value.filter(attribute => JSON.stringify(item.before?.propertyValues?.[attribute.id]) !== JSON.stringify(item.after?.propertyValues?.[attribute.id])).map(attribute => `${attribute.name}：${displayValue(item.before?.propertyValues?.[attribute.id], attribute)} → ${displayValue(item.after?.propertyValues?.[attribute.id], attribute)}`).join("；") || "引用或记录信息变更"
})));
let requestKey = "", requestBody = "", generation = 0, baseline = "";
const definition = computed(() => props.catalog.relations.find(type => type.id === props.context?.relationTypeRef));
const attributes = computed(() => definition.value?.recordSchema?.attributes ?? []);
const scalarAttributes = computed(() => attributes.value.filter(attribute => attribute.dataType !== "Reference"));
const referenceAttributes = computed(() => attributes.value.filter(attribute => attribute.dataType === "Reference"));
const writable = computed(() => props.role === "MODELER");
const canAdd = computed(() => !total.value || (!!definition.value?.recordSchema && (definition.value.recordPolicy?.maxRecordsPerPair === undefined || definition.value.recordPolicy.maxRecordsPerPair === "N" || total.value < definition.value.recordPolicy.maxRecordsPerPair)));
const draftText = () => JSON.stringify({ fields: fields.value, references: references.value });
function clone<T>(value: T): T { return JSON.parse(JSON.stringify(value)) as T; }
function instanceName(id?: string) { return props.nodes.find(node => node.instanceId === id)?.displayName ?? id ?? ""; }
function recordTitle(record: RelationRecordDetail) {
	const title = attributes.value.find(attribute => attribute.displayAsName);
	return title ? displayValue(record.propertyValues?.[title.id], title) : `${definition.value?.name ?? '关系'}记录`;
}
function beginEdit(record?: RelationRecordDetail) {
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
		const body = { propertyValues: values, referenceLinks };
		const revision = snapshotRevision.value;
		let result: RelationRecordDetail;
		if (selected.value) result = await factApi.updateRelationRecord(selected.value.recordId, { ...body, unsetProperties: Object.keys(selected.value.propertyValues ?? {}).filter(id => !(id in values)) }, props.role, revision);
		else {
			const serialized = JSON.stringify(body); if (requestBody && requestBody !== serialized) requestKey = crypto.randomUUID(); requestBody = serialized;
			const { relationTypeRef, sourceInstanceId, targetInstanceId } = props.context;
			result = await factApi.createRelationRecord({ relationTypeRef, sourceInstanceId, targetInstanceId, ...(definition.value?.recordSchema ? body : {}) }, props.role, revision, requestKey);
		}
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
function reset() { generation++; records.value = []; total.value = 0; editing.value = false; error.value = null; historyVisible.value = false; }
watch(() => [props.modelValue, props.context] as const, async ([visible]) => {
	if (!visible) return;
	reset(); snapshotRevision.value = props.revision; groupId.value = props.context?.groupId ?? ""; page.value = 1;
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
