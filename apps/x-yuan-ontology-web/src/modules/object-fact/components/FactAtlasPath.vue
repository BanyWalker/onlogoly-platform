<template>
	<ElDialog v-model="visible" title="查找两点路径" width="min(510px,94vw)" append-to-body destroy-on-close>
		<p>在全库业务关系中双向查找最短路径，箭头保留原始方向。</p>
		<div v-for="(label, i) in ['起点', '终点']" :key="label" class="endpoint">
			<b>{{ label }}</b>
			<ElSelect
				v-model="pair[i]"
				:aria-label="label"
				filterable
				remote
				clearable
				:placeholder="'搜索' + label + '实例或编号'"
				:remote-method="(q: string) => search(i, q)"
				@visible-change="(v: boolean) => v && search(i, '')"
				@change="warning = ''"
			>
				<ElOption v-for="n in choices[i]" :key="n.instanceId" :label="n.displayName" :value="n.instanceId"
					>{{ n.displayName }} · {{ n.instanceId }}</ElOption
				>
			</ElSelect>
		</div>
		<div v-if="warning" role="alert">{{ warning }}</div>
		<template #footer>
			<ElButton @click="visible = false">取消</ElButton>
			<ElButton type="primary" :disabled="!pair[0] || !pair[1]" @click="run">查找路径</ElButton>
		</template>
	</ElDialog>
</template>
<script setup lang="ts">
import { ref, shallowRef } from "vue";
import { matchesNode, neighborhood, pathSteps, type FactIndex } from "../network";
import type { FactSummary } from "../types";
const props = defineProps<{ index: FactIndex }>();
const emit = defineEmits<{ found: [start: string, steps: ReturnType<typeof pathSteps>] }>();
const visible = ref(false),
	warning = ref(""),
	pair = ref<string[]>([]);
const choices = shallowRef<FactSummary[][]>([]);
function search(i: number, term: string) {
	const q = term.trim().toLowerCase();
	const all = [...props.index.nodes.values()].filter(n => matchesNode(n, q));
	const rank = (n: FactSummary) => Number(n.instanceId.toLowerCase() === q || n.displayName.toLowerCase() === q);
	if (q) all.sort((a, b) => rank(b) - rank(a));
	const rows = all.slice(0, 100);
	const chosen = props.index.nodes.get(pair.value[i] || "");
	if (!q && chosen && !rows.includes(chosen)) rows.unshift(chosen);
	const next = choices.value.slice();
	next[i] = rows;
	choices.value = next;
}
function show(start: string, end = "") {
	warning.value = "";
	pair.value = [start, end];
	search(0, "");
	search(1, "");
	visible.value = true;
}
function run() {
	const a = pair.value[0]!,
		b = pair.value[1]!;
	if (a === b) {
		warning.value = "请选择不同的起点和终点。";
		return;
	}
	const steps = pathSteps(neighborhood(props.index, a, "connected"), b);
	if (!steps.length) {
		warning.value = "这两个实例之间没有业务关系路径。";
		return;
	}
	visible.value = false;
	emit("found", a, steps);
}
defineExpose({ show });
</script>
<style scoped>
.endpoint {
	display: flex;
	gap: 16px;
	align-items: center;
	margin-top: 16px;
}

.endpoint b {
	flex: none;
}

[role="alert"] {
	margin-top: 12px;
	color: var(--el-color-danger);
}
</style>
