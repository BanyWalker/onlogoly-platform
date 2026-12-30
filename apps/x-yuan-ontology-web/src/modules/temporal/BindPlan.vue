<script setup lang="ts">
import { computed, onMounted, ref, watch } from "vue";
import { ElMessage, ElMessageBox } from "element-plus";
import type { FactCatalog } from "../object-fact/types";
import { factApi } from "../object-fact/api";
import { useObjectFactStore } from "../object-fact/store";
import {
	library,
	loadLibrary,
	timeError,
	binding,
	plans,
	plan,
	definitions,
	fieldFor,
	timeType,
	multi,
	group,
	cap,
	mark,
	formatName,
	caption,
	message,
	type Location
} from "./model";
const props = defineProps<{ position: Location; catalog?: FactCatalog; noTrigger?: boolean; initial?: string }>();
const emit = defineEmits<{ done: [] }>();
const store = useObjectFactStore();
onMounted(() => void loadLibrary());
const visible = ref(false),
	busy = ref(false),
	error = ref(""),
	choice = ref(""),
	scope = ref<string[]>([]);
const schema = ref<FactCatalog>(),
	revision = ref(-1);
const current = computed(() => binding(props.position));
const options = computed(() => {
	const id = current.value?.planId;
	return library.value.plans.filter(
		p => p.id === id || ((props.position.target === "object" || p.supportsRelation) && plans.value.some(t => t.id === p.id))
	);
});
const types = computed(() =>
	(schema.value?.types || []).filter(
		t =>
			!t.isAbstract &&
			t.attributes.some(a => a.id === props.position.attributeId && (a.originTypeId || t.id) === props.position.typeId)
	)
);
async function open() {
	busy.value = true;
	error.value = "";
	visible.value = true;
	try {
		await loadLibrary();
		if (timeError.value) throw Error(timeError.value);
		schema.value = props.catalog || (await factApi.catalog());
		revision.value = library.value.revision;
		choice.value = props.initial || current.value?.planId || "";
		scope.value = [...(current.value?.scope || [])];
	} catch (e) {
		error.value = message(e);
	} finally {
		busy.value = false;
	}
}
defineExpose({ open });
watch(
	() => props.position.typeId,
	() => (visible.value = false)
);
async function save(remove = false) {
	if (remove)
		try {
			await ElMessageBox.confirm("确认解除此处的方案关联？", "解除关联", {
				confirmButtonText: "解除关联",
				cancelButtonText: "取消"
			});
		} catch {
			return;
		}
	busy.value = true;
	error.value = "";
	try {
		await factApi.configureTime(
			{
				...props.position,
				kind: "bindings",
				action: remove ? "delete" : "save",
				id: current.value?.id,
				planId: choice.value,
				scope: scope.value
			},
			store.role,
			revision.value
		);
		await loadLibrary();
		if (timeError.value) throw Error(timeError.value);
		visible.value = false;
		emit("done");
		ElMessage.success(remove ? "已解除关联" : "关联已保存");
	} catch (e) {
		error.value = message(e);
	} finally {
		busy.value = false;
	}
}

