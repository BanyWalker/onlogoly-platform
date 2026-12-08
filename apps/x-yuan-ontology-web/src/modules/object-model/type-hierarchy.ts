import { relationTargetIds, type GraphObject, type GraphRelation } from "./types";

export function isSubtype(objects: GraphObject[], actual: string, expected: string): boolean {
	const visited = new Set<string>();
	for (let id = actual; id && !visited.has(id); id = objects.find(type => type.id === id)?.parentTypeId ?? "") {
		if (id === expected) return true;
		visited.add(id);
	}
	return false;
}

export interface TypeTreeNode {
	id: string;
	label: string;
	children: TypeTreeNode[];
}
export function typeTree(objects: GraphObject[]): TypeTreeNode[] {
	const nodes = new Map(
		objects.map(type => [
			type.id,
			{
				id: type.id,
				label: `${type.name}${type.isAbstract ? " · 抽象" : ""}${type.lifecycle === "RETIRED" ? " · 停用" : ""}`,
				children: []
			} as TypeTreeNode
		])
	);
	const roots: TypeTreeNode[] = [];
	for (const type of objects) {
		const node = nodes.get(type.id)!;
		const parent = type.parentTypeId ? nodes.get(type.parentTypeId) : undefined;
		if (parent && !isSubtype(objects, type.parentTypeId!, type.id)) parent.children.push(node);
		else roots.push(node);
	}
	function depth(node: TypeTreeNode): number {
		return node.children.length ? 1 + Math.max(...node.children.map(depth)) : 1;
	}
	function sort(nodes: TypeTreeNode[]) {
		for (const node of nodes) sort(node.children);
		nodes.sort((a, b) => depth(b) - depth(a) || b.children.length - a.children.length);
	}
	sort(roots);
	return roots;
}

/** A presentation projection: relation IDs and definitions remain unchanged. */
export function concreteRelations(objects: GraphObject[], relations: GraphRelation[]): GraphRelation[] {
	const concrete = objects.filter(type => !type.isAbstract);
	return relations.flatMap(relation => {
		const sources = concrete.filter(type => isSubtype(objects, type.id, relation.sourceType));
		const targets = concrete
			.filter(type => relationTargetIds(relation).some(expected => isSubtype(objects, type.id, expected)))
			.map(type => type.id);
		return targets.length ? sources.map(source => ({ ...relation, sourceType: source.id, targetType: targets })) : [];
	});
}

export const TYPE_NODE_WIDTH = 220;
export interface HierarchyNode extends GraphObject {
	x: number;
	y: number;
	height: number;
}

/** Layout uses subtree bounds so wrapped labels and separate families cannot overlap. */
export function typeHierarchyLayout(objects: GraphObject[]) {
	interface Branch {
		type: GraphObject;
		height: number;
		span: number;
		children: Branch[];
	}
	const visited = new Set<string>();
	const nodes: HierarchyNode[] = [];
	function lines(value: string, fontSize: number) {
		const length = Array.from(value).reduce((sum, char) => sum + (char.charCodeAt(0) > 255 ? fontSize : fontSize * 0.6), 0);
		return Math.max(1, Math.ceil(length / (TYPE_NODE_WIDTH - 26)));
	}
	function branch(type: GraphObject): Branch {
		visited.add(type.id);
		const children = objects.filter(item => item.parentTypeId === type.id && !visited.has(item.id)).map(branch);
		const height = 88 + (lines(type.name, 13) - 1) * 18 + (lines(type.id, 10) - 1) * 14;
		const span = Math.max(height, children.reduce((sum, child) => sum + child.span, 0) + Math.max(0, children.length - 1) * 24);
		return { type, height, span, children };
	}
	const roots = objects.filter(type => !objects.some(item => item.id === type.parentTypeId));
	roots.sort(
		(left, right) =>
			Number(objects.some(type => type.parentTypeId === right.id)) - Number(objects.some(type => type.parentTypeId === left.id))
	);
	const branches = roots.filter(type => !visited.has(type.id)).map(branch);
	for (const type of objects) if (!visited.has(type.id)) branches.push(branch(type));
	function place(item: Branch, top: number, depth: number) {
		nodes.push({ ...item.type, x: 24 + depth * 284, y: top + (item.span - item.height) / 2, height: item.height });
		const childSpan = item.children.reduce((sum, child) => sum + child.span, 0) + Math.max(0, item.children.length - 1) * 24;
		let next = top + (item.span - childSpan) / 2;
		for (const child of item.children) {
			place(child, next, depth + 1);
			next += child.span + 24;
		}
	}
	let top = 24;
	for (const item of branches) {
		place(item, top, 0);
		top += item.span + 36;
	}
	const edges = nodes.flatMap(node => {
		const parent = nodes.find(item => item.id === node.parentTypeId);
		if (!parent) return [];
		const childY = node.y + node.height / 2,
			parentY = parent.y + parent.height / 2;
		return [
			{
				id: node.id,
				path: `M ${node.x} ${childY} L ${parent.x + TYPE_NODE_WIDTH} ${parentY}`
			}
		];
	});
	return { nodes, edges, width: Math.max(480, ...nodes.map(node => node.x + TYPE_NODE_WIDTH + 24)), height: Math.max(240, top) };
}
