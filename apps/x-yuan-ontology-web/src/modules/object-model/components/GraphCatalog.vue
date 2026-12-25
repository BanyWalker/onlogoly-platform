<template>
	<section id="graph-catalog" class="catalog" aria-label="对象目录">
		<div class="catalog-heading">
			<div class="catalog-title">
				<strong :title="title">{{ title }}</strong
				><small v-if="version">{{ version }}</small>
				<button
					type="button"
					aria-expanded="true"
					aria-controls="graph-catalog"
					title="收起对象目录"
					aria-label="收起对象目录"
					@click="emit('close')"
				>
					<PanelIcon />
				</button>
			</div>
			<p>{{ objects.length }} 个对象 · {{ total }} 条关系</p>
		</div>
		<div class="catalog-scroll">
			<div class="block">
				<div class="caption">
					重点对象
					<ElPopover trigger="click" placement="right-start" :width="260">
						<template #reference
							><button title="重点对象和数量说明" aria-label="重点对象和数量说明">
								<ElIcon><HelpIcon /></ElIcon></button
						></template>
						重点对象来自当前视图。未配置时按直接关系数推荐。可在详情中点星标调整本次浏览的列表。每条关系定义对同一对象只计一次，自环也只计一次。
					</ElPopover>
					<small>关系数</small>
				</div>
				<button
					v-for="o in pins"
					:key="o.id"
					class="object-row"
					:class="{ chosen: current === o.id }"
					:title="o.name + ' · ' + o.id"
					@click="emit('select', o.id)"
				>
					<ElIcon :style="{ color: styles.get(o.id)?.color }"><component :is="styles.get(o.id)?.icon" /></ElIcon>
					<span>{{ o.name }}</span
					><small>{{ degrees.get(o.id) ?? 0 }}</small>
				</button>
				<p v-if="!pins.length">点对象详情中的星标加入重点</p>
			</div>
			<div class="block">
				<div class="caption">业务领域<small>类型数</small></div>
				<div v-for="d in groups" :key="d.id">
					<button
						class="folder"
						:class="{ chosen: activeDomain === d.id }"
						:aria-expanded="d.objects.length ? open.has(d.id) : undefined"
						:title="d.objects.length ? d.name : '查看领域说明 · ' + d.name"
						@click="d.objects.length ? toggle(d.id) : emit('domain', d.id)"
					>
						<ElIcon class="arrow" :class="{ rotated: open.has(d.id) }">
							<ArrowRight v-if="d.objects.length" /><HelpIcon v-else />
						</ElIcon>
						<ElIcon :style="{ color: d.tone }"
							><component :is="open.has(d.id) ? FolderOpened : FolderIcon"
						/></ElIcon>
						<span>{{ d.name }}</span
						><small>{{ d.objects.length }}</small>
					</button>
					<div v-if="d.objects.length && open.has(d.id)" class="children">
						<button
							v-for="o in d.objects"
							:key="o.id"
							class="object-row"
							:class="{ chosen: current === o.id }"
							:title="o.name + ' · ' + o.id"
							@click="emit('select', o.id)"
						>
							<ElIcon :style="{ color: styles.get(o.id)?.color }"><component :is="styles.get(o.id)?.icon" /></ElIcon>
							<span>{{ o.name }}</span>
						</button>
					</div>
				</div>
			</div>
		</div>
	</section>
</template>
<script setup lang="ts">
import { ref, type Component } from "vue";
import { FolderOpened, ArrowRight } from "@element-plus/icons-vue";
import PanelIcon from "../../../components/PanelIcon.vue";
import { FolderIcon, HelpIcon } from "../graph-icons";
import type { GraphObject } from "../types";
defineProps<{
	title: string;
	version?: string;
	total: number;
	current: string;
	activeDomain: string;
	objects: GraphObject[];
	pins: GraphObject[];
	styles: Map<string, { color: string; icon: Component; domainColor: string }>;
	degrees: Map<string, number>;
	groups: { id: string; name: string; tone: string; objects: GraphObject[] }[];
}>();
const emit = defineEmits<{ close: []; domain: [id: string]; select: [id: string] }>();
const open = ref(new Set<string>());
function toggle(id: string) {
	if (open.value.has(id)) open.value.delete(id);
	else {
		open.value.add(id);
		emit("domain", id);
	}
}
</script>
<style scoped>
.catalog {
	display: flex;
	flex-direction: column;
	min-height: 0;
	width: clamp(212px, 15.5cqw, 270px);
	flex: none;
	background: #fff;
	border-right: 1px solid #e4eaf3;
	color: #344b6a;
	font-size: 14px;
}
.catalog-heading {
	padding: 17px 14px 14px 17px;
	border-bottom: 1px solid #edf0f6;
}
.catalog-title,
.caption {
	display: flex;
	gap: 6px;
	align-items: center;
}
.catalog-title strong,
.catalog button span {
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
	min-width: 0;
}
.catalog-title strong {
	font-size: 16px;
	font-weight: 650;
	color: #152f51;
}
.catalog-title small {
	background: #f1f4f8;
	border-radius: 5px;
	padding: 1px 6px;
	max-width: 70px;
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
}
.catalog .catalog-title button {
	margin-left: auto;
	font-size: 18px;
	width: 32px;
	height: 32px;
	flex: none;
	justify-content: center;
	border-radius: 6px;
}
.catalog p,
.catalog small {
	color: #788aa3;
	font-size: 12px;
	font-weight: 400;
}
.catalog p {
	margin: 6px 0 0;
}
.catalog-scroll {
	flex: 1;
	min-height: 0;
	overflow: auto;
	scrollbar-width: thin;
}
.block {
	padding: 13px 10px;
}
.block + .block {
	border-top: 1px solid #eaf0f7;
}
.block p {
	padding: 0 8px;
}
.caption {
	font-weight: 600;
	color: #526984;
	padding: 4px 9px 8px;
}
.block small {
	margin-left: auto;
	font-variant-numeric: tabular-nums;
}
.catalog button {
	display: flex;
	align-items: center;
	justify-content: flex-start;
	cursor: pointer;
	gap: 9px;
	font: inherit;
	min-width: 0;
	text-align: left;
}
.catalog .object-row,
.catalog .folder {
	width: 100%;
	height: clamp(33px, 4.45vh, 46px);
	padding: 0 9px;
	border-radius: 6px;
}
.catalog .folder {
	gap: 7px;
}
.catalog .el-icon {
	font-size: 17px;
	flex: none;
}
.catalog .arrow {
	font-size: 11px;
	color: #8091a6;
	transition: transform 0.14s;
}
.catalog .rotated {
	transform: rotate(90deg);
}
.catalog .caption button,
.catalog-title button {
	color: #788aa3;
	padding: 3px;
}
.caption button .el-icon {
	font-size: 16px;
}
.catalog button:hover,
.catalog .chosen {
	color: #2463e9;
	background: #eef4ff;
}
.children {
	margin: 0 0 5px 20px;
	padding-left: 4px;
	border-left: 1px solid #e6edf6;
}
.children .object-row {
	font-size: 13px;
	height: 33px;
}
</style>
