<script setup lang="ts">
import { computed, ref, watch, nextTick, onBeforeUnmount } from "vue";
import { ElMessage } from "element-plus";
import { Plus, Search, ArrowLeft, Document, Link, OfficeBuilding, CopyDocument } from "@element-plus/icons-vue";
import ValueField from "./ValueField.vue";
import {
	cfg,
	view,
	useDesk,
	objects,
	papers,
	docURL,
	nodes,
	subjects,
	uid,
	who,
	state,
	dname,
	dcode,
	typed,
	inputValue,
	endpoint,
	numPending
} from "./store";
import { summarize, byRecord } from "./projection";
import { citation, business, clone, blank, ordered, metadata, modes, unit, unmapped, useReview } from "./review";
import type { Lead, Item, Proposed, Strings, Values, Change } from "./types";
const props = defineProps<{ lead: Lead }>(),
	emit = defineEmits<{ go: [tab: number, id?: string]; inspect: [id: string] }>();
const desk = useDesk();
const l = ref(clone(props.lead)),
	popup = ref(""),
	search = ref(""),
	err = ref(""),
	warn = ref(""),
	quote = ref<HTMLElement>(),
	editor = ref<HTMLElement>(),
	checked = ref(false);
const readOnly = computed(() => l.value.closed || !desk.writable);
const attachment = computed(() => (l.value.file ? endpoint + "/attachments/" + encodeURIComponent(l.value.id) : ""));
const dirty = ref(false),
	staged = ref<string[]>([]);
const form = ref({ ...blank(l.value), ...l.value.draft }),
	editing = ref(l.value.editing || ""),
	editingNow = ref(!l.value.items.length || !!l.value.draft);
const hasDraft = ref(!!l.value.draft);
const count = computed(() => numPending(l.value));
const pending = computed(() => l.value.items.filter(i => !i.skip && !i.done && unmapped(i)));
const finished = computed(() => l.value.items.filter(i => i.done).length + l.value.created.length);
const {
	rel,
	creating,
	specific,
	series,
	attribute,
	relevant,
	relation,
	date,
	roles,
	sourceOK,
	targetOK,
	pairExists,
	recordsOf,
	refRow,
	fields,
	edgeMain,
	edgeMore,
	seriesChoices,
	project,
	timeFields,
	matchCell,
	attr,
	reports,
	categoryNeeded,
	setTimes,
	setMode,
	changeField,
	build
} = useReview(l, form);
const name = (id: string) => who(l.value, id);
const labelOf = (type: string) => objects.value.get(type)?.name || type;
const candidates = computed(() =>
	[...subjects.value, ...l.value.news.map(n => ({ ...n, info: "" }))].filter(p =>
		[p.id, p.name, p.info, nodes.value.get(p.id)?.propertyValues?.[cfg().common?.alias || ""], labelOf(p.type)]
			.join(" ")
			.toLowerCase()
			.includes(search.value.trim().toLowerCase())
	)
);
const people = computed(() =>
	l.value.names.map(id => {
		const obj = subjects.value.find(s => s.id === id);
		return { id, name: name(id), formal: obj?.info, type: obj?.type || l.value.news.find(p => p.id === id)?.type || "" };
	})
);
const types = ordered(
	view().types.filter(t => t.status === "active" && !t.isAbstract && !t.creationDisabled),
	cfg().preferredTypes
);
const emptyPerson = () => ({
	id: "",
	type: types[0]?.id || "",
	loc: l.value.loc || "",
	name: "",
	sources: l.value.sources.slice(),
	fields: {} as Strings
});
const newPerson = ref(emptyPerson());
const requested = computed(() =>
	(objects.value.get(newPerson.value.type)?.attributes || []).filter(
		a => !cfg().objectMetadata?.[a.id] && (a.required || a.id === cfg().primaryName)
	)
);
const used = (id: string) =>
	l.value.items.some(i => i.subject === id || i.other === id) ||
	[form.value.subject, form.value.other].includes(id) ||
	l.value.created.some(n => n.id === id);
