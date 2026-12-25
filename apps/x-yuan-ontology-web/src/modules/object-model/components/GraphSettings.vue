<template>
	<ElDialog v-model="visible" title="图谱显示设置" width="min(520px,94vw)" append-to-body :close-on-click-modal="false">
		<ElForm label-position="top">
			<ElFormItem v-if="store.packages.length" label="所属模型">
				<ElSelect :model-value="owner" @change="load">
					<ElOption label="工作空间直属对象" value="" />
					<ElOption v-for="p in store.packages" :key="p.id" :label="p.name" :value="p.id" />
				</ElSelect>
			</ElFormItem>
			<ElFormItem label="共享视图 / 主线">
				<ElSelect :model-value="id" @change="choose">
					<ElOption v-for="v in views" :key="v.id" :label="v.name" :value="v.id" />
					<ElOption label="＋ 新建视图 / 主线" value="" />
				</ElSelect>
			</ElFormItem>
			<ElFormItem label="视图名称">
				<ElInput v-model="title" maxlength="64" placeholder="请输入主线或视图名称" />
			</ElFormItem>
			<ElFormItem label="主线节点">
				<ElSelect v-model="selected" multiple filterable clearable collapse-tags collapse-tags-tooltip :max-collapse-tags="3">
					<ElOption v-for="item in objects" :key="item.id" :label="item.name" :value="item.id"
						>{{ item.name }} {{ item.id }}</ElOption
					>
				</ElSelect>
			</ElFormItem>
			<p class="hint">勾选的节点之间已有的关系自动加入主线，保留原方向。</p>
			<ElFormItem label="对象外观 · 所有视图共用">
				<ElSelect v-model="objectId" filterable placeholder="选择要设置外观的对象">
					<ElOption v-for="item in objects" :key="item.id" :label="item.name" :value="item.id"
						>{{ item.name }} {{ item.id }}</ElOption
					>
				</ElSelect>
			</ElFormItem>
			<div v-if="objectId" class="appearance">
				<ElSelect :model-value="style?.iconKey" clearable placeholder="沿用领域图标" @change="setStyle('iconKey', $event)">
					<ElOption v-for="[key, icon] in icons" :key="key" :value="key" :label="iconNames.get(key) || key">
						<ElIcon><component :is="icon" /></ElIcon> {{ iconNames.get(key) || key }}
					</ElOption>
				</ElSelect>
				<ElSelect :model-value="style?.colorKey" clearable placeholder="沿用领域颜色" @change="setStyle('colorKey', $event)">
					<ElOption v-for="[key, color] in palette" :key="key" :value="key" :label="colorNames.get(key) || key">
						<span :style="{ color }">● {{ colorNames.get(key) || key }}</span>
					</ElOption>
				</ElSelect>
			</div>
			<ElAlert v-if="error" :title="error" type="error" :closable="false" />
		</ElForm>
		<template #footer>
			<ElButton @click="visible = false">取消</ElButton>
			<ElButton type="primary" :loading="saving" @click="save">保存显示设置</ElButton>
		</template>
	</ElDialog>
</template>
<script setup lang="ts">
import { computed, ref, type Component } from "vue";
import { ElMessage } from "element-plus";
import { objectModelApi } from "../api";
import type { GraphStyle, GraphView } from "../types";
import { useObjectModelStore } from "../store";
defineProps<{ icons: Map<string, Component>; palette: Map<string, string> }>();
const emit = defineEmits<{ saved: [owner: string, id: string] }>();
const store = useObjectModelStore();
const visible = ref(false),
	saving = ref(false),
	error = ref(""),
	owner = ref(""),
	id = ref(""),
	objectId = ref(""),
	title = ref("");
const selected = ref<string[]>([]),
	overrides = ref<GraphStyle[]>([]),
	views = ref<GraphView[]>([]);
const iconNames = new Map(
	Object.entries({
		package: "对象",
		users: "人员",
		"file-text": "文档",
		"file-check": "核对",
		"clipboard-check": "清单",
		gauge: "仪表",
		quote: "消息",
		building: "机构",
		database: "数据",
		link: "连接",
		tag: "标签",
		globe: "地点"
	})
);
const colorNames = new Map(
	Object.entries({
		blue: "蓝色",
		teal: "青色",
		violet: "紫色",
		amber: "琥珀色",
		rose: "玫瑰色",
		green: "绿色",
		slate: "灰蓝色",
		cyan: "天蓝色"
	})
);
const objects = computed(() => store.visibleObjects.filter(o => (o.packageId ?? "") === owner.value));
const style = computed(() => overrides.value.find(o => o.id === objectId.value));
let version = 0;
function load(packageId: string, viewId?: string, object?: string) {
	owner.value = packageId;
	version = store.modelVersion;
	const meta = store.packages.find(p => p.id === owner.value) ?? store.workspacePresentation;
	views.value = JSON.parse(JSON.stringify(meta.views ?? []));
	overrides.value = JSON.parse(JSON.stringify(meta.appearance?.objectOverrides ?? []));
	objectId.value = object || objects.value[0]?.id || "";
	choose(viewId || views.value[0]?.id || "");
	error.value = "";
}
function choose(key: string) {
	const v = views.value.find(item => item.id === key);
	id.value = v?.id ?? "";
	title.value = v?.name ?? "";
	selected.value = [...(v?.emphasis?.objectIds ?? [])];
}
function setStyle(field: "iconKey" | "colorKey", value?: string) {
	const next = { ...style.value, id: objectId.value };
	if (value) next[field] = value;
	else delete next[field];
	overrides.value = overrides.value.filter(o => o.id !== objectId.value);
	if (next.iconKey || next.colorKey) overrides.value.push(next);
}
function open(packageId: string, viewId: string, object?: string, create = false) {
	load(packageId, viewId, object);
	if (create) {
		choose("");
		title.value = "";
	}
	visible.value = true;
}
async function save() {
	if (!title.value.trim()) {
		error.value = "请输入视图名称";
		return;
	}
	saving.value = true;
	try {
		const key = id.value || "view-" + crypto.randomUUID();
		const next = [...views.value];
		const index = next.findIndex(v => v.id === key);
		next[index < 0 ? next.length : index] = {
			...next[index],
			id: key,
			name: title.value.trim(),
			emphasis: { ...next[index]?.emphasis, objectIds: selected.value }
		};
		await objectModelApi.savePresentation({ packageId: owner.value, views: next, objectOverrides: overrides.value }, version);
		await store.loadGraph();
		visible.value = false;
		emit("saved", owner.value, key);
		ElMessage.success("显示设置已保存");
	} catch (e) {
		error.value = (e as Error).message;
	} finally {
		saving.value = false;
	}
}
defineExpose({ open });
</script>
<style scoped>
.hint {
	font-size: 12px;
	color: var(--el-text-color-secondary);
	margin: -5px 0 15px;
}
.appearance {
	display: flex;
	gap: 12px;
	margin-bottom: 14px;
}
</style>
