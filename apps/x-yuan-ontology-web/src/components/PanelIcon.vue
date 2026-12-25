<template>
	<svg
		viewBox="0 0 24 24"
		width="1em"
		height="1em"
		fill="none"
		stroke="currentColor"
		stroke-width="1.75"
		stroke-linecap="round"
		stroke-linejoin="round"
		aria-hidden="true"
	>
		<rect x="3" y="3" width="18" height="18" rx="2.5" />
		<path :d="right ? 'M15 3v18' : 'M9 3v18'" />
		<path :d="right ? (collapsed ? 'm10 9-3 3 3 3' : 'm8 9 3 3-3 3') : collapsed ? 'm14 9 3 3-3 3' : 'm16 9-3 3 3 3'" />
	</svg>
</template>
<script setup lang="ts">
defineProps<{ collapsed?: boolean; right?: boolean }>();
</script>
