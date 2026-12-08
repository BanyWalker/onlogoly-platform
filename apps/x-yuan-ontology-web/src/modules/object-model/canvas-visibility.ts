import { NODE_HEIGHT, NODE_WIDTH, type Point, type Positions } from "./canvas-layout";

/** Open rectangle intersection: a tangent or a card's own endpoint is not a crossing. */
export function crossedNodeIds(sourceId: string, targetId: string, points: Point[], positions: Positions) {
	const result: string[] = [];
	for (const [id, position] of Object.entries(positions)) {
		if (id === sourceId || id === targetId) continue;
		const left = position.x + 1, right = position.x + NODE_WIDTH - 1;
		const top = position.y + 1, bottom = position.y + NODE_HEIGHT - 1;
		for (let i = 1; i < points.length; i++) {
			const a = points[i - 1], b = points[i];
			let low = 0, high = 1;
			for (const [origin, delta, min, max] of [[a.x, b.x - a.x, left, right], [a.y, b.y - a.y, top, bottom]]) {
				if (Math.abs(delta) < 1e-8) {
					if (origin <= min || origin >= max) high = -1;
				} else {
					const t1 = (min - origin) / delta, t2 = (max - origin) / delta;
					low = Math.max(low, Math.min(t1, t2)); high = Math.min(high, Math.max(t1, t2));
				}
			}
			if (high > low) { result.push(id); break; }
		}
	}
	return result;
}

export function relationVisibility(selected: boolean, focused: boolean, dimmed: boolean) {
	return {
		// Element opacity also fades arrowheads; stroke-opacity alone leaves
		// fully opaque arrows floating beside an almost invisible connection.
		// A card crossing must not fade the visible parts of the entire edge.
		opacity: selected || focused ? 0.95 : dimmed ? 0.08 : 0.6,
		strokeOpacity: 1,
		strokeWidth: selected ? 2.4 : focused ? 1.9 : 1.2
	};
}

// Cards remain fully readable until a different neighborhood is focused.
export function nodeVisibility(focused: boolean, dimmed: boolean, deprecated = false) {
	return {
		body: Math.min(deprecated ? 0.45 : 1, focused ? 1 : dimmed ? 0.24 : 1),
		text: focused ? 1 : dimmed ? 0.3 : 1,
		metadata: focused ? 1 : dimmed ? 0.3 : 1,
		chip: focused ? 1 : dimmed ? 0.2 : 1
	};
}
