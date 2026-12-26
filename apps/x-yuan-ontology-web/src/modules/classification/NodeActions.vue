<template>
	<span class="node-actions" :class="{ expanded }">
		<button
			:id="id"
			ref="trigger"
			type="button"
			class="node-trigger"
			:aria-label="name + '的' + title"
			aria-haspopup="menu"
			:aria-expanded="expanded"
			:title="title"
			@click="show"
			@keydown.down.prevent="show"
			@keydown.esc="expanded = false"
		>
			<ElIcon><MoreFilled /></ElIcon>
		</button>
		<ElDropdown
			v-if="expanded"
			:id="id"
			ref="menu"
			virtual-triggering
			:virtual-ref="trigger"
			trigger="click"
			placement="bottom-end"
			@visible-change="expanded = $event"
			@command="emit('command', $event)"
		>
			<template #dropdown>
				<ElDropdownMenu>
					<slot>
						<ElDropdownItem command="add" :icon="Plus">新增子项</ElDropdownItem>
						<ElDropdownItem command="edit" :icon="EditPen">编辑</ElDropdownItem>
						<ElDropdownItem command="delete" :icon="Delete" divided style="color: var(--el-color-danger)">删除</ElDropdownItem>
					</slot>
				</ElDropdownMenu>
			</template>
		</ElDropdown>
	</span>
</template>
<script setup lang="ts">
import { nextTick, ref, useId } from "vue";
import type { DropdownInstance } from "element-plus";
import { Delete, EditPen, MoreFilled, Plus } from "@element-plus/icons-vue";

withDefaults(defineProps<{ name: string; title?: string }>(), { title: "分类操作" });
const emit = defineEmits<{ command: [action: string] }>();
const id = useId();
const trigger = ref<HTMLButtonElement>();
const menu = ref<DropdownInstance>();
const expanded = ref(false);

// Only mount a dropdown for the active node, even in large directories.
async function show() {
	if (expanded.value) return;
	expanded.value = true;
	await nextTick();
	menu.value?.handleOpen();
}
</script>
<style scoped>
.node-actions {
	display: flex;
	flex: none;
}

.node-trigger {
	display: grid;
	place-items: center;
	width: 28px;
	height: 28px;
	font-size: 16px;
	color: var(--ctff-brand-color);
	cursor: pointer;
	border-radius: var(--ctff-radius-default);
}

.node-trigger:hover,
.node-trigger:focus-visible,
.node-trigger[aria-expanded="true"] {
	background: var(--el-color-primary-light-8);
}
</style>
