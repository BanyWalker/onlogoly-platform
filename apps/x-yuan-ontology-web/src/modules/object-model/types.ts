/**
 * 对象建模 TS 类型（单一类型源，对齐 TDD-OM-002 §5 JSON 结构与 §9 API 契约）。
 */

export type DataType = "String" | "Integer" | "Decimal" | "Boolean" | "DateTime" | "Reference" | "Enumeration";

export type CompositionKind = "Association" | "Aggregation" | "Composition";

export type NullMeaning = "UNKNOWN" | "NOT_PROVIDED" | "NOT_APPLICABLE";

export const DATA_TYPES: DataType[] = ["String", "Decimal", "Boolean", "DateTime", "Reference", "Enumeration"];

export const COMPOSITION_KINDS: CompositionKind[] = ["Association", "Aggregation", "Composition"];

export const NULL_MEANINGS: NullMeaning[] = ["UNKNOWN", "NOT_PROVIDED", "NOT_APPLICABLE"];

export interface Cardinality {
	min: number;
	max: number | "N";
}

export interface DomainDef {
	domainId: string;
	name: string;
	code?: string;
	terminologyDomainId?: string;
	description?: string | null;
	ownerRole?: string;
	color?: string;
	objectCount?: number;
}

export type AllowedValue = string | {
	code: string;
	label?: string;
	name?: string;
	meaning?: string;
	deprecated?: boolean;
	replacedBy?: string | null;
};

export interface AttributeDef {
	timeZonePolicy?: "DATE_ONLY" | "OFFSET_REQUIRED" | "LEGACY" | null;
	fieldReference?: { scope: "ANY" | "SOURCE" | "TARGET"; dataTypes: DataType[] };
	textFormat?: "singleline" | "multiline";
	displayAsName?: boolean;
	originTypeId?: string;
	inherited?: boolean;
	id: string;
	name: string;
	dataType: DataType;
	unit?: string | null;
	allowedValues?: AllowedValue[];
	defaultValue?: unknown;
	required: boolean;
	nullable: boolean;
	nullMeaning?: NullMeaning | null;
	cardinality: Cardinality;
	referenceTarget?: string[];
	relationRef?: string | null;
	derivedFrom?: { sources: string[]; note?: string } | null;
	readOnlyNature?: string | null;
	valueSemantics?: string | null;
	termRefs?: string[];
}

export function isInstanceReference(attribute: AttributeDef) {
	return attribute.dataType === "Reference" && !attribute.fieldReference;
}

export interface IdentitySpec {
	attributes: string[];
	mode: "SINGLE" | "COMPOSITE";
	uniqueScope?: string | null;
	source?: string | null;
	missingMeaning?: string | null;
}

export type ActionServiceType = "API" | "MCP" | "FUNCTION";

export interface ActionServiceOption {
	id: string;
	name: string;
	type: ActionServiceType;
	description?: string;
	detail?: string;
}

export interface ObjectAction {
	id: string;
	name: string;
	serviceType: ActionServiceType;
	serviceId: string;
	serviceName: string;
	description?: string;
	detail?: string;
}

export interface StaticConstraint {
	id: string;
	constraintType: "Static" | "RuleReference";
	location?: string | null;
	declaration?: Record<string, unknown> | null;
	ruleRef?: string | null;
	termRefs?: string[];
}

export interface ObjectTypeDetail {
	categoryIds?: string[];
	packageId?: string;
	isAbstract?: boolean;
	parentTypeId?: string;
	lifecycle?: "ACTIVE" | "RETIRED";
	effective?: EffectiveTypeSchema;
	id: string;
	name: string;
	definition: string;
	scope?: string | null;
	boundary?: { includes?: string | null; excludes?: string | null } | null;
	domainId: string;
	identitySpec: IdentitySpec;
	actions?: ObjectAction[];
	attributes: AttributeDef[];
	staticConstraints: StaticConstraint[];
	termRefs: string[];
	graph?: { x: number; y: number };
	completeness: "draft" | "complete";
	status: "active" | "deprecated";
	revision: number;
	changeReason?: string | null;
	owner?: string;
	source?: string[];
	createdBy?: string;
	createdAt?: string;
	updatedBy?: string;
	updatedAt?: string;
}

export interface WholePart {
	wholeEnd: string;
	partEnd: string;
	partIndependent: boolean;
}

export interface RelationAnnotation {
	layerName?: string;
	label?: string;
	showLabel?: boolean;
}

export interface RelationDetail {
	packageId?: string;
	recordSchema?: { attributes: AttributeDef[]; identitySpec?: IdentitySpec };
	recordPolicy?: { maxRecordsPerPair: number | "N" };
	id: string;
	name: string;
	definition?: string | null;
	sourceType: string;
	targetType: string | string[];
	sourceCardinality: Cardinality;
	targetCardinality: Cardinality;
	inverse?: string | null;
	direction?: string;
	compositionKind: CompositionKind;
	wholePart?: WholePart | null;
	condition?: string | null;
	temporalValidity?: string | null;
	termRefs?: string[];
	annotation?: RelationAnnotation | null;
	status: "active" | "deprecated";
	revision: number;
	changeReason?: string | null;
}

