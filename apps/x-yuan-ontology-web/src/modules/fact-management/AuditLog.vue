<script setup lang="ts">
import { operations } from "./projection";
import { dateText, dcode } from "./store";
defineEmits<{ close: []; lead: [id: string] }>();
</script>
<template>
	<el-dialog
		title="操作日志"
		:model-value="true"
		class="fd-modal"
		width="650px"
		align-center
		append-to-body
		@close="$emit('close')"
	>
		<div class="fd-body">
			<div v-for="e in operations" :key="e.operationId" class="fd-ref">
				<div class="line">
					<span class="fd-chip">{{ e.label }}</span
					><b class="grow">{{ e.sources?.length && !e.lead ? e.sources.map(dcode).join("、") : e.title }}</b
					><button v-if="e.lead" class="ln" @click="$emit('lead', e.lead)">查看线索</button>
				</div>
				<p v-if="e.reason">{{ e.reason }}</p>
				<p v-for="(c, n) in e.changes" :key="n">{{ c.kind }}&emsp;{{ c.text }}</p>
				<small>{{ dateText(e.operatedAt) }} · {{ e.operatedBy }} · {{ e.operationId }}</small>
			</div>
			<el-empty v-if="!operations.length" description="暂无事实管理操作记录" />
		</div>
	</el-dialog>
</template>
