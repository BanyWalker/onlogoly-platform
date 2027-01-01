export type Values = Record<string, unknown>;
export type Strings = Record<string, string>;
export interface Attr {
	originTypeId?: string;
	referenceTarget?: string[];
	fieldReference?: unknown;
	readOnlyNature?: string;
	allowedValues?: (string | { code: string; label: string })[];
	id: string;
	name: string;
	dataType: string;
	unit?: string;
	required?: boolean;
	cardinality?: { max: number | string | null };
	valueSemantics?: string;
	multiple?: boolean;
}
export interface Obj {
	id: string;
	name: string;
	attributes: Attr[];
	ancestorIds: string[];
	status: string;
	isAbstract: boolean;
	creationDisabled?: boolean;
}
export interface Rel {
	id: string;
	name: string;
	sourceType: string;
	targetType: string[];
	status: string;
	recordSchema?: { attributes: Attr[] };
}
export interface NodeRow {
	instanceId: string;
	displayName: string;
	objectTypeRef: string;
	propertyValues: Values;
	sourceRef?: string;
	recordRefs?: Record<string, string[]>;
}
export interface Edge {
	relationId: string;
	relationTypeRef: string;
	sourceInstanceId: string;
	targetInstanceId: string;
	propertyValues: Values;
	referenceLinks?: Record<string, string[]>;
	recordRefs?: Record<string, string[]>;
	sourceRef?: string;
}
export interface Entry {
	rowId?: string;
	id: string;
	ownerId: string;
	subjectId?: string;
	metricId?: string;
	value?: unknown;
	legacyId?: string;
	bindingId: string;
	planId: string;
	times?: Strings;
	timeRef?: string;
	unit?: { name: string; currency?: string };
	dimensions?: Strings;
	provenance?: { locator: string };
	sourceIds?: string[];
	disclosedBy?: string[];
	series?: string;
	previousId?: string;
	calculation?: { inputs: Strings };
	current?: boolean;
	assessment?: string;
	withdrawn?: boolean;
}
export interface Binding {
	target: string;
	typeId: string;
	attributeId?: string;
	scope?: string[];
	id: string;
	planId: string;
	name?: string;
	unit?: string;
	metricId?: string;
	readOnly?: boolean;
	valueSchema?: Attr;
}
export interface Clock {
	fields: { id: string; name: string; format: string }[];
	plans: { id: string; name: string; fields: string[]; start?: string; end?: string }[];
	bindings: Binding[];
	seriesBindings?: Binding[];
	seriesRules?: {
		metricType: string;
		types: { sourceIds: string[] };
		timeKeys: Record<string, string[]>;
		published: string;
		sourceDate: string;
	};
}
export interface RoleNames {
	from: string;
	to: string;
}
export interface RelationDate extends RoleNames {
	key: string;
	label: string;
	choices: { prefix: string; label: string }[];
	basis: string;
}
export interface Profile {
	preferredTypes?: string[];
	preferredRelations?: string[];
	sourceType?: string;
	sourceMap?: Strings;
	common?: Strings;
	sourceSeparator?: string;
	exclude?: string[];
	display?: { pair?: string[]; pairLabel?: string; shortNames?: Strings; hiddenRelationFields?: string[] };
	ratioUnits?: string[];
	priority?: string[];
	objectMetadata?: Strings;
	relationMetadata?: Strings;
	primaryName?: string;
	relationClock?: Record<string, RelationDate>;
	relationLabels?: Record<string, RoleNames>;
}
export interface Evidence {
	id: string;
	loc: string;
	sources: string[];
}
export interface Proposed extends Evidence {
	name: string;
	type: string;
	values: Values;
	record?: string;
}
export interface Change extends Evidence {
	text: string;
	kind: string;
	target?: string;
	before?: unknown;
	after?: unknown;
	field?: string;
	subject?: string;
	other?: string;
	rel?: string;
}
export interface Item extends Change {
	refs?: Record<string, string[]>;
	form?: Values;
	skip?: boolean;
	done?: string;
	record?: string;
	val?: unknown;
	expected?: unknown;
	values?: Values;
	bindingId?: string;
	planId?: string;
	times?: Strings;
	series?: string;
	dimensions?: Strings;
	currency?: string;
	label?: string;
	summary?: string;
}
export interface Lead extends Evidence {
	title: string;
	text: string;
	type: string;
	origin: string;
	items: Item[];
	names: string[];
	created: Proposed[];
	news: Proposed[];
	draft?: Values;
	editing?: string;
	saved?: boolean;
	closed: boolean;
	file?: { name: string; mime: string };
	at?: string;
}
export interface Doc {
	id: string;
	code: string;
	name: string;
	day?: string;
	url: string;
}
export interface Operation {
	action: string;
	reason: string;
	at: string;
	actor: string;
	state: string;
}
export interface Check extends Evidence {
	at: string;
	actor: string;
	outcome: string;
	field?: string;
	target: string;
	before?: unknown;
	after?: unknown;
	note: string;
}
export interface Log {
	reason?: string;
	sources?: string[];
	operationId: string;
	operatedAt: string;
	operatedBy: string;
	title: string;
	action: string;
	lead?: string;
	changes: Change[];
}
export interface EvidenceLink {
	sources: string[];
	role: "primary" | "support" | "verification";
	field?: string;
	loc?: string;
	note?: string;
	lead?: string;
	at?: string;
}
export interface Snapshot {
	documents?: Record<string, { name: string; url: string }>;
	evidenceLinks?: Record<string, EvidenceLink[]>;
	corrections?: Array<{ from: string; to: string; note: string }>;
	requirements?: Record<string, { min: number; max?: number }>;
	modelVersion: number;
	revision: number;
	instances: NodeRow[];
	relations: Edge[];
	types: Obj[];
	relationTypes: Rel[];
	temporal: Clock;
	temporalEntries: Entry[];
	profile: Profile;
	events: Log[];
	provenance: { tasks: Record<string, Lead>; journal?: Record<string, Operation[]>; checks?: Check[] };
}
export interface Result {
	revision: number;
	lead?: string;
	changes: Change[];
}
export interface Cell {
	key: string;
	field: string;
	raw: unknown;
	value: string;
	editable: boolean;
	attr?: Attr;
}
export interface Fact {
	short?: string;
	id: string;
	subject: string;
	kind: string;
	type: string;
	title: string;
	caption: string;
	note: string;
	status: string;
	material: string[];
	cells: Cell[];
	search: string;
	primaryDoc?: string;
	docCount: number;
	source: string;
	start: string;
	end: string;
	day: string;
	project?: boolean;
	target?: string;
	report?: string;
	category?: string;
	scope?: string;
	categoryGroup?: string;
	input?: string[];
	stale?: boolean;
	pending?: boolean;
	dead?: boolean;
	period?: string;
	publishers?: string[];
	series?: Entry;
	priority?: number;
	group?: string;
}
export interface Group extends Fact {
	items: Fact[];
}
export type Listed<T> = T & { status: string };
export type Dialog = { mode: string; ids: string[] };
