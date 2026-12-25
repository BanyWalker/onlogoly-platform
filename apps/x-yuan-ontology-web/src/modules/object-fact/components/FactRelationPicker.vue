<template>
	<ElSelect v-model="selected" :append-to="overlayTarget" placeholder="选择关系类型" filterable>
		<ElOptionGroup v-if="recommended.length" label="模型推荐">
			<ElOption v-for="r in recommended" :key="r.id" :value="r.id" :label="caption(r)" />
		</ElOptionGroup>
		<ElOptionGroup v-if="!strict" label="实例扩展">
			<ElOption value="__custom__" label="自定义关系" />
		</ElOptionGroup>
		<ElOptionGroup v-if="!strict && other.length" label="其他模型关系">
			<ElOption v-for="r in other" :key="r.id" :value="r.id" :label="caption(r)" />
		</ElOptionGroup>
	</ElSelect>
	<div v-if="!strict && selected === '__custom__'" class="custom-relation">
		<ElInput v-model="draft.customName" maxlength="80" placeholder="关系名称（必填）" show-word-limit />
		<ElInput v-model="draft.sourceRef" maxlength="300" placeholder="来源（选填）" />
		<ElInput v-model="draft.note" type="textarea" maxlength="1000" placeholder="说明或证据（选填）" />
		<small>同名的模型外关系共用一个关系类型。保存后标记为待复核。</small>
	</div>
	<small v-else-if="other.some(r => r.id === selected)" class="deviation">超出模型定义的类型范围，保存后标记为待复核。</small>
</template>
<script setup lang="ts">
import { computed } from "vue";
import type { RelationDetail } from "@/modules/object-model/types";
import { relationTargetIds } from "@/modules/object-model/types";
import type { CustomRelationDraft, FactCatalog } from "../types";
import { useFactOverlay } from "../fullscreen";

const props = defineProps<{ catalog: FactCatalog; recommended: RelationDetail[] }>();
const selected = defineModel<string>({ required: true });
const draft = defineModel<CustomRelationDraft>("draft", { required: true });
const overlayTarget = useFactOverlay();
const strict = computed(() => props.catalog.constraintMode === "STRICT");
const names = computed(() => new Map(props.catalog.types.map(t => [t.id, t.name])));
const other = computed(() => {
	const ids = new Set(props.recommended.map(r => r.id));
	return props.catalog.relations.filter(r => r.status !== "deprecated" && !ids.has(r.id));
});
function caption(r: RelationDetail) {
	const targets = relationTargetIds(r);
	return r.name + " · " + (names.value.get(r.sourceType) ?? r.sourceType) + " → " +
		targets.slice(0, 2).map(id => names.value.get(id) ?? id).join("、") + (targets.length > 2 ? "等" : "");
}
</script>
<style scoped>
.custom-relation { display: grid; gap: 8px; margin: 10px 0; color: var(--el-text-color-secondary); }
.deviation { display: block; margin-top: 8px; color: var(--el-color-warning-dark-2); }
</style>
