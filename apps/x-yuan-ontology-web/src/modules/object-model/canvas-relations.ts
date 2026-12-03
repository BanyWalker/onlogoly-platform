import { relationTargetIds, type GraphRelation } from "./types";

export type RelationDisplayMode = "auto" | "expanded" | "overview";

export interface RelationGroup {
	id: string;
	sourceType: string;
	targetType: string;
	relations: GraphRelation[];
}

export interface DisplayConnection extends RelationGroup {
	groupId: string;
	collapsed: boolean;
}

/** Direction is part of the key. Union targets contribute to each visible pair. */
export function groupCanvasRelations(relations: GraphRelation[], visibleIds: ReadonlySet<string>): RelationGroup[] {
	const groups = new Map<string, RelationGroup>();
	for (const relation of relations) {
		if (relation.status === "deprecated" || !visibleIds.has(relation.sourceType)) continue;
		for (const targetType of new Set(relationTargetIds(relation))) {
			if (!visibleIds.has(targetType)) continue;
			const id = JSON.stringify([relation.sourceType, targetType]);
			const group = groups.get(id) ?? { id, sourceType: relation.sourceType, targetType, relations: [] };
			if (!group.relations.some(item => item.id === relation.id)) group.relations.push(relation);
			groups.set(id, group);
		}
	}
	return [...groups.values()].sort((a, b) => a.id.localeCompare(b.id)).map(group => ({
		...group, relations: [...group.relations].sort((a, b) => a.id.localeCompare(b.id))
	}));
}

export function relationGroupCollapsed(group: RelationGroup, mode: RelationDisplayMode, overrides: Readonly<Record<string, boolean>> = {}) {
	if (group.relations.length < 2) return false;
	const expanded = overrides[group.id];
	return expanded === undefined ? mode === "overview" || mode === "auto" && group.relations.length >= 4 : !expanded;
}

/** Display connections reference original definitions; bundling never rewrites them. */
export function displayCanvasRelations(groups: RelationGroup[], mode: RelationDisplayMode, overrides: Readonly<Record<string, boolean>> = {}): DisplayConnection[] {
	return groups.flatMap<DisplayConnection>(group => {
		const collapsed = relationGroupCollapsed(group, mode, overrides);
		if (collapsed) return [{ ...group, id: `relation-group:${group.id}`, groupId: group.id, collapsed }];
		return group.relations.map(relation => ({
			...group,
			id: `relation:${encodeURIComponent(relation.id)}:${encodeURIComponent(group.targetType)}`,
			groupId: group.id, relations: [relation], collapsed
		}));
	});
}
