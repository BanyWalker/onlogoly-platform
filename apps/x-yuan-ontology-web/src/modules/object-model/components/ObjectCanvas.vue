<template>
	<div ref="viewportRef" class="object-canvas" :class="{ 'is-read-only': readOnly }">
		<div ref="containerRef" class="object-canvas-graph" />
		<section v-if="activeRelationGroup" ref="relationPanelRef" class="relation-group-panel" role="region" aria-label="对象间关系列表" tabindex="-1" @pointerdown.stop @click.stop @keydown.esc.stop="activeGroupId = null">
			<div class="relation-group-header">
				<strong>{{ objectIndex.get(activeRelationGroup.sourceType)?.name }} → {{ objectIndex.get(activeRelationGroup.targetType)?.name }}</strong>
				<button type="button" class="relation-group-close" aria-label="关闭关系列表" @click="activeGroupId = null">×</button>
			</div>
			<div class="relation-group-actions">
				<span>{{ activeRelationGroup.relations.length }} 种关系</span>
				<ElButton size="small" text type="primary" @click="toggleRelationGroup">{{ activeGroupCollapsed ? "展开此组连线" : "折叠此组连线" }}</ElButton>
			</div>
			<div class="relation-group-list">
				<button v-for="relation in activeRelationGroup.relations" :key="relation.id" type="button" class="relation-group-item" :class="{ 'is-selected': relation.id === selectedRelationId }" @click="selectGroupedRelation(relation.id)">
					<span class="relation-group-name">{{ relation.name }}</span>
					<span class="relation-group-detail">{{ relationCardinalityText(relation) }} · {{ compositionLabels[relation.compositionKind] }} · {{ relation.id }}</span>
				</button>
			</div>
		</section>
	</div>
</template>

<script setup lang="ts">
import { Graph } from "@antv/x6";
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";

import { relationCardinalityText, relationTargetIds, type GraphObject, type GraphRelation } from "../types";
import { searchTextParts } from "../search-text";
import { NODE_WIDTH, NODE_HEIGHT, relationshipFocusId } from "../canvas-layout";
import { alignConnectionPorts, balanceConnectionSides, routeConnections, placeRouteLabels, type ConnectionRoute } from "../canvas-routing";
import { displayCanvasRelations, groupCanvasRelations, relationGroupCollapsed, type DisplayConnection, type RelationDisplayMode } from "../canvas-relations";

const MIN_ROUTE_GAP = 24;
const GRAPH_PADDING = { top: 56, right: 56, bottom: 56, left: 56 };
const compositionLabels = { Association: "关联", Aggregation: "聚合", Composition: "组合" };

const props = defineProps<{
	objects: GraphObject[];
	relations: GraphRelation[];
	domainColorMap: Map<string, string>;
	domainNameMap: Map<string, string>;
	highlightedIds: Set<string>;
	searchText?: string;
	selectedObjectIds?: string[];
	selectedObjectId?: string;
	selectedRelationId?: string;
	readOnly?: boolean;
	allowParallel?: boolean;
	edgeColor?: string;
	relationDisplay?: RelationDisplayMode;
}>();

const emit = defineEmits<{
	(e: "select-object", id: string): void;
	(e: "select-relation", id: string): void;
	(e: "create-relation", sourceType: string, targetType: string): void;
	(e: "nodes-moved", positions: Record<string, Point>): void;
	(e: "selection-change", ids: string[]): void;
	(e: "zoom-change", zoom: number): void;
	(e: "canvas-click"): void;
}>();

const containerRef = ref<HTMLDivElement>();
const viewportRef = ref<HTMLDivElement>();
const relationPanelRef = ref<HTMLElement>();
const activeGroupId = ref<string | null>(null);
const groupExpansion = ref<Record<string, boolean>>({});
let graph: Graph | null = null;
let resizeObserver: ResizeObserver | null = null;
let centeredOnce = false;
let movingNodeId: string | null = null;
let redrawPending = false;
let readingModelPositions = false;
let dragState: {
	anchorId: string;
	startPositions: Map<string, Point>;
	moved: boolean;
} | null = null;
let applyingGroupMove = false;
let hoveredEdgeId: string | null = null;

const objectIndex = computed(() => {
	const result = new Map<string, GraphObject>();
	for (const object of props.objects) if (!result.has(object.id)) result.set(object.id, object);
	return result;
});

function uniqueObjects() { return [...objectIndex.value.values()]; }

const relationGroups = computed(() => groupCanvasRelations(props.relations, new Set(objectIndex.value.keys())));
const activeRelationGroup = computed(() => relationGroups.value.find(group => group.id === activeGroupId.value && group.relations.length > 1));
const activeGroupCollapsed = computed(() => !!activeRelationGroup.value && relationGroupCollapsed(activeRelationGroup.value, props.relationDisplay ?? "expanded", groupExpansion.value));

function toggleRelationGroup() {
	if (!activeRelationGroup.value) return;
	groupExpansion.value = { ...groupExpansion.value, [activeRelationGroup.value.id]: activeGroupCollapsed.value };
}

function selectGroupedRelation(id: string) {
	activeGroupId.value = null;
	emit("selection-change", []);
	emit("select-relation", id);
}

function domainColor(domainId: string) {
	return props.domainColorMap.get(domainId) ?? "#4f7df3";
}

function objectColor(object: GraphObject) {
	return object.color ?? domainColor(object.domainId);
}

function objectColorOf(objectId: string) {
	const object = objectIndex.value.get(objectId);
	return object ? objectColor(object) : "#4f7df3";
}

function nodeBorderColor(object: GraphObject, highlighted: boolean) {
	return object.color ?? (highlighted ? objectColor(object) : "#E5EAF2");
}

