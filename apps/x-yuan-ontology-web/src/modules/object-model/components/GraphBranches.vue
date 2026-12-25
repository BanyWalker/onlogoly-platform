<template>
	<section class="branch-inspector" @mouseleave="emit('preview')">
		<div class="limits">
			<ElSelect
				v-if="data.peers.length"
				:model-value="data.selected"
				:empty-values="[undefined, null]"
				aria-label="对端领域"
				@change="emit('peer', $event)"
			>
				<ElOption value="" :label="'全部领域 · ' + data.all.length + ' 个分支'" />
				<ElOption
					v-for="peer in data.peers"
					:key="peer.id"
					:label="domainName(peer.id) + ' · ' + peer.count + ' 个分支'"
					:value="peer.id"
				/>
			</ElSelect>
			<ElSelect
				v-if="data.groups.length"
				:model-value="data.group?.id ?? ''"
				filterable
				:empty-values="[undefined, null]"
				aria-label="选择关系定义"
				@change="emit('relation', $event)"
			>
				<ElOption value="" :label="'全部 ' + data.groups.length + ' 条定义 · ' + data.scoped.length + ' 个分支'" />
				<ElOption
					v-for="g in data.groups"
					:key="g.id"
					:label="label(g.source) + ' · ' + g.name + ' (' + g.items.length + ')'"
					:value="g.id"
				>
					{{ label(g.source) }} · {{ g.name }} ({{ g.items.length }}) <small>{{ g.id }}</small>
				</ElOption>
			</ElSelect>
		</div>
		<small v-if="!data.visible.length">当前范围没有关联分支</small>
		<div v-for="group in data.group ? [data.group] : data.groups" :key="group.id" class="branch-group">
			<button
				type="button"
				class="branch-def"
				:aria-pressed="group.id === data.group?.id"
				:title="group.id"
				@click="emit('relation', group.id === data.group?.id ? '' : group.id)"
			>
				<span>{{ label(group.source) }} · {{ group.name }}</span
				><small>{{ group.items.length }} 个目标</small>
			</button>
			<button
				v-for="edge in group.items"
				:key="edge.target"
				class="branch-target"
				type="button"
				@mousemove="emit('preview', edge)"
				@mouseleave="emit('preview')"
				@focus="emit('preview', edge)"
				@blur="emit('preview')"
				@click="emit('pick', edge)"
			>
				<span>{{ edge.source === edge.target ? "↻" : "→" }} {{ label(edge.target) }}</span>
				<small>{{ domainName(home(edge.target)) }}</small>
			</button>
		</div>
	</section>
</template>
<script setup lang="ts">
import type { Branch } from "../topology";
import type { inspectBranches } from "../graph-density";
defineProps<{
	data: ReturnType<typeof inspectBranches>;
	domainName: (id: string) => string;
	label: (id: string) => string;
	home: (id: string) => string;
}>();
const emit = defineEmits<{ peer: [id: string]; relation: [id: string]; pick: [edge: Branch]; preview: [edge?: Branch] }>();
</script>
<style scoped>
.limits {
	display: grid;
	grid-template-columns: minmax(0, 1fr);
	gap: 8px;
	margin: 12px 0;
}
.branch-inspector .branch-def,
.branch-inspector .branch-target {
	display: flex;
	align-items: center;
	gap: 8px;
	cursor: pointer;
	width: 100%;
	justify-content: space-between;
	text-align: left;
	white-space: normal;
	padding: 7px 8px;
	border-radius: 6px;
	font-size: 13px;
	line-height: 1.5;
}
.branch-inspector .branch-def {
	background: #f0f5ff;
	color: #285293;
	font-weight: 600;
}
.branch-inspector .branch-def[aria-pressed="true"] {
	background: #dfebff;
	color: #185bdb;
}
.branch-inspector .branch-target {
	color: #244262;
}
.branch-inspector .branch-target:hover {
	background: #edf4ff;
	color: #185bdb;
}
.branch-inspector .branch-target span {
	padding-left: 4px;
}
.branch-group + .branch-group {
	margin-top: 7px;
}
.branch-inspector small {
	font-size: 12px;
	color: #627899;
	font-weight: 400;
	max-width: 43%;
	overflow-wrap: anywhere;
	flex: none;
}
</style>
