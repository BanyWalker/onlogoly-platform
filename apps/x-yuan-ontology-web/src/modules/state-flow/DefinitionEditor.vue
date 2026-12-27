<script setup lang="ts">
import { ref, computed, watch } from "vue";
import { ElMessage, ElMessageBox } from "element-plus";
import { clone, guards, type Flow, type Rule, stateName, triggerOf, type Model, type Path, type Trigger } from "./model";
import { summary, actions, showExpr, sources } from "./conditions";
import ActivityFields from "./ActivityFields.vue";
import FieldDefinitions from "./FieldDefinitions.vue";
import PathDesigner from "./PathDesigner.vue";
import FlowGraph from "./FlowGraph.vue";
const model = defineModel<Model>({ required: true });
const props = defineProps<{ page: string; editable: boolean; fixed: boolean; rules: Rule[]; flows: Flow[] }>();
const availableEvents = computed(() =>
	props.flows.flatMap(f =>
		f.publications
			.filter(v => v.definition.formatVersion === 2)
			.flatMap(v =>
				v.definition.triggers
					.filter(t => t.kind === "EVENT")
					.map(t => ({ label: v.definition.name + " · " + v.definition.code + " r" + v.revision + " · " + t.name, trigger: t }))
			)
	)
);
function copyEvent(i: number) {
	const source = availableEvents.value[i];
	if (!source) return;
	open("触发");
	event.value = clone(source.trigger);
	if (model.value.triggers.some(t => t.code === event.value.code)) event.value.code = "";
}
const focus = ref(""),
	pick = ref(-1),
	modal = ref(""),
	index = ref(-1);