function edgeLabelColor(selected: boolean, dimmed = false) {
	if (props.edgeColor) return selected ? "#4E5969" : dimmed ? "#A9B2C0" : "#86909C";
	return selected ? "#183D5D" : dimmed ? "#9AAABC" : "#2B5170";
}

function edgeAppearance(selected: boolean, focused: boolean, dimmed: boolean) {
	return {
		strokeOpacity: dimmed ? 0.08 : selected || focused ? 0.95 : 0.6,
		strokeWidth: selected ? 2.4 : focused ? 1.9 : 1.2
	};
}

function rgba(color: string, alpha: number) {
	const value = color.replace("#", "");
	if (value.length === 6) {
		const red = Number.parseInt(value.slice(0, 2), 16);
		const green = Number.parseInt(value.slice(2, 4), 16);
		const blue = Number.parseInt(value.slice(4, 6), 16);
		return `rgba(${red}, ${green}, ${blue}, ${alpha})`;
	}
	return color;
}

type Point = { x: number; y: number };

function positionOf(objectId: string): Point {
	const cell = graph?.getCellById(objectId);
	if (!readingModelPositions && cell?.isNode()) {
		return cell.getPosition();
	}
	return objectIndex.value.get(objectId)?.layout ?? { x: 100, y: 100 };
}

function portPair(sourceId: string, targetId: string) {
	if (sourceId === targetId) {
		return { source: "p-right", target: "p-bottom" };
	}
	const sourcePosition = positionOf(sourceId);
	const targetPosition = positionOf(targetId);
	const dx = targetPosition.x - sourcePosition.x;
	const dy = targetPosition.y - sourcePosition.y;
	const horizontalGap = Math.abs(dx) - NODE_WIDTH;
	const verticalGap = Math.abs(dy) - NODE_HEIGHT;
	const horizontal = horizontalGap >= MIN_ROUTE_GAP
		? verticalGap < MIN_ROUTE_GAP || horizontalGap >= verticalGap
		: verticalGap < MIN_ROUTE_GAP && Math.abs(dx) / NODE_WIDTH >= Math.abs(dy) / NODE_HEIGHT;
	if (horizontal) {
		return dx >= 0
			? { source: "p-right", target: "p-left" }
			: { source: "p-left", target: "p-right" };
	}
	return dy >= 0
		? { source: "p-bottom", target: "p-top" }
		: { source: "p-top", target: "p-bottom" };
}

function selfLoopVertices(objectId: string, sourceY: number, targetX: number) {
	const position = positionOf(objectId);
	const right = position.x + NODE_WIDTH + 48;
	const bottom = position.y + NODE_HEIGHT + 40;
	return [
		{ x: right, y: position.y + sourceY },
		{ x: right, y: bottom },
		{ x: position.x + targetX, y: bottom }
	];
}

function selectedIds() {
	return new Set([
		...(props.selectedObjectIds ?? []),
		...(props.selectedObjectId ? [props.selectedObjectId] : [])
	]);
}

function selectedRelationObjectIds() {
	const ids = new Set<string>();
	if (!props.selectedRelationId) return ids;
	const relation = props.relations.find(item => item.id === props.selectedRelationId);
	if (!relation) return ids;
	ids.add(relation.sourceType);
	for (const target of relationTargetIds(relation)) ids.add(target);
	return ids;
}

function relationTouches(ids: Set<string>, relation: GraphRelation) {
	return ids.has(relation.sourceType) || relationTargetIds(relation).some(target => ids.has(target));
}

function nodeIsFocused(objectId: string) {
	if (props.highlightedIds.has(objectId)) return true;
	if (selectedRelationObjectIds().has(objectId)) return true;
	const selected = new Set([...selectedIds(), ...props.highlightedIds]);
	if (selected.has(objectId)) return true;
	return selected.size > 0 && props.relations.some(relation =>
		relationTouches(selected, relation) && (relation.sourceType === objectId || relationTargetIds(relation).includes(objectId))
	);
}

function hasFocus() {
	return props.highlightedIds.size > 0 || selectedIds().size > 0 || !!props.selectedRelationId;
}

function searchAnnotations(text: string) {
	return JSON.stringify(searchTextParts(text, props.searchText ?? "").filter(part => part.matched).map(part => ({
		start: part.start,
		end: part.start + part.text.length,
		attrs: {
			class: "search-text-match",
			fill: "#b45309",
			stroke: "#fef3c7",
			"stroke-width": 3,
			"stroke-linejoin": "round",
			"paint-order": "stroke",
			"font-weight": 700
		}
	})));
}

