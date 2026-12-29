import { lineage } from "./exploration";
import { branchKey, branchRef, bundleBranches, inheritedBranches, type Branch, type BranchBundle, type Point } from "./topology";
import type { GraphBranchRef, GraphObject, GraphView } from "./types";

export type Density = "dynamic" | "story" | "full";
export type Inspection = { kind: "cross" | "object" | "loops"; id: string };

// Preserve graph branch identity. Filtering for display never mutates or removes a definition.
export function byDefinition(edges: Branch[]) {
	const groups = new Map<string, Branch[]>();
	for (const edge of edges) {
		const items = groups.get(edge.id);
		if (items) items.push(edge);
		else groups.set(edge.id, [edge]);
	}
	return Array.from(groups, ([id, items]) => ({ id, items, source: items[0].source, name: items[0].name }));
}

export function hasMainline(view: GraphView) {
	const ids = view.emphasis?.objectIds;
	if (ids !== undefined || view.emphasis?.branches || view.emphasis?.inheritedBranches) return !!ids?.length;
	return !!(view.emphasis?.relationIds?.length || view.paths?.some(p => p.steps.length));
}

// Resolve the same projected endpoints as the object inspector. Never add
// projections to the catalog, domain counts or the path search graph.
export function inheritedBetween(objects: GraphObject[], edges: Branch[], ids: ReadonlySet<string>) {
	const byId = new Map(objects.map(o => [o.id, o]));
	return [...ids].flatMap(id => {
		const parents = lineage(byId.get(id), byId).slice(1);
		if (!parents.length) return [];
		return inheritedBranches(edges, id, new Set(parents.map(o => o.id))).filter(e => ids.has(e.source) && ids.has(e.target));
	});
}

export function mainlineNodes(objectIds: string[], branches: GraphBranchRef[], inherited: GraphBranchRef[] = []) {
	const marked = new Set(objectIds);
	const included = (b: GraphBranchRef) => marked.has(b.sourceId) && marked.has(b.targetId);
	const projected = inherited.filter(included);
	return { objectIds, branches: branches.filter(included), ...(projected.length ? { inheritedBranches: projected } : {}) };
}

// Only older views need to resolve paths or relation IDs. An explicit empty
// branch list must stay empty even if the view still has saved paths.
export function mainlineSelection(edges: Branch[], view?: GraphView) {
	const { objectIds, branches, inheritedBranches, relationIds } = view?.emphasis ?? {};
	if (branches || inheritedBranches || objectIds?.length === 0)
		return mainlineNodes(objectIds ?? [], branches ?? [], inheritedBranches);
	const steps = view?.paths?.flatMap(p => p.steps) ?? [];
	const path = steps.map(s => edges.find(e => e.id === s.relationId && e.target === s.targetId));
	if (path.length && path.every((e): e is Branch => !!e)) {
		const nodes = new Set(path.flatMap(e => [e.source, e.target]));
		if (!objectIds || (objectIds.length === nodes.size && objectIds.every(id => nodes.has(id))))
			return mainlineNodes(objectIds ?? [...nodes], [...new Set(path)].map(branchRef));
	}
	const ids = new Set(relationIds);
	const selected = ids.size ? edges.filter(e => ids.has(e.id)) : [];
	return mainlineNodes(objectIds ?? [...new Set(selected.flatMap(e => [e.source, e.target]))], selected.map(branchRef));
}

export function toggleBranch(selection: ReturnType<typeof mainlineSelection>, edge: Branch) {
	const key = branchKey(edge);
	const { objectIds, branches, inheritedBranches = [] } = selection;
	const inherited = "declarations" in edge;
	const current = inherited ? inheritedBranches : branches;
	const next = current.filter(b => branchKey(b) !== key);
	if (next.length === current.length) next.push(branchRef(edge));
	return mainlineNodes(
		[...new Set([...objectIds, edge.source, edge.target])],
		inherited ? branches : next,
		inherited ? next : inheritedBranches
	);
}

