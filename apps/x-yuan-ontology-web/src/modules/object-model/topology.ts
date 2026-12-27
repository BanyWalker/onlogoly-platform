import type { GraphBranchRef, GraphObject, GraphRelation } from "./types";

export interface Branch {
	id: string;
	source: string;
	target: string;
	name: string;
}

export interface BranchBundle extends Branch {
	members: Branch[];
}

// Keep the original branches for detail, counts and traversal. Only the drawing is grouped.
export function bundleBranches(edges: Branch[]): BranchBundle[] {
	const groups = new Map<string, BranchBundle>();
	for (const edge of edges) {
		const key = JSON.stringify([edge.source, edge.target]);
		const group = groups.get(key);
		if (group) {
			group.members.push(edge);
			group.name = group.members.length + " 种关系";
		} else groups.set(key, { ...edge, members: [edge] });
	}
	return Array.from(groups.values());
}

export function focusBranches(edges: Branch[], center: string, depth: number, direction: string) {
	const inside = neighborhood(edges, center, depth - 1, direction);
	return edges.filter(
		edge => (direction !== "in" && inside.has(edge.source)) || (direction !== "out" && inside.has(edge.target))
	);
}

export function branches(objects: GraphObject[], relations: GraphRelation[], hierarchy = false): Branch[] {
	const ids = new Set(objects.map(item => item.id));
	if (hierarchy)
		return objects.flatMap(item =>
			item.parentTypeId && ids.has(item.parentTypeId)
				? [{ id: item.id, name: "继承", source: item.id, target: item.parentTypeId }]
				: []
		);
	return relations.flatMap(relation => {
		if (!ids.has(relation.sourceType)) return [];
		const targets = Array.isArray(relation.targetType) ? relation.targetType : [relation.targetType];
		return targets
			.filter(target => ids.has(target))
			.map(target => ({
				id: relation.id,
				source: relation.sourceType,
				target,
				name: relation.name
			}));
	});
}

export interface InheritedBranch extends Branch {
	// Several declared targets can resolve to the same child. Retain them all
	// so the inspector can point back to the actual definition.
	declarations: Branch[];
}

// Project only the current type, never its siblings. As in TypeSchema.effective,
// a definition explicitly mentioning the child is already a direct relation.
export function inheritedBranches(edges: Branch[], child: string, ancestors: ReadonlySet<string>) {
	const direct = new Set(edges.filter(e => e.source === child || e.target === child).map(e => e.id));
	const projected = new Map<string, InheritedBranch>();
	for (const edge of edges) {
		if (direct.has(edge.id)) continue;
		const fromParent = ancestors.has(edge.source),
			toParent = ancestors.has(edge.target);
		if (!fromParent && !toParent) continue;
		const source = fromParent ? child : edge.source,
			target = toParent ? child : edge.target;
		const key = JSON.stringify([edge.id, source, target]);
		const existing = projected.get(key);
		if (existing) existing.declarations.push(edge);
		else projected.set(key, { ...edge, source, target, declarations: [edge] });
	}
	return [...projected.values()];
}

export function declaringTypes(branch: InheritedBranch) {
	const types = new Set<string>();
	for (const { source, target } of branch.declarations) {
		if (source !== branch.source) types.add(source);
		if (target !== branch.target) types.add(target);
	}
	return [...types];
}

export function shortestPath(edges: Branch[], start: string, end: string, directed: boolean) {
	const adjacent = new Map<string, Branch[]>();
	function add(key: string, edge: Branch) {
		if (!adjacent.has(key)) adjacent.set(key, []);
		adjacent.get(key)!.push(edge);
	}
	for (const edge of edges) {
		add(edge.source, edge);
		if (!directed) add(edge.target, edge);
	}
	const queue = [start];
	const previous = new Map<string, { from: string; edge: Branch }>();
	for (let i = 0; i < queue.length; i++) {
		const from = queue[i];
		for (const edge of adjacent.get(from) ?? []) {
			const next = edge.target === from ? edge.source : edge.target;
			if (previous.has(next) || (next === start && next !== end)) continue;
			previous.set(next, { from, edge });
			if (next === end) {
				const path: Branch[] = [];
				let at = end;
				do {
					const step = previous.get(at)!;
					path.unshift(step.edge);
					at = step.from;
				} while (at !== start);
				return path;
			}
			queue.push(next);
		}
	}
	return [];
}

export function neighborhood(edges: Branch[], start: string, depth: number, direction: string) {
	const included = new Set([start]);
	for (let i = 0; i < depth; i++) {
		const current = new Set(included);
		for (const edge of edges) {
			if (direction !== "in" && current.has(edge.source)) included.add(edge.target);
			if (direction !== "out" && current.has(edge.target)) included.add(edge.source);
		}
	}
	return included;
}

