<script setup lang="ts">
import { computed, ref } from "vue";
import { ArrowLeft, ArrowRight } from "@element-plus/icons-vue";
import { person, dname, papers, docURL, linkedFacts, dateText, useDesk, view, display } from "./store";
import { byRecord, allGroups, checksFor, operations, logFor, summarize, place, references } from "./projection";
import { business } from "./review";
import type { Group } from "./types";
const emit = defineEmits<{ doc: [id: string]; lead: [id: string]; check: [group: Group] }>();
const desk = useDesk(),
	trail = ref<string[]>([]);
function open(id: string) {
	trail.value = [id];
}
defineExpose({ open });
const current = computed(() => trail.value.at(-1) || "");
const fact = computed(() => byRecord.value.get(current.value));
const group = computed(
	() => allGroups.value.find(g => g.id === current.value) || (fact.value ? { ...fact.value, items: [fact.value] } : undefined)
);
const links = computed(() => group.value?.items.flatMap(r => linkedFacts(r.id)).filter((l, i, a) => a.indexOf(l) === i) || []);
const docs = computed(() => [...new Set(group.value?.items.flatMap(i => i.material) || [])]);
const related = computed(() => {
	const set = new Set<string>();
	for (const f of group.value?.items || []) {
		const e = f.series;
		if (!e) continue;
		if (e.previousId) set.add("time:" + e.previousId);
		for (const k of f.input || []) set.add("time:" + k);
		for (const v of view().temporalEntries)
			if (v.previousId === e.id || Object.values(v.calculation?.inputs || {}).includes(e.id)) set.add("time:" + v.id);
	}
	return [...set].filter(id => byRecord.value.has(id));
});
const changes = computed(() =>
	operations.value.flatMap(e =>
		(e.changes || [])
			.filter(c => group.value?.items.some(i => i.id === c.target))
			.map(c => ({ ...c, at: e.operatedAt, actor: e.operatedBy, op: e.operationId }))
	)
);
</script>
<template>
	<el-drawer
		:model-value="!!current"
		size="min(655px,100vw)"
		class="fd-modal"
		destroy-on-close
		append-to-body
		@close="trail = []"
	>
		<template #header
			><button v-if="trail.length > 1" class="ln" @click="trail.pop()">
				<el-icon><ArrowLeft /></el-icon> 返回</button
			><strong>事实详情</strong></template
		>
		<div v-if="group" class="fd-body">
			<div class="line">
				<span class="muted">{{ person(group.subject) }}&emsp;/&emsp;{{ group.type }}</span
				><i class="grow" /><span class="fd-chip">{{ group.status }}</span>
			</div>
			<h2>{{ group.caption }}</h2>
			<div class="fd-paper">
				<small>{{ [business(group), group.category, group.scope].filter(Boolean).join(" · ") }}</small>
				<div v-for="c in checksFor(group)" :key="c.record.id + c.key" class="fd-pairs">
					<span>{{ c.key }}</span
					><strong class="numeric">{{ c.value }}</strong>
				</div>
			</div>
			<small>记录标识&emsp;{{ group.items.map(i => i.id.slice(i.id.indexOf(":") + 1)).join("、") }}</small>
			<div class="line">
				<router-link :to="{ path: '/object-instance-modeling', query: { focus: group.subject } }" class="ln"
					>查看所属实例 ↗</router-link
				><i class="grow" /><el-button
					v-if="desk.writable && !group.dead"
					type="primary"
					@click="
						emit('check', group);
						trail = [];
					"
					>重新核验</el-button
				>
			</div>
			<h3>来源依据</h3>
			<div v-for="id in docs" :key="id" class="fd-ref">
				<button
					class="ln"
					@click="
						emit('doc', id);
						trail = [];
					"
				>
					{{ dname(id) }}</button
				><small v-for="i in group.items.filter(r => r.material.includes(id))" :key="i.id"
					>{{ i.title }} · {{ place(i, id) || "未标注位置" }}
					<span v-for="(link, n) in references(i, id)" :key="n"
						>{{ link.field ? " · " + (i.cells.find(c => c.field === link.field)?.key || link.field) : ""
						}}{{ link.note ? " · " + link.note : "" }}</span
					></small
				><a
					v-if="docURL(papers.get(id), place(group.items.find(i => i.material.includes(id))!, id))"
					:href="docURL(papers.get(id), place(group.items.find(i => i.material.includes(id))!, id))"
					target="_blank"
					rel="noopener"
					>打开外链 ↗</a
				>
			</div>
			<p v-if="!docs.length" class="muted">{{ group.source || "尚未关联来源资料" }}</p>
			<button
				v-for="l in links"
				:key="l.id"
				class="fd-jump"
				@click="
					emit('lead', l.id);
					trail = [];
				"
			>
				相关线索 · {{ l.title }}<el-icon><ArrowRight /></el-icon>
			</button>
			<h3>修订、核验与引用</h3>
			<button v-for="id in related" :key="id" class="fd-jump" @click="trail.push(id)">
				{{ summarize(byRecord.get(id)!) }} · {{ byRecord.get(id)?.status }}<el-icon><ArrowRight /></el-icon>
			</button>
			<div v-for="c in changes" :key="c.op + c.target + c.field" class="fd-ref">
				<b>{{ c.kind }}&emsp;{{ c.text }}</b>
				<p v-if="c.before != null">{{ display(c.before) }} → {{ display(c.after) }}</p>
				<small>{{ dateText(c.at) }} · {{ c.actor }}</small>
			</div>
			<template v-for="r in group.items" :key="r.id"
				><p v-for="c in logFor(r.id).filter(c => c.target !== r.id)" :key="c.at">
					{{ c.outcome }} · {{ c.note }}&emsp;{{ dateText(c.at) }}
				</p></template
			>
			<p v-if="!changes.length && !related.length" class="muted">暂无变更或引用记录</p>
		</div>
		<div v-else class="fd-empty">记录已失效</div>
	</el-drawer>
</template>
