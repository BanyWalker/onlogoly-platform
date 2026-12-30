<script setup lang="ts">
import { Clock, ArrowDown } from "@element-plus/icons-vue";
import { computed, ref, shallowRef, watch } from "vue";
import { factApi } from "../object-fact/api";
import { message, type Entry, type Binding, type Values } from "./model";
import TimeInputs from "./TimeInputs.vue";
const props = defineProps<{
	link?: Binding;
	drafts: Record<string, Values>;
	ownerId?: string;
	value?: unknown;
	previous?: unknown;
}>();
const emit = defineEmits<{ change: [id: string, times: Values] }>();
const row = shallowRef<Entry>();
const expanded = ref(false);
const busy = ref(false);
const error = ref("");
const replacing = computed(() => JSON.stringify(props.value) !== JSON.stringify(props.previous));
const original = computed(() => (replacing.value ? undefined : row.value));
const values = computed(() => ({ ...original.value?.times, ...props.drafts[props.link?.id || ""] }));
const planId = computed(() => original.value?.planId ?? props.link?.planId ?? "");
let token = 0;
watch(
	() => [props.ownerId, props.link?.id, expanded.value],
	async () => {
		const request = ++token;
		const link = props.link;
		busy.value = false;
		error.value = "";
		row.value = undefined;
		if (!expanded.value || !props.ownerId || !link) return;
		busy.value = true;
		try {
			const result = await factApi.temporal(props.ownerId);
			if (request === token) row.value = result.entries?.find(r => r.bindingId === link.id && (r.current || !link.attributeId));
		} catch (e) {
			if (request === token) error.value = message(e);
		} finally {
			if (request === token) busy.value = false;
		}
	}
);
function edit(updated: Values) {
	if (!props.link) return;
	const patch = { ...props.drafts[props.link.id] };
	for (const key of new Set([...Object.keys(values.value), ...Object.keys(updated)])) {
		if (updated[key] !== values.value[key]) patch[key] = updated[key] ?? "";
	}
	emit("change", props.link.id, patch);
}

const filled = computed(() => Object.values(values.value).filter(Boolean).length);
const hasValue = computed(() =>
	Array.isArray(props.value) ? props.value.length > 0 : props.value !== undefined && props.value !== null && props.value !== ""
);
</script>
<template>
	<div v-if="link && (!link.attributeId || hasValue)" class="av-extra">
		<button class="av-link" type="button" :aria-expanded="expanded" @click="expanded = !expanded">
			<ElIcon><Clock /></ElIcon>{{ link.attributeId ? "时序记录" : "明细时序记录" }}<span v-if="filled"> · {{ filled }} 项</span
			><ElIcon :class="{ avup: expanded }"><ArrowDown /></ElIcon>
		</button>
		<div v-if="expanded" class="av-inline-details">
			<ElAlert v-if="error" :title="error" type="error" :closable="false" />
			<p v-else-if="busy">正在读取时间…</p>
			<p v-else-if="planId !== link.planId">此记录沿用原方案，请在时序记录中编辑时间。</p>
			<TimeInputs v-else :key="String(replacing)" :plan-id="planId" :model-value="values" @update:model-value="edit" />
		</div>
	</div>
</template>
