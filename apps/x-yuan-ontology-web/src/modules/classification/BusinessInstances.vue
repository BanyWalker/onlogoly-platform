<script setup lang="ts">
import { computed, nextTick, ref, shallowRef } from "vue";
import { ElMessage, ElMessageBox } from "element-plus";
import FactEditorDrawer from "../object-fact/components/FactEditorDrawer.vue";
import { factApi } from "../object-fact/api";
import type { FactSummary, FactCreate, FactEdit, FactError } from "../object-fact/types";
import { applicableTypes, businessChoices, projectsTerm, tree, within } from "./model";
import AssignmentDialog from "./AssignmentDialog.vue";
import type { useDimensions } from "./useDimensions";

const props = defineProps<{ state: ReturnType<typeof useDimensions> }>();
const { catalog, commit, load, facts, saving } = props.state;
const target = ref<{ owner: string; dimensionId: string; termId: string; name: string; revision: number }>();
const dir = computed(() => {
	const dim = catalog.value?.classificationDimensions?.find(d => d.id === target.value?.dimensionId);
	return dim && tree(dim);
});
const assigning = ref<InstanceType<typeof AssignmentDialog>>();
const creating = ref(false),
	listing = ref(false),
	busy = ref(false),
	query = ref("");
const failure = ref<FactError | null>(null);
const records = shallowRef<FactSummary[]>([]);
const filtered = computed(() =>
	records.value.filter(n =>
		[n.instanceId, n.displayName, n.typeName, n.businessIdentityText].some(s =>
			s?.toLowerCase().includes(query.value.trim().toLowerCase())
		)
	)
);
function matched(id: string) {
	const d = dir.value,
		t = target.value;
	return d && t
		? (d.dim.links[id] ?? []).filter(key => {
				const row = d.byId.get(key);
				return row && within(row, [t.termId]);
			})
		: [];
}
async function open(kind: "list" | "create" | "add", owner: string, dimensionId: string, termId: string) {
	const snapshot = catalog.value;
	if (!snapshot || busy.value || saving.value || (!facts.writable && kind !== "list")) return;
	const dim = snapshot.classificationDimensions?.find(d => d.id === dimensionId);
	if (!dim) return;
	const d = tree(dim);
	if (
		!projectsTerm(d, termId, owner) ||
		!snapshot.classificationNodeStats?.some(s => s.owner === owner && s.dimensionId === dimensionId && s.termId === termId)
	)
		return;
	const ids = applicableTypes(dim, snapshot.types, owner);
	const allowed = new Set(ids.filter(id => businessChoices(d, snapshot.types, id, owner, termId).length));
	target.value = { owner, dimensionId, termId, name: d.byId.get(termId)!.name, revision: snapshot.revision };
	failure.value = null;
	query.value = "";
	records.value = [];
	await nextTick();
	if (kind === "create") {
		if (!snapshot.types.some(t => allowed.has(t.id) && !t.isAbstract && !t.creationDisabled && t.lifecycle !== "RETIRED" && t.status !== "deprecated")) {
			ElMessage.warning("没有可建档的具体对象类型，请检查适用范围和可选分支。");
			return;
		}
		creating.value = true;
		return;
	}
	busy.value = true;
	listing.value = kind === "list";
	try {
		const found = new Map<string, FactSummary>();
		for (let i = 0; i < ids.length; i += 32) {
			const type = ids.slice(i, i + 32).join(",");
			for (let page = 1; ; page++) {
				const result = await factApi.list({ type, page, pageSize: 1000 });
				if (result.revision !== snapshot.revision || snapshot !== catalog.value) throw new Error("数据已变化，请刷新后重试");
				for (const n of result.items) {
					if (!ids.includes(n.objectTypeRef)) continue;
					const member = d.matches(n.instanceId, [termId]);
					if (kind === "list" ? member : !member && allowed.has(n.objectTypeRef)) found.set(n.instanceId, n);
				}
				if (!result.items.length || page * 1000 >= result.total) break;
			}
		}
		records.value = [...found.values()];
		if (kind === "add") {
			if (!records.value.length) {
				ElMessage.info("暂无可添加的实例。仅可选择适用范围内且尚未归入此类的实例。");
				return;
			}
			await nextTick();
			assigning.value?.link(termId);
		}
	} catch (e) {
		listing.value = false;
		ElMessage.error((e as Error).message);
	} finally {
		busy.value = false;
	}
}
async function save(body: FactCreate | FactEdit) {
	const t = target.value;
	if (!t || !facts.writable || busy.value || !("objectTypeRef" in body)) return;
	busy.value = true;
	failure.value = null;
	try {
		const result = await factApi.create(body, facts.role, t.revision);
		creating.value = false;
		ElMessage.success("已新建" + t.name);
		for (const w of result.warnings ?? []) ElMessage.warning(w.message);
		await load();
	} catch (e) {
		failure.value = e as FactError;
	} finally {
		busy.value = false;
	}
}
async function remove(n: FactSummary) {
	const d = dir.value,
		t = target.value,
		revision = catalog.value?.revision;
	if (!d || !t || !facts.writable) return;
	const id = n.instanceId;
	const ids = matched(id);
	if (!ids.length) return;
	try {
		await ElMessageBox.confirm(
			"将取消「" +
				n.displayName +
				"」在「" +
				d.dim.name +
				"」中的归属（" +
				ids.map(k => d.byId.get(k)?.path).join("、") +
				"）。相关业务类型的成员会同步更新，保留实例档案和其他归属。",
			"移出" + t.name,
			{ type: "warning", confirmButtonText: "移出本类", cancelButtonText: "取消" }
		);
	} catch {
		return;
	}
	if (revision !== catalog.value?.revision) return;
	if (await commit({ op: "assign", id: d.dim.id, changes: { [id]: (d.dim.links[id] ?? []).filter(k => !ids.includes(k)) } })) {
		records.value = records.value.filter(r => r.instanceId !== id);
		ElMessage.success("已移出本类");
	}
}
defineExpose({ open });
</script>
<template>
	<template v-if="catalog && target && dir">
		<FactEditorDrawer
			v-model="creating"
			creating
			:business="target"
			:detail="null"
			:catalog="catalog"
			:writable="facts.writable"
			:saving="busy"
			:loading="false"
			:error="failure"
			@save="save"
			@reload="
				creating = false;
				load();
			"
		/>
		<AssignmentDialog
			ref="assigning"
			business
			:dir="dir"
			:types="catalog.types"
			:nodes="records"
			:commit="commit"
			:saving="saving"
			@linked="ElMessage.success('已添加到' + target.name)"
		/>
		<ElDialog v-model="listing" append-to-body align-center width="min(760px,94vw)" :title="target.name + ' · 业务类型实例'">
			<p>
				{{ catalog.types.find(t => t.id === target?.owner)?.name }} · {{ dir.dim.name }} /
				{{ dir.byId.get(target.termId)?.path }} · 共 {{ records.length }} 个实例
			</p>
			<ElInput v-model="query" clearable placeholder="搜索实例名称、建档类型或标识" />
			<ElTable v-loading="busy" :data="filtered" max-height="50vh" empty-text="暂无匹配实例">
				<ElTableColumn label="实例" prop="displayName" min-width="144" />
				<ElTableColumn label="建档类型" prop="typeName" min-width="120" />
				<ElTableColumn label="实际归属" min-width="176"
					><template #default="{ row }">{{
						matched(row.instanceId)
							.map(id => dir?.byId.get(id)?.path)
							.join("、")
					}}</template></ElTableColumn
				>
				<ElTableColumn v-if="facts.writable" label="操作" width="108"
					><template #default="{ row }"
						><ElButton :disabled="saving" link type="primary" @click="remove(row)">移出本类</ElButton></template
					></ElTableColumn
				>
			</ElTable>
		</ElDialog>
	</template>
</template>