function buildNode(object: GraphObject, connections: ConnectionPlan[]) {
	const color = objectColor(object);
	const domainName = object.badgeLabel ?? props.domainNameMap.get(object.domainId) ?? object.domainId;
	const searchMatch = props.highlightedIds.has(object.id);
	const selected = selectedIds().has(object.id);
	const highlighted = selected || searchMatch || props.selectedObjectId === object.id;
	const dimmed = hasFocus() && !nodeIsFocused(object.id);
	const nodeOpacity = dimmed ? 0.24 : object.status === "deprecated" ? 0.45 : 1;
	const codeText = object.displayCode ?? object.id;
	return {
		id: object.id,
		shape: "object-node",
		x: object.layout?.x ?? 100,
		y: object.layout?.y ?? 100,
		width: NODE_WIDTH,
		height: NODE_HEIGHT,
		zIndex: 10,
		attrs: {
			body: {
				stroke: nodeBorderColor(object, highlighted),
				strokeWidth: highlighted ? 1.5 : 1,
				opacity: nodeOpacity
			},
			domainChipBg: { fill: rgba(color, 0.1), opacity: dimmed ? 0.2 : 1 },
			domainDot: { fill: color, opacity: dimmed ? 0.3 : 1 },
			domainLabel: { text: domainName, fill: color, opacity: dimmed ? 0.3 : 1 },
			title: { text: object.name, annotations: searchAnnotations(object.name), opacity: dimmed ? 0.3 : 1 },
			codeText: { text: codeText, annotations: searchAnnotations(codeText), opacity: dimmed ? 0.3 : 1 },
			markLabel: { text: object.markLabel ?? "", opacity: dimmed ? 0.3 : 1 }
		},
		ports: {
			groups: {
				link: {
					position: { name: "absolute" },
					markup: [
						{ tagName: "circle", selector: "hitArea", className: "object-port-hit" },
						{ tagName: "circle", selector: "circle", className: "object-port-circle" }
					],
					attrs: {
						hitArea: {
							r: 9,
							magnet: true,
							fill: "transparent",
							stroke: "none",
							pointerEvents: "none"
						},
						circle: {
							r: 2.5,
							stroke: "#4f7df3",
							strokeWidth: 1.2,
							fill: "#ffffff",
							opacity: 0,
							pointerEvents: "none"
						}
					}
				}
			},
			items: [
				{ group: "link", id: "p-left", args: { x: 0, y: NODE_HEIGHT / 2 }, attrs: { hitArea: { class: "object-link-hit" }, circle: { class: "object-link-circle" } } },
				{ group: "link", id: "p-right", args: { x: NODE_WIDTH, y: NODE_HEIGHT / 2 }, attrs: { hitArea: { class: "object-link-hit" }, circle: { class: "object-link-circle" } } },
				{ group: "link", id: "p-top", args: { x: NODE_WIDTH / 2, y: 0 }, attrs: { hitArea: { class: "object-link-hit" }, circle: { class: "object-link-circle" } } },
				{ group: "link", id: "p-bottom", args: { x: NODE_WIDTH / 2, y: NODE_HEIGHT }, attrs: { hitArea: { class: "object-link-hit" }, circle: { class: "object-link-circle" } } },
				...connectionPorts(object.id, connections)
			]
		}
	};
}

function connectionPlans() {
	const all: ConnectionPlan[] = displayCanvasRelations(relationGroups.value, props.relationDisplay ?? "expanded", groupExpansion.value).map(connection => ({
		...connection, ports: portPair(connection.sourceType, connection.targetType)
	}));
	const positions = Object.fromEntries(uniqueObjects().map(object => [object.id, positionOf(object.id)]));
	const sides = balanceConnectionSides(positions, all.map(plan => ({
		id: plan.id, sourceId: plan.sourceType, targetId: plan.targetType,
		sourceSide: plan.ports.source, targetSide: plan.ports.target
	})));
	all.forEach((plan, index) => { plan.ports = { source: sides[index].sourceSide, target: sides[index].targetSide }; });
	const ports = new Map(uniqueObjects().map(object => [object.id, new Map(connectionPorts(object.id, all).map(port => [port.id, port.args]))]));
	const endpoint = (objectId: string, portId: string) => {
		const port = ports.get(objectId)!.get(portId)!;
		return { x: positions[objectId].x + port.x, y: positions[objectId].y + port.y };
	};
	const requests = alignConnectionPorts(positions, all.map(plan => ({
		id: plan.id,
		sourceId: plan.sourceType, targetId: plan.targetType,
		source: endpoint(plan.sourceType, `${plan.id}:source`), target: endpoint(plan.targetType, `${plan.id}:target`),
		sourceSide: plan.ports.source, targetSide: plan.ports.target
	})));
	const routes = routeConnections(positions, requests);
	all.forEach((plan, index) => {
		const request = requests[index];
		plan.portPositions = {
			source: { x: request.source.x - positions[plan.sourceType].x, y: request.source.y - positions[plan.sourceType].y },
			target: { x: request.target.x - positions[plan.targetType].x, y: request.target.y - positions[plan.targetType].y }
		};
		plan.route = routes.get(plan.id);
	});
	return all;
}

type ConnectionPlan = DisplayConnection & {
	ports: { source: string; target: string };
	portPositions?: { source: Point; target: Point };
	route?: ConnectionRoute;
};

// Each relationship owns a port. Distribute shared endpoints along the same
// side so arrows, cardinalities and separate relationships remain distinguishable.
function connectionPorts(objectId: string, plans: ConnectionPlan[]) {
	const endpoints: { id: string; side: string; otherId: string; position?: Point }[] = [];
	for (const plan of plans) {
		if (plan.sourceType === objectId) endpoints.push({ id: `${plan.id}:source`, side: plan.ports.source, otherId: plan.targetType, position: plan.portPositions?.source });
		if (plan.targetType === objectId) endpoints.push({ id: `${plan.id}:target`, side: plan.ports.target, otherId: plan.sourceType, position: plan.portPositions?.target });
	}
	const result: { group: string; id: string; args: Point }[] = [];
	for (const side of ["p-left", "p-right", "p-top", "p-bottom"]) {
		const verticalSide = side === "p-left" || side === "p-right";
		const siblings = endpoints.filter(item => item.side === side).sort((a, b) => {
			const aPosition = positionOf(a.otherId);
			const bPosition = positionOf(b.otherId);
			return (verticalSide ? aPosition.y - bPosition.y : aPosition.x - bPosition.x) || a.id.localeCompare(b.id);
		});
		siblings.forEach((endpoint, index) => {
			const span = (verticalSide ? NODE_HEIGHT : NODE_WIDTH) - 40;
			const offset = (index - (siblings.length - 1) / 2) * Math.min(28, span / Math.max(1, siblings.length - 1));
			result.push({
				group: "link", id: endpoint.id,
				args: endpoint.position ?? {
					x: verticalSide ? (endpoint.side === "p-left" ? 0 : NODE_WIDTH) : NODE_WIDTH / 2 + offset,
					y: verticalSide ? NODE_HEIGHT / 2 + offset : (endpoint.side === "p-top" ? 0 : NODE_HEIGHT)
				}
			});
		});
	}
	return result;
}

