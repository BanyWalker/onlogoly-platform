<template>
	<input ref="file" hidden type="file" accept=".json,application/json" @change="read" />
	<ElDialog
		v-model="visible"
		title="导入模型包"
		width="min(640px,94vw)"
		append-to-body
		:close-on-click-modal="false"
		:show-close="!busy"
		:close-on-press-escape="!busy"
	>
		<div v-loading="busy" class="review">
			<ElAlert v-if="error" type="error" :closable="false" :title="error" />
			<template v-if="report">
				<h3>
					{{ report.name }} <small>{{ report.id }} · {{ report.version }}</small>
				</h3>
				<div class="metrics">
					<div v-for="(value, key) in metrics" :key="key">
						<b>{{ value }}</b
						>{{ key }}
					</div>
				</div>
				<div class="changes">
					<strong>对象与关系定义 · 新增 {{ report.added.length }} 项，修改 {{ report.changed.length }} 项</strong>
					<p v-if="report.metadataChanged">将写入模型信息、分类或视图配置。</p>
					<p v-if="report.added.length">新增 {{ report.added.join("、") }}</p>
					<p v-if="report.changed.length">修改 {{ report.changed.join("、") }}</p>
				</div>
				<section v-if="report.removals?.length" class="removals">
					<strong>将移除 {{ report.removals.length }} 项</strong>
					<p>请核对所属定义和标识。若文件遗漏了内容，请取消并基于最新导出重新整理。</p>
					<ul>
						<li v-for="(item, i) in report.removals" :key="i">
							<b>{{ removalNames.get(item.kind) ?? item.kind }}</b>
							{{ item.ownerId }} / {{ item.name }}{{ item.name === item.id ? "" : " (" + item.id + ")" }}
						</li>
					</ul>
					<ElCheckbox v-model="acknowledged">已核对并确认移除以上内容</ElCheckbox>
				</section>
				<strong>领域目录</strong>
				<div class="bindings">
					<div v-for="entry in report.bindings" :key="entry.id">
						<span>{{ entry.id }}</span
						><span>→ {{ entry.name }} · {{ entry.code }}</span>
						<ElTag size="small" :type="entry.create ? 'success' : 'info'">{{ entry.create ? "新建" : "绑定已有" }}</ElTag>
					</div>
				</div>
				<ElAlert v-for="warning in report.warnings" :key="warning" type="warning" :title="warning" :closable="false" />
				<small>只更新此模型包内的定义。其他模型和实例数据保持原样。</small>
			</template>
			<div v-else-if="!busy">请选择包含 model.domains、objectTypes 和 relationTypes 的 2.0-draft JSON 文件。</div>
		</div>
		<template #footer>
			<ElButton :disabled="busy" @click="visible = false">取消</ElButton>
			<ElButton :disabled="busy" @click="open">重新选择</ElButton>
			<ElButton v-if="error && body" type="primary" :loading="busy" @click="preview">重新检查</ElButton>
			<ElButton v-else type="primary" :loading="busy" :disabled="!canPublish" @click="commit">确认导入</ElButton>
		</template>
	</ElDialog>
</template>
<script setup lang="ts">
import { computed, ref, shallowRef } from "vue";
import { ElMessage } from "element-plus";
import { objectModelApi } from "../api";
import type { PackagePreview } from "../types";
const emit = defineEmits<{ published: [id: string] }>();
const file = ref<HTMLInputElement>();
const body = shallowRef<object>();
const visible = ref(false),
	busy = ref(false),
	error = ref("");
const report = ref<PackagePreview>();
const acknowledged = ref(false);
const canPublish = computed(() => !!report.value && (!report.value.removals?.length || acknowledged.value));
const removalNames = new Map(
	Object.entries({
		objectAttribute: "对象属性",
		relationAttribute: "关系属性",
		identityAttribute: "业务标识字段",
		recordSchema: "关系记录结构",
		relationTarget: "允许目标",
		parent: "父类型关联",
		category: "分类",
		categoryMembership: "分类归属",
		view: "共享视图",
		paths: "保存路径",
		groups: "视图分组",
		objectIds: "重点对象",
		relationIds: "重点关系",
		branches: "主线关系",
		inheritedBranches: "主线继承关系",
		domainDefaults: "领域样式",
		objectOverrides: "对象样式"
	})
);
const metrics = computed(() => ({
	对象: report.value?.objectCount,
	关系: report.value?.relationCount,
	连线: report.value?.branchCount,
	属性: report.value?.attributeCount,
	分类: report.value?.categoryCount,
	样式: report.value?.styleCount,
	视图: report.value?.viewCount
}));
function open() {
	file.value?.click();
}
async function read() {
	const selected = file.value?.files?.[0];
	if (!file.value || !selected) return;
	file.value.value = "";
	visible.value = true;
	busy.value = true;
	body.value = undefined;
	report.value = undefined;
	error.value = "";
	try {
		const parsed = JSON.parse((await selected.text()).replace(/^\uFEFF/, ""));
		if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("JSON 顶层必须是对象");
		body.value = parsed;
		await preview();
	} catch (e) {
		error.value = "无法解析文件 " + (e as Error).message;
	} finally {
		busy.value = false;
	}
}
async function preview() {
	acknowledged.value = false;
	if (!body.value) return;
	error.value = "";
	busy.value = true;
	report.value = undefined;
	try {
		report.value = await objectModelApi.previewPackage(body.value);
	} catch (e) {
		error.value = (e as Error).message;
	} finally {
		busy.value = false;
	}
}
async function commit() {
	if (!canPublish.value || !report.value || !body.value || busy.value) return;
	busy.value = true;
	try {
		await objectModelApi.publishPackage(body.value, report.value.previewToken, acknowledged.value);
		visible.value = false;
		ElMessage.success("模型包已导入");
		emit("published", report.value.id);
	} catch (e) {
		error.value = (e as Error).message;
		report.value = undefined;
	} finally {
		busy.value = false;
	}
}
defineExpose({ open });
</script>
<style scoped>
.review {
	display: grid;
	gap: 14px;
	min-height: 100px;
	max-height: 60vh;
	overflow: auto;
	color: #334864;
}

.removals {
	padding: 12px 14px;
	color: #8b4d0a;
	background: #fff8ec;
	border: 1px solid #f3d5a5;
	border-radius: 8px;
}

.removals p {
	margin: 6px 0;
	font-size: 13px;
}

.removals ul {
	max-height: 122px;
	padding: 0;
	overflow: auto;
	line-height: 1.8;
	overflow-wrap: anywhere;
}

.removals b {
	margin-right: 6px;
}

.review small {
	font-weight: 400;
	color: #6b7c95;
}

.metrics {
	display: grid;
	grid-template-columns: repeat(7, 1fr);
	padding: 14px 4px;
	font-size: 12px;
	text-align: center;
	background: #f3f7fe;
	border-radius: 10px;
}

.metrics b {
	display: block;
	font-size: 20px;
	color: #225ecd;
}

.changes p {
	margin-top: 5px;
	font-size: 13px;
	overflow-wrap: anywhere;
}

.changes,
.bindings {
	max-height: 130px;
	overflow: auto;
}

.bindings div {
	display: grid;
	grid-template-columns: 1fr 3fr auto;
	gap: 10px;
	padding: 6px 0;
	overflow-wrap: anywhere;
	border-bottom: 1px solid #eef2f8;
}
</style>