import { Connection, TopRight, Calendar } from "@element-plus/icons-vue";
const scheme = computed(() => plan(choice.value));
const a = computed(() => (schema.value ? fieldFor(schema.value, props.position) : undefined));
</script>
<template>
	<slot v-if="!noTrigger" :open="open" :name="plan(current?.planId)?.name">
		<button type="button" class="ts-link" @click.stop="open">
			<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
				<path d="M3 12a9 9 0 1 0 2-6L3 9m0-6v6h6M12 7v5l4 2" />
			</svg>
			<b>{{ position.attributeId ? "时序方案" : "明细时序方案" }}</b
			><span>{{ plan(current?.planId)?.name || "仅当前值" }}</span
			><i>›</i>
		</button>
	</slot>
	<ElDialog
		v-model="visible"
		class="ts-dialog t2 te-ui"
		width="min(704px,96vw)"
		append-to-body
		destroy-on-close
		align-center
		:close-on-click-modal="false"
	>
		<template #header="{ titleId }"
			><div :id="titleId" class="te-title">
				<span class="te-symbol"
					><ElIcon><Connection /></ElIcon></span
				>关联时序方案 · {{ schema ? caption(schema, position) : position.typeId }}
			</div></template
		>

		<div v-loading="busy" class="ts-pane assign-plan">
			<ElAlert v-if="error" :title="error" type="error" :closable="false" />
			<div class="g7-summary">
				<div v-if="a" class="g7-badges">
					<b>{{ group(position) }}</b
					><span>{{ timeType(a) }}</span
					><span>{{ multi(a) ? "多值" : "单值" }}</span
					><span>{{ a.required ? "必填" : "选填" }}</span>
				</div>
				<div v-else class="g7-badges"><b>关系明细</b></div>
				<p v-if="a?.valueSemantics">{{ a.valueSemantics }}</p>
			</div>
			<div class="tm-heading">
				<label for="entry-plan"><b>时序方案</b></label>
			</div>
			<select id="entry-plan" v-model="choice" aria-label="时序方案">
				<option value="">不关联时序方案</option>
				<option v-for="p in options" :key="p.id" :value="p.id">{{ cap(p) }}</option>
			</select>
			<template v-if="scheme">
				<div class="tm-heading">
					<b>实例填写的时间</b
					><a :href="'/object-model?temporalPlan=' + encodeURIComponent(scheme.id)" target="_blank" rel="noopener"
						>查看方案 <ElIcon><TopRight /></ElIcon
					></a>
				</div>
				<div class="ap-fields">
					<div v-for="t in definitions(choice)" :key="t.id" class="ap-row">
						<ElIcon class="te-option-icon"><Calendar /></ElIcon>
						<div>
							<b>{{ t.name }}</b
							><span v-if="mark(scheme, t.id)" class="tl-chip">{{ mark(scheme, t.id) }}</span
							><small>{{ t.description }}</small>
						</div>
						<span class="te-format">{{ formatName(t) }}</span>
					</div>
				</div>
				<small v-if="current && current.planId !== choice" class="te-notice"
					>已有时序记录保留原方案，新增时序记录使用所选方案。</small
				>
				<details v-if="position.target === 'object' && types.length > 1" class="g7-disclosure">
					<summary>
						适用范围&emsp;{{
							scope.length ? scope.map(id => types.find(t => t.id === id)?.name || id).join("、") : "本类型及全部下级类型"
						}}
					</summary>
					<div class="ts-options">
						<label v-for="v in types" :key="v.id"><input v-model="scope" type="checkbox" :value="v.id" />{{ v.name }}</label>
					</div>
				</details>
			</template>
		</div>
		<div class="ts-footer">
			<span class="fill"></span><ElButton @click="visible = false">取消</ElButton>
			<ElButton
				v-if="store.writable"
				:disabled="(!choice && !current) || !schema"
				:loading="busy"
				type="primary"
				@click="save(!choice)"
				>保存关联</ElButton
			>
		</div>
	</ElDialog>
</template>
<style scoped>
.assign-plan .tm-heading {
	margin: 19px 0 9px;
}
.ap-fields {
	border: 1px solid var(--line);
	border-radius: 7px;
	margin-bottom: 10px;
}
.ap-row {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 12px;
	font-size: 13px;
	padding: 12px 14px;
}
.ap-row + .ap-row {
	border-top: 1px solid var(--line);
}
.ap-row b {
	margin-right: 8px;
	font-weight: 550;
}
.ap-row small {
	display: block;
	font-size: 13px;
	color: var(--tm-dim);
	margin-top: 2px;
}
.ap-row > span {
	white-space: nowrap;
	color: var(--tm-dim);
}
</style>
