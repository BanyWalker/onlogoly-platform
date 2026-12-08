import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { before, test } from "node:test";
import { compileScript, parse } from "vue/compiler-sfc";
import ts from "typescript";

let component, types;
function loadScript(content) {
	const { outputText } = ts.transpileModule(content, {
		compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
	});
	const compiled = { exports: {} };
	const localRequire = createRequire(import.meta.url);
	new Function("require", "module", "exports", outputText)(id => id === "../../types" ? types : localRequire(id), compiled, compiled.exports);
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
	return component.setup({ relation, objects: [], creating: false }, { expose() {} });
}

test("an appointment to one company displays one forward range without altering stored bounds", () => {
	const relation = {
		id: "appointment-company",
		targetType: "company",
		compositionKind: "Association",
		sourceCardinality: { min: 1, max: 1 },
		targetCardinality: { min: 0, max: "N" }
	};
	const before = structuredClone(relation);
	assert.equal(editor(relation).cardinalityPreset.value, "1..1");
	assert.deepEqual(relation, before);
});

test("a facility with multiple operators displays the one-to-many target range", () => {
	const relation = {
		id: "facility-operator",
		targetType: "company",
		sourceCardinality: { min: 1, max: "N" },
		targetCardinality: { min: 0, max: "N" }
	};
	assert.equal(editor(relation).cardinalityPreset.value, "1..N");
});

test("selecting a forward range sets its exact minimum and maximum and preserves the opposite constraint", () => {
	const relation = {
		id: "company-sites",
		targetType: "site",
		sourceCardinality: { min: 0, max: 1 },
		targetCardinality: { min: 1, max: "N" }
	};
	const state = editor(relation);
	state.cardinalityPreset.value = "1..N";
	assert.deepEqual(relation.sourceCardinality, { min: 1, max: "N" });
	assert.deepEqual(relation.targetCardinality, { min: 1, max: "N" });
	state.cardinalityPreset.value = "0..1";
	assert.deepEqual(relation.sourceCardinality, { min: 0, max: 1 });
	assert.deepEqual(relation.targetCardinality, { min: 1, max: "N" });
});

test("opening an existing finite range retains it while common options remain simple", () => {
	const relation = { id: "finite", compositionKind: "Association", sourceCardinality: { min: 2, max: 5 }, targetCardinality: { min: 0, max: "N" } };
	const before = structuredClone(relation);
	const state = editor(relation);
	assert.equal(state.cardinalityPreset.value, "2..5");
	assert.deepEqual(state.cardinalityOptions.value, ["1..1", "1..N", "0..1", "0..N", "2..5"]);
	state.cardinalityPreset.value = "5..2";
	assert.deepEqual(relation, before);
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
