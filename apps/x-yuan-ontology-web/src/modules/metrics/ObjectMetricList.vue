<template>
	<div class="object-metrics">
		<p v-if="!items.length">暂未配置指标</p>
		<template v-else>
			<ElInput
				v-model="search"
				:prefix-icon="Search"
				placeholder="搜索指标名称或取值方式"
				aria-label="搜索指标名称或取值方式"
				clearable
			/>
			<p v-if="!results.length">没有匹配的指标</p>
			<ul v-else>
				<li v-for="item in results" :key="item.id" :aria-current="item.id === targetId ? 'true' : undefined">
					<div>
						<strong>{{ item.name }}</strong>
						<small>v{{ item.version }}</small>
						<span class="method">{{ item.method }}</span>
					</div>
					<p>{{ item.summary }}</p>
				</li>
			</ul>
		</template>
	</div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { Search } from "@element-plus/icons-vue";
import type { MetricSummary } from "./workbench.js";

const props = defineProps<{ items: MetricSummary[]; targetId?: string }>();
const search = ref("");
watch(
	() => props.targetId,
	() => {
		search.value = "";
	}
);
const results = computed(() => {
	const term = search.value.trim().toLowerCase();
	const matching = props.items.filter(item => item.name.toLowerCase().includes(term) || item.method.includes(term));
	const target = matching.findIndex(item => item.id === props.targetId);
	if (target > 0) matching.unshift(...matching.splice(target, 1));
	return matching;
});
</script>

<style scoped>
.object-metrics ul {
	padding: 0;
	margin: 0;
	list-style: none;
}

.object-metrics li {
	padding: 12px 0;
	border-bottom: 1px solid var(--el-border-color-lighter);
}

.object-metrics li[aria-current] {
	padding-inline: 10px;
	margin-top: 8px;
	background: var(--el-color-primary-light-9);
	border-left: 3px solid var(--el-color-primary);
	border-radius: 6px;
}

.object-metrics li > div {
	display: flex;
	flex-wrap: wrap;
	gap: 4px 7px;
	align-items: center;
	font-size: 14px;
}

.object-metrics p,
.object-metrics small {
	font-size: 12px;
	color: #5b7191;
}

.method {
	padding: 1px 6px;
	font-size: 12px;
	color: #2458cf;
	background: #edf4ff;
	border-radius: 4px;
}

.object-metrics p {
	margin: 5px 0 0;
}
</style>
