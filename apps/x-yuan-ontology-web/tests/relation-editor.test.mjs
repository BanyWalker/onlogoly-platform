import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { before, test } from "node:test";
import { nextTick, reactive } from "vue";
import { compileScript, parse } from "vue/compiler-sfc";
import ts from "typescript";

let component, types;
function loadScript(content) {
	const { outputText } = ts.transpileModule(content, {
		compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
	});
	const compiled = { exports: {} };
	const localRequire = createRequire(import.meta.url);
	// The unit tests invoke setup only. The child SFC is mounted by the browser tests.
	const resolve = id => {
		if (id === "../../types") return types;
		if (id === "./AttributesEditor.vue" || id === "@/modules/temporal/BindPlan.vue") return { default: {} };
		return localRequire(id);
	};
	new Function("require", "module", "exports", outputText)(resolve, compiled, compiled.exports);
	return compiled.exports;
}
before(async () => {
	types = loadScript(await readFile(new URL("../src/modules/object-model/types.ts", import.meta.url), "utf8"));
	const filename = new URL("../src/modules/object-model/components/tabs/RelationEditor.vue", import.meta.url);
	const { descriptor } = parse(await readFile(filename, "utf8"), { filename: filename.pathname });
	const script = compileScript(descriptor, { id: "relation-editor-regression" });
	component = loadScript(script.content).default;
});

function editor(relation) {
	return component.setup({ relation: reactive(relation), objects: [], creating: false }, { expose() {} });
}

test("new and reset drafts match package defaults and edit each end independently", () => {
	const draft = types.newRelationBounds();
	const state = editor(draft);
	const [outgoing, incoming] = state.cardinalityEnds;
	assert.equal(outgoing.preset, "0..N");
	assert.equal(incoming.preset, "0..1");
	incoming.preset = "1..N";
	assert.deepEqual(draft.sourceCardinality, { min: 0, max: "N" });
	assert.deepEqual(draft.targetCardinality, { min: 1, max: "N" });
	assert.deepEqual(types.newRelationBounds().targetCardinality, { min: 0, max: 1 });
});

test("the incoming range preserves a finite bound independently of the record limit", () => {
	const draft = types.newRelationBounds();
	draft.targetCardinality = { min: 0, max: 3 };
	const state = editor(draft);
	assert.equal(state.cardinalityEnds[1].preset, "custom");
	assert.equal(state.cardinalityEnds[1].customLabel, "自定义范围（0..3）");
	state.enableRecords();
	assert.equal(draft.recordPolicy.maxRecordsPerPair, "N");
	assert.equal(draft.targetCardinality.max, 3);
});

test("an appointment to one company displays one forward range without altering stored bounds", () => {
	const relation = {
		id: "appointment-company",
		targetType: "company",
		compositionKind: "Association",
		sourceCardinality: { min: 1, max: 1 },
		targetCardinality: { min: 0, max: "N" }
	};
	const before = structuredClone(relation);
	assert.equal(editor(relation).cardinalityEnds[0].preset, "1..1");
	assert.deepEqual(relation, before);
});

test("a facility with multiple operators displays the one-to-many target range", () => {
	const relation = {
		id: "facility-operator",
		targetType: "company",
		sourceCardinality: { min: 1, max: "N" },
		targetCardinality: { min: 0, max: "N" }
	};
	assert.equal(editor(relation).cardinalityEnds[0].preset, "1..N");
});

test("selecting a forward range sets its exact minimum and maximum and preserves the opposite constraint", () => {
	const relation = {
		id: "company-sites",
		targetType: "site",
		sourceCardinality: { min: 0, max: 1 },
		targetCardinality: { min: 1, max: "N" }
	};
	const state = editor(relation);
	state.cardinalityEnds[0].preset = "1..N";
	assert.deepEqual(relation.sourceCardinality, { min: 1, max: "N" });
	assert.deepEqual(relation.targetCardinality, { min: 1, max: "N" });
	state.cardinalityEnds[0].preset = "0..1";
	assert.deepEqual(relation.sourceCardinality, { min: 0, max: 1 });
	assert.deepEqual(relation.targetCardinality, { min: 1, max: "N" });
});

test("opening an existing finite range retains it while common options remain simple", () => {
	const relation = { id: "finite", compositionKind: "Association", sourceCardinality: { min: 2, max: 5 }, targetCardinality: { min: 0, max: "N" } };
	const before = structuredClone(relation);
	const state = editor(relation);
	assert.equal(state.cardinalityEnds[0].preset, "custom");
	assert.deepEqual(state.cardinalityEnds[0].inputs, { min: "2", max: "5", unbounded: false });
	assert.deepEqual(Object.keys(state.cardinalityDescriptions), ["1..1", "1..N", "0..1", "0..N"]);
	state.cardinalityEnds[0].preset = "5..2";
	assert.deepEqual(relation, before);
});

function editableRelation() {
	return { name: "测试", sourceType: "a", targetType: "b", compositionKind: "Association", ...types.newRelationBounds() };
}