function buildEdges(plans: ConnectionPlan[]) {
	const edges: Record<string, unknown>[] = [];
	for (const { id, sourceType, targetType, relations, groupId, collapsed, route } of plans) {
		const relation = relations[0]!;
		const selected = relations.some(item => item.id === props.selectedRelationId);
		const focused = props.highlightedIds.size > 0
			? props.highlightedIds.has(relation.sourceType) || relationTargetIds(relation).some(target => props.highlightedIds.has(target))
			: relationTouches(selectedIds(), relation);
		const dimmed = hasFocus() && !focused && !selected;
		const color = props.edgeColor ?? objectColorOf(sourceType);
		const selfLoop = sourceType === targetType;
		const rangeText = relationCardinalityText(relation);
		const tooltipText = collapsed
			? `${objectIndex.value.get(sourceType)?.name} → ${objectIndex.value.get(targetType)?.name}\n${relations.map(item => `${item.name} · ${relationCardinalityText(item)}`).join("\n")}\n点击查看或展开关系`
			: `${relation.name} · ${rangeText}`;
		const labelText = collapsed ? `${relations.length} 种关系` : relation.annotation?.showLabel === false ? "" : relation.showCardinality === true ? tooltipText : relation.name;
		const loopPorts = selfLoop ? connectionPorts(sourceType, plans) : [];
		const loopVertices = selfLoop ? selfLoopVertices(
			sourceType,
			loopPorts.find(port => port.id === `${id}:source`)!.args.y,
			loopPorts.find(port => port.id === `${id}:target`)!.args.x
		) : [];
		const glassLabels = [
			...(labelText
				? [
						{
							markup: [
								{ tagName: "title", textContent: tooltipText },
								{
									tagName: "foreignObject",
									selector: "glass",
									children: [{ tagName: "div", ns: "http://www.w3.org/1999/xhtml", attrs: { style: "width:100%;height:100%;border-radius:13px;backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);pointer-events:none" } }]
								},
								{ tagName: "rect", selector: "body" },
								{ tagName: "text", selector: "label", className: "relationship-label-text" }
							],
							attrs: {
								glass: {
									ref: "label", refWidth: "100%", refWidth2: 20,
									refHeight: "100%", refHeight2: 12,
									refX: -10, refY: -6, pointerEvents: "none"
								},
								body: {
									fill: "#ffffff",
									fillOpacity: 0.45,
									stroke: "#ffffff",
									strokeOpacity: 0.85,
									strokeWidth: 1,
									rx: 13,
									ry: 13,
									refWidth: "100%",
									refWidth2: 20,
									refHeight: "100%",
									refHeight2: 12,
									refX: -10,
									refY: -6,
									filter: { name: "relationship-glass" },
									pointerEvents: "all",
									cursor: "pointer"
								},
								label: {
									text: labelText,
									fontSize: 12,
									lineHeight: 16,
									fontWeight: 600,
									fill: edgeLabelColor(selected, dimmed),
									textAnchor: "middle",
									textVerticalAnchor: "middle",
									pointerEvents: "none"
								}
							},
							position: 0.5
						}
					]
				: [])
		];
		edges.push({
			id,
			shape: "edge",
			source: { cell: sourceType, port: `${id}:source` },
			target: { cell: targetType, port: `${id}:target` },
			zIndex: 1,
			// Self-relations use a deliberate outside path. The default loop router can
			// fold back through the node when a node is moved close to another one.
			vertices: route?.vertices ?? loopVertices,
			// Planned vertices already form the complete obstacle-free route.
			// Explicitly bypass the graph's interactive `orth` router: applying it
			// again inserts endpoint doglegs and can turn short links into loops.
			router: route || selfLoop
				? { name: "normal" }
				: { name: "manhattan", args: { padding: 16, step: 12, maximumLoops: 10000 } },
			connector: { name: "rounded", args: { radius: 10 } },
			attrs: {
				line: {
					stroke: color,
					...edgeAppearance(selected, focused, dimmed),
					strokeLinecap: "round",
					targetMarker: { name: "block", size: 6, fill: color, stroke: color },
					sourceMarker: null
				}
			},
			labels: glassLabels,
			data: { relationId: collapsed ? undefined : relation.id, relationIds: relations.map(item => item.id), groupId, collapsed, selected, focused, labelText, routePoints: route?.points, tooltipText }
		});
	}
	return edges;
}

function currentDragIds(nodeId: string) {
	const selected = selectedIds();
	return selected.has(nodeId) ? [...selected] : [nodeId];
}

function beginNodeDrag(nodeId: string) {
	if (!graph) return;
	const ids = currentDragIds(nodeId);
	dragState = {
		anchorId: nodeId,
		startPositions: new Map(ids.map(id => {
			const node = graph!.getCellById(id);
			return [id, node?.isNode() ? { ...node.getPosition() } : { x: 0, y: 0 }];
		})),
		moved: false
	};
}