const draft = ref<Model>(clone(model.value));
const event = ref<Trigger>({ name: "", code: "", source: "", fields: [], kind: "EVENT" });
const path = ref<Path>({ from: "", to: "", trigger: "", guard: "NONE", effect: "" });
const paths = computed(() =>
	model.value.transitions.map((p, i) => ({ ...p, i })).filter(p => !focus.value || p.from === focus.value || p.to === focus.value)
);
watch(
	() => model.value,
	() => {
		focus.value = "";
		pick.value = -1;
	}
);
function open(kind: string, i = -1) {
	index.value = i;
	draft.value = clone(model.value);
	if (kind === "触发")
		event.value = i < 0 ? { code: "", name: "", kind: "EVENT", source: "", fields: [] } : clone(model.value.triggers[i]!);
	if (kind === "路径") {
		path.value =
			i < 0
				? {
						from: focus.value || model.value.states.find(s => s.initial)?.code || "",
						to: "",
						trigger: model.value.triggers.find(t => !t.recordOnly)?.code ?? "",
						id: "P" + crypto.randomUUID().slice(0, 8),
						when: { kind: "ALWAYS" },
						result: "APPLIED",
						assign: [],
						effect: ""
					}
				: clone(model.value.transitions[i]!);
	}
	modal.value = kind;
}
defineExpose({ open });
function save() {
	const d = draft.value;
	if (modal.value === "触发") {
		const t = event.value;
		if (!t.name || !t.code || !t.source || d.triggers.some((v, i) => i !== index.value && v.code === t.code))
			return ElMessage.warning("请填写名称、唯一代码和来源");
		if (index.value < 0) d.triggers.push(t);
		else {
			const old = d.triggers[index.value]!.code;
			d.triggers[index.value] = t;
			for (const p of d.transitions) if (p.trigger === old) p.trigger = t.code;
			for (const c of d.calculations ?? []) if (c.trigger === old) c.trigger = t.code;
			for (const c of d.cases) for (const step of c.steps) if (step.trigger === old) step.trigger = t.code;
		}
	} else if (modal.value === "路径") {
		if (!path.value.from || !path.value.to || !path.value.trigger || !path.value.effect)
			return ElMessage.warning("请补齐路径、触发和效果");
		if (index.value < 0) d.transitions.push(path.value);
		else d.transitions[index.value] = path.value;
	} else if (modal.value === "状态") {
		if (d.states.some(s => !s.code || !s.label) || new Set(d.states.map(s => s.code)).size !== d.states.length)
			return ElMessage.warning("请填写状态名称和唯一代码");
	} else if (modal.value === "活动字段与计算") {
		if (d.variables?.some(f => !f.name) || d.calculations?.some(c => !c.name)) return ElMessage.warning("请补齐字段代码");
	} else if (!d.name) return ElMessage.warning("请填写名称");
	model.value = d;
	modal.value = "";
}
async function remove(i: number, isEvent = false) {
	if (isEvent && inUse(model.value.triggers[i]!.code)) return ElMessage.warning("该触发已用于路径或案例，请先处理引用");
	try {
		await ElMessageBox.confirm("确认从当前草稿移除这" + (isEvent ? "项触发" : "条路径") + "？", "移除确认", {
			confirmButtonText: "确定",
			cancelButtonText: "取消"
		});
	} catch {
		return;
	}
	if (isEvent) model.value.triggers.splice(i, 1);
	else {
		model.value.transitions.splice(i, 1);
		pick.value = -1;
	}
}
function inUse(code: string) {
	return (
		model.value.transitions.some(p => p.trigger === code) || model.value.cases.some(c => c.steps.some(s => s.trigger === code))
	);
}
function usedState(code: string) {
	return (
		model.value.transitions.some(p => p.from === code || p.to === code) ||
		model.value.cases.some(c => c.steps.some(s => s.state === code))
	);
}
const unchanged = computed(() => paths.value.filter(p => p.result && p.result !== "APPLIED"));
const kinds: Record<string, string> = { String: "文本", Number: "数值", Boolean: "布尔", DateTime: "日期时间" };
</script>
<template>
	<template v-if="props.page === 'graph'">
		<div class="sf-row">
			<div>
				<b>状态流转图</b><span class="sf-muted">{{ model.states.length }} 个状态 · {{ model.transitions.length }} 条路径</span>
			</div>
			<div class="sf-actions">
				<ElButton v-if="focus" text @click="focus = ''">查看全部</ElButton
				><ElButton v-if="model.formatVersion" :disabled="!editable" @click="open('活动字段与计算')">活动字段与计算</ElButton
				><ElButton :disabled="!editable" @click="open('状态')">配置状态</ElButton
				><ElButton type="primary" plain :disabled="!editable" @click="open('路径')">＋ 新增路径</ElButton>
			</div>
		</div>
		<FlowGraph
			:states="model.states"
			:paths="model.transitions"
			:selected="pick"
			:current="focus"
			@focus="
				code => {
					focus = focus === code ? '' : code;
					pick = -1;
				}
			"
			@pick="
				i => {
					pick = i;
					focus = '';
					if (editable) open('路径', i);
				}
			"
		/>
		<div v-if="unchanged.length" class="sf-actions">
			<small>不改变状态</small>
			<ElButton
				v-for="p in unchanged"
				:key="p.i"
				size="small"
				:type="p.i === pick ? 'primary' : 'default'"
				:title="stateName(model, p.from) + ' · ' + p.effect"
				@click="
					pick = p.i;
					if (editable) open('路径', p.i);
				"
				>{{ p.i + 1 }} · {{ actions[p.result!] }}</ElButton
			>
		</div>
		<div class="sf-row">
			<b>{{ focus ? stateName(model, focus) + " · 关联路径" : "转换路径" }}</b>
			<small v-if="pick < 0">点选状态筛选路径，点选编号编辑转换</small>
			<ElButton v-else text type="primary" @click="pick = -1">取消选择</ElButton>
		</div>
		<div class="sf-scroll">
			<table>
				<thead>
					<tr>
						<th>序号</th>
						<th>起始状态</th>
						<th>事件 / 动作</th>
						<th>转移条件</th>
						<th>处理结果</th>
						<th>效果说明</th>
						<th v-if="editable">操作</th>
					</tr>
				</thead>
				<tbody>
					<tr v-for="p in paths" :key="p.i" :class="{ chosen: pick === p.i }" @click="pick = p.i">
						<td>
							<button class="sf-num" @click="pick = p.i">{{ p.i + 1 }}</button>
						</td>
						<td>{{ stateName(model, p.from) }}</td>
						<td>{{ triggerOf(model, p.trigger)?.name || p.trigger }}</td>
						<td class="sf-summary">{{ model.formatVersion ? summary(model, p, rules) : guards[p.guard!] }}</td>
						<td>
							{{ p.result && p.result !== "APPLIED" ? actions[p.result] : stateName(model, p.to) }}
							{{ p.result === "APPLIED" && p.from === p.to ? "↻" : "" }}
						</td>
						<td>
							{{ p.effect }}
							<div v-for="a in p.assign" :key="a.field">
								<small
									>{{ model.variables?.find(f => f.name === a.field)?.label || a.field }} ←
									{{ showExpr(a.value, sources(model, p.trigger)) }}</small
								>
							</div>
						</td>
						<td v-if="editable">
							<ElButton link type="primary" @click.stop="open('路径', p.i)">编辑</ElButton
							><ElButton link @click.stop="remove(p.i)">移除</ElButton>
						</td>
					</tr>
				</tbody>
			</table>
		</div>
		<ElEmpty v-if="!paths.length" :image-size="56" description="先在「事件与动作」定义触发，再配置转换路径" />
	</template>
	<template v-else>
		<div class="sf-row">
			<div><b>事件与动作</b><span class="sf-muted">随方案一起固定版本</span></div>
			<div class="sf-actions">
				<ElSelect
					v-if="editable && availableEvents.length"
					style="width: 210px"
					filterable
					placeholder="从已发布修订复制事件"
					:model-value="undefined"
					@change="copyEvent"
				>
					<ElOption v-for="(option, i) in availableEvents" :key="i" :label="option.label" :value="i" />
				</ElSelect>
				<ElButton type="primary" :disabled="!editable" @click="open('触发')">＋ 新增触发</ElButton>
			</div>
		</div>
		<p class="sf-note">
			来源事件记录已发生的事实，操作请求表达意图。两者均保存来源、唯一标识、时间与依据。动作不会调用外部服务。复制的事件在本方案中独立维护。
		</p>
		<article v-for="(t, i) in model.triggers" :key="i" class="sf-item">
			<div class="sf-row">
				<div>
					<ElTag size="small" :type="t.kind === 'EVENT' ? 'primary' : 'warning'">{{
						t.kind === "EVENT" ? "事件" : "动作"
					}}</ElTag>
					<b>{{ t.name }}</b
					><code>{{ t.code }}</code>
				</div>
				<div v-if="editable">
					<ElButton link type="primary" @click="open('触发', i)">编辑</ElButton
					><ElButton link @click="remove(i, true)">移除</ElButton>
				</div>
			</div>
			<p>
				来源 · {{ t.source }} · {{ t.recordOnly ? "仅登记事实 · " : "" }}适用路径 ·
				{{ model.transitions.filter(p => p.trigger === t.code).length }} 条
			</p>
			<div v-if="t.fields.length" class="sf-scroll">
				<table>
					<thead>
						<tr>
							<th>载荷字段</th>
							<th>代码</th>
							<th>类型</th>
							<th>要求</th>
							<th>准入条件</th>
						</tr>
					</thead>
					<tbody>
						<tr v-for="field in t.fields" :key="field.name">
							<td>{{ field.label || field.name }}</td>
							<td>{{ field.name }}</td>
							<td>{{ kinds[field.type] }} {{ field.unit }}</td>
							<td>{{ field.required || field.equals ? "必填" : "选填" }}</td>
							<td>{{ field.equals ? "等于 " + field.equals : field.options?.join("、") || "不限" }}</td>
						</tr>
					</tbody>
				</table>
			</div>
		</article>
		<ElEmpty v-if="!model.triggers.length" description="添加一个来源事件或操作请求" />
	</template>
	<ElDialog
		:model-value="!!modal"
		class="sf-dialog"
		append-to-body
		:title="(index < 0 && ['触发', '路径'].includes(modal) ? '新增' : '编辑') + modal"
		:width="modal === '路径' ? 'min(900px,95vw)' : 'min(780px,94vw)'"
		:close-on-click-modal="false"
		@close="modal = ''"
	>
		<div v-if="modal === '基本信息'" class="sf-form">
			<small class="wide">每个方案跟踪一个需要控制流转的状态维度。只需记录事实的事件可在「事件与动作」中选择仅登记。</small>
			<label>方案名称<ElInput v-model.trim="draft.name" /></label
			><label>流转代码<ElInput v-model.trim="draft.code" :disabled="fixed" placeholder="英文代码，发布后固定" /></label>
			<label>责任人 / 团队<ElInput v-model.trim="draft.owner" /></label
			><label v-if="model.formatVersion"
				>状态维度<ElInput v-model.trim="draft.dimension" placeholder="本方案跟踪哪项状态" /></label
			><label v-else>计量单位<ElInput v-model.trim="draft.unit" placeholder="无累计时留空" /></label>
			<label class="wide">主体范围<ElInput v-model.trim="draft.scope" placeholder="每次活动按什么业务身份区分" /></label>
			<label class="wide">目标与核对口径<ElInput v-model.trim="draft.goal" type="textarea" :rows="3" /></label>
		</div>
		<template v-if="modal === '状态'">
			<p>保留一个初态和至少一个终态。已被路径或案例引用的状态可修改显示名称。</p>
			<div v-for="(s, i) in draft.states" :key="i" class="sf-fields">
				<ElInput v-model.trim="s.label" placeholder="状态名称" /><ElInput
					v-model.trim="s.code"
					:disabled="usedState(s.code)"
					placeholder="英文代码"
				/>
				<ElRadio
					:model-value="s.initial"
					:value="true"
					@change="
						draft.states.forEach(v => (v.initial = v === s));
						s.final = false;
					"
					>初态</ElRadio
				>
				<ElCheckbox v-model="s.final" :disabled="s.initial">终态</ElCheckbox
				><ElButton text :disabled="usedState(s.code)" @click="draft.states.splice(i, 1)">移除</ElButton>
			</div>
			<ElButton type="primary" plain @click="draft.states.push({ code: '', label: '' })">＋ 添加状态</ElButton>
		</template>
		<template v-if="modal === '触发'">
			<div class="sf-form">
				<label>名称<ElInput v-model.trim="event.name" /></label><label>代码<ElInput v-model.trim="event.code" /></label>
				<label
					>类型<ElSelect v-model="event.kind" @change="delete event.recordOnly"
						><ElOption label="来源事件" value="EVENT" /><ElOption label="操作请求" value="REQUEST" /></ElSelect
				></label>
				<label>来源标识<ElInput v-model.trim="event.source" /></label>
			</div>
			<ElCheckbox v-if="event.kind === 'EVENT'" v-model="event.recordOnly">仅登记事实，不触发状态变更</ElCheckbox>
			<FieldDefinitions v-model="event.fields" />
		</template>
		<ActivityFields v-if="modal === '活动字段与计算'" v-model="draft" />
		<PathDesigner v-if="modal === '路径' && model.formatVersion" v-model="path" :index="index" :model="model" :rules="rules" />

		<template #footer
			><ElButton @click="modal = ''">取消</ElButton><ElButton type="primary" @click="save">应用到草稿</ElButton></template
		>
	</ElDialog>
</template>