test("both custom ends can be edited, saved and reopened without changing record limits", async () => {
	const relation = editableRelation();
	const state = editor(relation);
	state.enableRecords();
	const [outgoing, incoming] = state.cardinalityEnds;
	outgoing.preset = incoming.preset = "custom";
	outgoing.inputs.min = "2";
	incoming.inputs.max = "4";
	incoming.inputs.min = "4";
	await nextTick();
	assert.equal(state.validate(), null);
	assert.deepEqual(relation.sourceCardinality, { min: 2, max: "N" });
	assert.deepEqual(relation.targetCardinality, { min: 4, max: 4 });
	assert.deepEqual(relation.recordPolicy, { maxRecordsPerPair: "N" });
	const [savedOut, savedIn] = editor(structuredClone(relation)).cardinalityEnds;
	assert.equal(savedOut.customLabel, "自定义范围（2..N）");
	assert.equal(savedIn.customLabel, "自定义范围（4..4）");
	savedIn.inputs.unbounded = true;
	await nextTick();
	assert.equal(savedIn.customLabel, "自定义范围（4..N）");
	savedIn.inputs.unbounded = false;
	assert.equal(savedIn.customLabel, "自定义范围（4..4）");
});

test("invalid bounds block saving and switching back to a preset clears errors", async () => {
	const relation = editableRelation();
	const state = editor(relation);
	const [, incoming] = state.cardinalityEnds;
	incoming.preset = "custom";
	state.activeTab.value = "attributes";
	for (const invalid of ["", "-1", "2.5", "1e2", "2147483648"]) {
		incoming.inputs.min = invalid;
		assert.match(state.validate(), /入向基数的最小值/);
		incoming.inputs.min = "0";
		incoming.inputs.max = invalid;
		assert.match(state.validate(), /入向基数的最大值/);
	}
	incoming.inputs.max = "2";
	incoming.inputs.min = "3";
	await nextTick();
	assert.match(state.validate(), /最大值不能小于最小值/);
	assert.equal(state.activeTab.value, "overview");
	assert.equal(incoming.preset, "custom");
	incoming.preset = "1..N";
	assert.equal(incoming.error, "");
	assert.equal(state.validate(), null);
	assert.deepEqual(relation.targetCardinality, { min: 1, max: "N" });
});

test("editing through a common range stays open until undo restores the original bounds", async () => {
	const relation = reactive(editableRelation());
	const state = editor(relation);
	const [outgoing] = state.cardinalityEnds;
	outgoing.preset = "custom";
	outgoing.inputs.min = "1";
	await nextTick();
	assert.equal(outgoing.preset, "custom");
	outgoing.inputs.unbounded = false;
	outgoing.inputs.max = "5";
	assert.deepEqual(relation.sourceCardinality, { min: 1, max: 5 });
	await nextTick();
	Object.assign(relation, types.newRelationBounds());
	await nextTick();
	assert.equal(outgoing.preset, "0..N");
	assert.equal(outgoing.inputs.unbounded, true);
	assert.equal(outgoing.inputs.min, "0");
});

test("holding targets preserve both company and security when the selection is extended or reduced", () => {
	const relation = { id: "ownership-target", targetType: ["company", "security"] };
	const state = editor(relation);
	assert.deepEqual(state.targetIds.value, ["company", "security"]);
	assert.deepEqual(relation.targetType, ["company", "security"]);
	state.targetIds.value = [...state.targetIds.value, "unit"];
	assert.deepEqual(relation.targetType, ["company", "security", "unit"]);
	state.targetIds.value = ["security"];
	assert.equal(relation.targetType, "security");
	state.targetIds.value = [];
	assert.deepEqual(relation.targetType, []);
});

test("canvas cardinality has only the forward range and retains optionality", () => {
	assert.equal(types.relationCardinalityText({ sourceCardinality: { min: 1, max: 1 }, targetCardinality: { min: 0, max: "N" } }), "1..1");
	assert.equal(types.relationCardinalityText({ sourceCardinality: { min: 1, max: "N" }, targetCardinality: { min: 1, max: 1 } }), "1..N");
	assert.equal(types.relationCardinalityText({ sourceCardinality: { min: 0, max: "N" }, targetCardinality: { min: 1, max: 1 } }), "0..N");
});

test("saving a forward relation clears a legacy inverse name", () => {
	const relation = {
		id: "appointment-company", name: "任职于", sourceType: "appointment", targetType: "company",
		compositionKind: "Association", inverse: "旧反向名称",
		sourceCardinality: { min: 1, max: 1 }, targetCardinality: { min: 0, max: "N" }
	};
	const state = editor(relation);
	assert.equal(relation.inverse, "旧反向名称");
	assert.equal(state.validate(), null);
	assert.equal(relation.inverse, null);
	assert.equal(relation.sourceType, "appointment");
	assert.equal(relation.targetType, "company");
});

test("a plain relation validates without properties or dedicated participation configuration", () => {
	const relation = {
		id: "participation", name: "参与", sourceType: "case", targetType: "party", compositionKind: "Association",
		sourceCardinality: { min: 0, max: "N" }, targetCardinality: { min: 0, max: "N" }
	};
	const state = editor(relation);
	assert.equal(state.validate(), null);
	assert.equal(Object.hasOwn(relation, "properties"), false);
	assert.equal(state.addProperty, undefined);
	assert.equal(Object.hasOwn(relation, "rolePolicy"), false);
});