export interface Point {
	x: number;
	y: number;
}
export interface Region extends Point {
	id: string;
	items: GraphObject[];
	width: number;
	height: number;
}

export const nodeWidth = 110;
export const nodeHeight = 32;
const pitchX = 156;
const mainPitch = 228;
const pitchY = 72;
const gap = 22;

export function relationDegrees(edges: Branch[]) {
	const incident = new Map<string, Set<string>>();
	for (const e of edges)
		for (const id of [e.source, e.target]) {
			if (!incident.has(id)) incident.set(id, new Set());
			incident.get(id)!.add(e.id);
		}
	return new Map(Array.from(incident, ([id, set]) => [id, set.size]));
}

export function branchRef(edge: Branch): GraphBranchRef {
	return { sourceId: edge.source, relationId: edge.id, targetId: edge.target };
}

export function branchKey(edge: Branch | GraphBranchRef) {
	const { sourceId, relationId, targetId } = "relationId" in edge ? edge : branchRef(edge);
	return JSON.stringify([sourceId, relationId, targetId]);
}

// Only the short, single-row mainline can be reordered. Prefer a directed
// reading order even if the same selection also contains reverse links.
const maxAlignedNodes = 7;
function chainOrder(story: Branch[], ids: string[], marked: ReadonlySet<string>) {
	if (!story.length || ids.length < 2 || ids.length > maxAlignedNodes) return ids;
	const next = new Map(ids.map(id => [id, new Set<string>()]));
	for (const { source, target } of story) if (next.has(target)) next.get(source)?.add(target);
	const order: string[] = [];
	function append(id: string): boolean {
		if (order.includes(id)) return false;
		order.push(id);
		if (order.length === ids.length) return true;
		for (const target of next.get(id)!) if (append(target)) return true;
		order.pop();
		return false;
	}
	for (const id of marked) if (next.has(id) && append(id)) return order;
	return ids;
}