// Resolve each view independently before filtering. Unioning the node sets first
// would promote unrelated edges between two different mainlines.
export function collectMainlines(edges: Branch[], views: GraphView[]) {
	const byObject = new Map<string, string[]>();
	const members = new Set<string>();
	const inherited = new Set<string>();
	for (const view of views) {
		if (!hasMainline(view)) continue;
		const selection = mainlineSelection(edges, view);
		for (const branch of selection.branches) members.add(branchKey(branch));
		for (const branch of selection.inheritedBranches ?? []) inherited.add(branchKey(branch));
		for (const id of selection.objectIds) {
			if (!byObject.has(id)) byObject.set(id, []);
			byObject.get(id)!.push(view.name);
		}
	}
	return { byObject, inherited, has: (edge: Branch) => ("declarations" in edge ? inherited : members).has(branchKey(edge)) };
}

// Test the routed geometry in layout units. Zoom and pan never change the selected lines.
const windowSize = 80;
const maxCrossings = 3;
const minSpacing = 6;
const overlapLength = 48;
type Segment = { horizontal: boolean; axis: number; start: number; end: number };
type Route = { edge: BranchBundle; points: Point[] };
type Candidate = { line: BranchBundle; path: Segment[]; needs: string[]; cost: number };

function segments(points: Point[]) {
	const result: Segment[] = [];
	for (let i = 1; i < points.length; i++) {
		const a = points[i - 1],
			b = points[i];
		const horizontal = a.y === b.y;
		const u = horizontal ? a.x : a.y,
			v = horizontal ? b.x : b.y;
		if (u !== v) result.push({ horizontal, axis: horizontal ? a.y : a.x, start: Math.min(u, v), end: Math.max(u, v) });
	}
	return result;
}

// Only nearby accepted tracks can block a candidate. Deduplicate long segments
// that span several cells, and exclude shared endpoints from crossing counts.
function trackIndex() {
	const cells = new Map<string, Segment[]>();
	function* keys(s: Segment, gap = 0) {
		const last = Math.floor(s.end / windowSize);
		for (let i = Math.floor(s.start / windowSize); i <= last; i++) {
			for (let j = Math.floor((s.axis - gap) / windowSize); j <= Math.floor((s.axis + gap) / windowSize); j++)
				yield s.horizontal ? i + "/" + j : j + "/" + i;
		}
	}
	function reserve(path: Segment[]) {
		for (const s of path) {
			for (const key of keys(s)) {
				const cell = cells.get(key);
				if (cell) cell.push(s);
				else cells.set(key, [s]);
			}
		}
	}
	function crowded(path: Segment[]) {
		const crossings: Point[] = [];
		for (const p of path) {
			const seen = new Set<Segment>();
			for (const key of keys(p, minSpacing)) {
				for (const q of cells.get(key) ?? []) {
					if (seen.has(q)) continue;
					seen.add(q);
					if (p.horizontal === q.horizontal) {
						if (Math.abs(p.axis - q.axis) < minSpacing && Math.min(p.end, q.end) - Math.max(p.start, q.start) >= overlapLength)
							return true;
					} else if (q.axis > p.start && q.axis < p.end && p.axis > q.start && p.axis < q.end) {
						crossings.push(p.horizontal ? { x: q.axis, y: p.axis } : { x: p.axis, y: q.axis });
					}
				}
			}
		}
		return (
			crossings.length > maxCrossings &&
			crossings.some(p => {
				let count = 0;
				for (const q of crossings) {
					if (Math.abs(p.x - q.x) < windowSize / 2 && Math.abs(p.y - q.y) < windowSize / 2 && ++count > maxCrossings) return true;
				}
				return false;
			})
		);
	}
	return { reserve, crowded };
}

// Restore a real route for each missing direction per object and domain pair.
// Favor short routes that cover several outstanding connections at once.
function restoreCoverage(folded: Set<Candidate>, covered: Set<string>) {
	while (folded.size) {
		let best: Candidate | undefined,
			score = Infinity;
		for (const candidate of folded) {
			const gaps = candidate.needs.reduce((n, key) => n + Number(!covered.has(key)), 0);
			if (gaps && candidate.cost / (gaps * gaps) < score) {
				best = candidate;
				score = candidate.cost / (gaps * gaps);
			}
		}
		if (!best) break;
		folded.delete(best);
		for (const key of best.needs) covered.add(key);
	}
}

