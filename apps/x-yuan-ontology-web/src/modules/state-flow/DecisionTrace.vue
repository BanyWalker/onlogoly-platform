<script setup lang="ts">
import type { Decision, Model } from "./model";
import { scalar, labels, operators, sources } from "./conditions";
const p = defineProps<{ committed?: boolean; decision: Decision; model: Model; trigger: string }>();
const explain = (k?: string) => sources(p.model, p.trigger).find(f => f.name === k)?.label ?? k;
</script>
<template>
	<div v-if="decision.branches?.length" class="sf-trace">
		<details v-for="b in decision.branches" :key="b.id" :open="b.id === decision.pathId || b.truth === 'UNKNOWN'">
			<summary :class="b.id === decision.pathId ? 'sf-good' : ''">
				{{ b.id }} · {{ b.effect }} {{ labels[b.truth] }}{{ b.id === decision.pathId ? " ✓ 已选" : "" }}
			</summary>
			<div v-for="(test, i) in b.tests" :key="i">
				<span v-if="test.rule">{{ test.name }} · {{ test.rule }} → {{ test.actual ?? "未知" }}</span
				><span v-else
					>{{ explain(test.left) }} {{ scalar(test.a) }} {{ operators[test.op] }} {{ explain(test.right) }} {{ scalar(test.b) }}
					{{ test.unit }}</span
				>
				· {{ labels[test.truth] }}
			</div>
		</details>
		<div v-for="(v, k) in decision.updates" :key="k">
			{{ committed ? "已写入值" : "拟写入值" }} · {{ model.variables?.find(f => f.name === k)?.label || k }} = {{ scalar(v) }}
		</div>
		<div v-if="decision.emitted">本地结果事件 · {{ decision.emitted }}</div>
	</div>
</template>