function moveSelectedNodes(nodeId: string, position: Point) {
	if (!graph || !dragState || dragState.anchorId !== nodeId || applyingGroupMove) return;
	const start = dragState.startPositions.get(nodeId) ?? position;
	const snapped = position;
	const dx = snapped.x - start.x;
	const dy = snapped.y - start.y;
	applyingGroupMove = true;
	try {
		for (const [id, origin] of dragState.startPositions) {
			const cell = graph.getCellById(id);
			if (cell?.isNode() && id !== nodeId) cell.setPosition(origin.x + dx, origin.y + dy);
		}
		const anchor = graph.getCellById(nodeId);
		if (anchor?.isNode()) anchor.setPosition(snapped.x, snapped.y);
	}
	finally {
		applyingGroupMove = false;
	}
	dragState.moved = true;
}

function finishNodeDrag() {
	if (!graph || !dragState) return;
	const positions: Record<string, Point> = {};
	for (const id of dragState.startPositions.keys()) {
		const node = graph.getCellById(id);
		if (node?.isNode()) positions[id] = { ...node.getPosition() };
	}
	if (Object.keys(positions).length) emit("nodes-moved", positions);
	dragState = null;
}

function fitAndCenter(minScale = 0.25) {
	if (!graph || !viewportRef.value) {
		return false;
	}
	const rect = viewportRef.value.getBoundingClientRect();
	if (rect.width < 1 || rect.height < 1 || uniqueObjects().length === 0) {
		return false;
	}
	graph.resize(Math.floor(rect.width), Math.floor(rect.height));
	const nodeBounds = graph.getCellsBBox(graph.getCells());
	if (!nodeBounds) {
		return false;
	}
	const footer = viewportRef.value.parentElement?.querySelector(".canvas-footer")?.getBoundingClientRect();
	const padding = { ...GRAPH_PADDING, bottom: Math.max(GRAPH_PADDING.bottom, (footer?.height ?? 0) + 28) };
	const scale = Math.max(minScale, Math.min(1, (rect.width - padding.left - padding.right) / nodeBounds.width, (rect.height - padding.top - padding.bottom) / nodeBounds.height));
	graph.zoomTo(scale);
	graph.centerPoint(nodeBounds.getCenter().x, nodeBounds.getCenter().y + (padding.bottom - padding.top) / (2 * scale));
	emitZoom();
	return true;
}

function showDefaultView() {
	return fitAndCenter(0.75);
}

// Explicit readable navigation focuses the selected object at full size.
function focusReadable(preferredIds?: string[]) {
	if (!graph || !viewportRef.value) return false;
	const rect = viewportRef.value.getBoundingClientRect();
	if (rect.width < 1 || rect.height < 1) return false;
	const id = relationshipFocusId(uniqueObjects(), props.relations, preferredIds ?? [...selectedIds(), ...selectedRelationObjectIds()]);
	const node = id ? graph.getCellById(id) : null;
	if (!node?.isNode()) return false;
	graph.resize(Math.floor(rect.width), Math.floor(rect.height));
	graph.zoomTo(Math.max(1, graph.zoom()));
	graph.centerCell(node);
	emitZoom();
	return true;
}

function emitZoom() {
	if (graph) emit("zoom-change", Math.round(graph.zoom() * 100));
	updateSelection();
}

function zoomIn() {
	graph?.zoom(0.1);
	emitZoom();
}

function zoomOut() {
	graph?.zoom(-0.1);
	emitZoom();
}

function resetZoom() {
	graph?.zoomTo(1);
	emitZoom();
}

function setZoomPercent(percent: number) {
	if (!graph || !Number.isFinite(percent)) return;
	graph.zoomTo(Math.min(3, Math.max(0.25, percent / 100)));
	emitZoom();
}

function centerOn(id: string) {
	const cell = graph?.getCellById(id);
	if (graph && cell?.isNode()) graph.centerCell(cell);
}

function redraw(center = false) {
	if (!graph) {
		return;
	}
	readingModelPositions = true;
	const plans = connectionPlans();
	const cells = [...uniqueObjects().map(object => buildNode(object, plans)), ...buildEdges(plans)] as never[];
	readingModelPositions = false;
	// A model reset removes every previous SVG view in one transaction. This
	// avoids stale views that looked like a copied node after a drag or filter.
	graph.fromJSON({ cells });
	if ((center || !centeredOnce) && uniqueObjects().length > 0) {
		centeredOnce = showDefaultView();
	}
}

function updateConnectedEdges() {
	if (!graph) return;
	const plans = connectionPlans();
	// Moving a card also invalidates routes that used to pass through its new
	// position. Recompute every track, including endpoint sides and self loops.
	for (const node of graph.getNodes()) {
		const connections = connectionPorts(node.id, plans);
		const existing = node.getPorts();
		const manualPorts = existing.filter(port => port.id?.startsWith("p-"));
		const next = [...manualPorts, ...connections];
		if (next.length !== existing.length || next.some((port, i) => port.id !== existing[i].id || port.args?.x !== existing[i].args?.x || port.args?.y !== existing[i].args?.y)) {
			node.setPropByPath("ports/items", next, { rewrite: true });
		}
	}
	for (const metadata of buildEdges(plans)) {
		const edge = graph.getCellById(metadata.id as string);
		if (!edge?.isEdge()) continue;
		edge.setVertices((metadata.vertices ?? []) as Point[]);
		edge.setSource(metadata.source as { cell: string; port: string });
		edge.setTarget(metadata.target as { cell: string; port: string });
		edge.setRouter((metadata.router ?? { name: "normal" }) as { name: string });
		edge.setData(metadata.data, { overwrite: true });
	}
	if (plans.length) updateSelection();
}

