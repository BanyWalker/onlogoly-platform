<template>
	<svg
		viewBox="0 0 24 24"
		fill="none"
		stroke="currentColor"
		stroke-width="1.6"
		stroke-linecap="round"
		stroke-linejoin="round"
		aria-hidden="true"
	>
		<template v-if="category === 'Constraint'">
			<path d="m12 2 9 4v6c0 5-9 10-9 10S3 17 3 12V6Z" />
			<path d="m8 12 3 3 5-6" />
		</template>
		<template v-else-if="category === 'Decision'">
			<circle cx="6" cy="5" r="2" />
			<circle cx="18" cy="5" r="2" />
			<circle cx="6" cy="19" r="2" />
			<path d="M6 7v10M18 7v2a7 7 0 0 1-7 7H6" />
		</template>
		<template v-else-if="category === 'Classification'">
			<rect x="3" y="3" width="7" height="7" rx="1" />
			<rect x="14" y="3" width="7" height="7" rx="1" />
			<rect x="3" y="14" width="7" height="7" rx="1" />
			<rect x="14" y="14" width="7" height="7" rx="1" />
		</template>
		<template v-else-if="category === 'Eligibility'">
			<circle cx="8" cy="8" r="5" />
			<path d="m12 12 9 9m-3-3 3-3m-6 0 3-3" />
		</template>
		<path v-else d="m12 3 10 5-10 5L2 8ZM2 12l10 5 10-5M2 16l10 5 10-5" />
	</svg>
</template>

<script setup lang="ts">
defineProps<{ category?: string }>();
</script>
