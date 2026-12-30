import { countRecords, matchesNode, neighborhood, otherEnd, type FactIndex, type Neighborhood } from "./network.ts";
import type { FactSummary, FactRelationGroup } from "./types";

export const hopText = (i: number) =>
	i === 0 ? "全部" : i === 1 ? "直接" : (["", "", "两", "三", "四", "五", "六", "七", "八", "九", "十"][i] || String(i)) + "跳";
export const unique = <T>(items: T[]) => [...new Set(items)];
export const ends = (e: FactRelationGroup) => [e.sourceInstanceId, e.targetInstanceId];
export function subset(
	nodes: FactSummary[],
	edges: FactRelationGroup[],
	focus = "",
	via = new Map<string, FactRelationGroup>()
): Neighborhood {
	return { nodes, edges, focus, via, boundary: 0, records: countRecords(edges) };
}
export function inventory(index: FactIndex) {
	const nodes = [...index.nodes.values()];
	const full = subset(
		nodes,
		nodes.flatMap(n => index.adjacent.get(n.instanceId)?.filter(e => e.sourceInstanceId === n.instanceId) ?? [])
	);
	const seen = new Set<string>(),
		parts: Neighborhood[] = [],
		isolated: FactSummary[] = [];
	for (const n of nodes) {
		if (seen.has(n.instanceId)) continue;
		if (!index.adjacent.get(n.instanceId)?.length) {
			isolated.push(n);
			continue;
		}
		const part = neighborhood(index, n.instanceId, "connected");
		for (const m of part.nodes) seen.add(m.instanceId);
		parts.push(part);
	}
	parts.sort((a, b) => b.nodes.length - a.nodes.length);
	const main = parts[0];
	if (!main) return { full, main: full, others: [], isolated: [] };
	// Preserve catalogue order across overview and distribution.
	const ids = new Set(main.nodes.map(n => n.instanceId));
	return {
		full,
		main: subset(
			nodes.filter(n => ids.has(n.instanceId)),
			main.edges
		),
		others: parts.slice(1),
		isolated
	};
}
export function traverse(index: FactIndex, focus: string) {
	const full = neighborhood(index, focus, "connected");
	const dist = new Map<string, number>(),
		layers: FactSummary[][] = [];
	const weights = new Map<string, number>();
	const totals = new Map<string, number>();
	for (const n of full.nodes) totals.set(n.objectTypeRef, (totals.get(n.objectTypeRef) ?? 0) + 1);
	for (const n of full.nodes) {
		const id = n.instanceId,
			parent = full.via.get(id);
		const depth = parent ? dist.get(otherEnd(parent, id))! + 1 : 0;
		dist.set(id, depth);
		(layers[depth] ??= []).push(n);
		const adj = index.adjacent.get(id) ?? [];
		// Dense, repetitive types should not crowd every other type out of the label budget.
		weights.set(
			id,
			new Set(adj.map(e => e.relationName)).size + Math.log1p(adj.length) / 10 - Math.log1p(totals.get(n.objectTypeRef)!)
		);
	}
	for (const level of layers) level.sort((a, b) => weights.get(b.instanceId)! - weights.get(a.instanceId)!);
	return { full, dist, layers };
}
export function within(walk: ReturnType<typeof traverse>, depth: number) {
	const { full, layers, dist } = walk;
	if (!depth || depth >= layers.length - 1) return { net: full, layers };
	const nodes = full.nodes.filter(n => dist.get(n.instanceId)! <= depth);
	const ids = new Set(nodes.map(n => n.instanceId));
	const edges = full.edges.filter(e => ids.has(e.sourceInstanceId) && ids.has(e.targetInstanceId));
	const via = new Map([...full.via].filter(([id]) => ids.has(id)));
	return { net: subset(nodes, edges, full.focus, via), layers: layers.slice(0, depth + 1) };
}
export interface DirectFilter {
	direction: string;
	name: string;
	search: string;
	branch: string;
	depth: number;
	page: number;
}
export function neighbors(index: FactIndex, focus: string, filter: DirectFilter) {
	const { direction, name, branch, depth, page } = filter,
		term = filter.search.trim().toLowerCase();
	const base = (index.adjacent.get(focus) ?? []).filter(
		e => direction === "all" || (direction === "in" ? e.targetInstanceId : e.sourceInstanceId) === focus
	);
	const names = unique(base.map(e => e.relationName));
	const matches = base.filter(e => (!name || e.relationName === name) && matchesNode(index.nodes.get(otherEnd(e, focus))!, term));
	const frequency = new Map<string, number>();
	for (const e of matches) frequency.set(e.relationName, (frequency.get(e.relationName) ?? 0) + 1);
	matches.sort((a, b) => frequency.get(a.relationName)! - frequency.get(b.relationName)!);
	const direct = unique(matches.map(e => otherEnd(e, focus))).filter(id => id !== focus);
	const parents = new Map<string, string>(),
		seen = new Set([focus, ...direct]);
	if (depth === 2 || branch) {
		for (const id of branch ? [branch] : direct) {
			for (const e of index.adjacent.get(id) ?? []) {
				const next = otherEnd(e, id);
				if (!seen.has(next) && !parents.has(next)) parents.set(next, id);
			}
		}
	}
	const reached = branch ? [...parents.keys()] : [...direct, ...parents.keys()];
	const size = reached.length <= 8 ? 8 : parents.size ? 4 : 6;
	const batch = reached.slice(page * size, (page + 1) * size);
	const ids = new Set([
		focus,
		...(branch ? [branch] : []),
		...batch.flatMap(id => (parents.has(id) ? [parents.get(id)!] : [])),
		...batch
	]);
	const nodes = [...ids].map(id => index.nodes.get(id)!);
	const allowed = new Set(matches);
	const filtered = direction !== "all" || !!name || !!term;
	const edges = nodes.flatMap(n =>
		(index.adjacent.get(n.instanceId) ?? []).filter(
			e =>
				e.sourceInstanceId === n.instanceId &&
				ids.has(e.targetInstanceId) &&
				(!filtered || allowed.has(e) || ((depth === 2 || branch) && !ends(e).includes(focus)))
		)
	);
	return { nodes, edges, names, total: reached.length, direct: countRecords(matches), size };
}
// The card layout accommodates a center and up to eight surrounding cards.
// Keep the current page intact while all selections are already in view.
export const CARD_NEIGHBORS = 8;
export function includeSelected(
	index: FactIndex,
	focus: string,
	ids: string[],
	edges: FactRelationGroup[],
	selected: string[],
	page: number,
	direction: string,
	name: string
) {
	if (selected.every(id => ids.includes(id))) return { ids, edges, pages: 0 };
	const pages = Math.ceil(selected.length / CARD_NEIGHBORS);
	const first = Math.min(page, pages - 1) * CARD_NEIGHBORS;
	const visible = new Set([focus, ...selected.slice(first, first + CARD_NEIGHBORS)]);
	if (pages === 1) {
		for (const id of ids) {
			if (visible.size >= Math.min(ids.length, CARD_NEIGHBORS + 1)) break;
			visible.add(id);
		}
	}
	const kept = edges.filter(e => visible.has(e.sourceInstanceId) && visible.has(e.targetInstanceId));
	const included = new Set(kept);
	for (const id of visible) {
		for (const e of index.adjacent.get(id) ?? []) {
			if (e.sourceInstanceId !== id || !visible.has(e.targetInstanceId) || included.has(e)) continue;
			if (name && e.relationName !== name) continue;
			if (direction !== "all" && (direction === "in" ? e.targetInstanceId : id) !== focus) continue;
			kept.push(e);
		}
	}
	return { ids: [...visible], edges: kept, pages };
}

