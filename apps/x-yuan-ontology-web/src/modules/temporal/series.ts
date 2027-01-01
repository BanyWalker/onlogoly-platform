import type { Library, Values } from "./model";

export interface SeriesBinding {
	id: string;
	typeId: string;
	metricId: string;
	metricVersion: string;
	name: string;
	planId: string;
	unit: string;
	target: "object" | "relation";
	readOnly: boolean;
}
export interface Owner {
	name: string;
	type: string;
	source?: string;
	target?: string;
	refs?: Record<string, string[]>;
	links?: Record<string, string[]>;
}
export interface Reading {
	id: string;
	legacyId?: string;
	previousId?: string;
	ownerId: string;
	subjectId: string;
	metricId: string;
	bindingId: string;
	planId: string;
	unit: { name: string; currency?: string; rawText?: string };
	series: string;
	revision: string;
	times: Values;
	value: string;
	sourceIds?: string[];
	scopeIds?: string[];
	disclosedBy?: string[];
	venueIds?: string[];
	route?: string;
	assessment?: string;
	rowId?: string;
	calculation?: { inputs: Record<string, string>; methodVersion?: string; computed?: string };
	dimensions?: Record<string, string>;
	provenance?: { locator: string; label?: string; recordedAt?: string };
}
export interface SeriesDirectory {
	revision: number;
	temporal: Library & {
		seriesBindings?: SeriesBinding[];
		seriesRules?: {
			types: { sourceIds: string[]; scopeIds: string[]; disclosedBy: string[]; venueIds: string[] };
			timeKeys: Record<string, string[]>;
		};
		recordFields?: Record<string, Record<string, { name: string; owned?: boolean; max?: number; bindingIds?: string[] }>>;
		dateMappings?: Record<string, { sourceField?: string; sharedEvidence?: boolean }>;
	};
	owners: Record<string, Owner>;
	entries: Reading[];
}
