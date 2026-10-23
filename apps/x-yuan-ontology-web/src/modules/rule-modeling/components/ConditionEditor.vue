<template>
	<div class="condition-node">
		<template v-if="modelValue.kind === 'LOGICAL'">
			<div class="condition-bar">
				<ElSelect
					:model-value="modelValue.op"
					aria-label="条件组逻辑"
					size="small"
					style="width: 130px"
					@update:model-value="changeOp"
				>
					<ElOption label="全部满足 AND" value="AND" /><ElOption label="任一满足 OR" value="OR" /><ElOption
						label="取反 NOT"
						value="NOT"
					/>
				</ElSelect>
				<ElButton size="small" text :disabled="modelValue.op === 'NOT' && !!modelValue.args?.length" @click="append(false)"
					>＋条件</ElButton
				>
				<ElButton size="small" text :disabled="modelValue.op === 'NOT' && !!modelValue.args?.length" @click="append(true)"
					>＋子组</ElButton
				>
				<span class="muted">{{ modelValue.args?.length ?? 0 }} 项</span>
			</div>
			<div v-for="(child, index) in modelValue.args" :key="child.nodeId" class="condition-child">
				<ConditionEditor :model-value="child" :rule="rule" :catalog="catalog" @update:model-value="updateChild(index, $event)" />
				<ElButton class="condition-remove" text type="danger" size="small" aria-label="删除条件" @click="removeChild(index)"
					>移除</ElButton
				>
			</div>
			<p v-if="!modelValue.args?.length" class="muted">添加条件或嵌套组；空组仍可保存为草稿。</p>
		</template>
		<template v-else-if="modelValue.kind === 'COMPARE'">
			<div class="predicate-row">
				<ElSelect
					:model-value="operandKey(modelValue.left)"
					placeholder="选择输入或字段"
					filterable
					aria-label="左侧字段"
					@update:model-value="selectLeft"
				>
					<ElOption v-for="option in operands" :key="option.key" :value="option.key" :label="option.label" />
				</ElSelect>
				<ElSelect
					:model-value="modelValue.op"
					aria-label="比较运算符"
					style="width: 105px"
					@update:model-value="patch({ op: $event })"
					><ElOption v-for="(label, op) in operators" :key="op" :label="label" :value="op"
				/></ElSelect>
				<ElSelect
					:model-value="modelValue.right?.kind === 'LITERAL' ? 'literal' : 'reference'"
					aria-label="右侧取值方式"
					style="width: 110px"
					@update:model-value="switchRight"
					><ElOption label="固定值" value="literal" /><ElOption label="字段/参数" value="reference"
				/></ElSelect>
				<template v-if="modelValue.right?.kind === 'LITERAL'">
					<ElSelect
						v-if="modelValue.right.dataType === 'Boolean'"
						:model-value="String(modelValue.right.value)"
						aria-label="布尔值"
						@update:model-value="setValue($event === 'true')"
						><ElOption label="true" value="true" /><ElOption label="false" value="false"
					/></ElSelect>
					<ElInput
						v-else
						:model-value="String(modelValue.right.value ?? '')"
						:placeholder="modelValue.right.dataType === 'DateTime' ? '2026-10-20T10:00:00+08:00' : '固定值'"
						aria-label="比较值"
						@update:model-value="setValue"
					/>
				</template>
				<ElSelect
					v-else
					:model-value="operandKey(modelValue.right)"
					placeholder="选择字段或参数"
					filterable
					aria-label="右侧字段或参数"
					@update:model-value="selectRight"
					><ElOption v-for="option in operands" :key="option.key" :value="option.key" :label="option.label"
				/></ElSelect>
			</div>
		</template>
		<template v-else
			><div class="muted">{{ modelValue.kind }} 节点 · 使用原文编辑保留高级结构</div>
			<pre>{{ JSON.stringify(modelValue, null, 2) }}</pre>
		</template>
	</div>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { ElButton, ElInput, ElSelect, ElOption, ElMessageBox } from "element-plus";
