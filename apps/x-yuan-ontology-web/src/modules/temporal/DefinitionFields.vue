<script setup lang="ts">
import { formats, type TimeField } from "./model";
const d = defineModel<Pick<TimeField, "format" | "name" | "description">>({ required: true });
</script>

<template>
	<div class="ts-grid">
		<label
			><span class="te-required">字段名称</span
			><input v-model.trim="d.name" aria-required="true" maxlength="48" aria-label="字段名称" placeholder="例如，审批通过日期"
		/></label>
		<label
			><span class="te-required">时间类型</span
			><select v-model="d.format" aria-required="true" aria-label="时间类型">
				<option v-for="(text, id) in formats" :key="id" :value="id">{{ text }}</option></select
			><small v-if="d.format === 'datetime'" class="te-datetime-hint">可只填日期，有准确时刻时再补充。</small></label
		>
		<label style="grid-column: 1/-1"
			><span class="te-required">业务说明</span
			><textarea
				v-model.trim="d.description"
				aria-required="true"
				aria-label="业务说明"
				maxlength="400"
				placeholder="说明这个时间在业务上表示什么"
			/>
		</label>
	</div>
</template>
<style scoped>
.te-datetime-hint {
	color: var(--muted);
	font-size: 12px;
	line-height: 1.6;
}
</style>
