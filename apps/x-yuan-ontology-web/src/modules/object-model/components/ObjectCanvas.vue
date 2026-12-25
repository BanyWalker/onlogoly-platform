<template>
	<div ref="viewportRef" class="object-canvas" :class="{ 'is-read-only': readOnly }">
		<div ref="containerRef" class="object-canvas-graph" />
		<ElPopover
			:visible="!!hoverRelationGroup && hoverGroupId !== activeGroupId"
			:virtual-ref="hoverReference"
			virtual-triggering
			placement="right-start"
			:width="400"
			:show-arrow="false"
			:show-after="0"
			:hide-after="0"
		>
			<div v-if="hoverRelationGroup" role="tooltip" aria-label="聚合关系明细" @mouseenter="cancelHoverClose" @mouseleave="scheduleHoverClose" @pointerdown.stop @click.stop>
				<div class="relation-group-header">
					<strong>{{ objectIndex.get(hoverRelationGroup.sourceType)?.name }} {{ relationSeparator }} {{ objectIndex.get(hoverRelationGroup.targetType)?.name }}</strong>
					<span>{{ hoverRelationGroup.relations.length }} 种关系</span>
				</div>
				<ElTable :data="hoverRelationGroup.relations" size="small" :max-height="280">
					<ElTableColumn prop="name" label="关系" min-width="150">
						<template #default="{ row }"><ElButton text size="small" @click="selectGroupedRelation(row.id)">{{ row.name }}</ElButton></template>
					</ElTableColumn>
					<ElTableColumn :label="hideArrows ? '关联数量' : '出向基数'" width="90"><template #default="{ row }">{{ cardinalityText(row.sourceCardinality) }}</template></ElTableColumn>
					<ElTableColumn :label="hideArrows ? '反向数量' : '入向基数'" width="90"><template #default="{ row }">{{ cardinalityText(row.targetCardinality) }}</template></ElTableColumn>
				</ElTable>
			</div>
		</ElPopover>
		<section v-if="activeRelationGroup" ref="relationPanelRef" class="relation-group-panel" role="region" aria-label="对象间关系列表" tabindex="-1" @pointerdown.stop @click.stop @keydown.esc.stop="activeGroupId = null">
			<div class="relation-group-header">
				<strong>{{ objectIndex.get(activeRelationGroup.sourceType)?.name }} {{ relationSeparator }} {{ objectIndex.get(activeRelationGroup.targetType)?.name }}</strong>
				<button type="button" class="relation-group-close" aria-label="关闭关系列表" @click="activeGroupId = null">×</button>
			</div>
			<div class="relation-group-actions">
				<span>{{ activeRelationGroup.relations.length }} 种关系</span>
				<ElButton size="small" text type="primary" @click="toggleRelationGroup">{{ activeGroupCollapsed ? "展开此组连线" : "折叠此组连线" }}</ElButton>
			</div>
			<div class="relation-group-list">
				<button v-for="relation in activeRelationGroup.relations" :key="relation.id" type="button" class="relation-group-item" :class="{ 'is-selected': relation.id === selectedRelationId }" @click="selectGroupedRelation(relation.id)">
					<span class="relation-group-name">{{ relation.name }}</span>
					<span class="relation-group-detail">{{ relationRangeText(relation) }} · {{ compositionLabels[relation.compositionKind] }} · {{ relation.id }}</span>
				</button>
			</div>
		</section>
	</div>
</template>

<script setup lang="ts">
import { Graph, type Edge, type Node } from "@antv/x6";
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";

import { cardinalityText, relationCardinalityText, relationTargetIds, type GraphObject, type GraphRelation } from "../types";
import { searchTextParts } from "../search-text";
import { NODE_WIDTH, NODE_HEIGHT, relationshipFocusId } from "../canvas-layout";
import { directConnectionRoutes, placeRouteLabels, routeLabelText, RELATION_LABEL_FONT_SIZE, RELATION_LABEL_LINE_HEIGHT, type ConnectionRoute } from "../canvas-routing";
import { crossedNodeIds, nodeVisibility, relationVisibility } from "../canvas-visibility";
import { canvasFocus } from "../canvas-focus";
import { arrangeConnectionPorts } from "../canvas-ports";
import { displayCanvasRelations, groupCanvasRelations, relationGroupCollapsed, type DisplayConnection, type RelationDisplayMode } from "../canvas-relations";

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
	openSelectedObjectOnly?: boolean;
	readOnly?: boolean;
	allowParallel?: boolean;
	edgeColor?: string;
	relationDisplay?: RelationDisplayMode;
	hideArrows?: boolean;
}>();

