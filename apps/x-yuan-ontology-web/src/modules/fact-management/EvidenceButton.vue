<script setup lang="ts">
import { ref, watch } from "vue";
import { trace, type Trace } from "./evidence";
const props = defineProps<{ target: string; label?: string; calculated?: boolean }>();
const data = ref<Trace>(),
	failed = ref(false),
	visible = ref(false);
let sequence = 0;
watch(
	() => props.target,
	() => {
		sequence++;
		visible.value = false;
		data.value = undefined;
	}
);
async function load() {
	const token = ++sequence;
	failed.value = false;
	data.value = undefined;
	try {
		const result = await trace(props.target);
		if (token === sequence) data.value = result;
	} catch {
		if (token === sequence) failed.value = true;
	}
}
</script>
<template>
	<el-popover v-model:visible="visible" placement="bottom-end" trigger="click" :width="352" @show="load">
		<template #reference
			><el-button type="primary" link size="small" @click.stop>{{ label || "追溯事实" }}</el-button></template
		>
		<div class="trace">
			<strong>事实依据</strong>
			<p v-if="failed">未能读取依据。<el-button link type="primary" @click="load">重试</el-button></p>
			<p v-else-if="!data">正在读取…</p>
			<p v-else-if="!data.links.length">该记录尚未关联具体依据</p>
			<template v-else>
				<section v-for="(link, index) in data.links" :key="index">
					<small
						>{{
							link.role === "support"
								? "相关依据"
								: link.role === "primary"
									? calculated
										? "计算引用"
										: "直接依据"
									: "核验记录"
						}}{{ link.field ? " · " + link.field : "" }}{{ link.at ? " · " + new Date(link.at).toLocaleDateString() : "" }}</small
					>
					<a v-for="id in link.sources" :key="id" :href="data.documents?.[id]?.url" target="_blank" rel="noopener noreferrer"
						>{{ data.documents?.[id]?.name }} ↗</a
					>
					<p v-if="link.loc">{{ link.loc }}</p>
					<p v-if="link.note">{{ link.note }}</p>
					<router-link
						v-if="link.lead"
						:to="{ name: 'fact-provenance', query: { tab: 'leads', lead: link.lead } }"
						target="_blank"
						>查看核实线索 ↗</router-link
					>
				</section>
			</template>
			<router-link
				v-if="!target.startsWith('metric:')"
				:to="{ name: 'fact-provenance', query: { tab: 'facts', fact: target } }"
				target="_blank"
				>在事实管理中查看 ↗</router-link
			>
		</div>
	</el-popover>
</template>
<style scoped>
.trace {
	max-height: 380px;
	overflow: auto;
	line-height: 1.65;
	overflow-wrap: anywhere;
}

.trace section {
	padding: 8px 0;
	border-bottom: 1px solid var(--el-border-color-lighter);
}

.trace a {
	display: block;
	margin-top: 5px;
	color: var(--el-color-primary);
}

.trace small {
	color: var(--el-text-color-secondary);
}

.trace p {
	margin: 6px 0;
}
</style>
