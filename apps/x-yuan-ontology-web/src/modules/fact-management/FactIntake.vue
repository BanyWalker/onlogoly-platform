<script setup lang="ts">
import { computed, ref } from "vue";
import { Document, Close, UploadFilled } from "@element-plus/icons-vue";
import { ElMessage } from "element-plus";
import { papers, docURL, dname, dcode, docReason, useDesk } from "./store";
import type { Dialog } from "./types";
const props = defineProps<Dialog>();
const emit = defineEmits<{ close: []; save: [value: { lead?: string; source?: string }] }>();
const desk = useDesk();
const created = ref<{ title: string; id: string }>();
const manual = props.mode === "手工录入",
	reg = props.mode === "登记为线索",
	edit = props.mode === "修改原因",
	restore = props.mode === "恢复待处理";
const ids = ref([...props.ids]),
	text = ref(""),
	title = ref(""),
	reason = ref(edit ? docReason(ids.value[0]) : ""),
	busy = computed(() => desk.saving),
	error = ref(""),
	file = ref<File | null>(),
	fileInput = ref(),
	hover = ref(false);
const suggestion = computed(() =>
	ids.value.length ? dname(ids.value[0]) + (ids.value.length > 1 ? " 等 " + ids.value.length + " 份资料" : "") : ""
);
if (reg) title.value = suggestion.value;
const action = manual ? "开始核实" : reg ? "确认登记" : edit ? "保存修改" : restore ? "确认恢复" : "确认不予登记";
function remove(id: string) {
	const auto = title.value === suggestion.value;
	ids.value = ids.value.filter(d => d !== id);
	if (auto) title.value = suggestion.value;
}
function pick(f?: File) {
	if (!f) return;
	if (!/^(image\/(png|jpeg|webp|gif)|video\/(mp4|webm)|application\/pdf|text\/plain)$/.test(f.type) && !f.name.endsWith(".txt")) {
		error.value = "请选择 PDF、图片、视频或文本文件。";
		return;
	}
	if (f.size > 64 * 1024 * 1024) {
		error.value = "文件大小不能超过 64 MB";
		return;
	}
	error.value = "";
	file.value = f;
}

