import { test } from "node:test";
import assert from "node:assert/strict";
import { historyPatch, stageRecord, withFieldValue } from "../src/modules/temporal/history-draft.ts";

const link = { bindingId: "binding", planId: "plan" };
function draft(rows = []) {
	return { ...link, name: "field", rows, original: rows };
}
function append(book, value, makeCurrent = false) {
	return stageRecord(book, { ...link, action: "append", value, makeCurrent });
}
const row = { ...link, id: "", current: true, value: "initial", times: {} };

test("capture the original, append in entry order and edit a pending row without sending its local id", () => {
	const original = draft([row]);
	const captured = stageRecord(original, { ...link, action: "capture", times: { date: "2020" } });
	const added = append(append(captured, "past"), "next", true);
	const edited = stageRecord(added, { ...link, action: "times", entryId: added.rows[1].id, times: { date: "2019" } });
	assert.deepEqual(historyPatch({ field: "next", other: 0 }, { binding: edited }), {
		propertyValues: { other: 0 },
		temporalChanges: [
			{ ...link, action: "capture", times: { date: "2020" } },
			{ ...link, action: "append", value: "past", makeCurrent: false, times: { date: "2019" } },
			{ ...link, action: "append", value: "next", makeCurrent: true, times: {} }
		]
	});
	assert.deepEqual(original.rows[0].times, {});
	assert.equal(original.rows[0].current, true);
});

test("switch to an existing version and keep the time correction on its original plan", () => {
	const before = draft([
		{ ...row, id: "a" },
		{ ...row, id: "b", planId: "old", current: false, value: "previous" }
	]);
	const edited = stageRecord(before, { action: "times", entryId: "b", times: { date: "2018" } });
	const selected = stageRecord(edited, { action: "select", entryId: "b" });
	const result = historyPatch({ field: "previous" }, { binding: selected });
	assert.deepEqual(
		result.temporalChanges.map(c => [c.action, c.entryId, c.planId]),
		[
			["times", "b", "old"],
			["select", "b", "old"]
		]
	);
	assert.deepEqual(result.propertyValues, {});
});

test("create without a current value, keep multi-value entries whole and preserve direct edits", () => {
	const onlyPast = append(draft(), ["x", "y"]);
	const patch = historyPatch({}, { binding: onlyPast });
	assert.equal(patch.temporalChanges[0].makeCurrent, false);
	assert.deepEqual(patch.temporalChanges[0].value, ["x", "y"]);
	const typed = withFieldValue(onlyPast, ["z"]);
	assert.equal(withFieldValue(typed, ["z"]), typed);
	const changes = historyPatch({ field: ["final"] }, { binding: typed }).temporalChanges;
	assert.deepEqual(
		changes.map(c => c.value),
		[["x", "y"], ["z"], ["final"]]
	);
	assert.deepEqual(
		changes.map(c => c.makeCurrent),
		[false, false, true]
	);
});

test("allow false and zero, undo a switch to the synthetic original and leave unrelated fields alone", () => {
	for (const value of [false, 0]) {
		const added = append(draft([row]), value, true);
		const reset = stageRecord(added, { action: "select", entryId: "" });
		assert.deepEqual(historyPatch({ other: "keep" }, { binding: reset }), {
			propertyValues: { other: "keep" },
			temporalChanges: [{ ...link, action: "append", value, makeCurrent: false, times: {} }]
		});
	}
});