function updateSelection() {
	if (!graph) return;
	const selectedObjects = selectedIds();
	const focusActive = props.highlightedIds.size > 0 || selectedObjects.size > 0 || !!props.selectedRelationId;
	const focusedNodes = new Set([...props.highlightedIds, ...selectedObjects, ...selectedRelationObjectIds()]);
	const relationsById = new Map(props.relations.map(relation => [relation.id, relation]));
	const focusOrigins = new Set([...selectedObjects, ...props.highlightedIds]);
	if (focusOrigins.size) {
		for (const relation of props.relations) {
			if (relation.status === "deprecated" || !relationTouches(focusOrigins, relation)) continue;
			focusedNodes.add(relation.sourceType);
			for (const target of relationTargetIds(relation)) focusedNodes.add(target);
		}
	}
	for (const node of graph.getNodes()) {
		const object = objectIndex.value.get(node.id);
		if (!object) continue;
		const selected = selectedObjects.has(node.id);
		const dimmed = focusActive && !focusedNodes.has(node.id);
		const nodeOpacity = dimmed ? 0.24 : object.status === "deprecated" ? 0.45 : 1;
		const attrs = {
			body: { stroke: nodeBorderColor(object, selected || props.highlightedIds.has(node.id)), strokeWidth: selected || props.highlightedIds.has(node.id) ? 1.5 : 1, opacity: nodeOpacity },
			domainChipBg: { opacity: dimmed ? 0.2 : 1 },
			domainDot: { opacity: dimmed ? 0.3 : 1 },
			domainLabel: { opacity: dimmed ? 0.3 : 1 },
			title: { annotations: searchAnnotations(object.name), opacity: dimmed ? 0.3 : 1 },
			codeText: { annotations: searchAnnotations(object.displayCode ?? object.id), opacity: dimmed ? 0.3 : 1 },
			markLabel: { opacity: dimmed ? 0.3 : 1 }
		};
		const view = graph.findViewByCell?.(node);
		node.attr(attrs, { silent: true });
		if (view?.isNodeView()) view.update();
	}
	for (const edge of graph.getEdges()) {
		const data = edge.getData() as { relationIds?: string[]; selected?: boolean; focused?: boolean; collapsed?: boolean } | undefined;
		const relation = data?.relationIds?.length ? relationsById.get(data.relationIds[0]!) : undefined;
		if (!data || !relation) continue;
		const selected = !!props.selectedRelationId && !!data.relationIds?.includes(props.selectedRelationId);
		const focused = props.highlightedIds.size > 0
			? props.highlightedIds.has(relation.sourceType) || relationTargetIds(relation).some(target => props.highlightedIds.has(target))
			: relationTouches(selectedObjects, relation);
		const dimmed = focusActive && !focused && !selected;
		edge.setData({ ...data, selected, focused }, { silent: true, overwrite: true });
		const appearance = edgeAppearance(selected, focused || edge.id === hoveredEdgeId, dimmed && edge.id !== hoveredEdgeId);
		edge.attr({ line: appearance }, { silent: true });
		edge.getLabels().forEach((_, index) => edge.prop(["labels", String(index), "attrs", "label", "fill"], edgeLabelColor(selected, dimmed), { silent: true }));
		const view = graph.findViewByCell(edge);
		const line = view?.findOne("line");
		line?.setAttribute("stroke-opacity", String(appearance.strokeOpacity));
		line?.setAttribute("stroke-width", String(appearance.strokeWidth));
		view?.container.querySelectorAll(".relationship-label-text").forEach(label => label.setAttribute("fill", edgeLabelColor(selected, dimmed)));
	}
	const labelRoutes = new Map<string, ConnectionRoute>();
	const labelTexts = new Map<string, string>();
	const edges = graph.getEdges().sort((a, b) => Number(!!b.getData()?.selected) - Number(!!a.getData()?.selected) || Number(!!b.getData()?.focused) - Number(!!a.getData()?.focused));
	for (const edge of edges) {
		const data = edge.getData();
		if (!data?.labelText || !data.routePoints) continue;
		labelRoutes.set(edge.id, { vertices: [], points: data.routePoints });
		labelTexts.set(edge.id, data.labelText);
	}
	placeRouteLabels(labelRoutes, Object.fromEntries(uniqueObjects().map(object => [object.id, positionOf(object.id)])), labelTexts);
	for (const edge of edges) {
		const placement = labelRoutes.get(edge.id)?.label;
		const data = edge.getData();
		if (!data?.labelText) continue;
		const view = graph.findViewByCell(edge);
		const labels = view?.container.querySelector<SVGGElement>(".x6-edge-labels");
		if (labels) labels.style.display = "";
		if (placement && view?.isEdgeView()) {
			const anchor = view.getPointAtRatio(placement.distance);
			const offset = placement.center && anchor ? { x: placement.center.x - anchor.x, y: placement.center.y - anchor.y } : placement.offset;
			edge.prop(["labels", "0", "position"], { distance: placement.distance, offset, options: { keepGradient: false, ensureLegibility: true } }, { silent: true });
		}
		if (placement && view?.isEdgeView()) view.updateLabelPositions();
		if (view && !view.container.querySelector(".relationship-tooltip")) {
			const title = document.createElementNS("http://www.w3.org/2000/svg", "title");
			title.classList.add("relationship-tooltip");
			title.textContent = data?.tooltipText ?? "";
			view.container.prepend(title);
		}
	}
}

