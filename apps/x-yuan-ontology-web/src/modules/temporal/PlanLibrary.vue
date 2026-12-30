<script setup lang="ts">
import { computed, ref } from "vue";
import {
	ArrowRight,
	ArrowDown,
	ArrowLeft,
	Search,
	Calendar,
	Connection,
	Collection,
	Edit,
	Delete,
	DocumentCopy,
	Plus,
	CircleCheckFilled
} from "@element-plus/icons-vue";
import { ElMessage, ElMessageBox } from "element-plus";
import type { FactCatalog } from "../object-fact/types";
import { factApi } from "../object-fact/api";
import { useObjectFactStore } from "../object-fact/store";
import {
	fields as available,
	plans,
	library,
	plan,
	field,
	mark,
	cap,
	formatName,
	group,
	caption,
	message,
	loadLibrary,
	timeError,
	definitions,
	type Binding,
	type Plan,
	type TimeField,
	type Format
} from "./model";
import InstanceLocator from "./InstanceLocator.vue";
import PlanEditor from "./PlanEditor.vue";
import DefinitionFields from "./DefinitionFields.vue";
const props = defineProps<{ catalog: FactCatalog; focus: string }>();
const emit = defineEmits<{ back: []; link: [link: Binding]; apply: [p: Plan] }>();
const store = useObjectFactStore();
const canEdit = computed(() => store.role === "MODELER");
const selected = ref(props.focus),
	q = ref(""),
	fieldText = ref(""),
	filter = ref(""),
	expanded = ref(""),
	allFields = ref(!plans.value.length);
const pick = ref<Binding>();
const filtered = computed(() =>
	plans.value.filter(p =>
		[p.name, p.description, ...definitions(p.id).map(t => t.name)].join(" ").toLowerCase().includes(q.value.trim().toLowerCase())
	)
);
const item = computed(() => {
	const p = plan(selected.value);
	return p && filtered.value.some(t => t.family === p.family) ? p : filtered.value[0];
});
const selectedPlan = computed(() => (allFields.value ? "" : item.value?.family));
const planVersions = computed(() => library.value.plans.filter(p => p.family === item.value?.family).reverse());
function versions(d: TimeField) {
	return library.value.fields.filter(t => t.family === d.family).reverse();
}
function findFields(search: string) {
	return available.value.filter(f =>
		[f.name, f.description, formatName(f)].join(" ").toLowerCase().includes(search.trim().toLowerCase())
	);
}
const fields = computed(() => {
	if (!allFields.value) return item.value ? definitions(item.value.id) : [];
	const history = field(expanded.value);
	return findFields(fieldText.value).map(f => (history && history.family === f.family ? history : f));
});
function applicable(p: Plan) {
	return p.supportsRelation ? "对象属性、关系" : "对象属性";
}
function templates(d: TimeField) {
	return library.value.plans.filter(p => p.fields.includes(d.id));
}
function refs(d: Plan | TimeField) {
	return library.value.bindings
		.filter(b => ("fields" in d ? b.planId === d.id : plan(b.planId)?.fields.includes(d.id)))
		.map(b => ({ b, k: b.id, area: group(b), name: caption(props.catalog, b) }));
}
const used = computed(() => (item.value ? refs(item.value) : []));
const categories = computed(() => [...new Set(used.value.map(r => r.area))]);
const shown = computed(() => used.value.filter(r => !filter.value || filter.value === r.area));
function openPlan(id: string, reset = false) {
	if (reset) q.value = "";
	allFields.value = false;
	expanded.value = filter.value = "";
	selected.value = id;
}
function openFields() {
	fieldText.value = expanded.value = "";
	allFields.value = true;
}
function searchFields() {
	openFields();
	fieldText.value = q.value;
}
const mode = ref<"fields" | "plans">(),
	source = ref<Plan>(),
	parent = ref<Plan>(),
	prior = ref<TimeField>();
const draft = ref({ name: "", description: "", format: "date" as Format });
const error = ref(""),
	busy = ref(false),
	revision = ref(0);
