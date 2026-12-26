<template>
	<div class="type-picker">
		<div class="tokens">
			<ElTag v-for="id in values.slice(0, 2)" :key="id" closable :title="names.get(id)" @close="choose(id)">{{
				names.get(id) ?? id
			}}</ElTag>
			<ElButton v-if="values.length > 2" link type="primary" @click="show(true)">+{{ values.length - 2 }}</ElButton>
			<button type="button" class="picker-trigger" :aria-label="label" @click="show(false)">
				{{ values.length ? "选择类型" : "搜索或选择对象类型" }} <ElIcon><Search /></ElIcon>
			</button>
			<ElButton v-if="values.length && !single" link @click="emit('update:modelValue', [])">清空</ElButton>
		</div>
		<ElDialog
			v-model="open"
			class="classification-dialog"
			destroy-on-close
			append-to-body
			align-center
			width="min(560px,94vw)"
			:title="label"
			@opened="search?.focus()"
		>
			<div class="find">
				<ElInput ref="search" v-model="query" clearable placeholder="搜索名称或编码" aria-label="搜索对象类型" @keydown="key" />
				<ElSelect v-model="domain" clearable placeholder="全部领域" aria-label="按领域筛选">
					<ElOption v-for="item in domains" :key="item.domainId" :label="item.name" :value="item.domainId" />
				</ElSelect>
			</div>
			<div class="tabs">
				<ElButton text :bg="!onlySelected" @click="onlySelected = false">全部类型 {{ types.length }}</ElButton>
				<ElButton
					v-if="!single"
					text
					:bg="onlySelected"
					@click="
						onlySelected = true;
						query = domain = '';
					"
					>已选 {{ picked.length }}</ElButton
				>
			</div>
			<div ref="list" class="options" role="listbox" :aria-multiselectable="!single" @scroll="more">
				<button
					v-for="(t, i) in results.slice(0, limit)"
					:key="t.id"
					type="button"
					role="option"
					:aria-selected="chosen.has(t.id)"
					:disabled="disabled?.includes(t.id)"
					:class="{ highlight: cursor === i }"
					@click="pick(t.id)"
				>
					<ElIcon><Check v-if="chosen.has(t.id)" /></ElIcon
					><span
						>{{ t.name }} <small>{{ t.id }}</small></span
					>
					<small>{{ disabled?.includes(t.id) ? "已继承" : domainNames.get(t.domainId ?? "") }}</small>
				</button>
				<ElEmpty v-if="!results.length" :image-size="48" description="没有匹配的类型" />
			</div>
			<template #footer
				><ElButton @click="open = false">取消</ElButton><ElButton type="primary" @click="finish">完成</ElButton></template
			>
		</ElDialog>
	</div>
</template>
<script setup lang="ts">
import { computed, ref, watch, nextTick } from "vue";
import { Search, Check } from "@element-plus/icons-vue";
import type { TypeNode } from "./model";
import type { DomainDef } from "../object-model/types";
const props = defineProps<{
	modelValue: string[];
	types: TypeNode[];
	domains: DomainDef[];
	label: string;
	single?: boolean;
	disabled?: string[];
}>();
const emit = defineEmits<{ "update:modelValue": [ids: string[]] }>();
const open = ref(false),
	onlySelected = ref(false),
	query = ref(""),
	domain = ref(""),
	limit = ref(50),
	cursor = ref(-1);
const list = ref<HTMLElement>(),
	search = ref<{ focus: () => void }>(),
	picked = ref<string[]>([]);
const names = computed(() => new Map(props.types.map(t => [t.id, t.name])));
const domainNames = computed(() => new Map(props.domains.map(d => [d.domainId, d.name])));
const values = computed(() => props.modelValue);
const chosen = computed(() => new Set(picked.value));
const saved = computed(() => new Set(values.value));
const results = computed(() => {
	const q = query.value.trim().toLowerCase();
	return props.types
		.filter(
			t =>
				(!domain.value || t.domainId === domain.value) &&
				(!onlySelected.value || chosen.value.has(t.id)) &&
				(t.name + " " + t.id).toLowerCase().includes(q)
		)
		.sort((a, b) => Number(saved.value.has(b.id)) - Number(saved.value.has(a.id)));
});
function show(selected: boolean) {
	picked.value = [...values.value];
	domain.value = query.value = "";
	onlySelected.value = selected;
	open.value = true;
	reset();
}
function reset() {
	limit.value = 50;
	cursor.value = -1;
	if (list.value) list.value.scrollTop = 0;
}
watch([query, domain, onlySelected], reset);
function more() {
	const el = list.value;
	if (el && el.scrollHeight - el.scrollTop - el.clientHeight < 80) limit.value += 50;
}
function move(delta: number) {
	cursor.value = Math.max(0, Math.min(results.value.length - 1, cursor.value + delta));
	if (cursor.value >= limit.value) limit.value += 50;
	void nextTick(() => list.value?.children[cursor.value]?.scrollIntoView({ block: "nearest" }));
}
function key(event: KeyboardEvent) {
	if (event.isComposing || !["ArrowDown", "ArrowUp", "Enter"].includes(event.key)) return;
	event.preventDefault();
	event.stopPropagation();
	if (event.key === "Enter") enter();
	else move(event.key === "ArrowDown" ? 1 : -1);
}
function enter() {
	const target = results.value[Math.max(0, cursor.value)];
	if (target) pick(target.id);
}
function choose(id: string) {
	emit(
		"update:modelValue",
		values.value.filter(x => x !== id)
	);
}
function pick(id: string) {
	if (props.disabled?.includes(id)) return;
	if (props.single) {
		picked.value = [id];
		finish();
		return;
	}
	picked.value = chosen.value.has(id) ? picked.value.filter(x => x !== id) : [...picked.value, id];
}
function finish() {
	emit("update:modelValue", [...picked.value]);
	open.value = false;
}
</script>
<style scoped>
.type-picker {
	width: 100%;
}

.tokens,
.find,
.tabs,
.picker-trigger,
.options button {
	display: flex;
	gap: 8px;
	align-items: center;
}

.tokens {
	flex-wrap: wrap;
	padding: 4px 9px;
	border: 1px solid var(--el-border-color);
	border-radius: 5px;
}

.tokens :deep(.el-tag__content) {
	max-width: 140px;
	overflow: hidden;
	text-overflow: ellipsis;
}

.picker-trigger,
.options button {
	padding: 0;
	color: var(--el-text-color-regular);
	cursor: pointer;
	background: none;
	border: none;
}

.picker-trigger {
	flex: 1;
	justify-content: space-between;
	min-width: 98px;
	line-height: 26px;
}

.find .el-select {
	max-width: 155px;
}

.tabs {
	margin: 10px 0;
}

.options {
	height: min(38vh, 360px);
	overflow: auto;
}

.options button {
	width: 100%;
	padding: 9px;
	font-size: 14px;
	text-align: left;
	overflow-wrap: anywhere;
	border-radius: 5px;
}

.options button[aria-selected="true"] {
	color: var(--el-color-primary);
	background: var(--el-color-primary-light-9);
}

.options button:disabled {
	cursor: default;
	opacity: 0.55;
}

.options button.highlight,
.options button:hover {
	background: var(--el-fill-color);
}

.options small {
	display: block;
	color: var(--el-text-color-secondary);
}

.options button > small {
	flex: none;
	margin-left: auto;
}
</style>