// Keep the marked nodes aligned when the available width permits it.
export function layout(
	objects: GraphObject[],
	edges: Branch[],
	ratio: number,
	mode: string,
	story: Branch[] = [],
	marked?: ReadonlySet<string>,
	classificationHeights: ReadonlyMap<string, number> = new Map()
) {
	const positions = new Map<string, Point>();
	const groups = new Map<string, GraphObject[]>();
	const regions: Region[] = [];
	let width = 1,
		height = 1;
	if (mode === "path" && edges.length && edges.length + 1 === objects.length) {
		const ids = [edges[0].source, ...edges.map(e => e.target)];
		if (
			new Set(ids).size === ids.length &&
			edges.every((e, i) => ids[i] === e.source) &&
			objects.every(o => ids.includes(o.id))
		) {
			const vertical = ratio < 1.2;
			ids.forEach((id, i) => positions.set(id, { x: vertical ? 135 : 90 + i * 278, y: vertical ? 56 + i * 115 : 70 }));
			return {
				positions,
				regions,
				width: vertical ? 270 : 180 + 278 * edges.length,
				height: vertical ? 112 + 115 * edges.length : 140
			};
		}
	}
	if (mode === "hierarchy") {
		const parents = new Map(edges.map(edge => [edge.source, edge.target]));
		for (const item of objects) {
			let parent = parents.get(item.id),
				level = 0;
			while (parent && level < objects.length) {
				level++;
				parent = parents.get(parent);
			}
			const row = String(level);
			if (!groups.has(row)) groups.set(row, []);
			groups.get(row)!.push(item);
		}
		const cols = Math.max(2, Math.ceil(Math.sqrt(objects.length * ratio)));
		for (const [level, items] of [...groups].sort((a, b) => Number(a[0]) - Number(b[0]))) {
			const rows = Math.ceil(items.length / cols);
			const w = Math.min(cols, items.length) * pitchX;
			regions.push({ id: level, items, x: 0, y: height, width: w, height: rows * pitchY + 40 });
			items.forEach((item, index) =>
				positions.set(item.id, { x: pitchX * ((index % cols) + 0.5), y: height + 72 + pitchY * Math.floor(index / cols) })
			);
			width = Math.max(width, w);
			height += rows * pitchY + 40 + gap;
		}
		return { positions, regions, width, height };
	}
	for (const item of objects) {
		if (!groups.has(item.domainId)) groups.set(item.domainId, []);
		groups.get(item.domainId)!.push(item);
	}
	const spine =
		mode !== "all"
			? []
			: marked
				? chainOrder(
						story,
						Array.from(groups.values()).flatMap(items => items.filter(item => marked.has(item.id)).map(item => item.id)),
						marked
					)
				: story.length
					? [story[0].source, ...story.map(e => e.target)]
					: [];
	const home = new Map(objects.map(o => [o.id, o.domainId]));
	const sequence = spine.map(id => home.get(id));
	const order = sequence.filter((id, i) => i === 0 || sequence[i - 1] !== id);
	const aligned =
		order.length > 0 &&
		order.length <= 5 &&
		new Set(order).size === order.length &&
		!sequence.includes(undefined) &&
		new Set(spine).size === spine.length &&
		spine.length <= maxAlignedNodes &&
		(!!marked || story.every((e, i) => e.source === spine[i]));
	const pinned = aligned ? new Set(spine) : new Set<string>();
	// Reserve a lane under each affected row. Shared mainline nodes stay aligned.
	const footer = Math.max(0, ...spine.map(id => classificationHeights.get(id) ?? 0));
	const specs = Array.from(groups, ([id, items]) => {
		const main = items.filter(o => pinned.has(o.id)).sort((a, b) => spine.indexOf(a.id) - spine.indexOf(b.id));
		const rest = items.filter(o => !pinned.has(o.id));
		const cols = Math.max(1, Math.ceil(Math.sqrt(rest.length * (groups.size === 1 ? ratio * 0.55 : 0.65))));
		const rows = Math.ceil(rest.length / cols);
		const w = Math.max(cols * pitchX + 12, main.length * mainPitch);
		const pads: number[] = Array(rows).fill(0);
		rest.forEach((item, k) => {
			const row = Math.floor(k / cols);
			pads[row] = Math.max(pads[row], classificationHeights.get(item.id) ?? 0);
		});
		const extra = pads.reduce((a, b) => a + b, 0) + (main.length ? footer : 0);
		return {
			id,
			items,
			cols,
			rows,
			main,
			rest,
			pads,
			extra,
			width: w,
			height: (rows + (main.length ? 1 : 0)) * pitchY + 46 + extra
		};
	});
	const first = specs.filter(s => s.main.length).sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
	const others = specs.filter(s => !s.main.length);
	const plans = new Map(specs.map(s => [s.id, s]));
	let score = Infinity;
	for (let columns = 1; columns <= Math.max(1, others.length); columns++) {
		const filling = first.length && others.length > columns ? Math.max(0, columns - first.length) : 0;
		const shelves = first.length ? [[...first, ...others.slice(0, filling)]] : [];
		for (let i = filling; i < others.length; i += columns) shelves.push(others.slice(i, i + columns));
		const candidate: Region[] = [];
		let y = 0,
			maxWidth = 1;
		for (const row of shelves) {
			const h = Math.max(...row.map(s => s.height));
			let x = 0;
			for (const spec of row) {
				candidate.push({ ...spec, x, y, height: h });
				x += spec.width + gap;
			}
			maxWidth = Math.max(maxWidth, x - gap);
			y += h + gap;
		}
		const fit = Math.max(maxWidth / ratio, y - gap) + (maxWidth / ratio + y) * 0.025;
		if (fit < score) {
			width = maxWidth;
			height = Math.max(1, y - gap);
			score = fit;
			regions.splice(0, regions.length, ...candidate);
		}
	}
	if (aligned && width > Math.max(1180, height * ratio * 2) && groups.size > 1)
		return layout(objects, edges, ratio, mode, [], undefined, classificationHeights);
	// Leave room for vertical routing between shelves on wider story layouts.
	if (aligned && others.length && width > height * ratio) {
		const stretch = Math.min(1.36, width / (height * ratio));
		for (const region of regions) {
			region.y = Math.round(region.y * stretch);
			region.height = Math.round(region.height * stretch);
		}
		height = Math.round(height * stretch);
	}
	const rowWidths = new Map<number, number>();
	for (const region of regions) rowWidths.set(region.y, region.x + region.width);
	for (const region of regions) {
		region.x += (width - (rowWidths.get(region.y) ?? width)) / 2;
		const { cols, rows, main, rest, pads, extra } = plans.get(region.id)!;
		const mid = region.x + region.width / 2;
		const band = (region.height - extra - 44 - (main.length ? pitchY : 0)) / Math.max(1, rows);
		rest.forEach((item, k) => {
			const row = Math.floor(k / cols),
				count = Math.min(cols, rest.length - row * cols);
			positions.set(item.id, {
				x: mid + ((k % cols) - (count - 1) / 2) * pitchX,
				y: Math.round(region.y + 42 + (row + 0.5) * band + pads.slice(0, row).reduce((a, b) => a + b, 0))
			});
		});
		main.forEach((item, k) =>
			positions.set(item.id, { x: mid + (k - (main.length - 1) / 2) * mainPitch, y: region.y + region.height - 40 - footer })
		);
	}
	return { positions, regions, width, height };
}
