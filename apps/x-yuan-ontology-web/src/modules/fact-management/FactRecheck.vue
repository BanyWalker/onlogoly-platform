<script setup lang="ts">
import { computed, ref, reactive, watch } from "vue";
import ValueField from "./ValueField.vue";
import { Select } from "@element-plus/icons-vue";
import { ElMessage } from "element-plus";
import { useDesk, person, dname, papers, docs, docURL, dateText, ratio, typed, inputValue, seriesValue } from "./store";
import { place, checksFor, logFor } from "./projection";
import type { Group, Fact, Cell, Values } from "./types";
const props = defineProps<{ group: Group }>();
const emit = defineEmits<{ close: []; saved: [id: string] }>();
const desk = useDesk(),
	error = ref(""),
	preview = ref(false),
	index = ref(0);
const entries = computed(() => checksFor(props.group)),
	choice = computed(() => entries.value[index.value]),
	r = computed(() => choice.value.record);
const field = computed(() => choice.value.key);
const suffix = computed(() => (ratio(choice.value.attr?.unit) ? "%" : choice.value.attr?.unit));
const form = reactive({ outcome: "", note: "", doc: "", loc: "", value: "" });
const last = computed(() => logFor(r.value.id).find(a => !a.field || a.field === choice.value.field));
const paper = computed(() => papers.value.get(form.doc));
const sorted = computed(() =>
	[...docs.value].sort((a, b) => Number(r.value.material.includes(b.id)) - Number(r.value.material.includes(a.id)))
);
const business = (f: Fact) => [f.start, f.end].filter(Boolean).join(" 至 ");
const writable = (c: Cell) => c.editable && !r.value.dead;
const revise = computed(() => form.outcome === "修正取值");
function source() {
	form.loc = place(r.value,form.doc);
}
watch(
	index,
	() =>
		Object.assign(form, {
			outcome: "",
			note: "",
			doc: r.value.primaryDoc || "",
			loc: r.value.primaryDoc ? place(r.value,r.value.primaryDoc) : r.value.source,
			value: inputValue(choice.value.raw, choice.value.attr)
		}),
	{ immediate: true }
);
let request: Values = {};
async function next() {
	if (!preview.value) {
		if (!form.outcome) {
			error.value = "请选择核验结论";
			return;
		}
		if (form.outcome !== "确认无误" && !form.note.trim()) {
			error.value = "请补充原因或说明";
			return;
		}
		const c = choice.value;
		request = {
			action: "check",
			record: r.value.id,
			field: c.field,
			expected: c.raw,
			outcome: form.outcome,
			sources: form.doc ? [form.doc] : [],
			loc: form.loc,
			note: form.note
		};
		if (revise.value) {
			if (!form.value.trim()) {
				error.value = "请填写修正后的取值";
				return;
			}
			try {
				request.val = r.value.series ? seriesValue(form.value, c.attr) : typed(form.value, c.attr);
			} catch {
				error.value = "请输入有效的取值";
				return;
			}
		}
		if (await desk.submit(request, true)) preview.value = true;
	} else {
		const res = await desk.submit(request);
		if (res) {
			ElMessage.success("已保存核验结果");
			emit("saved", res.changes[0].target || r.value.id);
		}
	}
}
</script>
<template>
	<el-dialog
		:model-value="true"
		:title="preview ? '核对本次结果' : '重新核验'"
		width="660px"
		class="fd-modal"
		align-center
		append-to-body
		:close-on-click-modal="false"
		@close="emit('close')"
	>
		<div class="fd-body inputs" @input="error = ''">
			<div class="fd-paper">
				<b>{{ person(r.subject) }} · {{ r.title }}{{ r.target ? " → " + person(r.target) : "" }}</b
				><small>{{ [business(r), r.category, r.report && r.report + "口径"].filter(Boolean).join(" · ") }}</small>
				<p class="muted">原始依据&emsp;{{ r.material.map(dname).join("、") || "本体记录" }}&emsp;{{ r.source }}</p>
			</div>
			<template v-if="!preview">
				<div class="fd-two">
					<label
						>本次核验内容<el-select v-model="index" :disabled="entries.length === 1"
							><el-option v-for="(o, j) in entries" :key="j" :label="o.key" :value="j" /></el-select
					></label>
					<div class="fd-existing">
						<small>当前取值</small><b>{{ choice.value }}</b>
					</div>
				</div>
				<p v-if="last" class="muted">上次核验 · {{ last.outcome }}&emsp;{{ dateText(last.at) }}&emsp;{{ last.note }}</p>
				<p v-if="r.pending" class="fd-warn">该记录日期待核。本次结论仅针对所选字段。</p>
				<p v-if="!writable(choice)" class="fd-warn">
					{{ r.input?.length ? "计算结果需回查输入，不能直接改写。" : "当前内容的取值由原业务入口维护。" }}
				</p>
				<div class="fd-two">
					<label
						>核验依据<el-select v-model="form.doc" filterable clearable placeholder="选择已有资料" @change="source"
							><el-option v-for="d in sorted" :key="d.id" :label="d.name" :value="d.id" /></el-select></label
					><label>原文位置<el-input v-model="form.loc" placeholder="页码、章节或画面位置" /></label>
				</div>
				<a v-if="paper && docURL(paper, form.loc)" :href="docURL(paper, form.loc)" target="_blank" rel="noopener">打开外链 ↗</a>
				<label>核验结论 <em>*</em></label>
				<div class="fd-decisions">
					<button
						v-for="a in [...(r.stale ? [] : ['确认无误']), ...(writable(choice) ? ['修正取值'] : []), '暂无法确认']"
						:key="a"
						:class="{ on: form.outcome === a }"
						@click="
							form.outcome = a;
							error = '';
						"
					>
						{{ a }}<el-icon v-if="form.outcome === a"><Select /></el-icon>
					</button>
				</div>
				<label v-if="revise"
					>修正后取值 {{ suffix ? "（" + suffix + "）" : "" }}<ValueField v-model="form.value" :field="choice.attr"
				/></label>
				<label
					>{{ revise ? "修正原因" : form.outcome === "暂无法确认" ? "疑点说明" : "核验说明（选填）" }}
					<em v-if="form.outcome && form.outcome !== '确认无误'">*</em
					><el-input v-model="form.note" type="textarea" :rows="2" placeholder="填写原文摘录或核验说明"
				/></label>
			</template>
			<template v-else
				><div class="fd-kv">
					<span>核验内容</span><b>{{ field }}</b
					><span>核验结论</span><b>{{ form.outcome }}</b
					><span>取值</span>
					<div>
						<span :class="{ strike: revise }">{{ choice.value }}</span
						><b v-if="revise" class="accent"> → {{ form.value }} {{ suffix }}</b>
					</div>
					<span>核验依据</span>
					<div>{{ paper?.name || "原记录" }}&emsp;{{ form.loc }}</div>
					<template v-if="form.note"
						><span>说明</span>
						<div>{{ form.note }}</div></template
					>
				</div>
				<p v-if="revise && r.project" class="fd-warn">原值及依据保留在历史中，引用原值的复算结果需复核。</p>
			</template>
			<p v-if="error" class="fd-error">{{ error }}</p>
		</div>
		<template #footer
			><div class="line">
				<small class="grow muted">{{
					preview ? (revise ? "确认后将修正原记录。" : "仅记录本次结论，原值不变。") : "仅核验本次所选内容。"
				}}</small
				><el-button @click="preview ? (preview = false) : emit('close')">{{ preview ? "返回修改" : "取消" }}</el-button
				><el-button type="primary" :loading="desk.saving" @click="next">{{ preview ? "确认提交" : "核对结果" }}</el-button>
			</div></template
		>
	</el-dialog>
</template>
