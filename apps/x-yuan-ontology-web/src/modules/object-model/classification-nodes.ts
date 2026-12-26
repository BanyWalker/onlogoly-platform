import { projectsTerm, tree, type ClassificationStat, type Dimension, type TypeNode } from "../classification/model";

export type ClassItem = ClassificationStat & {
	name: string;
	dimension: string;
	ownerName: string;
	path: string;
	code: string;
	description?: string;
	top: number;
	height: number;
	lines: string[];
};
export type Stack = { id: string; height: number; items: ClassItem[] };
export type PositionedStack = Stack & { x: number; y: number };
function splitName(text: string) {
	const lines: string[] = [];
	const chars = Array.from(text);
	const width = (part: string[]) => part.reduce((n, ch) => n + (ch.charCodeAt(0) < 128 ? 0.58 : 1), 0);
	while (width(chars) > 7) {
		const target = width(chars) / Math.ceil(width(chars) / 7);
		let i = 1;
		while (i < chars.length && width(chars.slice(0, i)) < target) i++;
		const bracket = chars.indexOf("（");
		if (bracket > 0 && bracket <= 7 && width(chars.slice(bracket)) <= 7) i = bracket;
		if (/[）】。、]/.test(chars[i])) i++;
		lines.push(chars.splice(0, i).join(""));
	}
	if (chars.length) lines.push(chars.join(""));
	return lines;
}
export function classStacks(dimensions: Dimension[], types: TypeNode[], stats: ClassificationStat[]) {
	const stacks = new Map<string, Stack>();
	if (!stats.length) return stacks;
	const names = new Map(types.map(t => [t.id, t.name]));
	const grouped = new Map<string, Map<string, ClassificationStat>>();
	for (const stat of stats) {
		const map = grouped.get(stat.dimensionId) ?? new Map();
		map.set(stat.termId, stat);
		grouped.set(stat.dimensionId, map);
	}
	for (const dim of dimensions) {
		const map = grouped.get(dim.id);
		if (!map) continue;
		const directory = tree(dim);
		for (const term of directory.rows) {
			const stat = map.get(term.id);
			if (!stat) continue;
			const ownerName = names.get(stat.owner);
			if (!ownerName || (term.branch && term.name === ownerName && term.linkedTypeRef === stat.owner)) continue;
			if (!projectsTerm(directory, term.id, ownerName)) continue;
			const stack = stacks.get(stat.owner) ?? { id: stat.owner, height: 0, items: [] };
			const lines = splitName(term.name),
				height = 16 + lines.length * 16,
				top = stack.height + (stack.items.length ? 7 : 20);
			stack.items.push({
				...stat,
				ownerName,
				dimension: dim.name,
				path: term.path,
				name: term.name,
				code: term.code,
				description: term.description,
				top,
				height,
				lines
			});
			stack.height = top + height;
			stacks.set(stat.owner, stack);
		}
	}
	return stacks;
}
export function placeClassStacks(
	stacks: Map<string, Stack>,
	cards: { id: string; x: number; y: number; height?: number }[]
): PositionedStack[] {
	return cards.flatMap(card => {
		const stack = stacks.get(card.id);
		return stack ? [{ ...stack, x: card.x - 72, y: card.y + (card.height ?? 36) / 2 }] : [];
	});
}
export function classBoxes(stacks: PositionedStack[]) {
	return stacks.map(g => ({ left: g.x - 2, right: g.x + 146, top: g.y + 16, bottom: g.y + g.height + 4 }));
}
