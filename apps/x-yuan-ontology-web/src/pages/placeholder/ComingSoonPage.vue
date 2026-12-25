<template>
	<section class="ctff-content-page placeholder-page">
		<ElEmpty :description="`${route.meta.title || '此功能'}将在后续版本启用`" />
	</section>
</template>
<script setup lang="ts">
import { useRoute } from "vue-router";
const route = useRoute();
</script>

<style scoped>
.placeholder-page {
	justify-content: center;
}
</style>