const emit = defineEmits<{
	(e: "select-object", id: string): void;
	(e: "select-relation", id: string): void;
	(e: "create-relation", sourceType: string, targetType: string): void;
	(e: "nodes-moved", positions: Record<string, Point>): void;
	(e: "node-drag-start"): void;
	(e: "selection-change", ids: string[]): void;
	(e: "zoom-change", zoom: number): void;
	(e: "canvas-click"): void;
}>();

const containerRef = ref<HTMLDivElement>();
const viewportRef = ref<HTMLDivElement>();
const relationPanelRef = ref<HTMLElement>();
const activeGroupId = ref<string | null>(null);
const hoverGroupId = ref<string | null>(null);
const hoverPosition = ref({ x: 0, y: 0 });
const hoverReference = { getBoundingClientRect: () => new DOMRect(hoverPosition.value.x, hoverPosition.value.y, 1, 1) };
let hoverCloseTimer: ReturnType<typeof setTimeout> | undefined;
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
let connectionFrame: number | undefined;
let connectionViewFrame: number | undefined;
let hoveredEdgeId: string | null = null;
let hoveredNodeId: string | null = null;
const nodeAppearanceCache = new WeakMap<Node, string>();
const edgeAppearanceCache = new WeakMap<Edge, string>();
let appliedSearchText = "";

const objectIndex = computed(() => {
	const result = new Map<string, GraphObject>();
	for (const object of props.objects) if (!result.has(object.id)) result.set(object.id, object);
	return result;
});

function uniqueObjects() { return [...objectIndex.value.values()]; }

const relationSeparator = computed(() => props.hideArrows ? "—" : "→");
const relationGroups = computed(() => groupCanvasRelations(props.relations, new Set(objectIndex.value.keys())));
const activeRelationGroup = computed(() => relationGroups.value.find(group => group.id === activeGroupId.value && group.relations.length > 1));
const hoverRelationGroup = computed(() => relationGroups.value.find(group => group.id === hoverGroupId.value && group.relations.length > 1));
const activeGroupCollapsed = computed(() => !!activeRelationGroup.value && relationGroupCollapsed(activeRelationGroup.value, props.relationDisplay ?? "expanded", groupExpansion.value));

function relationRangeText(relation: GraphRelation) {
	if (!props.hideArrows) return `出向 ${relationCardinalityText(relation)} / 入向 ${cardinalityText(relation.targetCardinality)}`;
	const source = objectIndex.value.get(relation.sourceType)?.name ?? relation.sourceType;
	const target = relationTargetIds(relation).map(id => objectIndex.value.get(id)?.name ?? id).join("、");
	return `每个${source}关联${target} ${relationCardinalityText(relation)}；每个${target}关联${source} ${cardinalityText(relation.targetCardinality)}`;
}

function toggleRelationGroup() {
	if (!activeRelationGroup.value) return;
	groupExpansion.value = { ...groupExpansion.value, [activeRelationGroup.value.id]: activeGroupCollapsed.value };
}

function selectGroupedRelation(id: string) {
	activeGroupId.value = null;
	hoverGroupId.value = null;
	hoveredEdgeId = null;
	cancelHoverClose();
	emit("selection-change", []);
	emit("select-relation", id);
}

function cancelHoverClose() { if (hoverCloseTimer) clearTimeout(hoverCloseTimer); hoverCloseTimer = undefined; }
function scheduleHoverClose() {
	cancelHoverClose();
	hoverCloseTimer = setTimeout(() => { hoverGroupId.value = null; hoveredEdgeId = null; updateSelection(); }, 180);
}