import type { Expression, RulePayload, Catalog, Json } from "../types";
import { uid, group, predicate } from "../model";
const props = defineProps<{ modelValue: Expression; rule: RulePayload; catalog: Catalog }>();
const emit = defineEmits<{ "update:modelValue": [Expression] }>();
const operators = { EQ: "等于 =", NE: "不等于 ≠", GT: "大于 >", GE: "大于等于 ≥", LT: "小于 <", LE: "小于等于 ≤" };
const operands = computed(() => {
	const values: { key: string; label: string; type: string; unit: string; expression: Expression }[] = [];
	for (const input of props.rule.common.inputs) {
		const variable: Expression = { nodeId: uid(), kind: "VAR", binding: input.inputKey };
		if (input.kind === "VALUE")
			values.push({
				key: `input:${input.inputKey}`,
				label: `${input.name} · ${input.alias}`,
				type: input.dataType ?? "String",
				unit: input.unit ?? "",
				expression: variable
			});
		if (input.mode === "MANY") {
			values.push({
				key: `count:${input.inputKey}`,
				label: `${input.name} · 集合数量`,
				type: "Integer",
				unit: "",
				expression: { nodeId: uid(), kind: "AGGREGATE", op: "COUNT", source: variable }
			});
			continue;
		}
		const object = props.catalog.objects.find(
			o => o.elementKey === input.typeRef?.ownerKey && o.revision === input.typeRef?.ownerRevision
		);
		for (const field of object?.attributes ?? [])
			values.push({
				key: `field:${input.inputKey}:${field.id}`,
				label: `${input.name} · ${field.name || field.id}`,
				type: field.dataType,
				unit: field.unit ?? "",
				expression: { nodeId: uid(), kind: "FIELD", receiver: variable, attributeRef: { ...input.typeRef!, memberId: field.id } }
			});
	}
	for (const parameter of props.rule.common.parameters)
		values.push({
			key: `param:${parameter.parameterKey}`,
			label: `参数 · ${parameter.name}`,
			type: parameter.dataType,
			unit: parameter.unit,
			expression: { nodeId: uid(), kind: "PARAM_REF", parameterKey: parameter.parameterKey }
		});
	return values;
});
function operandKey(expression?: Expression): string {
	if (!expression) return "";
	if (expression.kind === "VAR") return `input:${expression.binding}`;
	if (expression.kind === "AGGREGATE") return `count:${expression.source?.binding}`;
	if (expression.kind === "FIELD") return `field:${expression.receiver?.binding}:${expression.attributeRef?.memberId}`;
	if (expression.kind === "PARAM_REF") return `param:${expression.parameterKey}`;
	return "";
}
function patch(value: Partial<Expression>) {
	emit("update:modelValue", { ...props.modelValue, ...value });
}
function changeOp(op: string) {
	if (op === "NOT" && (props.modelValue.args?.length ?? 0) > 1) patch({ op, args: [{ ...props.modelValue, nodeId: uid() }] });
	else patch({ op });
}
function append(nested: boolean) {
	patch({ args: [...(props.modelValue.args ?? []), nested ? group() : predicate()] });
}
function updateChild(index: number, value: Expression) {
	patch({ args: (props.modelValue.args ?? []).map((child, i) => (i === index ? value : child)) });
}
async function removeChild(index: number) {
	try {
		await ElMessageBox.confirm("移除此条件及其子条件？已保存的历史版本仍可查看。", "移除条件", {
			confirmButtonText: "移除",
			cancelButtonText: "取消"
		});
	} catch {
		return;
	}
	patch({ args: props.modelValue.args?.filter((_, i) => i !== index) });
}
function selectLeft(key: string) {
	const option = operands.value.find(v => v.key === key);
	if (!option) return;
	const left = structuredClone(option.expression);
	left.nodeId = props.modelValue.left?.nodeId ?? uid();
	patch({
		left,
		right: {
			nodeId: props.modelValue.right?.nodeId ?? uid(),
			kind: "LITERAL",
			dataType: option.type,
			enumRef: option.type === "Enumeration" ? option.expression.attributeRef : undefined,
			unit: option.unit,
			value: option.type === "Boolean" ? false : ""
		}
	});
}
function selectRight(key: string) {
	const option = operands.value.find(v => v.key === key);
	if (option) patch({ right: structuredClone(option.expression) });
}
function switchRight(mode: string) {
	if (mode === "literal") {
		const left = operands.value.find(o => o.key === operandKey(props.modelValue.left));
		patch({
			right: {
				nodeId: uid(),
				kind: "LITERAL",
				dataType: left?.type ?? "String",
				enumRef: left?.type === "Enumeration" ? left.expression.attributeRef : undefined,
				unit: left?.unit ?? "",
				value: left?.type === "Boolean" ? false : ""
			}
		});
	} else patch({ right: { nodeId: uid(), kind: "VAR", binding: "" } });
}
function setValue(value: Json) {
	patch({ right: { ...props.modelValue.right!, value } });
}
</script>