export function displayBranches(
	edges: Branch[],
	density: Density,
	main: ReadonlySet<Branch>,
	domain: (id: string) => string,
	routes: Route[] = [],
	bundles = bundleBranches(edges)
) {
	if (density === "full") return edges;
	if (density === "story") return edges.filter(e => main.has(e));
	if (!routes.length) return edges;

	// A filtered bundle can contain just a subset of the full route's members.
	const points = new Map<Branch, Point[]>();
	for (const route of routes) for (const member of route.edge.members) points.set(member, route.points);
	const degree = new Map<string, number>();
	for (const { source, target } of bundles) {
		degree.set(source, (degree.get(source) ?? 0) + 1);
		if (target !== source) degree.set(target, (degree.get(target) ?? 0) + 1);
	}
	const tracks = trackIndex();
	const covered = new Set<string>();
	const deferred: Candidate[] = [];
	const loops: BranchBundle[] = [];
	for (const line of bundles) {
		const { source, target, members } = line;
		const from = domain(source),
			to = domain(target);
		const protectedLine = degree.get(source)! <= 2 || degree.get(target)! <= 2 || members.some(e => main.has(e));
		if (source === target) {
			if (!protectedLine) loops.push(line);
			continue;
		}
		const path = segments(points.get(members[0]) ?? []);
		const needs = from === to ? [] : ["out/" + source, "in/" + target, JSON.stringify([from, to])];
		if (!needs.length || protectedLine || !path.length) {
			tracks.reserve(path);
			for (const key of needs) covered.add(key);
			continue;
		}
		const cost = path.reduce((sum, s) => sum + s.end - s.start, 0) + 18 * (path.length - 1);
		deferred.push({ line, path, needs, cost });
	}
	// Short routes with few bends get first use of free space.
	deferred.sort(
		(a, b) => a.cost - b.cost || a.line.source.localeCompare(b.line.source) || a.line.target.localeCompare(b.line.target)
	);
	const folded = new Set<Candidate>();
	for (const candidate of deferred) {
		if (tracks.crowded(candidate.path)) folded.add(candidate);
		else {
			tracks.reserve(candidate.path);
			for (const key of candidate.needs) covered.add(key);
		}
	}
	restoreCoverage(folded, covered);
	if (!folded.size) return edges;
	const hidden = new Set<Branch>(),
		busy = new Set<string>();
	for (const { line } of folded) {
		busy.add(line.source);
		busy.add(line.target);
		for (const member of line.members) hidden.add(member);
	}
	for (const line of loops) if (busy.has(line.source)) for (const member of line.members) hidden.add(member);
	return edges.filter(e => !hidden.has(e));
}

export function inspectBranches(
	edges: Branch[],
	selection: Inspection,
	domain: (id: string) => string,
	peer?: string,
	relation?: string
) {
	const { kind, id } = selection;
	const byDomain = new Map<string, Branch[]>();
	const all: Branch[] = [];
	for (const e of edges) {
		const a = domain(e.source),
			b = domain(e.target);
		if (kind === "cross" && (a === b || (a !== id && b !== id))) continue;
		if (kind === "object" && e.source !== id && e.target !== id) continue;
		if (kind === "loops" && e.source !== e.target) continue;
		const other = kind === "cross" ? (a === id ? b : a) : kind === "object" && e.source === id ? b : a;
		const items = byDomain.get(other);
		if (items) items.push(e);
		else byDomain.set(other, [e]);
		all.push(e);
	}
	const peers = [...byDomain].map(([id, items]) => ({ id, count: items.length })).sort((a, b) => b.count - a.count);
	const selected = peer && byDomain.has(peer) ? peer : "";
	const scoped = selected ? (byDomain.get(selected) ?? all) : all;
	const groups = byDefinition(scoped);
	const group = groups.find(g => g.id === relation);
	return { all, peers, selected, scoped, groups, group, visible: group?.items ?? scoped };
}
