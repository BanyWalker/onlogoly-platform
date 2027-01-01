<template>
	<button v-if="compact" type="button" class="metric-link" title="查看指标与取值" @click="open">
		<svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round">
			<path d="M2 17h16M4 13V8m6 5V3m6 10V6" /></svg
		>指标
	</button>
	<div v-else ref="container" class="metric-viewport" :class="{ 'is-page': page }" />
</template>
<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from "vue";
import { mountMetrics, openMetricDialog } from "./workbench.js";
const props = defineProps<{ typeId?: string; subject?: string; compact?: boolean; page?: boolean; role?: string }>();
const emit = defineEmits<{ saved: [] }>();
const container = ref<HTMLElement>();
let panel: ReturnType<typeof mountMetrics> | undefined;
let dialog: HTMLDialogElement | undefined;
const saved = () => emit("saved");
const params = computed(
	() =>
		new URLSearchParams({
			view: props.page ? "manage" : props.subject ? "instance" : "type",
			type: props.typeId || "",
			id: props.subject || "",
			metric: new URLSearchParams(location.search).get("metric") || "",
			role: props.role || ""
		})
);
function open() {
	if (!dialog?.open) dialog = openMetricDialog(params.value, saved);
}
watch(
	[container, params],
	([el, query]) => {
		panel?.destroy();
		if (el) panel = mountMetrics(el, query, saved);
		else if (props.compact && props.subject) {
			const url = new URL(location.href);
			if (url.searchParams.get("show") === props.subject) {
				open();
				url.searchParams.delete("show");
				history.replaceState(history.state, "", url.href);
			}
		}
	},
	{ immediate: true, flush: "post" }
);
onBeforeUnmount(() => {
	panel?.destroy();
	dialog?.close();
});
defineExpose({ dirty: () => panel?.dirty() ?? false });
</script>
<style>
.metric-tab-hint {
	padding-top: 5px;
	font-size: 12px;
	color: var(--ctff-text-color-tertiary);
}

.metric-viewport {
	width: 100%;
	height: max(440px, 61vh);
	min-height: 0;
}

.metric-viewport.is-page,
.metric-dialog > .metric-viewport {
	height: 100%;
}

.metric-link {
	display: inline-flex;
	gap: 5px;
	align-items: center;
	justify-content: center;
	padding: 4px 8px;
	font: inherit;
	font-size: 14px;
	font-weight: 600;
	color: var(--el-color-primary, #245dea);
	cursor: pointer;
	background: transparent;
	border: 0;
	border-radius: 6px;
}

.metric-link:hover {
	background: var(--el-color-primary-light-9);
}

dialog.metric-dialog {
	width: min(1050px, 96vw);
	max-width: 96vw;
	height: min(840px, 90dvh);
	max-height: 94dvh;
	padding: 0;
	margin: auto;
	overflow: hidden;
	border: 0;
	border-radius: 14px;
	box-shadow: 0 22px 70px #1c355939;
}

dialog.metric-dialog::backdrop {
	background: #13274261;
}
</style>
