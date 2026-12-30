<template>
	<div class="atlas-legend">
		<ElPopover trigger="click" placement="top-start" width="245" :disabled="!types.length">
			<template #reference
				><button class="fw-button all-types" :class="{ marked: kind }" aria-label="图例" title="按类型高亮">
					<ElIcon><Collection /></ElIcon>{{ typeLabel || "图例" }}
				</button></template
			>
			<div class="atlas-choices">
				<button :aria-pressed="!kind" @click="kind = ''">全部类型</button>
				<button v-for="t in types" :key="t.id" :aria-pressed="kind === t.id" @click="toggle(t.id)">
					<i :style="{ background: t.color }"></i>{{ t.name }}<small>{{ t.count }}</small>
				</button>
			</div>
		</ElPopover>
		<div class="samples">
			<button
				v-for="t in types"
				:key="t.id"
				:aria-pressed="kind === t.id"
				:title="t.name + ' · ' + t.count + ' 个实例'"
				@click="toggle(t.id)"
			>
				<i :style="{ background: t.color }"></i>{{ t.name }}
			</button>
		</div>
		<ElPopover v-model:visible="picking" trigger="click" placement="top-start" width="270">
			<template #reference
				><button class="fw-button rel-filter" :class="{ marked: relation }" aria-label="关系筛选" :title="relation || '关系筛选'">
					<ElIcon><Filter /></ElIcon><span>关系筛选</span>
				</button></template
			>
			<div class="atlas-choices">
				<button :aria-pressed="!relation" @click="select('')">
					全部关系<small>{{ full.records }}</small>
				</button>
				<button v-for="[name, n] in relations" :key="name" :aria-pressed="relation === name" @click="select(name)">
					{{ name }}<small>{{ n }}</small>
				</button>
			</div>
		</ElPopover>
	</div>
</template>
<script setup lang="ts">
import { computed, ref } from "vue";
import { Collection, Filter } from "@element-plus/icons-vue";
import type { Neighborhood } from "../network";
import type { FactSummary } from "../types";
const props = defineProps<{
	full: Neighborhood;
	net: Neighborhood;
	relation: string;
	appearance: (n: FactSummary) => { color: string };
}>();
const kind = defineModel<string>("kind", { required: true });
const emit = defineEmits<{ filter: [relation: string] }>();
const picking = ref(false);
const types = computed(() => {
	const list = new Map<string, { id: string; name: string; color: string; count: number }>();
	for (const n of props.net.nodes) {
		const id = n.objectTypeRef;
		const t = list.get(id) ?? { id, name: n.typeName, color: props.appearance(n).color, count: 0 };
		t.count++;
		list.set(id, t);
	}
	return [...list.values()].sort((a, b) => b.count - a.count);
});
const typeLabel = computed(() => types.value.find(t => t.id === kind.value)?.name);
const relations = computed(() => {
	const counts = new Map<string, number>();
	for (const e of props.full.edges) counts.set(e.relationName, (counts.get(e.relationName) ?? 0) + e.recordCount);
	return [...counts].sort((a, b) => b[1] - a[1]);
});
function toggle(id: string) {
	kind.value = id === kind.value ? "" : id;
}
function select(name: string) {
	picking.value = false;
	emit("filter", name);
}
</script>
<style scoped>
.atlas-legend,
.samples,
.samples button,
.atlas-choices button {
	display: flex;
	gap: 6px;
	align-items: center;
}

.atlas-legend {
	flex: 1;
	min-width: 0;
}

.atlas-choices {
	max-height: min(420px, 60vh);
	overflow: auto;
}

.atlas-choices button {
	width: 100%;
	padding: 8px;
	font: inherit;
	font-size: 13px;
	color: var(--el-text-color-primary);
	text-align: left;
	overflow-wrap: anywhere;
	cursor: pointer;
	background: none;
	border: 0;
	border-radius: 5px;
}

.atlas-choices small {
	margin-left: auto;
}

.samples {
	flex: 1;
	flex-wrap: wrap;
	align-content: flex-start;
	height: 26px;
	overflow: hidden;
}

.samples button {
	flex: none;
	height: 26px;
	padding: 4px;
	font-size: 12px;
	color: #496489;
	white-space: nowrap;
	border-radius: 5px;
}

.atlas-legend .fw-button {
	flex: none;
	padding-inline: 6px;
	font-size: 12px;
	border: 0;
}

.atlas-legend .all-types {
	max-width: 130px;
	overflow: hidden;
}

.atlas-legend .marked,
.samples button:hover,
.samples button[aria-pressed="true"],
.atlas-choices button:hover,
.atlas-choices button[aria-pressed="true"] {
	color: #195cdb;
	background: #edf4ff;
}

.atlas-legend i:not(.el-icon),
.atlas-choices i {
	flex: none;
	width: 10px;
	height: 10px;
	border-radius: 50%;
}

@container map (max-width:660px) {
	.samples {
		display: none;
	}

	.atlas-legend .all-types {
		max-width: 105px;
	}
}

@container map (max-width:510px) {
	.atlas-legend {
		flex-basis: 100%;
	}
}
</style>
