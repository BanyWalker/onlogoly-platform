<script setup lang="ts">
import { ref, computed } from "vue";
import { ArrowUp, ArrowDown, Plus, Close } from "@element-plus/icons-vue";
import DefinitionFields from "./DefinitionFields.vue";
import { cap, formatName, field as lookup, fields, type Plan, type TimeField } from "./model";
const props = defineProps<{ parent?: Plan; source?: Plan; error: string; busy: boolean }>();
const emit = defineEmits<{ cancel: []; submit: [value: object, added?: (id: string) => void] }>();
const d = ref({
	name: props.source?.name || "",
	description: props.source?.description || "",
	fields: [...(props.source?.fields || [])],
	start: props.source?.start || "",
	end: props.source?.end || ""
});
const addTime = ref<Pick<TimeField, "name" | "format" | "description"> | null>(null);
const extra = ref(false);
const dates = computed(() => d.value.fields.map(lookup).filter((a): a is TimeField => !!a));
const available = computed(() => fields.value.filter(f => !dates.value.some(t => t.family === f.family)));
function add(id: string) {
	if (id) d.value.fields.push(id);
}
function sort(i: number, j: number) {
	const ids = d.value.fields;
	const id = ids.splice(i, 1)[0];
	if (id) ids.splice(j, 0, id);
}
function remove(id: string) {
	d.value.fields = d.value.fields.filter(f => f !== id);
	if (d.value.start === id) d.value.start = "";
	if (d.value.end === id) d.value.end = "";
}
function saveDefinition() {
	if (addTime.value)
		emit("submit", addTime.value, id => {
			add(id);
			addTime.value = null;
		});
}
function save() {
	emit("submit", d.value);
}
</script>
<template>
	<div class="ts-pane tl-editor te-plan-editor">
		<h3>{{ parent ? "修改时序方案" : source ? "复制并修改时序方案" : "新建时序方案" }}</h3>
		<p v-if="parent" class="tm-muted">保存为 v{{ parent.version + 1 }}，原有引用保留当前版本。</p>
		<div class="ts-grid">
			<label
				><span class="te-required">方案名称</span
				><input v-model.trim="d.name" placeholder="输入方案名称" aria-required="true" maxlength="48" aria-label="方案名称"
			/></label>
			<label
				>方案说明（选填）<input v-model.trim="d.description" placeholder="简述适用场景" maxlength="240" aria-label="方案说明"
			/></label>
		</div>
		<div class="tm-heading tm-block">
			<b
				>时间字段 <span class="tl-num">{{ dates.length }}</span></b
			>
			<button v-if="!addTime" type="button" class="ts-text" @click="addTime = { name: '', format: 'date', description: '' }">
				<ElIcon><Plus /></ElIcon>新建时间字段
			</button>
		</div>
		<div v-if="addTime" class="tm-inset">
			<b>新建时间字段</b>
			<DefinitionFields v-model="addTime" />
			<div class="tm-flex">
				<ElButton @click="addTime = null">取消新建</ElButton
				><ElButton type="primary" :loading="busy" @click="saveDefinition">保存并添加</ElButton>
			</div>
		</div>
		<div v-if="dates.length" class="pe-list">
			<div v-for="(t, i) in dates" :key="t.id" class="pe-line">
				<span class="pe-index">{{ i + 1 }}</span>
				<div>
					<b>{{ cap(t) }}</b> <span class="tl-chip">{{ formatName(t) }}</span
					><small>{{ t.description }}</small>
				</div>
				<button :disabled="!i" title="上移" type="button" class="ts-text" :aria-label="'上移' + t.name" @click="sort(i, i - 1)">
					<ElIcon><ArrowUp /></ElIcon>
				</button>
				<button
					:disabled="i === dates.length - 1"
					title="下移"
					type="button"
					class="ts-text"
					:aria-label="'下移' + t.name"
					@click="sort(i, i + 1)"
				>
					<ElIcon><ArrowDown /></ElIcon>
				</button>
				<button type="button" class="ts-text te-remove" title="从方案移除" :aria-label="'移除' + t.name" @click="remove(t.id)">
					<ElIcon><Close /></ElIcon>
				</button>
			</div>
		</div>
		<select
			class="te-insert"
			aria-label="添加时间字段"
			value=""
			:disabled="!available.length"
			style="margin: 12px 0 4px"
			@change="
				add(($event.target as HTMLSelectElement).value);
				($event.target as HTMLSelectElement).value = '';
			"
		>
			<option disabled value="">{{ available.length ? "＋ 选择已有时间字段" : "已添加全部字段" }}</option>
			<option v-for="t in available" :key="t.id" :value="t.id">{{ cap(t) }}&emsp;·&emsp;{{ formatName(t) }}</option>
		</select>
		<details v-if="dates.length" :open="extra" class="pe-ends" @toggle="extra = ($event.target as HTMLDetailsElement).open">
			<summary>
				<span>标记开始和结束时间（选填）</span
				><small v-if="!extra && (d.start || d.end)">{{
					[lookup(d.start)?.name, lookup(d.end)?.name].filter(Boolean).join("、")
				}}</small>
			</summary>
			<div class="ts-grid">
				<label v-for="(text, key) in { start: '开始时间', end: '结束时间' }" :key="key"
					>{{ text }}
					<select v-model="d[key]" :aria-label="text">
						<option value="">不指定</option>
						<option v-for="t in dates" :key="t.id" :value="t.id" :disabled="t.id === d[key === 'start' ? 'end' : 'start']">
							{{ t.name }}
						</option>
					</select></label
				>
			</div>
			<small>起止时间不自动改变当前值。</small>
		</details>
	</div>
	<div class="ts-footer">
		<span v-if="error" class="ts-warn" role="alert">{{ error }}</span
		><span class="fill"></span><ElButton @click="emit('cancel')">取消</ElButton
		><ElButton type="primary" :disabled="!!addTime" :loading="busy" @click="save">保存方案</ElButton>
	</div>
</template>
<style scoped>
.pe-index {
	font-size: 12px;
	color: var(--tm-dim);
}
.pe-line {
	display: flex;
	gap: 14px;
	align-items: center;
	padding: 12px 10px;
	border-bottom: 1px solid var(--line);
}
.pe-line div {
	flex: 1;
	overflow-wrap: anywhere;
}
.pe-line b {
	font-weight: 550;
	margin-right: 6px;
}
.pe-line small,
.pe-ends small {
	display: block;
	color: var(--tm-dim);
	margin-top: 4px;
	font-size: 13px;
}
.pe-ends {
	margin-top: 16px;
}
.pe-ends summary {
	color: var(--brand);
	cursor: pointer;
	font-size: 13px;
}
</style>