export interface GraphObject {
	packageId?: string;
	categoryIds?: string[];
	attributeNames?: string[];
	definition?: string;
	isAbstract?: boolean;
	parentTypeId?: string;
	lifecycle?: "ACTIVE" | "RETIRED";
	id: string;
	name: string;
	displayCode?: string;
	tooltip?: string;
	color?: string;
	badgeLabel?: string;
	markLabel?: string;
	domainId: string;
	identityAttrNames: string[];
	attributeCount?: number;
	completeness: "draft" | "complete";
	status: "active" | "deprecated";
	revision: number;
	layout: { x: number; y: number };
}

export interface GraphRelation {
	branches?: { targetType: string; crossDomain?: boolean }[];
	modelStatus?: "STANDARD" | "DEVIATION" | "CUSTOM";
	attributeNames?: string[];
	packageId?: string;
	attributeCount?: number;
	tooltip?: string;
	id: string;
	showCardinality?: boolean;
	name: string;
	definition?: string | null;
	sourceType: string;
	targetType: string | string[];
	sourceCardinality: Cardinality;
	targetCardinality: Cardinality;
	compositionKind: CompositionKind;
	inverse?: string;
	annotation?: RelationAnnotation | null;
	status: "active" | "deprecated";
	revision: number;
}

export interface GraphStyle {
	id: string;
	iconKey?: string;
	colorKey?: string;
}

export interface GraphBranchRef {
	sourceId: string;
	relationId: string;
	targetId: string;
}

export interface GraphView {
	id: string;
	name: string;
	emphasis?: {
		objectIds?: string[];
		branches?: GraphBranchRef[];
		inheritedBranches?: GraphBranchRef[];
		relationIds?: string[];
	};
	groups?: { id: string; name: string; objectIds: string[] }[];
	paths?: { id: string; name: string; steps: { relationId: string; targetId: string }[] }[];
}

export interface GraphPackage {
	id: string;
	name: string;
	version: string;
	domains: { id: string; domainId: string }[];
	categories: { id: string; name: string; parentId?: string }[];
	appearance?: { domainDefaults?: GraphStyle[]; objectOverrides?: GraphStyle[] };
	views?: GraphView[];
}

export interface PackagePreview {
	removals: { kind: string; ownerId: string; id: string; name: string }[];
	id: string;
	name: string;
	version: string;
	previewToken: string;
	bindings: { id: string; domainId: string; name: string; code: string; create: boolean }[];
	added: string[];
	changed: string[];
	warnings: string[];
	metadataChanged: boolean;
	objectCount: number;
	relationCount: number;
	branchCount: number;
	attributeCount: number;
	categoryCount: number;
	styleCount: number;
	viewCount: number;
}

export type Presentation = Pick<GraphPackage, "appearance" | "views">;

export interface GraphData {
	workspacePresentation?: Presentation;
	modelVersion?: number;
	packages?: GraphPackage[];
	layoutRevision: number;
	domains: DomainDef[];
	objects: GraphObject[];
	relations: GraphRelation[];
}

export interface EffectiveTypeSchema {
	typeId: string;
	parentTypeId: string;
	ancestorIds: string[];
	depth: number;
	attributes: AttributeDef[];
	identitySpec: IdentitySpec;
	identityFamilyRef: string;
	relations: (RelationDetail & { inherited?: boolean })[];
}

export interface DeletionPreview {
	id: string;
	revision: number;
	canDelete: boolean;
	canDeprecate: boolean;
	blockers: { kind: string; id: string; name: string }[];
}

export interface ApiError {
	code: string;
	message: string;
	details: { field: string; value: string | null; elementId: string | null }[];
	retryable: boolean;
}

/** Same defaults as the create API and the model package importer. */
export function newRelationBounds(): Pick<RelationDetail, "sourceCardinality" | "targetCardinality"> {
	return { sourceCardinality: { min: 0, max: "N" }, targetCardinality: { min: 0, max: 1 } };
}

export function cardinalityText(cardinality: Cardinality | undefined): string {
	if (!cardinality) {
		return "";
	}
	return `${cardinality.min}..${cardinality.max}`;
}

/** How many targets a single source may reference along this forward relation. */
export function relationCardinalityText(relation: Pick<RelationDetail, "sourceCardinality">): string {
	return cardinalityText(relation.sourceCardinality);
}

export function cardinalityQuantity(cardinality: Cardinality | undefined): string {
	if (!cardinality) return "数量未设置";
	const { min, max } = cardinality;
	if (min === max) return `${min} 个`;
	if (max === "N") return min <= 1 ? `${min} 个或多个` : `至少 ${min} 个`;
	if (min === 0) return `至多 ${max} 个`;
	return `${min}～${max} 个`;
}

export function relationTargetIds(relation: GraphRelation | RelationDetail): string[] {
	return Array.isArray(relation.targetType) ? relation.targetType : [relation.targetType];
}