function close() {
	if (!busy.value) emit("save", { source: manual ? undefined : ids.value[0] });
}
async function submit() {
	let body = text.value.trim();
	let f = file.value || undefined;
	if (manual && !body && !f) {
		error.value = "请粘贴原文或选择文件。";
		return;
	}
	if (manual && f && (f.type === "text/plain" || f.name.endsWith(".txt"))) {
		body = [await f.text(), body].filter(Boolean).join("\n").trim();
		if (!body) {
			error.value = "文本内容为空。";
			return;
		}
		f = undefined;
	}
	const name = title.value.trim() || (manual ? file.value?.name || body.slice(0, 45) : "");
	if (reg && !name) {
		error.value = "请填写线索标题。";
		return;
	}
	if (!manual && !reg && !restore && !reason.value.trim()) {
		error.value = "请填写不予登记原因。";
		return;
	}
	const result = await desk.submit(
		{
			action: manual ? "manual" : reg ? "register" : restore ? "restore" : edit ? "reason" : "reject",
			title: name,
			text: body,
			...(manual ? {} : { reason: reason.value.trim(), sources: ids.value })
		},
		false,
		f
	);
	if (!result) return;
	if (reg && result.lead) {
		created.value = { title: name, id: result.lead };
		return;
	}
	ElMessage.success(manual ? "已录入线索" : "登记状态已更新");
	emit("save", { lead: result.lead, source: manual ? undefined : ids.value[0] });
}
</script>
<template>
	<el-dialog
		:model-value="true"
		:title="created ? '登记成功' : mode"
		class="fd-modal"
		width="570px"
		append-to-body
		align-center
		:close-on-click-modal="false"
		@close="close"
	>
		<div class="fd-body inputs" @input="error = ''">
			<template v-if="created"
				><div class="fd-paper">
					<b>{{ created.title }}</b>
					<p>已将 {{ ids.length }} 份资料登记为一条待处理线索。</p>
				</div></template
			>
			<template v-else-if="manual">
				<label
					>线索标题 <span class="muted">（选填）</span><el-input v-model="title" placeholder="留空时使用原文开头或文件名"
				/></label>
				<label
					>原始内容<el-input v-model="text" type="textarea" :rows="5" placeholder="粘贴一段原文，或填写下方文件的补充说明"
				/></label>
				<input
					ref="fileInput"
					type="file"
					hidden
					accept="application/pdf,text/plain,image/png,image/jpeg,image/gif,image/webp,video/mp4,video/webm"
					@change="
						pick(($event.target as HTMLInputElement).files?.[0]);
						($event.target as HTMLInputElement).value = '';
					"
				/>
				<button
					v-if="!file"
					class="fd-upload"
					:class="{ on: hover }"
					@click="fileInput.click()"
					@dragover.prevent="hover = true"
					@dragleave="hover = false"
					@drop.prevent="
						hover = false;
						pick($event.dataTransfer?.files[0]);
					"
				>
					<el-icon><UploadFilled /></el-icon><b>点击选择文件或拖放至此</b
					><small>支持 PDF、PNG、JPG、WebP、GIF、MP4、WebM 和 TXT</small>
				</button>
				<div v-else class="fd-paper line">
					<el-icon><Document /></el-icon><span class="grow">{{ file.name }}</span
					><button class="ln" @click="file = null">移除</button>
				</div>
				<small class="muted">可上传 1 个本地文件，大小不超过 64 MB。</small>
			</template>
			<template v-else>
				<p class="muted">
					{{
						reg
							? "所选 " + ids.length + " 份资料将形成一条线索，核实时可逐项指定依据。"
							: restore
								? "恢复后可重新登记为线索，历史处理原因将保留。"
								: edit
									? "修改前的原因将保留在状态记录中。"
									: ids.length > 1
										? "以下资料将使用同一原因，后续可分别恢复。"
										: "资料及已有事实会保留，后续可恢复为待处理。"
					}}
				</p>
				<div class="fd-docset">
					<div v-for="id in ids" :key="id" class="line">
						<el-icon class="accent"><Document /></el-icon>
						<div class="grow">
							<b>{{ dname(id) }}</b
							><small>{{ dcode(id) }} · {{ papers.get(id)?.day || "公开时间未登记" }}</small>
						</div>
						<a v-if="docURL(papers.get(id))" :href="docURL(papers.get(id))" target="_blank" rel="noopener">查看原件 ↗</a>
						<button v-if="ids.length > 1" class="ln" title="移除" @click="remove(id)">
							<el-icon><Close /></el-icon>
						</button>
					</div>
				</div>
				<template v-if="reg"
					><label>线索标题 <em>*</em><el-input v-model="title" placeholder="填写需要核实的事项" /></label>
					<label
						>线索内容（选填）<el-input
							v-model="text"
							type="textarea"
							:rows="3"
							placeholder="摘录原文，或说明需要核实的内容" /></label
				></template>
				<div v-else-if="restore" class="fd-paper">
					<b>原不予登记原因</b>
					<p>{{ docReason(ids[0]) }}</p>
				</div>
				<label v-else
					>不予登记原因 <em>*</em><el-input v-model="reason" type="textarea" :rows="4" placeholder="请说明本次不登记为线索的原因"
				/></label>
			</template>
			<div v-if="error" role="alert" class="fd-error">{{ error }}</div>
		</div>
		<template #footer
			><el-button @click="close">{{ created ? "返回资料" : "取消" }}</el-button
			><el-button type="primary" :loading="busy" @click="created ? emit('save', { lead: created.id }) : submit()">{{
				created ? "核实线索" : action
			}}</el-button></template
		>
	</el-dialog>
</template>
