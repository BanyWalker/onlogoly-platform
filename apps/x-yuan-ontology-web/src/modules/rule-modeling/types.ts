export type Json = null | boolean | number | string | unknown[] | Record<string, unknown>;
export interface FixedRef {
	ownerKey: string;
	ownerRevision: number;
	memberId?: string;
}
export interface Expression {
	nodeId: string;
	kind: string;
	op?: string;
	args?: Expression[];
	left?: Expression;
	right?: Expression;
	receiver?: Expression;
	source?: Expression;
	binding?: string;
	parameterKey?: string;
	attributeRef?: FixedRef;
	dataType?: string;
	value?: Json;
	unit?: string;
	[key: string]: unknown;
}
export interface InputDefinition {
	inputKey: string;
	name: string;
	alias: string;
	kind: "OBJECT" | "VALUE";
	mode: "ONE" | "MANY";
	min: number;
	max: number | "N";
	typeRef?: FixedRef;
	dataType?: string;
	unit?: string;
}
export interface ParameterDefinition {
	parameterKey: string;
	name: string;
	meaning: string;
	dataType: string;
	unit: string;
	mode: string;
	value: Json;
	min?: string;
	max?: string;
	evidenceRefs: EvidenceRef[];
}
export interface ResultDefinition {
	conclusionKey?: string;
	categoryKey?: string;
	name: string;
	code: string;
	meaning: string;
}
export interface Step {
	stepId: string;
	name: string;
	kind: string;
	when: Expression;
	resultRef: string;
}
export interface RulePayload {
	meta: {
		id: string;
		name: string;
		domainId: string;
		description: string;
		owner?: string;
		checkStage?: string;
		severity?: string;
		executionSite?: string;
		conflictHandling?: string;
		exceptionHandling?: string;
		[key: string]: unknown;
	};
	category: string;
	common: {
		inputs: InputDefinition[];
		parameters: ParameterDefinition[];
		unknownPolicy: string;
		crossDomainReason?: string;
		[key: string]: unknown;
	};
	categoryConfig: {
		targetInputKey?: string;
		location?: string;
		precondition?: Expression | null;
		assertion?: Expression;
		violationDescription?: string;
		steps?: Step[];
		conclusions?: ResultDefinition[];
		defaultRef?: string;
		categorySource?: { kind: string };
		customCategories?: ResultDefinition[];
		policy?: string;
		unmatchedOutcome?: string;
		defaultCategoryRef?: string;
		activityRef?: string;
		admission?: Expression;
		exclusions?: Expression[];
		[key: string]: unknown;
	};
	compositionType?: string;
	members?: { resourceKey: string; releaseRevision: number }[];
	orderEdges?: { from: string; to: string }[];
	conversionStash?: Record<string, RulePayload["categoryConfig"]>;
	[key: string]: unknown;
}
export interface EvidenceRef {
	evidenceKey: string;
	evidenceRevision: number;
}
export interface CasePayload {
	title: string;
	kind: string;
	type: string;
	reviewerKey: string;
	evidenceRefs: EvidenceRef[];
	coverageTargets: { targetKey: string; kind: string }[];
	observations: {
		inputBindings: Record<string, Json>;
		inputKnowledge: Record<string, string>;
		inputCompleteness: Record<string, string>;
	};
	expected: { inputStatus: string; applicability?: string; judgmentStatus?: string; outcome?: string | string[] };
	expectedIssues?: string[];
	[key: string]: unknown;
}
export interface Review {
	reviewKey: string;
	subject: string;
	at: string;
	targetVersion: string;
	verdict: string;
	comment: string;
}
export interface Evidence {
	evidenceKey: string;
	revision: number;
	payload: { title: string; source: string; content: string };
	versions: { revision: number; payload: unknown }[];
}
export interface RuleCase {
	caseKey: string;
	revision: number;
	selectionRevision?: number;
	selected: boolean;
	payload: CasePayload;
	reviews: Review[];
	reviewToken: string;
}
export interface Issue {
	severity: string;
	code: string;
	message: string;
	jsonPointer: string;
}
export interface Report {
	reportKey: string;
	sourceDraftRevision: number;
	createdAt: string;
	stale: boolean;
	passed: boolean;
	scope: string;
	issues: Issue[];
}
export interface Publication {
	releaseRevision: number;
	publishedAt: string;
	publishedBy: string;
	definition: RulePayload;
	sourcePayload: unknown;
	manifest: unknown;
}
export interface ResourceSummary {
	resourceKey: string;
	resourceKind: string;
	id: string;
	name: string;
	category: string;
	domainId: string;
	state: string;
	draftRevision: number;
	releaseRevision: number;
	updatedAt: string;
}
export interface RuleBundle {
	resourceKey: string;
	resourceKind: string;
	generation: number;
	draftRevision: number;
	semanticRevision: number;
	payload: unknown;
	cases: RuleCase[];
	evidence: Evidence[];
	reviews: Review[];
	publications: Publication[];
	reports: Report[];
	draftHistory: { draftRevision: number; semanticRevision: number; payload: unknown; updatedAt: string; updatedBy: string }[];
	candidateToken: string;
	reviewToken: string;
	hasUnpublishedChanges: boolean;
}
export interface ModelEntry {
	elementKey: string;
	revision: number;
	id: string;
	name: string;
	domainId: string;
	historical?: boolean;
	parentTypeRef?: string;
	parentTypeId?: string;
	status?: string;
	lifecycle?: string;
	attributes: { id: string; name: string; dataType: string; unit?: string; fieldReference?: unknown }[];
}
export interface Catalog {
	objects: ModelEntry[];
	relations?: (Omit<ModelEntry, "attributes" | "domainId"> & { recordSchema?: { attributes: ModelEntry["attributes"] } })[];
	domains: { domainId: string; name: string; code?: string; terminologyDomainId?: string; historical?: boolean }[];
	publications: { resourceKey: string; resourceKind: string; releaseRevision: number; meta: RulePayload["meta"] }[];
	terminologyAvailable: boolean;
}
export interface Capabilities {
	subject: string;
	roles: string[];
	canModel: boolean;
	canReview: boolean;
	storageAvailable: boolean;
	storageMessage?: string;
}
export interface Operation {
	requestKey: string;
	resourceKey: string;
	state: string;
	message?: string;
	releaseRevision?: number;
}
