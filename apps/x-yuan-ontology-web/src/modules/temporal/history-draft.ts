import type { Change, Entry } from "./model";

// Keep the original rows immutable so a draft can be reopened and submitted as a diff.
export interface HistoryDraft {
	name: string;
	bindingId: string;
	planId: string;
	original: Entry[];
	rows: Entry[];
}

function equal(a: unknown, b: unknown) {
	return JSON.stringify(a) === JSON.stringify(b);
}

export function stageRecord(draft: HistoryDraft, change: Change): HistoryDraft {
	const rows = draft.rows.map(row => ({ ...row }));
	const target = rows.find(row => row.id === (change.entryId ?? ""));
	if (change.action === "append") {
		const { bindingId, planId, value, times = {} } = change;
		if (change.makeCurrent) rows.forEach(row => (row.current = false));
		rows.unshift({ id: "draft-" + rows.length, bindingId, planId, value, times, current: !!change.makeCurrent });
	} else if (!target) throw Error("记录已变化，请重新打开");
	else if (change.action === "select") rows.forEach(row => (row.current = row === target));
	else target.times = change.times ?? {};
	return { ...draft, rows };
}

// Direct input in the drawer is a new current value. Never change a historical row in place.
export function withFieldValue(draft: HistoryDraft, value: unknown): HistoryDraft {
	const current = draft.rows.find(row => row.current);
	if (equal(value, current?.value)) return draft;
	if (value === undefined) return { ...draft, rows: draft.rows.map(row => ({ ...row, current: false })) };
	const original = draft.original.find(row => row.current);
	if (original && equal(value, original.value))
		return stageRecord(draft, { ...original, entryId: original.id, action: "select" });
	return stageRecord(draft, { bindingId: draft.bindingId, planId: draft.planId, action: "append", value, makeCurrent: true });
}

export function historyPatch(values: Record<string, unknown>, drafts: Record<string, HistoryDraft>) {
	const propertyValues = { ...values };
	const changes: Change[] = [];
	for (const draft of Object.values(drafts)) {
		const { name, bindingId, original } = draft;
		const prior = original.find(row => row.current);
		const value = Object.hasOwn(values, name) ? values[name] : prior?.value;
		const { rows } = withFieldValue(draft, value);
		const saved = new Map(original.map(row => [row.id, row]));
		// The synthetic row represents a pre-existing value without a stored record.
		// Capture its dates before any append or select can replace that value.
		const initial = rows.find(row => !row.id);
		if (initial && Object.keys(initial.times).length)
			changes.push({ action: "capture", bindingId, planId: initial.planId, times: initial.times });
		for (const row of [...rows].reverse()) {
			const { id, planId, times, current, value } = row;
			if (!id) continue;
			const old = saved.get(id);
			if (!old) changes.push({ action: "append", bindingId, planId, value, times, makeCurrent: current });
			else {
				if (!equal(times, old.times)) changes.push({ action: "times", bindingId, planId, entryId: id, times });
				if (current && !old.current) changes.push({ action: "select", bindingId, planId, entryId: id });
			}
		}
		// The command sets the current value in the same transaction. Sending it twice would auto-capture a duplicate.
		delete propertyValues[name];
	}
	return { propertyValues, ...(changes.length ? { temporalChanges: changes } : {}) };
}