function showGroupHover(edgeId: string, event?: { clientX?: number; clientY?: number }) {
	cancelHoverClose();
	hoveredEdgeId = edgeId;
	const data = graph?.getCellById(edgeId)?.getData();
	hoverGroupId.value = data?.collapsed ? data.groupId : null;
	if (hoverGroupId.value) {
		const trunk = graph?.getCellById(data.bundleId);
		const rect = trunk ? graph?.findViewByCell(trunk)?.container.querySelector(".relationship-label-text")?.getBoundingClientRect() : undefined;
		hoverPosition.value = { x: event?.clientX ?? rect?.right ?? 400, y: event?.clientY ?? rect?.top ?? 200 };
	}
	updateSelection();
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

function blendColor(color: string, tint: string, amount: number) {
	if (!/^#[0-9a-f]{6}$/i.test(color)) return color;
	return `#${[1, 3, 5].map(offset => {
		const channel = Number.parseInt(color.slice(offset, offset + 2), 16);
		const target = Number.parseInt(tint.slice(offset, offset + 2), 16);
		return Math.round(channel + (target - channel) * amount).toString(16).padStart(2, "0");
	}).join("")}`;
}

function connectionPortColor(sourceId: string, objectId: string) {
	return blendColor(objectColorOf(props.edgeColor ? objectId : sourceId), "#16324f", 0.24);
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
		return { source: "p-top", target: "p-top" };
	}
	const sourcePosition = positionOf(sourceId);
	const targetPosition = positionOf(targetId);
	const dx = targetPosition.x - sourcePosition.x;
	const dy = targetPosition.y - sourcePosition.y;
	const horizontal = Math.abs(dx) / NODE_WIDTH >= Math.abs(dy) / NODE_HEIGHT;
	if (horizontal) {
		return dx >= 0
			? { source: "p-right", target: "p-left" }
			: { source: "p-left", target: "p-right" };
	}
	return dy >= 0
		? { source: "p-bottom", target: "p-top" }
		: { source: "p-top", target: "p-bottom" };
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
			nodeTooltip: { text: object.tooltip ?? object.name },
			body: {
				stroke: nodeBorderColor(object, highlighted),
				strokeDasharray: object.isAbstract ? "6 4" : "none",
				strokeWidth: highlighted ? 1.5 : 1,
				opacity: nodeOpacity
			},
			domainChipBg: { fill: rgba(color, 0.1), opacity: dimmed ? 0.2 : 1 },
			domainDot: { fill: color, opacity: dimmed ? 0.3 : 1 },
			domainLabel: { text: domainName, fill: color, opacity: dimmed ? 0.3 : 1 },
			title: { text: object.name, annotations: searchAnnotations(object.name), opacity: dimmed ? 0.3 : 1 },
			codeText: { text: codeText, annotations: searchAnnotations(codeText), opacity: dimmed ? 0.3 : 1 },
			markLabel: { text: object.markLabel ?? (object.isAbstract ? "抽象类型" : object.lifecycle === "RETIRED" ? "已停用" : ""), opacity: dimmed ? 0.3 : 1 }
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
			items: cardPorts(object.id, connections)
		}
	};
}