function pick() {
	search.value = "";
	warn.value = "";
	staged.value = l.value.names.slice();
	popup.value = "pick";
}
function setPeople(ids: string[]) {
	l.value.names = ids.slice();
	l.value.news = l.value.news.filter(n => ids.includes(n.id));
	dirty.value = true;
	popup.value = "";
}
function remove(id: string) {
	if (used(id)) {
		ElMessage.warning("该实例已被核实项引用，请先调整对应内容");
		return;
	}
	setPeople(l.value.names.filter(n => n !== id));
}
function makePerson(p?: { id: string }) {
	const n = l.value.news.find(v => v.id === p?.id);
	newPerson.value = emptyPerson();
	if (n) {
		const fields: Strings = {};
		for (const a of objects.value.get(n.type)?.attributes || []) fields[a.id] = inputValue(n.values[a.name], a);
		newPerson.value = { ...clone(n), fields };
	}
	warn.value = "";
	popup.value = "person";
}
function addPerson() {
	const x = newPerson.value,
		attrs = objects.value.get(x.type)?.attributes || [];
	if (!types.some(t => t.id === x.type)) {
		warn.value = "请选择可新建实例的对象类型";
		return;
	}
	const id = x.id || "TMP-" + uid(),
		name = x.name.trim() || x.fields[cfg().primaryName || ""]?.trim();
	if (!name) {
		warn.value = "请填写实例名称";
		return;
	}
	if (l.value.sources.length && !x.sources.length) {
		warn.value = "请选择本项依据";
		return;
	}
	if ([...subjects.value, ...l.value.news].some(n => n.name === name && n.type === x.type && n.id !== id)) {
		warn.value = "已有同名实例，请直接关联";
		return;
	}
	const values = metadata(attrs, cfg().objectMetadata, x.sources, x.loc, false);
	for (const a of requested.value) {
		const v = x.fields[a.id]?.trim();
		if (!v && a.required) {
			warn.value = "请填写" + a.name;
			return;
		}
		if (v)
			try {
				values[a.name] = typed(v, a);
			} catch {
				warn.value = "请检查" + a.name;
				return;
			}
	}
	const row: Proposed = { id, name, type: x.type, values, loc: x.loc, sources: x.sources };
	if (x.id)
		l.value.news.splice(
			l.value.news.findIndex(n => n.id === id),
			1,
			row
		);
	else {
		l.value.news.push(row);
		l.value.names.push(id);
	}
	dirty.value = true;
	popup.value = "";
}
function reset() {
	form.value = blank(l.value);
	editingNow.value = false;
	hasDraft.value = false;
	editing.value = "";
	err.value = "";
	dirty.value = true;
}
function begin(i?: Item) {
	editing.value = i?.id || "";
	editingNow.value = true;
	form.value = { ...blank(l.value), ...clone(i?.form || {}) };
	hasDraft.value = !!i;
	err.value = "";
	nextTick(() => editor.value?.scrollIntoView({ block: "nearest" }));
}
function cite() {
	const s = window.getSelection();
	if (!s || !quote.value?.contains(s.anchorNode) || !quote.value.contains(s.focusNode) || !s.toString().trim()) {
		err.value = "请在左侧原文中选中需要引用的文字";
		return;
	}
	form.value.text = [form.value.text, s.toString().trim()].filter(Boolean).join("\n");
}
function add() {
	try {
		const row = build();
		const index = l.value.items.findIndex(i => i.id === editing.value);
		if (index >= 0) l.value.items.splice(index, 1, row);
		else l.value.items.push(row);
		reset();
	} catch (e) {
		err.value = (e as Error).message;
	}
}
function removeItem(i: Item) {
	l.value.items = l.value.items.filter(v => v.id !== i.id);
	dirty.value = true;
}
function switchRelation() {
	form.value.mode = creating.value ? modes[4] : modes[3];
}
const itemName = (i: Item) => [i.subject && name(i.subject), i.label || "暂未匹配"].filter(Boolean).join(" · ");
const labels: Strings = {
	relation: "拟新增关系",
	detail: "拟新增明细",
	attribute: "拟补充属性",
	history: "拟新增时序记录",
	series: "拟新增时序记录",
	edit: "拟修改取值",
	link: "拟关联依据",
	unmatched: "暂未匹配"
};
const actionName = (i: Item) =>
	i.done || (i.skip ? "本次不采纳" : i.kind === "attribute" && i.expected != null ? "拟修改属性" : labels[i.kind]);
