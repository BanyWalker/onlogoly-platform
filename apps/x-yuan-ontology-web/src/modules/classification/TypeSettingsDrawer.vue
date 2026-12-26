<template>
	<ElDrawer v-model="open" title="类型设置" size="min(520px,96vw)" append-to-body destroy-on-close :close-on-click-modal="false">
		<div class="settings">
			<div class="context">
				<ElIcon><PriceTag /></ElIcon>{{ dir.dim.name }} <ElIcon><ArrowRight /></ElIcon><b>{{ term.path }}</b
				><ElTag v-if="term.code" type="info">{{ term.code }}</ElTag>
			</div>
			<strong>分类项如何参与建模</strong>
			<button v-for="item in options" :key="item.id" class="mode" :aria-pressed="mode === item.id" @click="mode = item.id">
				<ElIcon><component :is="item.icon" /></ElIcon
				><span
					><b>{{ item.title }}</b
					><small>{{ item.note }}</small></span
				>
				<ElIcon v-if="mode === item.id"><CircleCheckFilled /></ElIcon>
			</button>
			<template v-if="mode === 'linked'">
				<strong>所属对象类型</strong>
				<TypePicker
					v-if="candidates.length"
					v-model="target"
					single
					label="选择已有类型"
					:types="candidates"
					:domains="catalog.domains"
				/>
				<ElButton
					v-else
					@click="
						open = false;
						emit('scope');
					"
					>选择适用对象</ElButton
				>
				<small v-if="target.length && !owner">原关联已暂停。可恢复适用范围，或选择其他对象类型。</small>
				<div v-if="owner" class="impact">
					<b>图谱节点 {{ owner.name }}{{ owner.name === term.name ? "" : " › " + term.name }}</b>
					<p>在类型继承和全量拓扑中展示，保留原有类型和继承关系。</p>
					<p v-if="!applies(dir.dim, owner.id)">该类型尚未启用本维度，可在对象建模中逐级启用继承。</p>
					<template v-if="!loading">
						<strong>{{ matched.length }} 个实例计入节点</strong> · {{ members.length - matched.length }} 个仅分类
						<small v-if="matched.length">{{
							matched
								.slice(0, 4)
								.map(n => n.displayName)
								.join("、")
						}}</small>
					</template>
				</div>
			</template>
			<small v-if="term.requirements?.length && nextOwner !== term.linkedTypeRef" class="warning"
				>切换所属类型或改为仅分类，将移除此分类项的 {{ term.requirements.length }} 条专属规则。</small
			>
			<div class="planned" aria-disabled="true">
				<b
					><ElIcon><Box /></ElIcon> 条件定义类型 <ElTag type="info">设计中</ElTag></b
				>
				<small
					>拟支持用分类归属、属性值和对象关系组合条件，自动识别实例所属的类型。同一实例可同时属于多个类型，沿用原档案和编号，并按各类型的要求校验属性和关系。</small
				>
			</div>
		</div>
		<template #footer
			><ElButton @click="open = false">取消</ElButton
			><ElButton type="primary" :loading="saving" :disabled="mode === 'linked' && !owner" @click="submit"
				>保存设置</ElButton
			></template
		>
	</ElDrawer>
</template>
<script setup lang="ts">
import { computed, ref } from "vue";
import { ElMessageBox } from "element-plus";
import { PriceTag, Link, Box, CircleCheckFilled, ArrowRight } from "@element-plus/icons-vue";
import TypePicker from "./TypePicker.vue";
import type { FactCatalog, FactSummary } from "../object-fact/types";
import { linkedCandidates, applies, typePath, type Directory, type Term } from "./model";
const props = defineProps<{
	dir: Directory;
	term: Directory["rows"][number];
	catalog: FactCatalog;
	members: FactSummary[];
	loading: boolean;
	saving: boolean;
	save: (terms: Term[], selected: string) => Promise<boolean>;
}>();
const emit = defineEmits<{ scope: [] }>();
const options = [
	{ id: "plain", icon: PriceTag, title: "仅分类", note: "用于筛选和汇总，保留实例原有类型。" },
	{ id: "linked", icon: Link, title: "关联已有类型", note: "在选中的对象类型下展示此分类节点。其他适用对象仍可使用同一目录。" }
];
const open = ref(false),
	mode = ref("plain"),
	target = ref<string[]>([]);
const candidates = computed(() => linkedCandidates(props.dir.dim, props.catalog.types));
const owner = computed(() => candidates.value.find(t => t.id === target.value[0]));
const nextOwner = computed(() => (mode.value === "linked" ? owner.value?.id : undefined));
const matched = computed(() => {
	const types = new Set(props.members.map(n => n.objectTypeRef));
	for (const id of types) if (!typePath(props.catalog.types, id).includes(owner.value?.id ?? "")) types.delete(id);
	return props.members.filter(n => types.has(n.objectTypeRef));
});
function show(link = false) {
	const id = props.term.linkedTypeRef;
	mode.value = link || id ? "linked" : "plain";
	target.value = id ? [id] : candidates.value.length === 1 ? [candidates.value[0]!.id] : [];
	open.value = true;
}
async function submit() {
	const linkedTypeRef = nextOwner.value;
	if (mode.value === "linked" && !linkedTypeRef) return;
	const change = linkedTypeRef !== props.term.linkedTypeRef;
	if (change && props.term.requirements?.length) {
		try {
			await ElMessageBox.confirm("原有专属规则将随本次变更移除，实例数据保持不变。", "确认变更", {
				confirmButtonText: "确认变更",
				cancelButtonText: "取消",
				type: "warning"
			});
		} catch {
			return;
		}
	}
	const terms = props.dir.dim.terms.map(t =>
		t.id === props.term.id ? { ...t, linkedTypeRef, requirements: change ? undefined : t.requirements } : t
	);
	if (await props.save(terms, props.term.id)) open.value = false;
}
defineExpose({ show });
</script>
<style scoped>
.settings {
	--el-color-primary: var(--ctff-brand-color);
	--el-color-primary-light-9: var(--ctff-brand-color-background);

	display: grid;
	gap: 12px;
	line-height: 1.6;
	overflow-wrap: anywhere;
}

.context,
.mode {
	display: flex;
	gap: 12px;
	align-items: center;
	padding: 13px;
	border-radius: 7px;
}

.context,
.planned {
	background: var(--el-fill-color-light);
}

.context {
	flex-wrap: wrap;
	margin-bottom: 10px;
}

.mode {
	width: 100%;
	text-align: left;
	cursor: pointer;
	border: 1px solid var(--el-border-color-lighter);
}

.mode span {
	flex: 1;
}

.mode .el-icon {
	font-size: 18px;
}

.mode[aria-pressed="true"],
.mode:hover,
.impact {
	color: var(--el-color-primary);
	background: var(--el-color-primary-light-9);
	border-color: var(--el-color-primary-light-5);
}

small {
	display: block;
	margin-top: 4px;
	font-size: 13px;
	color: var(--el-text-color-secondary);
}

.settings strong {
	margin-top: 6px;
}

.planned,
.impact {
	padding: 14px;
	border-radius: 7px;
}

.planned {
	margin-top: 6px;
	color: var(--el-text-color-regular);
	border: 1px dashed var(--el-border-color);
}

.impact p {
	margin: 5px 0;
	color: var(--el-text-color-regular);
}

.warning {
	color: var(--el-color-warning-dark-2);
}
</style>