function connectionPlans() {
	const all: ConnectionPlan[] = displayCanvasRelations(relationGroups.value, props.relationDisplay ?? "expanded", groupExpansion.value).map(connection => ({
		...connection, ports: portPair(connection.sourceType, connection.targetType)
	}));
	const positions = Object.fromEntries(uniqueObjects().map(object => [object.id, positionOf(object.id)]));
	const ports = arrangeConnectionPorts(positions, all.flatMap(plan => [
		{ id: `${plan.id}:source`, connectionId: plan.id, otherEndpointId: `${plan.id}:target`, objectId: plan.sourceType, otherId: plan.targetType, side: plan.ports.source, portIds: [`${plan.id}:source`] },
		{ id: `${plan.id}:target`, connectionId: plan.id, otherEndpointId: `${plan.id}:source`, objectId: plan.targetType, otherId: plan.sourceType, side: plan.ports.target, portIds: [`${plan.id}:target`] }
	]));
	const requests = all.map(plan => {
		const target = ports.get(`${plan.id}:target`)!;
		const source = ports.get(`${plan.id}:source`)!;
		return {
			id: plan.id, sourceId: plan.sourceType, targetId: plan.targetType,
			source,
			target, sourceSide: plan.ports.source, targetSide: plan.ports.target
		};
	});
	const routes = directConnectionRoutes(requests);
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

// A collapsed group occupies one real port on each card, just like a single
// relation. Expanding it allocates each original relation its own endpoints.
function connectionPorts(objectId: string, plans: ConnectionPlan[]) {
	const endpoints: { id: string; position: Point; color: string }[] = [];
	for (const plan of plans) {
		if (!plan.portPositions) continue;
		const color = connectionPortColor(plan.sourceType, objectId);
		if (plan.sourceType === objectId) {
			endpoints.push({ id: `${plan.id}:source`, position: plan.portPositions.source, color });
		}
		if (plan.targetType === objectId) endpoints.push({ id: `${plan.id}:target`, position: plan.portPositions.target, color });
	}
	return endpoints.map(endpoint => ({
		group: "link", id: endpoint.id, args: endpoint.position,
		attrs: {
			hitArea: { class: "object-link-hit", magnet: !props.readOnly, pointerEvents: props.readOnly ? "none" : "all" },
			circle: { r: 2.2, strokeWidth: 0.6, opacity: 0.95, fill: endpoint.color, stroke: endpoint.color }
		}
	}));
}

function cardPorts(objectId: string, plans: ConnectionPlan[]) {
	const connections = connectionPorts(objectId, plans);
	// Existing dots are also the connection handles. A second midpoint handle
	// looks like a detached endpoint when a real port sits a few pixels beside it.
	if (props.readOnly || connections.some(port => port.attrs.circle.opacity > 0)) return connections;
	return [
		...connections,
		...[
			{ id: "p-left", x: 0, y: NODE_HEIGHT / 2 },
			{ id: "p-right", x: NODE_WIDTH, y: NODE_HEIGHT / 2 },
			{ id: "p-top", x: NODE_WIDTH / 2, y: 0 },
			{ id: "p-bottom", x: NODE_WIDTH / 2, y: NODE_HEIGHT }
		].map(({ id, x, y }) => ({
			group: "link", id, args: { x, y },
			attrs: { hitArea: { class: "object-link-hit", magnet: true }, circle: { class: "object-link-circle" } }
		}))
	];
}

function buildEdges(plans: ConnectionPlan[]) {
	const edges: Record<string, unknown>[] = [];
	const positions = Object.fromEntries(uniqueObjects().map(object => [object.id, positionOf(object.id)]));
	const labelRoutes = new Map<string, ConnectionRoute>();
	const labelTexts = new Map<string, string>();
	const pairCounts = new Map<string, number>();
	const pairKey = (plan: ConnectionPlan) => JSON.stringify([plan.sourceType, plan.targetType].sort());
	for (const plan of plans) {
		const key = pairKey(plan);
		pairCounts.set(key, (pairCounts.get(key) ?? 0) + 1);
	}
	for (const plan of plans) {
		if (!plan.route) continue;
		labelRoutes.set(plan.id, plan.route);
		const first = plan.relations[0]!;
		let text = plan.collapsed ? String(plan.relations.length) : first.annotation?.showLabel === false ? "" : routeLabelText(first.name, plan.route.points);
		if (first.modelStatus && (pairCounts.get(pairKey(plan)) ?? 0) > 1 && text.includes("\n")) {
			text = Array.from(text.split("\n")[0]).slice(0, -1).join("") + "…";
		}
		labelTexts.set(plan.id, text);
	}
	// Label placement and card crossings depend on geometry, not pointer focus.
	// Compute them only when building or moving connections, keeping hover cheap
	// and labels stationary while the user follows a relationship.
	placeRouteLabels(labelRoutes, positions, labelTexts);
	for (const { id, sourceType, targetType, relations, groupId, collapsed, route } of plans) {
		const relation = relations[0]!;
		const selected = relations.some(item => item.id === props.selectedRelationId);
		const focused = props.highlightedIds.size > 0
			? props.highlightedIds.has(relation.sourceType) || relationTargetIds(relation).some(target => props.highlightedIds.has(target))
			: relationTouches(selectedIds(), relation);
		const dimmed = hasFocus() && !focused && !selected;
		const color = relation.modelStatus === "CUSTOM" ? "#2476ce" : relation.modelStatus === "DEVIATION" ? "#d97706" : props.edgeColor ?? blendColor(objectColorOf(sourceType), "#ffffff", 0.22);
		const tooltipText = collapsed
			? `${objectIndex.value.get(sourceType)?.name} ${relationSeparator.value} ${objectIndex.value.get(targetType)?.name}\n${relations.map(item => `${item.name} · ${relationRangeText(item)}${item.definition?.trim() ? `\n${item.definition.trim()}` : ""}`).join("\n")}\n点击数量展开，点击连线查看明细`
			: relation.tooltip ?? `${relation.name} · ${relationRangeText(relation)}${relation.definition?.trim() ? `\n${relation.definition.trim()}` : ""}`;
		const rawLabel = collapsed ? `${relations.length} 种关系` : relation.annotation?.showLabel === false ? "" : relation.name;
		const labelText = labelTexts.get(id) ?? rawLabel;
		const relationLabels = [
			...(labelText
				? [
						{
							markup: [
								{ tagName: "title", textContent: tooltipText },
								{ tagName: "rect", selector: "hitArea", className: collapsed ? "relationship-label-hit relationship-count-label" : "relationship-label-hit" },
								{ tagName: "text", selector: "label", className: "relationship-label-text" }
							],
							attrs: {
								hitArea: {
									ref: "label",
									fill: "#ffffff",
									fillOpacity: collapsed || relation.modelStatus ? 0.9 : 0.3,
									stroke: collapsed ? rgba(color, 0.4) : "none",
									strokeWidth: 0.8,
									rx: collapsed ? 5 : 3,
									ry: collapsed ? 5 : 3,
									refWidth: "100%",
									refWidth2: collapsed ? 12 : 8,
									refHeight: "100%",
									refHeight2: collapsed ? 8 : 4,
									refX: collapsed ? -6 : -4,
									refY: collapsed ? -4 : -2,
									pointerEvents: "all",
									cursor: "pointer"
								},
								label: {
									text: labelText,
									fontSize: RELATION_LABEL_FONT_SIZE,
									lineHeight: RELATION_LABEL_LINE_HEIGHT,
									fontWeight: 400,
									fill: edgeLabelColor(selected, dimmed),
									textAnchor: "middle",
									textVerticalAnchor: "middle",
									pointerEvents: "none"
								}
							},
							position: { distance: route?.label?.distance ?? 0.5, offset: 0, options: { keepGradient: false, ensureLegibility: true } }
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
			vertices: route?.vertices ?? [],
			router: { name: "normal" },
			connector: { name: "normal" },
			attrs: {
				line: {
					stroke: color,
					strokeDasharray: relation.modelStatus === "CUSTOM" ? "6 4" : "none",
					...relationVisibility(selected, focused, dimmed),
					strokeLinecap: "round",
					targetMarker: props.hideArrows ? null : { name: "block", size: 6, fill: color, stroke: color },
					sourceMarker: null
				}
			},
			labels: relationLabels,
			data: { sourceType, targetType, statusColor: relation.modelStatus && relation.modelStatus !== "STANDARD" ? color : undefined, relationId: collapsed ? undefined : relation.id, relationIds: relations.map(item => item.id), groupId, bundleId: id, part: "trunk", collapsed, selected, focused, labelText, routePoints: route?.points, tooltipText, crossedNodeIds: crossedNodeIds(sourceType, targetType, route?.points ?? [], positions) }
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
	// Recompute port sides and self-loop bends from live card positions once
	// per animation frame, including while a group of cards is being dragged.
	if (connectionFrame === undefined) connectionFrame = requestAnimationFrame(() => {
		connectionFrame = undefined;
		updateConnectedEdges();
	});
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
	const footer = viewportRef.value.parentElement?.querySelector(".canvas-footer, .fact-canvas-footer")?.getBoundingClientRect();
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
	appliedSearchText = props.searchText ?? "";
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
		const existing = node.getPorts();
		const next = cardPorts(node.id, plans);
		if (next.length !== existing.length || next.some((port, i) => port.id !== existing[i].id || port.args?.x !== existing[i].args?.x || port.args?.y !== existing[i].args?.y)) {
			node.setPropByPath("ports/items", next, { rewrite: true, async: false });
			nodeAppearanceCache.delete(node);
		}
	}
	for (const metadata of buildEdges(plans)) {
		const edge = graph.getCellById(metadata.id as string);
		if (!edge?.isEdge()) continue;
		edge.setVertices((metadata.vertices ?? []) as Point[]);
		edge.setSource(metadata.source as { cell: string; port: string });
		edge.setTarget(metadata.target as { cell: string; port: string });
		edge.setRouter((metadata.router ?? { name: "normal" }) as { name: string });
		edge.setConnector((metadata.connector ?? { name: "normal" }) as { name: string });
		if (metadata.labels) edge.setLabels(metadata.labels as Parameters<typeof edge.setLabels>[0]);
		edge.setData(metadata.data, { overwrite: true });
		edgeAppearanceCache.delete(edge);
	}
	if (plans.length) updateSelection();
	scheduleConnectionViewRefresh();
}

function updateSelection() {
	if (!graph) return;
	const selectedObjects = selectedIds();
	const searchText = props.searchText ?? "";
	const searchChanged = appliedSearchText !== searchText;
	appliedSearchText = searchText;
	const edges = graph.getEdges();
	const hoveredBundle = hoveredEdgeId ? graph.getCellById(hoveredEdgeId)?.getData()?.bundleId : undefined;
	const focus = canvasFocus(new Set(graph.getNodes().map(node => node.id)), edges.map(edge => {
		const data = edge.getData();
		return { ...data, id: edge.id, sourceType: data?.sourceType ?? edge.getSourceCellId(), targetType: data?.targetType ?? edge.getTargetCellId() };
	}), {
		origins: [...selectedObjects, ...props.highlightedIds],
		hoveredNodeId,
		hoveredBundleId: hoveredBundle,
		activeGroupId: activeGroupId.value,
		selectedRelationId: props.selectedRelationId
	});
	const { nodes: focusedNodes, edges: focusedEdges, active: focusActive } = focus;
	for (const node of graph.getNodes()) {
		const object = objectIndex.value.get(node.id);
		if (!object) continue;
		const emphasized = focusedNodes.has(node.id);
		const dimmed = focusActive && !focusedNodes.has(node.id);
		const appearanceKey = `${emphasized}:${dimmed}:${hoveredNodeId === node.id}`;
		if (!searchChanged && nodeAppearanceCache.get(node) === appearanceKey) continue;
		const appearance = nodeVisibility(focusedNodes.has(node.id), dimmed, object.status === "deprecated");
		// Keep the hovered card's real port hit areas above focused edge paths,
		// so dragging exactly from a visible dot still starts a new connection.
		const nodeLayer = hoveredNodeId === node.id ? 12 : 10;
		if (node.getZIndex() !== nodeLayer) node.setZIndex(nodeLayer);
		const attrs = {
			body: { stroke: nodeBorderColor(object, emphasized), strokeWidth: hoveredNodeId === node.id ? 2 : emphasized ? 1.5 : 1, opacity: appearance.body },
			domainChipBg: { opacity: appearance.chip },
			domainDot: { opacity: appearance.metadata },
			domainLabel: { opacity: appearance.metadata },
			title: { opacity: appearance.text },
			codeText: { opacity: appearance.metadata },
			markLabel: { opacity: appearance.metadata }
		};
		const view = graph.findViewByCell?.(node);
		node.attr(attrs, { silent: true });
		if (searchChanged) node.attr({ title: { annotations: searchAnnotations(object.name) }, codeText: { annotations: searchAnnotations(object.displayCode ?? object.id) } }, { silent: true });
		if (view?.isNodeView()) {
			// Updating the entire X6 node measures text and rebuilds every port.
			// Hover changes presentation only; preserve the existing SVG and magnets.
			if (searchChanged) view.update();
			for (const [selector, attributes] of Object.entries(attrs)) {
				const element = view.findOne(selector);
				for (const [name, value] of Object.entries(attributes)) element?.setAttribute(name === "strokeWidth" ? "stroke-width" : name, String(value));
			}
			(view.container as SVGElement).style.setProperty("--canvas-port-opacity", String(appearance.metadata));
			nodeAppearanceCache.set(node, appearanceKey);
		}
	}
	for (const edge of edges) {
		const data = edge.getData();
		if (!data) continue;
		const selected = !focus.nodeHover && !!props.selectedRelationId && !!data.relationIds?.includes(props.selectedRelationId);
		const focused = focusedEdges.has(edge.id);
		const dimmed = focusActive && !focused && !selected;
		const appearanceKey = `${selected}:${focused}:${dimmed}`;
		if (edgeAppearanceCache.get(edge) === appearanceKey) continue;
		const crossed = data.crossedNodeIds ?? [];
		if (data.selected !== selected || data.focused !== focused) edge.setData({ ...data, selected, focused }, { silent: true, overwrite: true });
		const appearance = relationVisibility(selected, focused, dimmed);
		// A focused through-line remains continuous above an intervening card;
		// otherwise that card looks like a false endpoint of this relationship.
		const layer = focused || selected ? 11 : 1;
		if (edge.getZIndex() !== layer) edge.setZIndex(layer);
		edge.attr({ line: appearance }, { silent: true });
		const view = graph.findViewByCell(edge);
		const line = view?.findOne("line");
		line?.setAttribute("opacity", String(appearance.opacity));
		line?.setAttribute("stroke-opacity", String(appearance.strokeOpacity));
		line?.setAttribute("stroke-width", String(appearance.strokeWidth));
		if (view) {
			const style = (view.container as SVGElement).style;
			style.setProperty("--canvas-label-color", data.statusColor ?? edgeLabelColor(selected, dimmed));
			style.setProperty("--canvas-label-opacity", String(focused || selected ? 1 : dimmed ? 0.25 : crossed.length ? 0.65 : 1));
		}
		if (view && !view.container.querySelector(".relationship-tooltip")) {
			const title = document.createElementNS("http://www.w3.org/2000/svg", "title");
			title.classList.add("relationship-tooltip");
			title.textContent = data?.tooltipText ?? "";
			view.container.prepend(title);
		}
		if (view) edgeAppearanceCache.set(edge, appearanceKey);
	}
	if (searchChanged) scheduleConnectionViewRefresh();
}

function scheduleConnectionViewRefresh() {
	if (!graph?.getEdges().length) return;
	if (connectionViewFrame === undefined) connectionViewFrame = requestAnimationFrame(() => {
		connectionViewFrame = undefined;
		refreshConnectionViews();
	});
}

function refreshConnectionViews() {
	if (!graph) return;
	for (const edge of graph.getEdges()) {
		const view = graph.findViewByCell(edge);
		const points = edge.getData()?.routePoints as Point[] | undefined;
		if (view?.isEdgeView() && points && points.length >= 2 && view.sourcePoint && view.targetPoint && (
			Math.hypot(view.sourcePoint.x - points[0].x, view.sourcePoint.y - points[0].y) > 0.02 ||
			Math.hypot(view.targetPoint.x - points[points.length - 1].x, view.targetPoint.y - points[points.length - 1].y) > 0.02
		)) {
			// Ports can retain their IDs after a move while their SVG magnets change.
			if (view.updateTerminalProperties("source") && view.updateTerminalProperties("target")) view.update();
		}
	}
	updateSelection();
}

onMounted(() => {
	Graph.registerNode(
		"object-node",
		{
			width: NODE_WIDTH,
			height: NODE_HEIGHT,
			markup: [
				{ tagName: "title", selector: "nodeTooltip" },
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
					rx: 12,
					ry: 12,
					fill: "#ffffff",
					stroke: "#E5EAF2",
					strokeWidth: 1,
					cursor: "pointer"
				},
				domainChipBg: { x: 14, y: 60, width: 96, height: 18, rx: 9 },
				domainDot: { cx: 24, cy: 69, r: 3 },
				domainLabel: {
					refX: 32,
					refY: 69,
					fontSize: 10,
					lineHeight: 14,
					fontWeight: 600,
					textAnchor: "start",
					textVerticalAnchor: "middle",
					textWrap: { width: 70, height: 14, ellipsis: true }
				},
				title: {
					refX: 14,
					refY: 22,
					fontSize: 14,
					fontWeight: 700,
					fill: "#16324F",
					textAnchor: "start",
					textVerticalAnchor: "middle",
					textWrap: { width: NODE_WIDTH - 28, height: 20, ellipsis: true }
				},
				codeText: {
					refX: 14,
					refY: 42,
					fontSize: 10,
					lineHeight: 14,
					fill: "#8290A6",
					textAnchor: "start",
					textVerticalAnchor: "middle",
					textWrap: { width: NODE_WIDTH - 28, height: 14, ellipsis: true }
				},
				markLabel: { refX: 120, refY: 69, fontSize: 10, fill: "#c77625", textAnchor: "start", textVerticalAnchor: "middle" }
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
			allowMulti({ edge, sourceCell, targetCell }) {
				if (props.allowParallel ?? true) return true;
				// While snapping across nearby ports, the new edge may already
				// touch this node. Only a different edge can be a duplicate.
				return !graph?.getEdges().some(current => current.id !== edge?.id && current.getSourceCellId() === sourceCell?.id && current.getTargetCellId() === targetCell?.id);
			},
			highlight: true,
			router: { name: "normal" },
			connector: { name: "normal" },
		createEdge() {
			return graph!.createEdge({
				shape: "edge",
				attrs: {
					line: {
						stroke: props.edgeColor ?? "#38A6F2",
						strokeWidth: 1.3,
						strokeDasharray: "6 4",
						strokeLinecap: "round",
						targetMarker: props.hideArrows ? null : { name: "block", size: 6, fill: props.edgeColor ?? "#38A6F2", stroke: props.edgeColor ?? "#38A6F2" }
					}
				}
			});
		}
		}
	});

	graph.on("render:done", scheduleConnectionViewRefresh);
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
		const alreadySelected = current.has(node.id) || (!current.size && props.selectedObjectId === node.id);
		emit("selection-change", [node.id]);
		if (!props.openSelectedObjectOnly || alreadySelected) emit("select-object", node.id);
	});
	graph.on("node:mouseenter", ({ node }) => {
		cancelHoverClose();
		hoveredEdgeId = null;
		hoverGroupId.value = null;
		hoveredNodeId = node.id;
		updateSelection();
	});
	graph.on("node:mouseleave", ({ node }) => {
		if (hoveredNodeId === node.id) hoveredNodeId = null;
		updateSelection();
	});
	graph.on("edge:mouseenter", ({ edge, e }) => { showGroupHover(edge.id, e); });
	graph.on("edge:mouseleave", scheduleHoverClose);
	graph.on("edge:click", ({ edge, e }) => {
		const data = edge.getData() as { relationId?: string; groupId?: string; collapsed?: boolean } | undefined;
		if (data?.collapsed && data.groupId) {
			cancelHoverClose();
			hoverGroupId.value = null;
			emit("selection-change", []);
			activeGroupId.value = data.groupId;
			if (e?.target instanceof Element && e.target.closest(".relationship-count-label")) {
				groupExpansion.value = { ...groupExpansion.value, [data.groupId]: true };
			}
			void nextTick(() => relationPanelRef.value?.focus());
		}
		else if (data?.relationId) {
			selectGroupedRelation(data.relationId);
		}
	});
	graph.on("blank:click", () => {
		activeGroupId.value = null;
		cancelHoverClose();
		hoverGroupId.value = null;
		hoveredNodeId = null;
		hoveredEdgeId = null;
		emit("selection-change", []);
		emit("canvas-click");
	});
	graph.on("node:mousedown", ({ node, e }) => {
		if (e.button === 0) beginNodeDrag(node.id);
	});
	graph.on("node:moving", ({ node }) => {
		if (!movingNodeId) emit("node-drag-start");
		movingNodeId = node.id;
		moveSelectedNodes(node.id, node.getPosition());
	});
	graph.on("node:moved", () => {
		movingNodeId = null;
		if (connectionFrame !== undefined) cancelAnimationFrame(connectionFrame);
		connectionFrame = undefined;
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
	() => [props.objects.map(object => [object.id, object.name, object.isAbstract, object.lifecycle, object.displayCode, object.tooltip, object.color, object.badgeLabel, object.markLabel, object.domainId, object.status]), props.relations, props.domainColorMap, props.domainNameMap, props.edgeColor, props.allowParallel, props.hideArrows, groupExpansion.value],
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
	hoverGroupId.value = null;
	hoveredEdgeId = null;
	cancelHoverClose();
});

watch(activeGroupId, updateSelection);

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
	cancelHoverClose();
	if (connectionFrame !== undefined) cancelAnimationFrame(connectionFrame);
	if (connectionViewFrame !== undefined) cancelAnimationFrame(connectionViewFrame);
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
	outline: none;
	background: #fff;
	border: 1px solid #e5eaf2;
	border-radius: 14px;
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
	font-size: 14px;
	overflow-wrap: anywhere;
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
	font-size: 13px;
	font-weight: 600;
	overflow-wrap: anywhere;
}

.relation-group-detail {
	font-size: 11px;
	color: #8290a6;
	overflow-wrap: anywhere;
}

:deep(.x6-node) {
	filter: drop-shadow(0 2px 4px rgb(33 51 79 / 8%));
}

:deep(.x6-port) {
	opacity: var(--canvas-port-opacity, 1);
}

:deep(.relationship-label-text) {
	fill: var(--canvas-label-color);
}

:deep(.x6-edge-labels) {
	opacity: var(--canvas-label-opacity, 1);
}

:not(.is-read-only) :deep(.x6-node:hover .object-link-circle) {
	opacity: 0.9;
}

:not(.is-read-only) :deep(.x6-node:hover .object-link-hit) {
	pointer-events: all;
}

</style>
