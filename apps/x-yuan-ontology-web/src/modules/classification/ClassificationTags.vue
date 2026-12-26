<template>
	<div v-if="chips.length" class="class-tags">
		<strong>分类</strong>
		<div ref="container" class="chip-area" :class="{ expanded }">
			<ElTooltip v-for="tag in shown" :key="tag.id" :content="tag.detail" placement="top" :show-after="180">
				<span class="chip" tabindex="0">{{ tag.name }}</span>
			</ElTooltip>
			<button
				v-if="limit < chips.length"
				type="button"
				:aria-expanded="expanded"
				:aria-label="expanded ? '收起分类' : '展开其余分类'"
				@click="expanded = !expanded"
			>
				<span v-if="!expanded">+{{ chips.length - limit }}</span
				><ElIcon><component :is="expanded ? ArrowUp : ArrowDown" /></ElIcon>
			</button>
			<div ref="measure" aria-hidden="true" class="measure">
				<span v-for="tag in chips" :key="tag.id" class="chip">{{ tag.name }}</span
				><button tabindex="-1">
					+{{ chips.length }}<ElIcon><ArrowDown /></ElIcon>
				</button>
			</div>
		</div>
	</div>
</template>
<script setup lang="ts">
import { computed, ref, watch, onBeforeUnmount, nextTick } from "vue";
import { ArrowUp, ArrowDown } from "@element-plus/icons-vue";
import { applies, tree, dimensionLabel, type Dimension } from "./model";
const props = defineProps<{ dimensions?: Dimension[]; id: string; typeId: string }>();
const chips = computed(() =>
	(props.dimensions ?? [])
		.filter(d => applies(d, props.typeId) && d.links[props.id]?.length)
		.sort((a, b) => Number(b.summary) - Number(a.summary))
		.flatMap(d => {
			const dir = tree(d);
			return d.links[props.id]!.flatMap(key => {
				const t = dir.byId.get(key);
				return t
					? [{ id: d.id + "-" + key, name: t.name, detail: dimensionLabel(d, props.dimensions ?? []) + " · " + t.path + (t.code ? " · " + t.code : "") }]
					: [];
			});
		})
);
const expanded = ref(false),
	limit = ref(0),
	container = ref<HTMLElement>(),
	measure = ref<HTMLElement>();
const shown = computed(() => (expanded.value ? chips.value : chips.value.slice(0, limit.value)));
function resize() {
	if (!measure.value || !container.value) return;
	const widths = Array.from(measure.value.children, child => child.getBoundingClientRect().width);
	const more = widths.pop() ?? 0,
		width = container.value.clientWidth;
	let used = 0,
		fit = 0;
	for (const w of widths) {
		used += (used ? 6 : 0) + w;
		if (used + 6 + more <= width) fit++;
	}
	limit.value = used <= width ? widths.length : fit;
	if (limit.value === widths.length) expanded.value = false;
}
const observer = new ResizeObserver(resize);
watch(
	container,
	el => {
		observer.disconnect();
		if (el) {
			observer.observe(el);
			if (measure.value) observer.observe(measure.value);
			resize();
		}
	},
	{ flush: "post" }
);
watch(
	chips,
	() => {
		expanded.value = false;
		void nextTick(resize);
	},
	{ immediate: true }
);
onBeforeUnmount(() => observer.disconnect());
</script>
<style scoped>
.class-tags {
	display: flex;
	gap: 12px;
	align-items: flex-start;
	padding-top: 13px;
	margin-top: 14px;
	font-size: 13px;
	border-top: 1px solid var(--line, var(--el-border-color-lighter));
}

.class-tags strong {
	flex: none;
	line-height: 26px;
}

.chip-area,
.measure {
	display: flex;
	gap: 6px;
	align-items: center;
	min-width: 0;
}

.chip-area {
	position: relative;
	flex: 1;
	overflow: hidden;
}

.expanded {
	flex-wrap: wrap;
}

.measure {
	position: absolute;
	top: 0;
	left: 0;
	visibility: hidden;
	width: max-content;
	pointer-events: none;
}

.chip,
.class-tags button {
	display: inline-flex;
	flex: none;
	align-items: center;
	min-height: 26px;
	padding: 3px 9px;
	font-size: 13px;
	line-height: 20px;
	color: #245fd5;
	white-space: nowrap;
	background: #edf4ff;
	border-radius: 5px;
}

.expanded > .chip {
	max-width: 100%;
	overflow-wrap: anywhere;
	white-space: normal;
}

.class-tags button {
	gap: 4px;
	color: #4d6381;
	cursor: pointer;
	background: #f1f4f9;
}
</style>
