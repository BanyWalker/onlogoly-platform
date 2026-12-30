<script setup lang="ts">
import { computed, ref, shallowRef, onMounted } from "vue";
import { Search, Connection, Box, ArrowRight } from "@element-plus/icons-vue";
import { factApi } from "../object-fact/api";
import type { FactCatalog } from "../object-fact/types";
import { caption, plan, links, message, type Binding } from "./model";

const props = defineProps<{ catalog: FactCatalog; link: Binding }>();

const error = ref("");
const busy = ref(false);
const title = ref("");
const search = ref("");
const page = ref(1);
interface Choice {
	focus: string;
	group?: string;
	name: string;
	detail: string;
}
const options = shallowRef<Choice[]>([]);
const filtered = computed(() => {
	const q = search.value.trim().toLowerCase();
	return options.value.filter(r => [r.name, r.detail, r.focus].join(" ").toLowerCase().includes(q));
});
let serial = 0;
async function open(link: Binding) {
	const token = ++serial;

	busy.value = true;
	title.value = caption(props.catalog, link);
	search.value = error.value = "";
	page.value = 1;
	options.value = [];
	try {
		const graph = await factApi.graphIndex();
		if (token !== serial) return;
		if (!graph || graph.truncated) throw Error("实例索引不完整，请在实例建模中查找");
		if (link.target === "object") {
			const types = new Set(
				props.catalog.types.filter(t => links(props.catalog, "object", t.id).some(b => b.id === link.id)).map(t => t.id)
			);
			options.value = graph.nodes
				.filter(n => types.has(n.objectTypeRef))
				.map(n => ({
					focus: n.instanceId,
					name: n.displayName,
					detail: [n.typeName, n.businessIdentityText, n.instanceId].filter(Boolean).join(" · ")
				}));
		} else {
			const names = new Map(graph.nodes.map(n => [n.instanceId, n.displayName]));
			options.value = graph.edges
				.filter(g => g.relationTypeRef === link.typeId)
				.map(g => ({
					focus: g.sourceInstanceId,
					group: g.groupId,
					name:
						(names.get(g.sourceInstanceId) || g.sourceInstanceId) + " → " + (names.get(g.targetInstanceId) || g.targetInstanceId),
					detail: g.recordCount + " 条记录 · " + g.sourceInstanceId + " → " + g.targetInstanceId
				}));
		}
	} catch (e) {
		if (token === serial) error.value = message(e);
	} finally {
		if (token === serial) busy.value = false;
	}
}

defineEmits<{ back: [] }>();
onMounted(() => open(props.link));
</script>
<template>
	<div v-loading="busy" class="ts-pane instance-choose">
		<div class="tm-heading">
			<b>{{ title }} · {{ link.target === "relation" ? "选择关系记录" : "选择实例" }}</b
			><span class="tl-chip">{{ plan(link.planId)?.name }}</span>
		</div>
		<div class="te-search">
			<ElIcon><Search /></ElIcon
			><input v-model="search" type="search" aria-label="搜索名称或编号" placeholder="搜索名称或编号" @input="page = 1" />
		</div>
		<ElAlert v-if="error" :title="error" type="error" :closable="false" />
		<div class="te-people">
			<RouterLink
				v-for="item in filtered.slice(0, page * 20)"
				:key="item.group || item.focus"
				class="tl-row"
				:to="{
					path: '/object-instance-modeling',
					query: { from: 'temporal', focus: item.focus, group: item.group, binding: link.id }
				}"
				target="_blank"
				rel="noopener"
			>
				<i class="te-symbol"
					><ElIcon><Connection v-if="item.group" /><Box v-else /></ElIcon
				></i>
				<div>
					<b>{{ item.name }}</b
					><small>{{ item.detail }}</small>
				</div>
				<span
					>{{ item.group ? "查看记录" : "填写取值" }}<ElIcon><ArrowRight /></ElIcon
				></span>
			</RouterLink>
		</div>
		<div v-if="!busy && !error && !filtered.length" class="tl-none">没有匹配的实例</div>
	</div>
	<div class="ts-footer">
		<small>共 {{ filtered.length }} 项</small
		><button v-if="filtered.length > page * 20" type="button" class="ts-text" @click="page++">加载更多</button
		><span class="fill"></span><ElButton @click="$emit('back')">返回</ElButton>
	</div>
</template>
