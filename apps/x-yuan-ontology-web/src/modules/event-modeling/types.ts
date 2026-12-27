import type { AllowedValue } from "../object-model/types";

export interface EventField {
	name: string;
	label?: string;
	type: string;
	required: boolean;
}
export interface StateValue {
	code: string;
	label: string;
	initial: boolean;
	final: boolean;
}
export interface Transition {
	id: string;
	name: string;
	from: string;
	to: string;
	triggerKind: string;
	triggerCode: string;
	guard: string;
	quantityField?: string;
	eventResourceKey?: string;
	eventRevision?: number;
}
export interface Definition {
	name: string;
	code: string;
	description: string;
	owner: string;
	objectTypeRef: string;
	source?: string;
	evidencePolicy?: string;
	fields?: EventField[];
	mode?: string;
	attributeId?: string;
	dimensionCode?: string;
	states?: StateValue[];
	transitions?: Transition[];
	[key: string]: unknown;
}
export interface BusinessCase {
	kind: string;
	input: string;
	expected: string;
}
export interface Issue {
	field: string;
	code: string;
	message: string;
}
export interface Report {
	reportId: string;
	at: string;
	issues: Issue[];
}
export interface Publication {
	revision: number;
	at: string;
	subject: string;
	payload: Definition;
}
export interface EventResource {
	resourceKey: string;
	kind: "EVENT_TYPE" | "STATE_MACHINE";
	revision: number;
	payload: Definition;
	cases: BusinessCase[];
	publications: Publication[];
	reports: Report[];
	reviewToken: string;
	reviewCurrent: boolean;
	review?: { subject: string; at: string };
}
export interface ModelAttribute {
	id: string;
	name: string;
	dataType: string;
	allowedValues?: AllowedValue[];
	cardinality?: { max: number };
}
export interface ModelObject {
	id: string;
	name: string;
	attributes: ModelAttribute[];
}
export interface Capabilities {
	subject: string;
	canModel: boolean;
	canReview: boolean;
	localMode: boolean;
	storageAvailable: boolean;
	storageMessage: string;
	liveRuntimeAvailable: boolean;
}
export interface SandboxSession {
	id: string;
	scenario: string;
	revision: number;
	binding: string;
	sourceEnabled: boolean;
	state: string;
	observation: string;
	accepted: boolean;
	confirmedAt?: string;
	events: { id: string; observedAt: string; status: string; source: string }[];
	timeline: { id: string; command: string; message: string; at: string; state: string; observation: string }[];
}
export interface SandboxResult {
	outcome: string;
	message: string;
	operationKey?: string;
	session: SandboxSession;
}
