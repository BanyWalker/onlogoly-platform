import type { Definition, Transition } from "../event-modeling/types";

export interface ActivitySummary {
	activityId: string;
	goal: string;
	instanceId: string;
	subjectName: string;
	machineKey: string;
	machineName: string;
	machineRevision: number;
	participantIds: string[];
	startedAt: string;
	startedBy: string;
	state: string;
	initialState: string;
	terminal: boolean;
	archived?: boolean;
	target?: number;
	completed: number;
}

export interface Activity extends ActivitySummary {
	revision: number;
	duplicate: boolean;
	steps: {
		eventId: string;
		source: string;
		triggerCode: string;
		triggerKind: string;
		transitionId: string;
		occurredAt: string;
		recordedAt: string;
		actor: string;
		from: string;
		to: string;
		quantity?: number;
		completed: number;
		payload: Record<string, unknown>;
		operationId: string;
		eventRevision?: number;
	}[];
}

// The server selects a path after accumulating the input. Present one choice per trigger.
export function triggers(machine: Definition | undefined, state: string) {
	const options = new Map<string, Transition>();
	for (const item of machine?.transitions ?? []) {
		if (item.from === state) options.set(item.triggerKind + ":" + item.triggerCode, item);
	}
	return [...options.values()];
}
