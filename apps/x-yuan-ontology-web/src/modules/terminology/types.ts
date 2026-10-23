export type DirectoryKind = "terms" | "vocabularies" | "domains";
export interface Term {
	id: string;
	name: string;
	definition: string;
	aliases: string[];
	domainIds: string[];
	vocabularyIds: string[];
}
export interface Vocabulary {
	id: string;
	name: string;
	description: string;
	termCount: number;
}
export interface Domain extends Vocabulary {
	code: string;
}
export interface Catalog {
	schemaVersion: number;
	revision: number;
	terms: Term[];
	vocabularies: Vocabulary[];
	domains: Domain[];
}
export interface Session {
	workspaceId: string;
	canView: boolean;
	canEdit: boolean;
	storageAvailable: boolean;
	storageMessage: string;
}
export interface Query {
	keyword: string;
	domainId: string;
	vocabularyId: string;
}
export interface EditorForm {
	name: string;
	definition: string;
	aliasText: string;
	domainIds: string[];
	vocabularyIds: string[];
	code: string;
	description: string;
}
export interface ApiFailure {
	code: string;
	message: string;
	field?: string;
}
