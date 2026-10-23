export interface FunctionDraft {
	name: string;
	definition: string;
	domainId: string;
	ownerId: string;
	source: string;
	changeReason: string;
	language: "JAVASCRIPT" | "PYTHON";
	sourceText: string;
	inputSchemaText: string;
	outputSchemaText: string;
	effect: "PURE" | "READ" | "WRITE";
	dependencies: unknown[];
	capabilities: unknown[];
	resourcePolicy: { timeoutSeconds?: number; memoryMiB?: number; tmpMiB?: number };
}
export interface FunctionSummary {
	id: string;
	name?: string;
	definition?: string;
	domainId?: string;
	ownerId?: string;
	language?: string;
	effect?: string;
	revision: number;
	lifecycle: "ACTIVE" | "ARCHIVED";
	createdAt: string;
	updatedAt: string;
}
export interface RuntimeStatus {
	implemented: boolean;
	ready: boolean;
	code: string;
	message: string;
	pending: string[];
}
export interface FunctionSession {
	workspaceId: string;
	subject: string;
	canView: boolean;
	canDevelop: boolean;
	canPublish: boolean;
	canExecute: boolean;
	storageAvailable: boolean;
	storageMessage?: string;
	runtime: RuntimeStatus;
}
export interface FunctionCase {
	id: string;
	functionId: string;
	revision: number;
	name: string;
	category: "SUCCESS" | "EXPECTED_ERROR" | "BOUNDARY_PERMISSION";
	input: unknown;
	expected: { kind: "JSON" | "ERROR"; value?: unknown; errorType?: string };
	dataScope: "ISOLATED";
	createdAt: string;
}
export interface Candidate {
	id: string;
	draftRevision: number;
	definitionDigest: string;
	createdAt: string;
	status: string;
	report?: { staticStatus: string; runtimeStatus: string; message: string; diagnostics: { location: string; message: string }[] };
}
export interface FunctionBundle extends FunctionSummary {
	draft: Partial<FunctionDraft>;
	canViewSource: boolean;
	cases?: FunctionCase[];
	candidates?: Candidate[];
	runtime: RuntimeStatus;
}
export interface Revision {
	revision: number;
	createdAt: string;
	actor: string;
	draft: Partial<FunctionDraft>;
}
export interface FunctionApiError {
	code: string;
	message: string;
	status?: number;
	details?: FunctionBundle;
}
