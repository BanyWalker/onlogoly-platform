import type { Point } from "./canvas-layout";

/** Visual junction only: it is never an object/type/instance in the model. */
export function bundleJunction(sources: Point[], target: Point, sourceSide: string, sameType = false): Point {
	const center = { x: (Math.min(...sources.map(p => p.x)) + Math.max(...sources.map(p => p.x))) / 2, y: (Math.min(...sources.map(p => p.y)) + Math.max(...sources.map(p => p.y))) / 2 };
	const outward = sourceSide === "p-left" ? { x: -1, y: 0 } : sourceSide === "p-top" ? { x: 0, y: -1 } : sourceSide === "p-bottom" ? { x: 0, y: 1 } : { x: 1, y: 0 };
	if (sameType) return { x: center.x + outward.x * 14, y: center.y + outward.y * 14 };
	const normalDistance = (target.x - center.x) * outward.x + (target.y - center.y) * outward.y;
	const distance = Math.min(14, Math.max(4, normalDistance * 0.25));
	return { x: center.x + outward.x * distance, y: center.y + outward.y * distance };
}

export function branchConnectionId(bundleId: string, relationId: string) {
	return `bundle-branch:${JSON.stringify([bundleId, relationId])}`;
}

export function branchSourcePortId(bundleId: string, relationId: string) {
	return `${bundleId}:source:${encodeURIComponent(relationId)}`;
}