onMounted(() => {
	Graph.registerFilter("relationship-glass", () => `<filter>
		<feGaussianBlur in="SourceAlpha" stdDeviation="3" result="blur" />
		<feOffset in="blur" dy="2" result="shadow" />
		<feFlood flood-color="#254561" flood-opacity="0.16" />
		<feComposite in2="shadow" operator="in" />
		<feMerge><feMergeNode /><feMergeNode in="SourceGraphic" /></feMerge>
	</filter>`, true);
	Graph.registerNode(
		"object-node",
		{
			width: NODE_WIDTH,
			height: NODE_HEIGHT,
			markup: [
				{ tagName: "rect", selector: "body" },
				{ tagName: "rect", selector: "domainChipBg" },
				{ tagName: "circle", selector: "domainDot" },
				{ tagName: "text", selector: "domainLabel" },
				{ tagName: "text", selector: "title" },
				{ tagName: "text", selector: "codeText" },
				{ tagName: "text", selector: "markLabel" },
			],
			attrs: {
				body: {
					refWidth: "100%",
					refHeight: "100%",
					rx: 16,
					ry: 16,
					fill: "#ffffff",
					stroke: "#E5EAF2",
					strokeWidth: 1,
					cursor: "pointer"
				},
				domainChipBg: { x: 18, y: 74, width: 118, height: 24, rx: 12 },
				domainDot: { cx: 30, cy: 86, r: 3.5 },
				domainLabel: {
					refX: 40,
					refY: 86,
					fontSize: 11,
					fontWeight: 600,
					textAnchor: "start",
					textVerticalAnchor: "middle",
					textWrap: { width: 88, height: 18, ellipsis: true }
				},
				title: {
					refX: 18,
					refY: 28,
					fontSize: 17,
					fontWeight: 700,
					fill: "#16324F",
					textAnchor: "start",
					textVerticalAnchor: "middle",
					textWrap: { width: NODE_WIDTH - 36, height: 24, ellipsis: true }
				},
				codeText: {
					refX: 18,
					refY: 52,
					fontSize: 12,
					fill: "#8290A6",
					textAnchor: "start",
					textVerticalAnchor: "middle",
					textWrap: { width: NODE_WIDTH - 36, height: 16, ellipsis: true }
				},
				markLabel: { refX: 152, refY: 86, fontSize: 11, fill: "#c77625", textAnchor: "start", textVerticalAnchor: "middle" }
			}
		},
		true
	);

	graph = new Graph({
		container: containerRef.value!,
		grid: {
			visible: true,
			type: "dot",
			size: 24,
			args: { color: "rgba(26, 80, 130, 0.1)", thickness: 1 }
		},
		background: { color: "transparent" },
		panning: true,
		embedding: false,
		mousewheel: { enabled: true, modifiers: ["ctrl"], zoomAtMousePosition: true },
		interacting: {
			nodeMovable: true,
			edgeMovable: false,
			edgeLabelMovable: false,
			arrowheadMovable: false,
			vertexMovable: false,
			vertexAddable: false,
			vertexDeletable: false,
			useEdgeTools: false,
			magnetConnectable: !props.readOnly,
			stopDelegateOnDragging: true
		},
		connecting: {
			snap: { radius: 28 },
			// Edges end at the port center, independent of its invisible hit area.
			connectionPoint: "anchor",
			allowBlank: false,
			allowLoop: true,
			allowNode: false,
			allowPort: true,
			allowEdge: false,
			allowMulti: props.allowParallel ?? true,
			highlight: true,
			router: { name: "orth", args: { padding: 24 } },
			connector: { name: "rounded", args: { radius: 10 } },
		createEdge() {
			return graph!.createEdge({
				shape: "edge",
				attrs: {
					line: {
						stroke: props.edgeColor ?? "#38A6F2",
						strokeWidth: 1.3,
						strokeDasharray: "6 4",
						strokeLinecap: "round",
						targetMarker: { name: "block", size: 6, fill: props.edgeColor ?? "#38A6F2", stroke: props.edgeColor ?? "#38A6F2" }
					}
				}
			});
		}
		}
	});

	graph.on("node:click", ({ node, e }) => {
		if (dragState?.moved) return;
		activeGroupId.value = null;
		const additive = e.shiftKey || e.ctrlKey || e.metaKey;
		const current = new Set(props.selectedObjectIds ?? []);
		if (additive) {
			if (current.has(node.id)) current.delete(node.id);
			else current.add(node.id);
			emit("selection-change", [...current]);
			return;
		}
		emit("selection-change", [node.id]);
		emit("select-object", node.id);
	});
	graph.on("edge:mouseenter", ({ edge }) => { hoveredEdgeId = edge.id; updateSelection(); });
	graph.on("edge:mouseleave", () => { hoveredEdgeId = null; updateSelection(); });
	graph.on("edge:click", ({ edge }) => {
		const data = edge.getData() as { relationId?: string; groupId?: string; collapsed?: boolean } | undefined;
		if (data?.collapsed && data.groupId) {
			emit("selection-change", []);
			activeGroupId.value = data.groupId;
			void nextTick(() => relationPanelRef.value?.focus());
		}
		else if (data?.relationId) {
			selectGroupedRelation(data.relationId);
		}
	});
	graph.on("blank:click", () => {
		activeGroupId.value = null;
		emit("selection-change", []);
		emit("canvas-click");
	});
	graph.on("node:mousedown", ({ node, e }) => {
		if (e.button === 0) beginNodeDrag(node.id);
	});
	graph.on("node:moving", ({ node }) => {
		movingNodeId = node.id;
		moveSelectedNodes(node.id, node.getPosition());
	});
	graph.on("node:moved", () => {
		movingNodeId = null;
		if (dragState?.moved) updateConnectedEdges();
		finishNodeDrag();
		if (redrawPending) {
			redrawPending = false;
			redraw();
		}
	});
	graph.on("render:done", updateSelection);
	graph.on("scale", emitZoom);
	graph.on("edge:connected", ({ isNew, edge }) => {
		if (!isNew) {
			return;
		}
		const sourceId = edge.getSourceCell()?.id;
		const targetId = edge.getTargetCell()?.id;
		graph!.removeEdge(edge.id);
		if (sourceId && targetId) {
			if (props.readOnly) return;
			emit("create-relation", sourceId, targetId);
		}
	});

	redraw(true);
	resizeObserver = new ResizeObserver(() => {
		if (!graph || !viewportRef.value) {
			return;
		}
		const rect = viewportRef.value.getBoundingClientRect();
		if (rect.width < 1 || rect.height < 1) {
			return;
		}
		graph.resize(Math.floor(rect.width), Math.floor(rect.height));
		if (!centeredOnce && uniqueObjects().length > 0) {
			centeredOnce = showDefaultView();
		}
	});
	// X6 writes pixel dimensions to its container. Observe the independent layout
	// viewport so fullscreen and panel resizing cannot get stuck at those dimensions.
	if (viewportRef.value) {
		resizeObserver.observe(viewportRef.value);
	}
});

