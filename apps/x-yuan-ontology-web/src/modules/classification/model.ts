export interface Requirement {
	kind: "attribute" | "relation";
	ref: string;
}
export interface Term {
	id: string;
	name: string;
	parentId: string;
	code: string;
	description?: string;
	linkedTypeRef?: string;
	requirements?: Requirement[];
}
export interface ClassificationStat {
	dimensionId: string;
	termId: string;
	owner: string;
	count: number;
	total: number;
	examples: string[];
	missingRules?: Record<string, number[]>;
}
export interface Dimension {
	id: string;
	objectTypeRef: string;
	objectTypeRefs?: string[];
	detachedTypeRefs?: string[];
	inheritedTypeRefs?: string[];
	branchRootsByType?: Record<string, string[]>;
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
	| { op: "restrict"; id: string; objectTypeRef: string; roots: string[] }
	| { op: "inherit"; ids: string[]; linked: boolean; objectTypeRef: string }
	| { op: "link"; ids: string[]; linked: boolean; objectTypeRef: string }
	| { op: "configure-and-bind"; id: string; dimension: Omit<Dimension, "links">; objectTypeRefs: string[] }
	| { op: "bindings"; id: string; objectTypeRefs: string[] }
	| { op: "bind-and-restrict"; id: string; objectTypeRefs: string[]; ranges: Record<string, string[]> }
	| { op: "configure" | "create"; id: string; dimension: Omit<Dimension, "links"> }
	| { op: "assign"; id: string; changes: Record<string, string[]> }
	| { op: "delete"; id: string };
export type TypeNode = { id: string; name: string; parentTypeId?: string; domainId?: string };
export function linkedCandidates(dim: Dimension, types: TypeNode[]) {
	const scope = new Set(directTypes(dim));
	if (!scope.size) return [];
	const children = new Map<string, string[]>();
	for (const type of types) {
		if (!type.parentTypeId) continue;
		const siblings = children.get(type.parentTypeId) ?? [];
		siblings.push(type.id);
		children.set(type.parentTypeId, siblings);
	}
	for (const id of scope) for (const child of children.get(id) ?? []) scope.add(child);
	return types.filter(t => scope.has(t.id));
}
export function directTypes(dim: Dimension) {
	if (dim.linked === false) return [];
	return dim.objectTypeRefs ?? (dim.objectTypeRef ? [dim.objectTypeRef] : []);
}
// Group by direct bindings only. Inheritance affects filtering, not the directory's owner.
export function groupDimensionsByScope(dimensions: Dimension[]) {
	const groups = new Map<string, { key: string; ids: string[]; items: Dimension[] }>();
	for (const dim of dimensions) {
		const ids = [...new Set(directTypes(dim))];
		const key = JSON.stringify([...ids].sort());
		let group = groups.get(key);
		if (!group) {
			group = { key, ids, items: [] };
			groups.set(key, group);
		}
		group.items.push(dim);
	}
	return [...groups.values()];
}
export function detachedTypes(dim: Dimension) {
	return dim.detachedTypeRefs ?? (dim.linked === false && dim.objectTypeRef ? [dim.objectTypeRef] : []);
}
export function applies(dim: Dimension, type: string) {
	return !!type && dim.linked !== false && (directTypes(dim).includes(type) || !!dim.inheritedTypeRefs?.includes(type));
}
export function typePath(types: TypeNode[], id: string) {
	const path: string[] = [];
	while (id && !path.includes(id)) {
		path.unshift(id);
		id = types.find(type => type.id === id)?.parentTypeId ?? "";
	}
	return path;
}
// A second direct binding starts a separate range, even below another bound type.
export function bindingPath(dim: Dimension, types: TypeNode[], id: string) {
	const path = typePath(types, id);
	const direct = directTypes(dim);
	const start = path.findLastIndex(type => direct.includes(type));
	return start < 0 ? [] : path.slice(start);
}
export function applicableTypes(dim: Dimension, types: TypeNode[], root = "") {
	return [...directTypes(dim), ...(dim.inheritedTypeRefs ?? [])].filter(
		id => applies(dim, id) && (!root || typePath(types, id).includes(root))
	);
}
// A directly bound descendant is included in statistics, but isn't affected by changes to its ancestor.
export function dependentTypes(dim: Dimension, types: TypeNode[], root: string) {
	return applicableTypes(dim, types).filter(id => bindingPath(dim, types, id).includes(root));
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
		const siblings = children.get(term.parentId ?? "") ?? [];
		siblings.push(term);
		children.set(term.parentId ?? "", siblings);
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

// A parent may aggregate descendants without turning them into business types.
export function projectsTerm(dir: Directory, termId: string, owner: string) {
	return !!owner && dir.byId.get(termId)?.linkedTypeRef === owner;
}

export function activeBusinessTerm(dir: Directory, types: TypeNode[], owner: string, term: string) {
	return (
		projectsTerm(dir, term, owner) &&
		applicableTypes(dir.dim, types, owner).some(id => businessChoices(dir, types, id, owner, term).length > 0)
	);
}

export function businessChoices(dir: Directory, types: TypeNode[], type: string, owner: string, term: string) {
	if (!projectsTerm(dir, term, owner) || !typePath(types, type).includes(owner)) return [];
	return choices(dir, types, type).filter(t => t.id === term || t.ancestors.includes(term));
}
export function effectiveRoots(dim: Dimension, types: TypeNode[], type: string) {
	if (!dim.branchRootsByType) return;
	for (const id of typePath(types, type).reverse()) {
		const roots = dim.branchRootsByType[id];
		if (Array.isArray(roots)) return roots;
		if (directTypes(dim).includes(id)) break;
	}
}
export function within(row: Directory["rows"][number], roots?: string[]) {
	return !roots || roots.some(id => row.id === id || row.ancestors.includes(id));
}
export function choices(dir: Directory, types: TypeNode[], type: string) {
	if (!applies(dir.dim, type)) return [];
	const roots = effectiveRoots(dir.dim, types, type);
	return dir.rows.filter(row => (!dir.dim.leaf || !row.branch) && within(row, roots));
}
export function predicate(dirs: Directory[], selection: Facets, omit = "") {
	const active = dirs.filter(({ dim }) => dim.id !== omit && selection[dim.id]?.length);
	return (node: { instanceId: string; objectTypeRef: string }) =>
		active.every(d => applies(d.dim, node.objectTypeRef) && d.matches(node.instanceId, selection[d.dim.id]!));
}

// Only keep filters still valid in the current version of the catalog.
export function restoreFacets(raw: unknown, dirs: Directory[]): Facets {
	if (typeof raw !== "string") return {};
	try {
		const saved = JSON.parse(raw);
		return Object.fromEntries(
			dirs.flatMap(dir => {
				const items = saved?.[dir.dim.id];
				if (!Array.isArray(items)) return [];
				const ids = [...new Set(items.filter(id => id === missing || dir.byId.has(id)))];
				return ids.length ? [[dir.dim.id, ids]] : [];
			})
		);
	} catch {
		return {};
	}
}
