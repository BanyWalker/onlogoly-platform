<script setup lang="ts">
import { ref, computed, watch, onMounted, nextTick } from "vue";
import { useRoute, useRouter, onBeforeRouteLeave, onBeforeRouteUpdate } from "vue-router";
import { Coin, Clock, Plus } from "@element-plus/icons-vue";
import FactLists from "./FactLists.vue";
import FactReview from "./FactReview.vue";
import FactIntake from "./FactIntake.vue";
import FactRecheck from "./FactRecheck.vue";
import RecordInspector from "./RecordInspector.vue";
import AuditLog from "./AuditLog.vue";
import { inbox, useDesk } from "./store";
import type { Dialog, Group } from "./types";
import "./factDesk.css";
const desk = useDesk(),
	route = useRoute(),
	router = useRouter();
const tabs = ["已记录事实", "线索处理", "来源资料"],
	keys = ["facts", "leads", "sources"],
	ids = ["fact", "lead", "doc"];
const busy = ref(true),
	error = ref(""),
	log = ref(false);
const lists = ref<InstanceType<typeof FactLists>>(),
	inspector = ref<InstanceType<typeof RecordInspector>>(),
	editor = ref<InstanceType<typeof FactReview>>();
const form = ref<Dialog | null>(null),
	verify = ref<Group | null>(null);
const tab = computed(() => Math.max(0, keys.indexOf(String(route.query.tab))));
const focus = computed(() => String(route.query[ids[tab.value]] || ""));
const active = computed(() => (tab.value === 1 && desk.snapshot ? inbox.value.find(l => l.id === focus.value) : undefined));
async function start() {
	busy.value = true;
	error.value = "";
	try {
		await desk.load();
	} catch {
		error.value = "未能加载事实管理，请检查服务连接。";
	} finally {
		busy.value = false;
	}
}
onMounted(start);
const guard = () => editor.value?.persist() ?? true;
onBeforeRouteLeave(guard);
onBeforeRouteUpdate(guard);
function go(n: number, id?: string) {
	return router.replace({ name: "fact-provenance", query: { tab: keys[n], ...(id ? { [ids[n]]: id } : {}) } });
}
watch([tab, focus], () => nextTick(() => lists.value?.locate(tab.value, focus.value)));
function check(g: Group) {
	verify.value = g;
}
async function manual() {
	if (await guard()) form.value = { mode: "手工录入", ids: [] };
}
function afterSave(v: { lead?: string; source?: string }) {
	form.value = null;
	lists.value?.refresh(v);
	if (v.lead) go(1, v.lead);
}
function rechecked(id: string) {
	verify.value = null;
	go(0, id);
	lists.value?.locate(0, id);
}
</script>
<template>
	<div class="fd">
		<section v-if="busy || error" v-loading="busy" class="fd-empty">
			{{ error }}<el-button v-if="error" @click="start">重试</el-button>
		</section>
		<template v-else>
			<header class="fd-head">
				<div class="fd-logo">
					<el-icon><Coin /></el-icon>
				</div>
				<h1>事实管理</h1>
				<span v-if="!desk.writable" class="fd-lab">只读</span>
				<i class="grow"></i><el-button :icon="Clock" text @click="log = true">操作日志</el-button>
				<el-button type="primary" :disabled="!desk.writable" :icon="Plus" @click="manual">手工录入</el-button>
			</header>
			<div class="fd-nav">
				<button v-for="(t, n) in tabs" :key="t" :class="{ active: tab === n }" @click="go(n)">
					{{ t }}<span v-if="n === 1">{{ inbox.filter(l => !l.closed).length }}</span>
				</button>
			</div>
			<FactLists
				v-show="!active"
				ref="lists"
				:tab="tab"
				:focus="focus"
				@go="go"
				@inspect="id => inspector?.open(id)"
				@check="check"
				@form="v => (form = v)"
				@select="id => go(tab, id)"
			/>
			<FactReview v-if="active" :key="active.id" ref="editor" :lead="active" @go="go" @inspect="id => inspector?.open(id)" />
			<RecordInspector ref="inspector" @doc="id => go(2, id)" @lead="id => go(1, id)" @check="check" />
			<FactIntake v-if="form" v-bind="form" @close="form = null" @save="afterSave" />
			<FactRecheck v-if="verify" :group="verify" @close="verify = null" @saved="rechecked" />
			<AuditLog
				v-if="log"
				@close="log = false"
				@lead="
					id => {
						log = false;
						go(1, id);
					}
				"
			/>
		</template>
	</div>
</template>
