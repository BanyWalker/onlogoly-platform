export type ScenarioStatus = "DRAFT" | "PUBLISHED" | "CHANGED";
export type ScenarioNodeType = "START" | "FACT_READ" | "FOR_EACH" | "RULE_CALL" | "ROUTE" | "OUTPUT";
export type LauncherType = "MANUAL" | "INVOCATION" | "EVENT" | "SCHEDULE";

export interface ScenarioInput {
	key: string;
	name: string;
	kind: "OBJECT" | "VALUE";
	shape: "ONE" | "MANY";
	typeRef?: { id: string; revision: number };
	dataType?: string;
	min?: number;
	max?: number | "N";
	required?: boolean;
	unit?: string;
	unknownAllowed?: boolean;
	sourcePolicy?: string;
}

export interface ScenarioOutput {
	key: string;
	name: string;
	kind: "VALUE" | "OBJECT" | "STATUS";
	shape: "ONE" | "MANY";
	dataType?: string;
	unit?: string;
	nullable?: boolean;
	semantic?: string;
	sourceBinding?: string;
}

export interface ScenarioNode {
	id: string;
	type: ScenarioNodeType;
	name: string;
	config: ScenarioNodeConfig;
}

export interface ScenarioNodeConfig {
	inputContractRef?: string;
	factPlan?: string;
	readOnce?: boolean;
	sourceRevision?: string;
	collectionBinding?: string;
	itemKey?: string;
	itemPipeline?: unknown[];
	ruleRef?: string;
	releaseRevision?: number;
	inputBindings?: Record<string, string>;
	parameterBindings?: Record<string, string>;
	routeField?: string;
	branches?: Array<{ key: string; label: string }>;
	fallback?: string;
	resultBindings?: string[];
	evidenceBindings?: string[];
	[key: string]: unknown;
}

export interface ScenarioEdge {
	from: string;
	to: string;
	port?: string;
}

export interface ScenarioDefinition {
	schemaVersion: "sc-draft/1";
	goal: string;
	completionCriteria: string;
	failureHandling?: string;
	manualReview?: string;
	ownerRoles: string[];
	domainRef: string;
	inputs: ScenarioInput[];
	outputs: ScenarioOutput[];
	nodes: ScenarioNode[];
	controlEdges: ScenarioEdge[];
}

export interface ScenarioLauncher {
	launcherId: string;
	type: LauncherType | (string & {});
	name: string;
	enabled: boolean;
	config: ScenarioLauncherConfig;
}

export interface ScenarioLauncherConfig {
	releaseRevision?: number | "choose";
	executionMode?: "ONCE" | "REPEAT";
	repeatRule?: "DAILY" | "WEEKLY" | "MONTHLY" | "INTERVAL";
	frequency?: string;
	at?: string;
	timeZone?: string;
	timezone?: string;
	startDate?: string;
	endDate?: string;
	weekdays?: string;
	monthDay?: number;
	intervalValue?: number;
	intervalUnit?: string;
	inputMode?: string;
	query?: string;
	queryPreset?: string;
	channel?: string;
	caller?: string;
	eventType?: string;
	fromStatus?: string;
	toStatus?: string;
	concurrency?: "REJECT" | "ALLOW";
	missed?: "SKIP" | "CATCH_UP";
	[key: string]: unknown;
}

export interface ScenarioLaunchRecord {
	recordId: string;
	launcherId: string;
	launcherName: string;
	type: LauncherType;
	status: "ACCEPTED" | "DUPLICATE" | "CONFLICT" | "FILTERED" | "SKIPPED" | "EMPTY" | "REJECTED";
	message: string;
	createdAt: string;
	runId?: string;
	operationKey?: string;
}

export interface ScenarioRelease {
	releaseRevision: number;
	draftRevision: number;
	definitionHash: string;
	publishedAt: string;
	publishedBy: string;
	definition: ScenarioDefinition;
}

export interface ScenarioRun {
	runId: string;
	scenarioId: string;
	operationKey?: string;
	releaseRevision?: number;
	mode: "TRIAL" | "MANUAL" | "SCHEDULE" | "INVOCATION" | "EVENT";
	status: "PENDING" | "RUNNING" | "COMPLETED" | "FAILED" | "CANCELLED";
	acceptedAt: string;
	finishedAt?: string;
	message?: string;
	result?: Record<string, unknown>;
}

export interface ScenarioSummary {
	scenarioId: string;
	name: string;
	goal: string;
	status: ScenarioStatus;
	draftRevision: number;
	releaseRevision: number;
	updatedAt: string;
	launchers: ScenarioLauncher[];
	latestRun?: ScenarioRun;
}

export interface ScenarioBundle extends ScenarioSummary {
	generation: number;
	definition: ScenarioDefinition;
	launchers: ScenarioLauncher[];
	releases: ScenarioRelease[];
	runs: ScenarioRun[];
}

export interface ScenarioValidationIssue {
	code: string;
	severity: "ERROR" | "WARNING";
	message: string;
	nodeId?: string;
	fieldPath?: string;
}

export interface ScenarioValidationReport {
	reportId: string;
	draftRevision: number;
	definitionHash: string;
	passed: boolean;
	checkedAt: string;
	issues: ScenarioValidationIssue[];
}

export interface ScenarioTrialResult {
	run: ScenarioRun;
	inputIssues: string[];
	outputs: Record<string, unknown>;
}

export interface ScenarioListResponse {
	items: ScenarioSummary[];
	total: number;
}
