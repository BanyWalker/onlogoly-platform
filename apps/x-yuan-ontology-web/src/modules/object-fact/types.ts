import type { AttributeDef, DomainDef, ObjectTypeDetail, RelationDetail } from "@/modules/object-model/types";

export type ConstraintMode = "STRICT" | "RELAXED" | "EXPLORE";
export interface CustomRelationDraft {
	customName: string;
	sourceRef: string;
	note: string;
}
export type FactRole = "MODELER" | "VIEWER";
export interface FactTypeItem {
	id: string;
	name: string;
	color: string;
	instanceCount: number;
	directInstanceCount?: number;
	parentTypeId?: string;
	isAbstract?: boolean;
}
export interface FactMark {
	markKind: "pendingReview" | "invalidRef";
	modelElementRef: string;
	reason: string;
	markedAt: string;
}
export interface FactSummary {
	instanceId: string;
	instanceKey?: string;
	objectTypeRef: string;
	typeName: string;
	domainId: string;
	domainName: string;
	domainColor: string;
	displayName: string;
	fullName?: string;
	businessIdentity: Record<string, unknown>;
	businessIdentityText: string;
	sourceRef: string;
	batchId?: string;
	marks: FactMark[];
	createdAt?: string;
	updatedAt?: string;
}
export interface FactRelation {
	modelStatus?: "STANDARD" | "DEVIATION" | "CUSTOM";
	customName?: string;
	note?: string;
	groupId?: string;
	recordId?: string;
	recordRevision?: number;
	propertyValues?: Record<string, unknown>;
	referenceLinks?: Record<string, string[]>;
	relationId: string;
	relationTypeRef: string;
	relationName: string;
	sourceInstanceId: string;
	targetInstanceId: string;
	sourceRef: string;
	batchId?: string;
}
export interface FactRelationGroup extends Omit<FactRelation, "relationId"> {
	groupId: string;
	relationId?: string;
	recordCount: number;
	recordIds: string[];
	recordPreview: FactRelation[];
}
export interface RelationRecordContext {
	temporalChanges?: import("../temporal/model").Change[];
	createRecord?: boolean;
	groupId?: string;
	relationTypeRef: string;
	sourceInstanceId: string;
	targetInstanceId: string;
}
export interface RelationRecordDetail extends FactRelation {
	warnings?: FactViolation[];
	recordId: string;
	revision: number;
	referenceValues: Record<string, FactSummary[]>;
}
export interface FactReference extends FactRelation {
	other: FactSummary;
}
/** One entry per relation group (relation type + directed source + directed target). */
export interface FactReferenceGroup extends Omit<FactRelation, "relationId"> {
	groupId: string;
	/** Present only when the group holds a single record. */
	relationId?: string;
	recordCount: number;
	recordIds: string[];
	recordPreview: FactRelation[];
	other: FactSummary;
}
export interface FactDetail extends FactSummary {
	warnings?: FactViolation[];
	propertyValues: Record<string, unknown>;
	referenceValues: Record<string, FactSummary[]>;
	outbound: FactReferenceGroup[];
	inbound: FactReferenceGroup[];
	revision: number;
}
export interface Revisioned {
	revision: number;
	instanceCount: number;
	relationCount: number;
}
export interface FactList extends Revisioned {
	items: FactSummary[];
	total: number;
	page: number;
	pageSize: number;
}
export interface FactGraph extends Revisioned {
	nodes: FactSummary[];
	edges: FactRelationGroup[];
	total: number;
	truncated: boolean;
}
export interface FactCatalog extends Revisioned {
	classificationNodeStats?: import("../classification/model").ClassificationStat[];
	classificationDimensions?: import("../classification/model").Dimension[];
	constraintMode?: ConstraintMode;
	types: (ObjectTypeDetail & { instanceCount: number; creationDisabled?: boolean })[];
	relations: RelationDetail[];
	domains: DomainDef[];
	lastCheck?: FactCheck;
}
export interface FactViolation {
	instanceKey?: string;
	fieldPath: string;
	rule: string;
	message: string;
	conflicts?: string[];
}
export interface FactError {
	code: string;
	message: string;
	details: FactViolation[];
	retryable: boolean;
}
export type RelationOp =
	| ({ op: "add"; relationTypeRef?: string; sourceInstanceId?: string; targetInstanceId: string } & Partial<CustomRelationDraft>)
	| { op: "remove"; relationId: string };
export interface FactEdit {
	temporalChanges?: import("../temporal/model").Change[];
	classifications?: Record<string, string[]>;
	displayName?: string;
	propertyValues?: Record<string, unknown>;
	unsetProperties?: string[];
	relationOps?: RelationOp[];
	deleteInstance?: boolean;
}
export interface FactCreate {
	temporalChanges?: import("../temporal/model").Change[];
	classifications?: Record<string, string[]>;
	objectTypeRef: string;
	displayName: string;
	propertyValues: Record<string, unknown>;
}
export interface FactImport {
	classificationLinkCount?: number;
	ignoredClassificationCount?: number;
	warnings?: FactViolation[];
	batchId: string;
	result: "ACCEPTED" | "REJECTED";
	instanceCount: number;
	relationCount: number;
	errors: FactViolation[];
	revision: number;
}
export interface FactCheck {
	pendingReview: string[];
	invalidRef: string[];
	checkedAt: string;
	checkedBy: string;
	checkedCount: number;
	revision: number;
}
export interface FactRecord {
	operationId: string;
	recordKind: "ACTIVITY_START" | "ACTIVITY_STEP" | "CLASSIFICATION" | "CONSTRAINT_MODE" | "RELATION_PROMOTE" | "IMPORT" | "IMPORT_REPLACE" | "PURGE" | "EDIT" | "INSTANCE_DELETE" | "INSTANCE_CREATE" | "RELATION_RECORD_CREATE" | "RELATION_RECORD_UPDATE" | "RELATION_RECORD_DELETE";
	operatedAt: string;
	operatedBy: string;
	batchId?: string;
	sourceRef?: string;
	instanceRef?: string;
	result?: string;
	instanceCount?: number;
	relationCount?: number;
	errorCount?: number;
	errorDigest?: FactViolation[];
	changeSummary?: FactEdit;
}
export type FactAttribute = AttributeDef;