const preview = ref<Change[]>([]);
const needsCheck = computed(() => preview.value.some(c => c.before != null));
const proposed = (id: string) => l.value.news.find(n => n.id === id);
const itemFor = (id: string) => l.value.items.find(n => n.id === id);
function payload(commit: boolean): Values {
	const { id, names, news, items } = l.value;
	return {
		id,
		names,
		news,
		items: items.filter(i => !i.done),
		action: commit ? "commit" : "draft",
		...(hasDraft.value && !commit ? { draft: form.value, editing: editing.value } : {})
	};
}
async function persist() {
	if (readOnly.value || !dirty.value) return true;
	const res = await desk.submit(payload(false));
	if (res) {
		dirty.value = false;
		return true;
	}
	return false;
}
async function pause() {
	if (await persist()) emit("go", 1);
}
async function showBatch() {
	const r = await desk.submit(payload(true), true);
	if (r) {
		preview.value = r.changes;
		checked.value = false;
		popup.value = "summary";
	}
}
async function submit() {
	if (needsCheck.value && !checked.value) return;
	const r = await desk.submit(payload(true));
	if (!r) return;
	popup.value = "";
	reset();
	dirty.value = false;
	l.value = clone(view().provenance.tasks[l.value.id]);
	ElMessage.success(l.value.closed ? "已提交，核实完成" : "已提交，未匹配内容可继续核实");
}
watch(
	form,
	() => {
		if (editingNow.value) {
			hasDraft.value = true;
			dirty.value = true;
			err.value = "";
		}
	},
	{ deep: true }
);
watch(
	() => form.value.sources,
	() => setTimes(),
	{ deep: true }
);
function protect(e: BeforeUnloadEvent) {
	if (dirty.value) {
		e.preventDefault();
		e.returnValue = "";
	}
}
window.addEventListener("beforeunload", protect);
onBeforeUnmount(() => window.removeEventListener("beforeunload", protect));
defineExpose({ persist });
</script>
<template>
	<div class="fd-review">
		<div class="fd-crumb line">
			<button class="ln" @click="pause">
				<el-icon><ArrowLeft /></el-icon> 线索处理</button
			><span class="muted">/</span>
			<h2 class="grow clip" :title="l.title">{{ l.closed ? "核实结果" : "核实线索" }} · {{ l.title }}</h2>
			<span class="dot" :class="l.closed ? 'ok' : dirty || state(l) === '处理中' ? 'blue' : 'wait'">{{
				l.closed ? "已完成" : dirty ? "处理中" : state(l)
			}}</span>
		</div>
		<div class="fd-columns">
			<section class="fd-origin">
				<div class="line">
					<h3 class="grow">线索原文</h3>
					<small>{{ l.origin }} · {{ l.type }}</small>
				</div>
				<div v-for="d in l.sources" :key="d" class="fd-ref">
					<button class="ln" @click="emit('go', 2, d)">
						<el-icon><Document /></el-icon> {{ dname(d) }}
					</button>
					<div class="line">
						<small class="grow">{{ dcode(d) }} · {{ papers.get(d)?.day || "日期未登记" }}</small
						><a
							v-if="papers.get(d) && docURL(papers.get(d), l.loc)"
							:href="docURL(papers.get(d), l.loc)"
							target="_blank"
							rel="noopener"
							>查看原件 ↗</a
						>
					</div>
				</div>
				<small v-if="l.loc" class="fd-loc">{{ l.loc }}</small>
				<blockquote v-if="l.text" ref="quote">{{ l.text }}</blockquote>
				<template v-if="attachment">
					<a class="ln" :href="attachment" :download="l.file?.name">下载原件 · {{ l.file?.name }}</a>
					<img v-if="l.type === '图片'" :src="attachment" alt="线索原图" /><video
						v-else-if="l.type === '视频'"
						controls
						:src="attachment"
					></video
					><iframe v-else :src="attachment" title="资料预览"></iframe>
				</template>
				<div class="line wrap fd-people">
					<h3 class="grow">
						涉及实例 <small>{{ people.length }}</small>
					</h3>
					<template v-if="!readOnly"
						><button class="ln" @click="pick">
							<el-icon><Link /></el-icon> 关联实例</button
						><button
							class="ln"
							@click="
								search = '';
								makePerson();
							"
						>
							<el-icon><Plus /></el-icon> 新增实例
						</button></template
					>
				</div>
				<div v-if="!people.length" class="fd-unlinked">
					<el-icon><OfficeBuilding /></el-icon>尚未关联实例<small>可按原文关联一个或多个实例</small>
				</div>
				<div v-else class="fd-docset">
					<div v-for="p in people" :key="p.id" class="line">
						<span class="fd-ico"
							><el-icon><OfficeBuilding /></el-icon
						></span>
						<div class="grow">
							<b>{{ p.name }}</b> <span v-if="l.news.some(n => n.id === p.id)" class="fd-chip">拟新增</span
							><small>{{ labelOf(p.type) }} · {{ p.formal || p.id }}</small>
						</div>
						<button v-if="l.created?.some(a => a.id === p.id)" class="ln" @click="emit('inspect', 'obj:' + p.id)">
							已新增 ↗
						</button>
						<template v-else-if="!readOnly"
							><button v-if="l.news.some(n => n.id === p.id)" class="ln" @click="makePerson(p)">编辑</button
							><button class="ln" @click="remove(p.id)">移除</button></template
						>
					</div>
				</div>
			</section>
			<section class="fd-editor">
				<div class="line">
					<h3 class="grow">核实内容</h3>
					<small v-if="count">{{ count }} 项待提交</small><small v-if="pending.length">{{ pending.length }} 项未匹配</small
					><small v-if="finished">{{ finished }} 项已处理</small>
				</div>
				<p v-if="!l.items.length && !l.news.length && !readOnly" class="muted fd-hint">
					对照左侧{{ l.text ? "原文" : "资料" }}逐项核实，为每一项指定涉及的实例、关系或记录。
				</p>
				<div v-if="!l.items.length && l.closed" class="fd-item">
					{{ l.created?.length ? "已新增 " + l.created.length + " 个实例，可从左侧查看对应事实。" : "这条线索已关闭。" }}
				</div>
				<div v-for="i in l.items" :key="i.id" class="fd-item">
					<div class="line">
						<b class="grow">{{ itemName(i) }}</b
						><span class="fd-chip" :class="i.done ? 'ok' : unmapped(i) ? 'wait' : 'blue'">{{ actionName(i) }}</span>
					</div>
					<p>{{ i.text }}</p>
					<small>{{ citation(i.sources, i.loc) }}</small>
					<div v-if="!i.skip && i.summary" class="fd-delta">{{ i.summary }}</div>
					<div class="line wrap">
						<button v-if="i.target" class="ln" @click="emit('inspect', i.target)">查看对应事实 ↗</button>
						<button v-else-if="i.record && byRecord.has(i.record)" class="ln" @click="emit('inspect', i.record)">
							已有记录 ↗</button
						><small v-if="!i.done && unmapped(i) && !i.skip">保留原文，暂不写入。</small><i class="grow" />
						<template v-if="!readOnly && !i.done && editing !== i.id && !hasDraft"
							><button class="ln" @click="begin(i)">编辑</button><button class="ln" @click="removeItem(i)">移除</button
							><button
								class="ln"
								@click="
									i.skip = !i.skip;
									dirty = true;
								"
							>
								{{ i.skip ? "撤销不采纳" : "本次不采纳" }}
							</button></template
						>
					</div>
				</div>
				<button v-if="!editingNow && !readOnly" class="fd-add" @click="begin()">
					<el-icon><Plus /></el-icon> 添加核实项
				</button>
				<div v-if="editingNow && !readOnly" ref="editor" class="fd-form inputs">
					<div class="line all">
						<h4 class="grow">{{ editing ? "编辑核实项" : "添加核实项" }}</h4>
						<button v-if="l.text" class="ln" @mousedown.prevent @click="cite">
							<el-icon><CopyDocument /></el-icon> 引用选中文字
						</button>
					</div>
					<label class="all"
						>原文摘录或核实说明 <em>*</em
						><el-input v-model="form.text" type="textarea" :rows="3" placeholder="摘录原文，或填写本次需要核实的内容"
					/></label>
					<div v-if="l.sources.length > 1" class="all">
						<label>本项依据（可多选） <em v-if="!unmapped(form)">*</em></label
						><el-checkbox-group v-model="form.sources"
							><el-checkbox v-for="id in l.sources" :key="id" :value="id"
								>{{ dcode(id) }} · {{ dname(id) }}</el-checkbox
							></el-checkbox-group
						>
					</div>
					<label class="all"
						>来源位置（选填）<el-input
							v-model="form.loc"
							:placeholder="l.type === '视频' ? '如 00:16 至 00:30' : '段落、页码或画面位置'"
					/></label>
					<label
						>关联方式 <em>*</em
						><el-select v-model="form.mode" placeholder="选择如何核实" @change="setMode"
							><el-option v-for="k in modes" :key="k" :value="k" /></el-select
					></label>
					<label v-if="rel"
						>关系类型<el-select v-model="form.rel" filterable @change="changeField('rel')"
							><el-option v-for="r in relevant" :key="r.id" :label="r.name" :value="r.id" /></el-select
					></label>
					<label
						>{{ rel ? roles?.from || "起点实例" : "关联实例" }} <em v-if="!unmapped(form)">*</em
						><el-select
							v-model="form.subject"
							filterable
							:placeholder="people.length ? '选择已关联的实例' : '请在左侧关联或新增实例'"
							@change="changeField('subject')"
							><el-option
								v-for="p in people"
								:key="p.id"
								:disabled="rel && !sourceOK(p.id)"
								:label="p.name + (l.news.some(v => v.id === p.id) ? '（拟新增）' : '')"
								:value="p.id" /></el-select
					></label>
					<template v-if="rel">
						<label
							>{{ roles?.to || "终点实例" }} <em>*</em
							><el-select v-model="form.other" filterable placeholder="选择另一实例"
								><el-option
									v-for="p in people"
									:key="p.id"
									:disabled="!targetOK(p.id)"
									:value="p.id"
									:label="p.name" /></el-select
						></label>
						<div v-if="form.subject && form.other" class="fd-delta all">
							{{ name(form.subject) }}&emsp;{{ relation?.name }} → {{ name(form.other) }}&emsp;·&emsp;{{
								pairExists ? "已有该方向的关系" : "暂无该方向的关系"
							}}&emsp;<button v-if="pairExists === creating" class="ln" @click="switchRelation">
								{{ creating ? "改为关系明细" : "改为新增关系" }}
							</button>
						</div>
						<template v-if="date"
							><label
								>口径<el-select v-model="form.basis"
									><el-option v-for="p in date.choices" :key="p.prefix" :label="p.label" :value="p.prefix" /></el-select></label
							><label>{{ date.label }} <em>*</em><input v-model="form.date" type="date" /></label
						></template>
						<label v-for="a in edgeMain" :key="a.id"
							>{{ a.name }}{{ unit(a) ? "（" + unit(a) + "）" : "" }} <em>*</em
							><ValueField v-model="form.values[a.id]" :field="a"
						/></label>
						<details v-if="edgeMore.length" class="fd-trail all">
							<summary>其他关系字段（选填）</summary>
							<div class="fd-two">
								<label v-for="a in edgeMore" :key="a.id"
									>{{ a.name }}{{ unit(a) ? "（" + unit(a) + "）" : "" }}<ValueField v-model="form.values[a.id]" :field="a"
								/></label>
							</div>
						</details> </template
					><template v-if="specific">
						<label class="all"
							>已有记录 <em>*</em
							><el-select v-model="form.record" filterable placeholder="搜索字段、日期或取值" @change="changeField('record')"
								><el-option
									v-for="r in recordsOf"
									:key="r.id"
									:label="[summarize(r), business(r), r.category, r.report].filter(Boolean).join(' · ')"
									:value="r.id" /></el-select
						></label>
						<label v-if="refRow"
							>处理方式<el-select v-model="form.op" @change="changeField('op')"
								><el-option value="关联依据" /><el-option v-if="refRow.cells.some(o => o.editable)" value="修改取值" /></el-select
						></label>
					</template>
					<template v-if="series">
						<label
							>时序字段 <em>*</em
							><el-select v-model="form.project" filterable placeholder="选择时序字段" @change="changeField('project')"
								><el-option
									v-for="p in seriesChoices"
									:key="p.id"
									:label="p.name || p.valueSchema?.name"
									:value="p.id" /><el-option label="暂无对应字段" value="__unmatched__" /></el-select
						></label>
						<template v-if="project?.metricId"
							><label
								>统计口径<el-select v-model="form.report" allow-create filterable clearable placeholder="选择或输入口径"
									><el-option v-for="s in reports" :key="s" :value="s" /></el-select
							></label>
							<label v-if="categoryNeeded">分类 <em>*</em><el-input v-model="form.category" placeholder="按原文填写分类" /></label
						></template>
					</template>
					<label v-if="attribute"
						>实例属性 <em>*</em
						><el-select v-model="form.field" filterable @change="changeField('field')"
							><el-option v-for="a in fields" :key="a.id" :value="a.id" :label="a.name" /><el-option
								label="暂无对应字段"
								value="__unmatched__" /></el-select
					></label>
					<label v-if="refRow && refRow.cells.length > 1"
						>对应字段<el-select v-model="form.field" @change="changeField('field')"
							><el-option
								v-for="a in refRow.cells"
								:key="a.field"
								:label="a.key"
								:value="a.field"
								:disabled="form.op === '修改取值' && !a.editable" /></el-select
					></label>
					<div v-if="refRow" class="fd-delta all">
						原记录&emsp;{{ matchCell?.value || summarize(refRow) }}&emsp;{{ business(refRow) }}
					</div>
					<label v-for="f in timeFields" :key="f.id"
						>{{ f.name
						}}<input v-model="form.times[f.id]" :type="f.format === 'month' ? 'month' : f.format === 'year' ? 'number' : 'date'"
					/></label>
					<div v-if="unmapped(form)" class="fd-warn all">保留原文与涉及实例，未匹配内容可在提交其他变更后继续核实。</div>
					<label v-else-if="attribute || project || (specific && form.op === '修改取值')"
						>{{ specific ? "修正后取值" : "披露值" }}{{ unit(attr) ? "（" + unit(attr) + "）" : "" }} <em>*</em
						><ValueField v-model="form.val" :field="attr"
					/></label>
					<div v-if="err" class="all fd-error" role="alert">{{ err }}</div>
					<div class="line all end">
						<el-button v-if="hasDraft || l.items.length" @click="reset">取消</el-button
						><el-button type="primary" plain @click="add">{{ editing ? "保存修改" : "添加核实项" }}</el-button>
					</div>
				</div>
			</section>
		</div>
		<div class="fd-bottom line">
			<small class="grow">{{
				!desk.writable
					? "当前为只读模式。"
					: l.closed
						? "已完成核实，处理结果可在对应事实中回查。"
						: pending.length
							? "未匹配项保留在线索中，不写入事实。"
							: hasDraft && count
								? "请保存或取消当前编辑。"
								: "新增和修改先存为草稿，统一提交后生效。"
			}}</small>
			<el-button @click="pause">{{ readOnly ? "返回列表" : "暂存并退出" }}</el-button
			><el-button v-if="!readOnly" type="primary" :disabled="!count || hasDraft" :loading="desk.saving" @click="showBatch"
				>核对并提交{{ count ? "（" + count + "）" : "" }}</el-button
			>
		</div>
		<el-dialog
			v-if="popup"
			:model-value="true"
			append-to-body
			align-center
			class="fd-modal"
			:width="popup === 'summary' ? '720px' : '570px'"
			:close-on-click-modal="false"
			:title="popup === 'pick' ? '关联实例' : popup === 'summary' ? '核对本次变更' : '新增实例'"
			@close="popup = ''"
		>
			<div class="fd-body inputs">
				<template v-if="popup === 'pick'">
					<el-input v-model="search" clearable autofocus :prefix-icon="Search" placeholder="搜索实例名称、别名或编号" />
					<el-checkbox-group v-model="staged" class="fd-pick"
						><el-checkbox
							v-for="p in candidates"
							:key="p.id"
							:value="p.id"
							:disabled="used(p.id) || l.created?.some(a => a.id === p.id)"
							><b>{{ p.name }}</b
							><small>{{ labelOf(p.type) }}&emsp;{{ p.info || p.id }}</small></el-checkbox
						>
						<p v-if="!candidates.length" class="muted">没有匹配的实例，可新增实例。</p></el-checkbox-group
					>
					<div class="line">
						<span class="muted grow">已选择 {{ staged.length }} 个实例</span
						><button
							class="ln"
							@click="
								setPeople(staged);
								makePerson();
							"
						>
							＋ 新增实例
						</button>
					</div>
				</template>
				<template v-else-if="popup === 'person'">
					<label
						>对象类型<el-select v-model="newPerson.type" filterable :disabled="!!newPerson.id" @change="newPerson.fields = {}"
							><el-option v-for="t in types" :key="t.id" :value="t.id" :label="t.name" /></el-select
					></label>
					<label v-for="a in requested" :key="a.id"
						>{{ a.name }} <em v-if="a.required">*</em><ValueField v-model="newPerson.fields[a.id]" :field="a"
					/></label>
					<label>显示名称<el-input v-model="newPerson.name" placeholder="填写实例显示名称" /></label>
					<div v-if="l.sources.length > 1">
						<label>本项依据（可多选） <em>*</em></label
						><el-checkbox-group v-model="newPerson.sources"
							><el-checkbox v-for="id in l.sources" :key="id" :value="id">{{ dname(id) }}</el-checkbox></el-checkbox-group
						>
					</div>
					<label>来源位置（选填）<el-input v-model="newPerson.loc" placeholder="段落、页码或画面位置" /></label
					><small>本次线索可立即引用，确认提交后创建实例。</small>
				</template>
				<template v-else>
					<div class="line">
						<b class="grow">{{ l.title }}</b
						><span class="muted">{{ count }} 项待提交</span>
					</div>
					<div v-for="o in preview" :key="o.id" class="fd-item">
						<div class="line">
							<span class="fd-chip">{{ o.kind }}</span
							><b>{{ proposed(o.id)?.name || itemName(itemFor(o.id)!) }}</b>
						</div>
						<p v-if="itemFor(o.id)?.summary && !itemFor(o.id)?.skip" class="fd-delta">{{ itemFor(o.id)?.summary }}</p>
						<small>{{ citation(o.sources, o.loc) }}&emsp;{{ o.text }}</small>
					</div>
					<div v-if="pending.length" class="fd-warn">
						以下 {{ pending.length }} 项未匹配，将保留在线索中
						<p v-for="i in pending" :key="i.id">{{ i.text }}</p>
					</div>
					<el-checkbox v-if="needsCheck" v-model="checked">我已核对原值、业务时间和本次修改范围</el-checkbox>
				</template>
				<p v-if="warn && popup !== 'summary'" class="fd-error">{{ warn }}</p>
			</div>
			<template #footer
				><el-button @click="popup = ''">{{ popup === "summary" ? "返回调整" : "取消" }}</el-button
				><el-button
					type="primary"
					:loading="desk.saving"
					:disabled="popup === 'summary' && needsCheck && !checked"
					@click="popup === 'pick' ? setPeople(staged) : popup === 'person' ? addPerson() : submit()"
					>{{ popup === "pick" ? "确认关联" : popup === "person" ? "加入草稿" : "确认提交" }}</el-button
				></template
			>
		</el-dialog>
	</div>
</template>
