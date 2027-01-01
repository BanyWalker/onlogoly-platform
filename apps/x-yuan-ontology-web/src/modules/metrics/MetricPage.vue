<template>
	<section class="ctff-content-page metric-page">
		<MetricSlot ref="editor" page />
	</section>
</template>

<script setup lang="ts">
import { ref } from "vue";
import { onBeforeRouteLeave } from "vue-router";
import MetricSlot from "./MetricSlot.vue";
const editor = ref<InstanceType<typeof MetricSlot>>();
onBeforeRouteLeave(() => !editor.value?.dirty() || window.confirm("还有指标修改未保存，确定离开？"));
</script>

<style scoped>
.metric-page {
	height: 100%;
	min-height: 0;
}
</style>
