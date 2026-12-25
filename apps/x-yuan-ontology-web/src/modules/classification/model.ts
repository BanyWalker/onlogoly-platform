export interface Term {
	id: string;
	name: string;
	parentId: string;
	code: string;
}
export interface Dimension {
	id: string;
	objectTypeRef: string;
	inheritedTypeRefs?: string[];
	name: string;
	multi: boolean;
	leaf: boolean;
	filter: boolean;
	summary: boolean;
	linked: boolean;
	terms: Term[];
	links: Record<string, string[]>;
}
export type Change =
	| { op: "inherit"; ids: string[]; linked: boolean; objectTypeRef: string }
	| { op: "link"; ids: string[]; linked: boolean; objectTypeRef?: string }
	| { op: "configure" | "create"; id: string; dimension: Omit<Dimension, "links"> }
	| { op: "assign"; id: string; changes: Record<string, string[]> }
	| { op: "delete"; id: string };
export type TypeNode = { id: string; name: string; parentTypeId?: string };
export function applies(dim: Dimension, type: string) {
	return !!type && dim.linked !== false && (dim.objectTypeRef === type || !!dim.inheritedTypeRefs?.includes(type));
}
export function typePath(types: TypeNode[], id: string) {
	const path: string[] = [];
	while (id && !path.includes(id)) {
		path.unshift(id);
		id = types.find(type => type.id === id)?.parentTypeId ?? "";
	}
	return path;
}
export function applicableTypes(dim: Dimension, types: TypeNode[], root = dim.objectTypeRef) {
	return [dim.objectTypeRef, ...(dim.inheritedTypeRefs ?? [])].filter(
		id => applies(dim, id) && (id === root || typePath(types, id).includes(root))
	);
}
export function dimensionLabel(dim: Dimension, dimensions: Dimension[]) {
	return dimensions.some(other => other.id !== dim.id && other.name === dim.name) ? dim.name + " · " + dim.id : dim.name;
}
export function filterScope(dirs: Directory[], types: TypeNode[], type: string, children: boolean, dimensionId = "") {
	const scope = new Set([type]);
	if (children) {
		for (const { dim } of dirs) {
			if (dimensionId && dim.id !== dimensionId) continue;
			for (const id of applicableTypes(dim, types, type)) scope.add(id);
		}
	}
	return scope;
}
export type Facets = Record<string, string[]>;
export const missing = ":missing";
export function newId() {
	return "c" + Array.from(crypto.getRandomValues(new Uint32Array(4)), n => n.toString(16).padStart(8, "0")).join("");
}
export function fromLines(input: string) {
	const terms: Term[] = [];
	const byPath = new Map<string, string>();
	for (const line of input.split(/\r?\n/)) {
		if (!line.trim()) continue;
		let parentId = "";
		for (const part of line.split("/")) {
			const name = part.trim();
			if (!name) throw new Error("分类路径各层的名称不能为空");
			const key = parentId + "/" + name;
			if (!byPath.has(key)) {
				const id = newId();
				terms.push({ name, id, parentId, code: "" });
				byPath.set(key, id);
			}
			parentId = byPath.get(key)!;
		}
	}
	return terms;
}
export function tree(dim: Dimension) {
	const children = new Map<string, Term[]>();
	for (const term of dim.terms) {
		const siblings = children.get(term.parentId) ?? [];
		siblings.push(term);
		children.set(term.parentId, siblings);
	}
	const rows: (Term & { path: string; ancestors: string[]; branch: boolean; search: string })[] = [];
	function visit(parentId: string, names: string[], ids: string[]) {
		for (const t of children.get(parentId) ?? []) {
			const path = [...names, t.name].join(" / ");
			rows.push({ ...t, path, ancestors: ids, branch: children.has(t.id), search: (path + " " + t.code).toLowerCase() });
			visit(t.id, [...names, t.name], [...ids, t.id]);
		}
	}
	visit("", [], []);
	const byId = new Map(rows.map(row => [row.id, row]));
	function membership(id: string) {
		const selected = dim.links[id] ?? [];
		if (!selected.length) return new Set([missing]);
		const all = new Set(selected);
		for (const key of selected) for (const parent of byId.get(key)?.ancestors ?? []) all.add(parent);
		return all;
	}
	function matches(id: string, filter: string[]) {
		if (!filter.length) return true;
		const all = membership(id);
		return filter.some(key => all.has(key));
	}
	function counts(nodes: { instanceId: string; objectTypeRef?: string }[]) {
		const numbers = new Map<string, number>();
		const seen = new Set<string>();
		for (const node of nodes) {
			if ((node.objectTypeRef && !applies(dim, node.objectTypeRef)) || seen.has(node.instanceId)) continue;
			seen.add(node.instanceId);
			for (const key of membership(node.instanceId)) numbers.set(key, (numbers.get(key) ?? 0) + 1);
		}
		return numbers;
	}
	function visible(q: string, closed: Set<string>) {
		const query = q.trim().toLowerCase();
		if (!query) return rows.filter(t => !t.ancestors.some(a => closed.has(a)));
		const shown = new Set(rows.filter(row => row.search.includes(query)).flatMap(t => [t.id, ...t.ancestors]));
		return rows.filter(t => shown.has(t.id));
	}
	return { dim, rows, byId, matches, counts, visible };
}
export type Directory = ReturnType<typeof tree>;
export function predicate(dirs: Directory[], selection: Facets, omit = "") {
	const active = dirs.filter(({ dim }) => dim.id !== omit && selection[dim.id]?.length);
	return (node: { instanceId: string; objectTypeRef: string }) =>
		active.every(d => applies(d.dim, node.objectTypeRef) && d.matches(node.instanceId, selection[d.dim.id]!));
}