watch(
	() => [props.objects.map(object => [object.id, object.name, object.displayCode, object.color, object.badgeLabel, object.markLabel, object.domainId, object.status]), props.relations, props.domainColorMap, props.domainNameMap, props.edgeColor, props.allowParallel, groupExpansion.value],
	() => {
		if (movingNodeId) {
			redrawPending = true;
			return;
		}
		redraw();
	},
	{ deep: true }
);

watch(() => props.relationDisplay, () => {
	groupExpansion.value = {};
	activeGroupId.value = null;
});

watch(() => props.objects.map(object => [object.id, object.layout.x, object.layout.y] as const), () => {
	if (!graph || movingNodeId) return;
	const moved = new Set<string>();
	for (const object of uniqueObjects()) {
		const node = graph.getCellById(object.id);
		if (!node?.isNode()) continue;
		const position = node.getPosition();
		if (position.x !== object.layout.x || position.y !== object.layout.y) {
			node.setPosition(object.layout.x, object.layout.y);
			moved.add(object.id);
		}
	}
	if (moved.size) updateConnectedEdges();
}, { deep: true });

// Selection and drawer changes update existing SVG attributes; they do not rebuild
// the graph, which keeps blank-canvas clicks free of visible flicker.
watch(() => [props.searchText, props.highlightedIds, props.selectedObjectIds, props.selectedObjectId, props.selectedRelationId], updateSelection, { deep: true });

onBeforeUnmount(() => {
	resizeObserver?.disconnect();
	resizeObserver = null;
	graph?.dispose();
	graph = null;
});

function zoomToFit() {
	fitAndCenter();
}

defineExpose({ focusReadable, showDefaultView, zoomToFit, zoomIn, zoomOut, resetZoom, setZoomPercent, centerOn });
</script>

<style scoped>
.object-canvas {
	position: relative;
	width: 100%;
	height: 100%;
	min-height: 0;
	overflow: hidden;

	/* 迭代五：霜白微蓝底（近乎留白）+ 天蓝/薄荷青极轻氛围光斑，层次由节点投影承担 */
	background:
		radial-gradient(circle at 15% 0%, rgb(56 166 242 / 7%), transparent 26%),
		radial-gradient(circle at 85% 100%, rgb(20 200 180 / 6%), transparent 28%),
		#f7fafd;
}

.object-canvas-graph {
	position: absolute;
	inset: 0;
}

.relation-group-panel {
	position: absolute;
	top: 16px;
	right: 16px;
	z-index: 20;
	display: flex;
	flex-direction: column;
	width: min(320px, calc(100% - 32px));
	max-height: calc(100% - 110px);
	padding: 14px;
	overflow: hidden;
	color: #2b5170;
	background: #fff;
	border: 1px solid #e5eaf2;
	border-radius: 14px;
	outline: none;
	box-shadow: 0 8px 28px rgb(33 51 79 / 12%);
}

.relation-group-header, .relation-group-actions {
	display: flex;
	gap: 12px;
	align-items: center;
	justify-content: space-between;
}

.relation-group-header strong {
	min-width: 0;
	overflow-wrap: anywhere;
	font-size: 14px;
}

.relation-group-close {
	flex-shrink: 0;
	width: 26px;
	height: 26px;
	font-size: 20px;
	color: #8290a6;
	cursor: pointer;
	background: transparent;
	border: 0;
	border-radius: 6px;
}

.relation-group-actions {
	margin: 8px 0;
	font-size: 12px;
	color: #8290a6;
}

.relation-group-list {
	display: grid;
	gap: 4px;
	overflow: auto;
}

.relation-group-item {
	display: grid;
	gap: 4px;
	width: 100%;
	padding: 10px;
	font: inherit;
	color: inherit;
	text-align: left;
	cursor: pointer;
	background: transparent;
	border: 1px solid transparent;
	border-radius: 8px;
}

.relation-group-item:hover, .relation-group-item.is-selected, .relation-group-close:hover {
	background: #edf6fd;
}

.relation-group-item:focus-visible, .relation-group-close:focus-visible {
	outline: 2px solid #38a6f2;
	outline-offset: -2px;
}

.relation-group-name {
	overflow-wrap: anywhere;
	font-size: 13px;
	font-weight: 600;
}

.relation-group-detail {
	overflow-wrap: anywhere;
	font-size: 11px;
	color: #8290a6;
}

:deep(.x6-node) {
	filter: drop-shadow(0 2px 4px rgb(33 51 79 / 8%));
}

:not(.is-read-only) :deep(.x6-node:hover .object-link-circle) {
	opacity: 0.9;
}

:not(.is-read-only) :deep(.x6-node:hover .object-link-hit) {
	pointer-events: all;
}

</style>