export function pairPages(edges: FactRelationGroup[]) {
	const pages: FactRelationGroup[][] = [];
	let ids = new Set<string>();
	for (const edge of edges) {
		const next = new Set([...ids, ...ends(edge)]);
		if (!pages.length || next.size > 8) {
			pages.push([]);
			ids = new Set(ends(edge));
		} else ids = next;
		pages.at(-1)!.push(edge);
	}
	return pages;
}
export interface Evidence {
	refs: Map<string, string[]>;
	citedBy: Map<string, string[]>;
	usedBy: Map<string, FactRelationGroup[]>;
	labels: Map<string, string>;
	codes: Map<string, string>;
	terms: Map<string, string[]>;
}
export function references(index: FactIndex, data: Record<string, unknown>): Evidence {
	const refs = new Map<string, string[]>(),
		citedBy = new Map<string, string[]>(),
		usedBy = new Map<string, FactRelationGroup[]>();
	const terms = new Map<string, string[]>();
	const labels = new Map<string, string>(),
		codes = new Map<string, string>();
	// Only resolve unambiguous, self-identifying records. A text mention alone isn't a link.
	const keys = new Map<string, string | null>(),
		pending = new Map<string, string[]>();
	for (const row of Array.isArray(data.instances) ? data.instances : []) {
		const id = String(row.instanceId ?? row.instanceKey),
			n = index.nodes.get(id);
		if (!n) continue;
		const fields = Object.values(row.propertyValues ?? {})
			.flat()
			.filter((v): v is string => typeof v === "string");
		const termsForNode = fields.filter(s => s.length > 1 && s.length <= 32 && !s.includes("｜")).map(s => s.toLowerCase());
		terms.set(id, unique(termsForNode));
		const citations = fields.filter(s => s.includes("｜")).map(s => s.split("｜"));
		const key = n.displayName.split(" · ")[0]!;
		const own = citations.find(([k, t]) => k === key && t && n.displayName === k + " · " + t);
		if (own && fields.includes(key)) {
			keys.set(key, keys.has(key) ? null : id);
			labels.set(id, n.displayName.slice(key.length + 3));
			codes.set(id, [key, own.find(s => /^\d{4}-\d\d-\d\d$/.test(s))].filter(Boolean).join(" · "));
		} else {
			const code = fields.find(s => /^[^｜\s]{1,20}〔\d{4}〕\d+号$/.test(s));
			if (code) codes.set(id, code);
		}
		pending.set(id, unique(citations.map(p => p[0]!)));
	}
	for (const [owner, list] of pending) {
		for (const key of list) {
			const doc = keys.get(key);
			if (!doc || owner === doc) continue;
			refs.set(owner, [...(refs.get(owner) ?? []), doc]);
			citedBy.set(doc, [...(citedBy.get(doc) ?? []), owner]);
		}
	}
	const sources = new Map<string, Set<string>>();
	for (const row of Array.isArray(data.relations) ? data.relations : []) {
		if (row.recordId && row.sourceRef)
			sources.set(
				row.recordId,
				new Set(
					String(row.sourceRef)
						.split("｜")[0]!
						.split(/[\s,、，]+/)
				)
			);
	}
	for (const [id, edges] of index.adjacent) {
		for (const e of edges) {
			if (e.sourceInstanceId !== id) continue;
			const tokens = unique([
				...String(e.sourceRef || "")
					.split("｜")[0]!
					.split(/[\s,、，]+/),
				...e.recordIds.flatMap(r => [...(sources.get(r) ?? [])])
			]);
			for (const t of tokens) {
				const doc = keys.get(t);
				if (doc) {
					if (!usedBy.has(doc)) usedBy.set(doc, []);
					usedBy.get(doc)!.push(e);
				}
			}
		}
	}
	return { refs, citedBy, usedBy, labels, codes, terms };
}
export function citation(sourceInstanceId: string, targetInstanceId: string): FactRelationGroup {
	return {
		sourceInstanceId,
		targetInstanceId,
		groupId: JSON.stringify(["ref", sourceInstanceId, targetInstanceId]),
		relationName: "资料依据",
		relationTypeRef: "",
		recordCount: 0,
		recordIds: [],
		recordPreview: [],
		sourceRef: ""
	};
}
