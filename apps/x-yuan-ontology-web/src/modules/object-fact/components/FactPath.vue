<template>
	<ElDialog v-model="visible" title="查找路径" width="min(560px,94vw)" append-to-body destroy-on-close>
		<div class="path-query">
			<strong>{{ index.nodes.get(start)?.displayName }}</strong>
			<ElIcon><Right /></ElIcon>
			<ElSelect
				v-model="target"
				:remote-method="search"
				filterable
				remote
				clearable
				placeholder="搜索目标实例或编号"
				@visible-change="(v: boolean) => v && search('')"
			>
				<ElOption v-for="n in options" :key="n.instanceId" :value="n.instanceId" :label="n.displayName">
					{{ n.displayName }} · {{ n.businessIdentityText || n.instanceId }}
				</ElOption>
			</ElSelect>
		</div>
		<template v-if="target">
			<ElEmpty v-if="!steps.length" :image-size="56" description="两个实例之间没有连通路径" />
			<div v-else class="path-output">
				<p>最短路径 · {{ steps.length }} 跳</p>
				<strong>{{ index.nodes.get(start)?.displayName }}</strong>
				<template v-for="step in steps" :key="step.id">
					<button
						class="path-edge"
						title="查看关系记录"
						@click="
							visible = false;
							emit('records', step.edge);
						"
					>
						{{ step.edge.targetInstanceId === step.id ? "↓" : "↑" }} {{ step.edge.relationName }}
					</button>
					<button
						class="path-node"
						@click="
							visible = false;
							emit('open', step.id);
						"
					>
						{{ index.nodes.get(step.id)?.displayName }}
					</button>
				</template>
			</div>
		</template>
	</ElDialog>
</template>
<script setup lang="ts">
import { computed, ref, shallowRef } from "vue";
import { Right } from "@element-plus/icons-vue";
import { matchesNode, neighborhood, pathSteps, type FactIndex } from "../network";
import type { FactSummary, RelationRecordContext } from "../types";
const props = defineProps<{ index: FactIndex; start: string }>();
const emit = defineEmits<{ records: [edge: RelationRecordContext]; open: [id: string] }>();
const visible = ref(false),
	target = ref(""),
	options = shallowRef<FactSummary[]>([]);
const connected = computed(() => neighborhood(props.index, props.start, "connected"));
const steps = computed(() => pathSteps(connected.value, target.value));
function search(q: string) {
	const result: FactSummary[] = [];
	for (const n of props.index.nodes.values()) {
		if (n.instanceId !== props.start && matchesNode(n, q.trim().toLowerCase())) result.push(n);
		if (result.length >= 100) break;
	}
	options.value = result;
}
function show() {
	target.value = "";
	search("");
	visible.value = true;
}
defineExpose({ show });
</script>
<style scoped>
.path-query {
	display: grid;
	grid-template-columns: 1fr auto 1.3fr;
	gap: 12px;
	align-items: center;
	overflow-wrap: anywhere;
}

.path-output {
	display: flex;
	flex-direction: column;
	gap: 10px;
	align-items: flex-start;
	margin-top: 20px;
	overflow-wrap: anywhere;
}

.path-node,
.path-edge {
	max-width: 100%;
	padding: 6px 10px;
	color: var(--el-color-primary);
	text-align: left;
	cursor: pointer;
	background: var(--el-color-primary-light-9);
	border-radius: 6px;
}

.path-edge {
	color: var(--el-text-color-secondary);
	background: transparent;
}

.path-output button:hover {
	text-decoration: underline;
}
</style>
