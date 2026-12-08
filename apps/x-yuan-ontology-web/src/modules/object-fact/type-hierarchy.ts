import type { FactTypeItem } from "./types";

type TypeIdentity = Pick<FactTypeItem, "id" | "parentTypeId" | "isAbstract">;

/** Includes the root itself; guards invalid legacy inheritance cycles. */
export function factTypeFamily(types: TypeIdentity[], rootId: string): string[] {
	const index = new Map(types.map(type => [type.id, type]));
	return types
		.filter(type => {
			const visited = new Set<string>();
			for (let id = type.id; id && !visited.has(id); id = index.get(id)?.parentTypeId ?? "") {
				if (id === rootId) return true;
				visited.add(id);
			}
			return false;
		})
		.map(type => type.id);
}

/** An abstract selection always represents the full branch of real instances. */
export function factTypeFilter(types: TypeIdentity[], selected: string[]): string[] {
	const index = new Map(types.map(type => [type.id, type]));
	return [...new Set(selected.flatMap(id => (index.get(id)?.isAbstract ? factTypeFamily(types, id) : [id])))];
}

export interface FactTypeBranch {
	type: FactTypeItem;
	children: FactTypeBranch[];
}

export function factTypeTree(types: FactTypeItem[]): FactTypeBranch[] {
	const nodes = new Map(types.map(type => [type.id, { type, children: [] } as FactTypeBranch]));
	const roots: FactTypeBranch[] = [];
	for (const type of types) {
		const node = nodes.get(type.id)!;
		const parent = type.parentTypeId ? nodes.get(type.parentTypeId) : undefined;
		if (parent && !factTypeFamily(types, type.id).includes(parent.type.id)) parent.children.push(node);
		else roots.push(node);
	}
	return roots;
}
