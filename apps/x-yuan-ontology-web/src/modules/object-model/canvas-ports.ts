import { NODE_HEIGHT, NODE_WIDTH, type Point, type Positions } from "./canvas-layout";

export interface EndpointGroup {
	id: string;
	connectionId: string;
	otherEndpointId: string;
	objectId: string;
	otherId: string;
	side: string;
	portIds: string[];
}

/** Allocate real card ports together. Virtual bundle junctions never consume a
 * slot. Refine using the opposite endpoint (rather than the opposite card ID),
 * so nearby incoming/outgoing connections do not reverse order and cross. */
export function arrangeConnectionPorts(positions: Positions, requests: EndpointGroup[]): Map<string, Point> {
	let centers = new Map<string, Point>();
	let result = new Map<string, Point>();
	for (let pass = 0; pass < 6; pass++) {
		const nextCenters = new Map<string, Point>();
		result = new Map();
		for (const [objectId, position] of Object.entries(positions)) {
			for (const side of ["p-left", "p-right", "p-top", "p-bottom"]) {
				const vertical = side === "p-left" || side === "p-right";
				const axis = vertical ? "y" : "x";
				const size = vertical ? NODE_HEIGHT : NODE_WIDTH;
				const groups = requests.filter(item => item.objectId === objectId && item.side === side).map(item => {
					const other = positions[item.otherId];
					const opposite = item.objectId === item.otherId ? undefined : centers.get(item.otherEndpointId);
					const point = opposite ?? { x: other.x + NODE_WIDTH / 2, y: other.y + NODE_HEIGHT / 2 };
					const desired = point[axis] - position[axis];
					const normalDistance = vertical ? Math.abs(point.x - position.x - NODE_WIDTH / 2) : Math.abs(point.y - position.y - NODE_HEIGHT / 2);
					// Angular order also handles partners in the same column/row at
					// different distances. Sorting by x/y alone reverses those lanes.
					return { item, desired, bearing: (desired - size / 2) / Math.max(1, normalDistance), span: Math.min(30, (item.portIds.length - 1) * 5) };
				}).sort((a, b) => a.bearing - b.bearing || a.desired - b.desired || a.item.connectionId.localeCompare(b.item.connectionId) || a.item.id.localeCompare(b.item.id));
				if (!groups.length) continue;
				const available = size - 40;
				const totalSpan = groups.reduce((sum, group) => sum + group.span, 0);
				const scale = Math.min(1, available / Math.max(1, totalSpan + (groups.length - 1) * 12));
				const gap = Math.min(vertical ? 16 : 24, Math.max(0, (available - totalSpan * scale) / Math.max(1, groups.length - 1)));
				const half = groups.map(group => group.span * scale / 2);
				// Use the opposite endpoint only for lane order. Pack those lanes
				// around this side's midpoint instead of pulling diagonal links to
				// corners. More connections naturally widen the occupied interval.
				let cursor = (size - totalSpan * scale - gap * (groups.length - 1)) / 2;
				const slots = half.map(radius => {
					const slot = cursor + radius;
					cursor += radius * 2 + gap;
					return slot;
				});
				groups.forEach(({ item, span }, index) => {
					const center = {
						x: position.x + (vertical ? side === "p-left" ? 0 : NODE_WIDTH : slots[index]),
						y: position.y + (vertical ? slots[index] : side === "p-top" ? 0 : NODE_HEIGHT)
					};
					nextCenters.set(item.id, center);
					item.portIds.forEach((id, portIndex) => {
						const offset = item.portIds.length > 1 ? (portIndex / (item.portIds.length - 1) - 0.5) * span * scale : 0;
						result.set(id, { x: center.x + (vertical ? 0 : offset), y: center.y + (vertical ? offset : 0) });
					});
				});
			}
		}
		centers = nextCenters;
	}
	return result;
}
