export interface FocusConnection {
	id: string;
	sourceType: string;
	targetType: string;
	bundleId?: string;
	groupId?: string;
	relationIds?: string[];
}

interface FocusOptions {
	origins: Iterable<string>;
	hoveredNodeId?: string | null;
	hoveredBundleId?: string;
	activeGroupId?: string | null;
	selectedRelationId?: string;
}

/** Focus the displayed, direct neighborhood. Logical endpoints also cover
 * bundle branches whose rendered target is a junction coordinate. */
export function canvasFocus(visibleIds: Set<string>, connections: FocusConnection[], options: FocusOptions) {
	const nodeHover = !!options.hoveredNodeId && visibleIds.has(options.hoveredNodeId);
	const origins = new Set(
		[...(nodeHover ? [options.hoveredNodeId!] : options.origins)].filter(id => visibleIds.has(id))
	);
	const nodes = new Set(origins);
	const edges = new Set<string>();
	for (const connection of connections) {
		const { sourceType: source, targetType: target } = connection;
		if (!visibleIds.has(source) || !visibleIds.has(target)) continue;
		const incident = origins.has(source) || origins.has(target);
		const selected = !nodeHover && (
			!!options.hoveredBundleId && connection.bundleId === options.hoveredBundleId ||
			!!options.activeGroupId && connection.groupId === options.activeGroupId ||
			!!options.selectedRelationId && connection.relationIds?.includes(options.selectedRelationId)
		);
		if (!incident && !selected) continue;
		edges.add(connection.id);
		nodes.add(source);
		nodes.add(target);
	}
	return { nodes, edges, active: origins.size > 0 || edges.size > 0, nodeHover };
}
