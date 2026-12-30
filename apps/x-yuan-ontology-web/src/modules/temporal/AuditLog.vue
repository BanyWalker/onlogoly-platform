<script setup lang="ts">
import { computed, ref } from "vue";
import { caption, group, formats, plan, field, library, type Log, type Location, type Format } from "./model";
import type { FactCatalog } from "../object-fact/types";
const props = defineProps<{ actions: Log[]; catalog: FactCatalog }>();
const emit = defineEmits<{ close: [] }>();
const query = ref(""),
	visible = ref(true);
const changes: Record<string, string> = {
	save: "保存",
	delete: "删除",
	capture: "登记",
	select: "指定当前值",
	times: "补充或编辑时间",
	append: "添加记录",
	migrate: "迁移时序记录",
	revise: "更正取值",
	reference: "调整版本引用",
	unset: "清空"
};

const areas: Record<string, string> = { fields: "时间字段", plans: "时序方案", bindings: "方案关联" };
type Snapshot = Partial<Location> & {
	id?: string;
	planId?: string;
	name?: string;
	version?: number;
	description?: string;
	format?: Format;
	fields?: string[];
	value?: unknown;
	scope?: string[];
	times?: Record<string, string>;
	start?: string;
	end?: string;
};
function location(s?: Snapshot) {
	if (!s?.target || !s.typeId) return "";
	const loc = { target: s.target, typeId: s.typeId, attributeId: s.attributeId || "" };
	return group(loc) + " · " + caption(props.catalog, loc);
}
const rows = computed(() =>
	props.actions.map((item, i) => {
		const current = (item.after || item.before) as Snapshot | undefined;
		const target = item.ownerId || current?.name || location(current) || item.operationId;
		return {
			id: item.operationId + "-" + i,
			at: item.operatedAt,
			actor: item.operatedBy,
			target,
			area: areas[item.area || ""] || "时序记录",
			action: changes[item.action || ""] || "归档",
			before: item.before,
			after: item.after ?? item.entries
		};
	})
);
const list = computed(() =>
	rows.value.filter(row =>
		[row.actor, row.action, row.target, row.area, stamp(row.at)]
			.join(" ")
			.toLowerCase()
			.includes(query.value.trim().toLowerCase())
	)
);
function stamp(at: string) {
	const zone = library.value.timeZone?.match(/([+-])(\d{2}):(\d{2})/);
	if (!zone) return at;
	const offset = (Number(zone[2]) * 60 + Number(zone[3])) * (zone[1] === "-" ? -1 : 1);
	return new Date(Date.parse(at) + offset * 60000).toISOString().slice(0, 23).replace("T", " ");
}
function describe(value: unknown): string {
	if (Array.isArray(value)) return value.map(describe).join("\n");
	if (!value || typeof value !== "object") return "—";
	const s = value as Snapshot,
		lines: string[] = [];
	const add = (k: string, v: unknown) => {
		if (v !== undefined && v !== null && v !== "") lines.push(k + "  " + (typeof v === "object" ? JSON.stringify(v) : String(v)));
	};
	if (s.name) add("名称", s.name + (s.version ? " · v" + s.version : ""));
	if (s.fields) add("时间字段", s.fields.map(id => field(id)?.name || id).join("、"));
	if (s.format) add("时间类型", formats[s.format]);
	if (s.start) add("开始时间", field(s.start)?.name || s.start);
	if (s.end) add("结束时间", field(s.end)?.name || s.end);
	add("说明", s.description);
	if (s.planId) add("时序方案", plan(s.planId)?.name || s.planId);
	if (s.target) add("使用位置", location(s));
	if (s.scope) add("适用范围", s.scope.map(id => props.catalog.types.find(t => t.id === id)?.name || id).join("、") || "全部");
	add("取值", s.value);
	for (const [id, time] of Object.entries(s.times || {})) add(field(id)?.name || id, time.replace("T", " "));
	return lines.join("\n") || "—";
}
</script>
<template>
	<ElDialog
		v-model="visible"
		title="操作日志"
		class="te-audit"
		width="min(880px,96vw)"
		append-to-body
		align-center
		destroy-on-close
		@closed="emit('close')"
	>
		<div class="audit-tools">
			<ElInput v-model="query" clearable placeholder="搜索名称、操作人或操作" aria-label="搜索操作日志" />
			<small>操作时间 · {{ library.timeZone }}</small>
		</div>
		<section class="audit-events">
			<details v-for="row in list" :key="row.id">
				<summary>
					<time>{{ stamp(row.at) }}</time
					><span>{{ row.actor }}</span
					><b>{{ row.action }}{{ row.area }}</b
					><span>{{ row.target }}</span>
				</summary>
				<div class="audit-diff">
					<div><small>操作前</small>{{ describe(row.before) }}</div>
					<div><small>操作后</small>{{ describe(row.after) }}</div>
				</div>
			</details>
			<ElEmpty v-if="!list.length" :description="query ? '没有匹配的日志' : '暂无操作记录'" :image-size="68" />
		</section>
		<template #footer><ElButton @click="visible = false">关闭</ElButton></template>
	</ElDialog>
</template>
<style>
.el-dialog.te-audit {
	background: var(--el-bg-color);
	border: 1px solid var(--el-border-color-lighter);
	border-radius: 12px;
}
.el-dialog.te-audit .el-dialog__title {
	font-size: 17px;
	font-weight: 600;
}
</style>
<style scoped>
.audit-tools {
	display: flex;
	gap: 12px;
	align-items: center;
	justify-content: space-between;
	margin: 2px 0 12px;
}
.audit-tools .el-input {
	max-width: 310px;
}
.audit-tools small {
	white-space: nowrap;
}
.audit-events {
	max-height: 58vh;
	overflow: auto;
	border-block: 1px solid var(--el-border-color-light);
}
details + details {
	border-top: 1px solid var(--el-border-color-lighter);
}
summary {
	display: grid;
	grid-template-columns: 12px 174px 66px 134px 1fr;
	gap: 10px;
	align-items: center;
	padding: 14px 8px;
	cursor: pointer;
	overflow-wrap: anywhere;
	font-size: 13px;
}
summary::before {
	content: "›";
	font-size: 19px;
	text-align: center;
	color: var(--el-color-primary);
}
summary:hover,
details[open] summary {
	background: var(--el-color-primary-light-9);
}
details[open] summary::before {
	transform: rotate(90deg);
}
time {
	font-variant-numeric: tabular-nums;
}
.audit-diff {
	display: grid;
	grid-template-columns: 1fr 1fr;
	gap: 18px;
	white-space: pre-wrap;
	overflow-wrap: anywhere;
	line-height: 1.85;
	padding: 15px;
	font-size: 13px;
}
small {
	display: block;
	color: var(--el-text-color-secondary);
	font-size: 12px;
}
@media (max-width: 720px) {
	summary {
		grid-template-columns: 10px 1fr auto;
	}
	summary b {
		grid-column: 2;
	}
	summary span:last-child {
		grid-column: 2/-1;
	}
	.audit-diff {
		grid-template-columns: 1fr;
	}
}
</style>