function edit(p?: Plan, modify = false) {
	mode.value = "plans";
	source.value = p;
	parent.value = modify ? p : undefined;
	revision.value = library.value.revision;
	error.value = "";
}
function editTime(t?: TimeField, modify = false) {
	mode.value = "fields";
	prior.value = modify ? t : undefined;
	draft.value = { name: t?.name || "", description: t?.description || "", format: t?.format || "date" };
	revision.value = library.value.revision;
	error.value = "";
}
function cancel() {
	if (!busy.value) mode.value = undefined;
}
async function save(data: object, added?: (id: string) => void) {
	if (busy.value) return;
	busy.value = true;
	error.value = "";
	try {
		const kind = added ? "fields" : mode.value;
		const id = added ? undefined : (kind === "plans" ? parent.value : prior.value)?.id;
		const result = await factApi.configureTime({ ...data, action: "save", kind, id }, store.role, revision.value);
		await loadLibrary();
		if (timeError.value) throw Error(timeError.value);
		revision.value = result.revision;
		if (added) added(result.id);
		else {
			mode.value = undefined;
			if (kind === "plans") openPlan(result.id, true);
			else {
				openFields();
				expanded.value = result.id;
			}
		}
		ElMessage.success("已保存");
	} catch (e) {
		error.value = message(e);
	} finally {
		busy.value = false;
	}
}
async function requestRemoval(d: TimeField | Plan) {
	const kind = "fields" in d ? "plans" : "fields";
	const version = library.value.revision;
	try {
		await ElMessageBox.confirm("将删除“" + d.name + "”的全部版本。仍有引用时将保留。", "确认删除", {
			confirmButtonText: "删除",
			cancelButtonText: "取消",
			type: "warning"
		});
	} catch {
		return;
	}
	try {
		await factApi.configureTime({ action: "delete", kind, id: d.id }, store.role, version);
		await loadLibrary();
		if (timeError.value) throw Error(timeError.value);
		expanded.value = filter.value = "";
		if (!plans.value.length) openFields();
		ElMessage.success("已删除");
	} catch (e) {
		ElMessage.error(message(e));
	}
}
defineExpose({ editing: computed(() => !!mode.value), busy });
</script>
<template>
	<InstanceLocator v-if="pick" :link="pick" :catalog="catalog" @back="pick = undefined" />
	<PlanEditor
		v-else-if="mode === 'plans'"
		:busy="busy"
		:parent="parent"
		:error="error"
		:source="source"
		@submit="save"
		@cancel="cancel"
	/>
	<template v-else-if="mode === 'fields'">
		<div class="ts-pane tl-editor te-def-editor">
			<h3>{{ prior ? "修改时间字段" : "新建时间字段" }}</h3>
			<p v-if="prior" class="tm-muted">保存为 v{{ prior.version + 1 }}，已引用的方案保留原版本。</p>
			<DefinitionFields v-model="draft" />
		</div>
		<div class="ts-footer">
			<span v-if="error" class="ts-warn" role="alert">{{ error }}</span
			><span class="fill"></span><ElButton @click="cancel">取消</ElButton
			><ElButton type="primary" :loading="busy" @click="save(draft)">保存字段</ElButton>
		</div>
	</template>
	<template v-else>
		<div class="ts-pane tl-shell">
			<div class="tl-split">
				<aside>
					<div class="tl-controls">
						<div class="te-search">
							<ElIcon><Search /></ElIcon
							><input v-model="q" type="search" placeholder="搜索方案或字段" aria-label="搜索方案或字段" />
						</div>
					</div>
					<div class="te-plans">
						<div v-for="d in filtered" :key="d.id" class="te-plan-row">
							<button type="button" class="tl-option" :aria-pressed="d.family === selectedPlan" @click="openPlan(d.id)">
								<ElIcon class="te-option-icon"><CircleCheckFilled v-if="d.family === selectedPlan" /><Calendar v-else /></ElIcon>
								<span class="te-option-label"
									><b>{{ d.name }}</b
									><small>{{ d.fields.length }} 个时间字段</small></span
								>
							</button>
							<button
								v-if="canEdit"
								type="button"
								class="te-plan-delete"
								:title="'删除方案 ' + d.name"
								:aria-label="'删除方案 ' + d.name"
								@click="requestRemoval(d)"
							>
								<ElIcon><Delete /></ElIcon>
							</button>
						</div>
						<div v-if="!filtered.length" class="tl-none">
							没有匹配项&emsp;<button type="button" class="ts-text" @click="q = ''">清除筛选</button>
						</div>
					</div>
				</aside>
				<section v-if="item || allFields" :key="allFields ? 'list' : item!.id" class="tl-body">
					<template v-if="!allFields && item">
						<div class="tm-heading te-name">
							<div class="tm-flex">
								<h3>{{ item.name }}</h3>
								<span class="tl-chip">v{{ item.version }}</span>
							</div>
							<div v-if="canEdit" class="tm-flex te-actions">
								<button v-if="planVersions[0]?.id === item!.id" type="button" class="ts-text" @click="edit(item, true)">
									<ElIcon><Edit /></ElIcon>修改时序方案
								</button>
								<button type="button" class="ts-text" @click="edit(item)">
									<ElIcon><DocumentCopy /></ElIcon>复制并修改
								</button>
								<button
									v-if="planVersions[0]?.id === item!.id"
									type="button"
									class="ts-text te-delete"
									@click="requestRemoval(item)"
								>
									<ElIcon><Delete /></ElIcon>删除方案
								</button>
							</div>
						</div>
						<p v-if="item.description" class="tl-desc">{{ item.description }}</p>
						<div class="tm-heading te-meta">
							<div>
								适用范围&emsp;<span>{{ applicable(item) }}</span>
							</div>
							<select
								v-if="planVersions.length > 1"
								aria-label="查看版本"
								:value="item!.id"
								@change="openPlan(($event.target as HTMLSelectElement).value)"
							>
								<option v-for="v in planVersions" :key="v.id" :value="v.id">
									v{{ v.version }} · {{ refs(v).length }} 个使用位置
								</option>
							</select>
						</div>
						<div class="tm-heading tl-use">
							<b
								>时间字段 <span class="tl-num">{{ fields.length }}</span></b
							>
							<button type="button" class="ts-text" @click="openFields()">
								<ElIcon><Collection /></ElIcon>管理时间字段
							</button>
						</div>
					</template>
					<template v-else>
						<div class="tm-heading te-name">
							<h3>全部时间字段</h3>
							<button v-if="item" type="button" class="ts-text" @click="openPlan(item!.id)">
								<ElIcon><ArrowLeft /></ElIcon>返回方案
							</button>
						</div>
						<div class="tl-controls">
							<div class="te-search">
								<ElIcon><Search /></ElIcon
								><input v-model="fieldText" type="search" placeholder="搜索字段、时间类型或业务说明" aria-label="搜索时间字段" />
							</div>
						</div>
					</template>
					<div class="te-fields" :class="{ 'te-manage-fields': allFields && canEdit }">
						<div class="te-field-line te-field-head">
							<div class="te-colhead"><span>字段名称</span><span>时间类型</span><span>业务说明</span></div>
							<span v-if="allFields && canEdit" class="te-action-title">操作</span>
						</div>
						<template v-for="d in fields" :key="d.id">
							<div class="te-field-line">
								<button
									class="te-field"
									type="button"
									:aria-expanded="expanded === d.id"
									@click="expanded = expanded === d.id ? '' : d.id"
								>
									<span
										>{{ d.name
										}}<small v-if="!allFields && mark(item!, d.id)" class="tl-chip">{{ mark(item!, d.id) }}</small></span
									>
									<span>{{ formatName(d) }}</span
									><span>{{ d.description }}</span
									><ElIcon><ArrowDown /></ElIcon>
								</button>
								<template v-if="allFields && canEdit">
									<button
										v-if="versions(d)[0]?.id === d.id"
										type="button"
										class="ts-text te-delete te-delete-field"
										:aria-label="'删除字段 ' + d.name"
										@click="requestRemoval(d)"
									>
										<ElIcon><Delete /></ElIcon>删除
									</button>
									<span v-else class="te-action-title">历史版本</span>
								</template>
							</div>
							<div v-if="expanded === d.id" class="te-open">
								<div class="tm-heading">
									<div class="tm-flex">
										<span class="tl-chip">v{{ d.version }}</span>
										<select v-if="allFields && versions(d).length > 1" v-model="expanded" aria-label="字段版本">
											<option v-for="v in versions(d)" :key="v.id" :value="v.id">v{{ v.version }}</option>
										</select>
									</div>
									<div v-if="canEdit" class="tm-flex te-actions">
										<button v-if="versions(d)[0]?.id === d.id" type="button" class="ts-text" @click="editTime(d, true)">
											<ElIcon><Edit /></ElIcon>修改时间字段
										</button>
										<button type="button" class="ts-text" @click="editTime(d)">
											<ElIcon><DocumentCopy /></ElIcon>复制字段并修改
										</button>
										<button
											v-if="!allFields && versions(d)[0]?.id === d.id"
											type="button"
											class="ts-text te-delete"
											@click="requestRemoval(d)"
										>
											<ElIcon><Delete /></ElIcon>删除字段
										</button>
									</div>
								</div>
								<div class="tl-kv">
									<span>引用方案</span>
									<div class="tm-flex">
										<template v-for="p in templates(d)" :key="p.id">
											<span v-if="!allFields && p.id === item!.id">{{ cap(p) }}</span>
											<button v-else type="button" class="ts-text" @click="openPlan(p.id, true)">
												{{ cap(p) }}<ElIcon><ArrowRight /></ElIcon>
											</button>
										</template>
										<span v-if="!templates(d).length">暂无引用</span>
									</div>
								</div>
								<details v-if="refs(d).length">
									<summary>使用位置 · {{ refs(d).length }}</summary>
									<div v-for="r in refs(d)" :key="r.k" class="tl-row te-location">
										<span class="tl-kind">{{ r.area }}</span>
										<div>
											<a href="#" @click.prevent="emit('link', r.b)">{{ r.name }}</a
											><small>{{ plan(r.b.planId)?.name }}</small>
										</div>
										<button type="button" class="ts-text" @click="pick = r.b">
											选择实例 <ElIcon><ArrowRight /></ElIcon>
										</button>
									</div>
								</details>
							</div>
						</template>
						<div v-if="!fields.length" class="tl-none">
							没有匹配的时间字段&emsp;<button type="button" class="ts-text" @click="fieldText = ''">清除筛选</button>
						</div>
					</div>
					<template v-if="!allFields && item">
						<div v-if="canEdit" class="tm-flex te-plan-actions">
							<ElButton type="primary" plain :icon="Connection" @click="emit('apply', item)">{{
								applicable(item) === "对象属性"
									? "关联对象属性"
									: applicable(item).includes("对象属性")
										? "关联属性或关系"
										: "关联关系"
							}}</ElButton>
						</div>
						<div class="tm-heading tl-use">
							<b
								>使用位置 <span class="tl-num">{{ shown.length }}</span></b
							>
							<select v-if="categories.length > 1" v-model="filter" aria-label="筛选使用位置">
								<option value="">全部位置</option>
								<option v-for="a in categories" :key="a">{{ a }}</option>
							</select>
						</div>
						<div v-for="row in shown" :key="row.k" class="tl-row te-location">
							<span class="tl-kind">{{ row.area }}</span>
							<div>
								<a href="#" @click.prevent="emit('link', row.b)">{{ row.name }}</a>
							</div>

							<button type="button" class="ts-text" @click="pick = row.b">
								选择实例 <ElIcon><ArrowRight /></ElIcon>
							</button>
						</div>
						<div v-if="!shown.length" class="tl-none">暂无使用位置</div>
					</template>
				</section>
				<section v-else class="tl-none te-no-result">
					<ElIcon><Search /></ElIcon>没有匹配的方案
					<ElButton v-if="q.trim() && findFields(q).length" type="primary" plain @click="searchFields"
						>查看匹配的时间字段</ElButton
					>
					<ElButton v-else type="primary" plain @click="searchFields">管理时间字段</ElButton>
				</section>
			</div>
		</div>
		<div class="ts-footer">
			<small>{{ allFields ? "共 " + fields.length + " 个字段" : "共 " + filtered.length + " 个方案" }}</small
			><span class="fill"></span><ElButton @click="emit('back')">关闭</ElButton
			><ElButton v-if="canEdit" :icon="Plus" @click="editTime()">新建时间字段</ElButton
			><ElButton v-if="canEdit" type="primary" :icon="Plus" @click="edit()">新建时序方案</ElButton>
		</div>
	</template>
</template>
