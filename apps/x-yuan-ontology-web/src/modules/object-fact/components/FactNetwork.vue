<template>
	<div class="fact-network" :class="{ wide }">
		<section class="map-pane">
			<div class="net-head fw-row">
				<div class="fw-fill">
					<button class="net-title fw-cut" :title="root.displayName + ' · 查看实例'" @click="$emit('open', root.instanceId)">
						{{ root.displayName }}
					</button>
					<div class="net-counts">
						<button @click="showAll(false)">{{ net.nodes.length.toLocaleString() }} 个实例</button> ·
						<button @click="showAll(true)">{{ net.records.toLocaleString() }} 条关系</button>
						<button v-if="customGroups.length" class="review-legend custom" @click="showReview(true)">模型外 {{ customGroups.length }} 组</button>
						<button v-if="deviations.length" class="review-legend deviation" @click="showReview(false)">偏离模型 {{ deviations.length }} 组</button>
						<ElTooltip :content="scopeNote" placement="bottom"
							><button aria-label="拓扑范围说明">
								<ElIcon><InfoFilled /></ElIcon></button
						></ElTooltip>
					</div>
				</div>
				<div class="fw-seg">
					<button :class="{ active: scope === 'local' }" @click="scope = 'local'">实例全景</button>
					<button :class="{ active: scope === 'connected' }" @click="scope = 'connected'">全部连通</button>
				</div>
				<input
					v-model="query"
					class="fw-input net-query"
					placeholder="图中查找实例或关系"
					type="search"
					aria-label="图中查找"
					@keydown.enter="firstMatch"
				/>
			</div>
			<div
				ref="board"
				class="net-board"
				:class="{ dragging }"
				@wheel.prevent="wheel"
				@pointerdown="down"
				@pointermove="move"
				@pointerup="up"
				@pointercancel="up"
				@click.capture="catchDrag"
				@click.self="close"
			>
				<div class="world" :style="{ transform: 'translate(' + x + 'px,' + y + 'px) scale(' + zoom + ')' }">
					<svg class="wires" width="1" height="1">
						<defs>
							<marker id="fact-tip" viewBox="0 0 8 8" refX="7.8" refY="4" markerWidth="7" markerHeight="7" orient="auto">
								<path d="M0 0 L8 4 L0 8Z" fill="#7b9aca" />
							</marker>
						</defs>
						<g
							v-for="(w, i) in paths"
							:key="i"
							class="wire"
							:class="{ custom: w.link.groups.some(e => e.modelStatus === 'CUSTOM'), deviation: w.link.groups.some(e => e.modelStatus === 'DEVIATION'), lit: active.links.has(w.link), weak: active.on && !active.links.has(w.link) }"
							@click.stop="showLink(w.link)"
							@pointerenter="hoverLink = w.link"
							@pointerleave="hoverLink = undefined"
						>
							<title>
								{{ label(w.link.source) }} → {{ w.link.name }} → {{ label(w.link.target) }} · {{ w.link.count }} 条记录
							</title>
							<path class="hit" :d="w.d" />
							<path class="line" :d="w.d" marker-end="url(#fact-tip)" />
							<g
								v-if="paths.length <= 28 || hoverLink === w.link || pinned === w.link"
								:transform="'translate(' + w.x + ',' + w.y + ')'"
							>
								<rect :width="w.width" :x="-w.width / 2" y="-11" height="22" rx="4" />
								<text text-anchor="middle" y="4.5">{{ w.text }}</text>
							</g>
						</g>
					</svg>
					<button
						v-for="n in graph.cards"
						:key="n.key"
						class="node"
						:class="{ hub: n.center, weak: active.on && !active.cards.has(n), lit: active.cards.has(n) }"
						:style="{
							left: n.x - n.w / 2 + 'px',
							top: n.y - n.h / 2 + 'px',
							width: n.w + 'px',
							height: n.h + 'px',
							'--c': color(n)
						}"
						:title="label(n) + ' · ' + n.members.length + ' 个实例'"
						@click.stop="showCard(n)"
						@pointerenter="hover = n"
						@pointerleave="hover = undefined"
					>
						<span class="node-title"
							><ElIcon><component :is="n.center ? OfficeBuilding : n.members.length > 1 ? Files : Box" /></ElIcon>
							<strong class="fw-cut">{{ n.center ? root.displayName : n.title }}</strong
							><b v-if="n.members.length > 1">{{ n.members.length }}</b></span
						>
						<span v-if="n.center" class="fw-cut">{{ root.typeName }} · {{ root.businessIdentityText || root.instanceId }}</span>
						<template v-else
							><span v-for="item in n.members.slice(0, 2)" :key="item.instanceId" class="fw-cut">{{
								shortName(item.displayName)
							}}</span></template
						>
					</button>
				</div>
			</div>
			<footer class="fw-row">
				<button v-if="expanded.size || expandable.length" class="fw-button" @click="toggleAll">
					<ElIcon><component :is="expanded.size ? Fold : Expand" /></ElIcon>{{ expanded.size ? "聚合显示" : "全部展开" }}
				</button>
				<button class="fw-icon" aria-label="定位当前实例" title="定位当前实例" @click="locate(root.instanceId)">
					<ElIcon><Aim /></ElIcon>
				</button>
				<span class="net-help fw-cut">{{
					hoverLink
						? hoverLink.name + " · " + hoverLink.count + " 条记录"
						: scope === "local" && net.boundary
							? "另有 " + net.boundary + " 条跨范围关系，切换全部连通查看"
							: "点击节点或连线看明细，拖动画布平移"
				}}</span>
				<div class="fw-row fw-end zoom-tools">
					<button class="fw-icon" aria-label="缩小" @click="scale(0.8)">
						<ElIcon><Minus /></ElIcon>
					</button>
					<button class="percent" @click="scale(1 / zoom)">{{ Math.round(zoom * 100) }}%</button>
					<button class="fw-icon" aria-label="放大" @click="scale(1.25)">
						<ElIcon><Plus /></ElIcon>
					</button>
					<button class="fw-icon" title="适应画布" aria-label="适应画布" @click="fit">
						<ElIcon><ScaleToOriginal /></ElIcon>
					</button>
					<button
						class="fw-icon"
						:title="wide ? '退出全屏' : '全屏'"
						:aria-label="wide ? '退出全屏' : '全屏'"
						@click="wide = !wide"
					>
						<ElIcon><FullScreen /></ElIcon>
					</button>
				</div>
			</footer>
		</section>
		<aside v-if="panel" class="net-side">
			<div class="fw-row side-title">
				<button v-if="member && selection" class="fw-icon" @click="member = ''">
					<ElIcon><ArrowLeft /></ElIcon>
				</button>
				<h3 class="fw-cut">{{ member ? index.nodes.get(member)?.typeName : selection?.title }}</h3>
				<button class="fw-icon fw-end" aria-label="关闭明细" @click="close">
					<ElIcon><Close /></ElIcon>
				</button>
			</div>
			<template v-if="member">
				<div v-if="trail.length > 1" class="trail">
					<small>从 {{ root.displayName }} 出发 · {{ trail.length }} 跳</small>
					<button v-for="step in trail" :key="step.edge.groupId" @click="$emit('records', step.edge)">
						{{ step.edge.targetInstanceId === step.id ? "→" : "←" }} {{ step.edge.relationName }} ·
						{{ index.nodes.get(step.id)?.displayName }}
					</button>
				</div>
				<FactInspector
					:id="member"
					:center="root.instanceId"
					compact
					:editing="editing"
					@edit="$emit('edit', $event)"
					@open="$emit('open', $event)"
					@map="recenter"
					@records="$emit('records', $event)"
				/>
			</template>
			<template v-else-if="selection">
				<div class="side-tools">
					<button v-if="selection.card && selection.card.members.length > 1" class="fw-button" @click="expand(selection.card)">
						在图中展开 {{ selection.card.members.length }} 个实例
					</button>
					<input v-if="!query" v-model.trim="filter" class="fw-input" placeholder="筛选当前列表" aria-label="筛选当前列表" />
					<small>共 {{ items.length.toLocaleString() }} 项</small>
				</div>
				<template
					v-for="item in items.slice((page - 1) * size, page * size)"
					:key="'instanceId' in item ? item.instanceId : item.groupId"
				>
					<button v-if="'instanceId' in item" class="net-result" @click="selectMember(item.instanceId)">
						{{ item.displayName }}<small>{{ item.typeName }} · {{ item.businessIdentityText || item.instanceId }}</small>
					</button>
					<div v-else class="net-pair">
						<div class="fw-row">
							<b>{{ item.relationName }}{{ item.modelStatus === 'CUSTOM' ? ' · 模型外' : item.modelStatus === 'DEVIATION' ? ' · 待复核' : '' }}</b
							><button class="fw-text fw-end" @click="$emit('records', item)">{{ item.recordCount }} 条记录 ›</button>
						</div>
						<button @click="selectMember(item.sourceInstanceId)">
							{{ index.nodes.get(item.sourceInstanceId)?.displayName }}
						</button>
						→
						<button @click="selectMember(item.targetInstanceId)">
							{{ index.nodes.get(item.targetInstanceId)?.displayName }}
						</button>
					</div>
				</template>
				<div v-if="!items.length" class="fw-message">未找到匹配项</div>
				<ElPagination
					v-if="items.length > size"
					v-model:current-page="page"
					small
					:pager-count="5"
					:page-size="size"
					:total="items.length"
					layout="prev,pager,next"
				/>
			</template>
		</aside>
	</div>
</template>
<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from "vue";
import {
	Aim,
	ArrowLeft,
	Box,
	Close,
	Expand,
	Files,
	Fold,
	FullScreen,
	InfoFilled,
	Minus,
	OfficeBuilding,
	Plus,
	ScaleToOriginal
} from "@element-plus/icons-vue";
import { ElMessage } from "element-plus";
import type { FactSummary, FactRelationGroup, RelationRecordContext } from "../types";
import { factTypeColor } from "../presentation";
import {
	type Cluster,
	type FactIndex,
	type Wire,
	type Scope,
	layoutNetwork,
	matchesNode,
	neighborhood,
	pathSteps,
	wirePath,
	MAX_CARDS
} from "../network";
import FactInspector from "./FactInspector.vue";
const props = defineProps<{ index: FactIndex; root: FactSummary; editing: boolean }>();
const emit = defineEmits<{
	open: [id: string];
	center: [id: string];
	records: [edge: RelationRecordContext];
	edit: [id: string];
}>();
const scope = defineModel<Scope>("scope", { required: true });
const expanded = ref(new Set<string>()),
	wide = ref(false);
const net = computed(() => neighborhood(props.index, props.root.instanceId, scope.value));
const scopeNote = computed(() =>
	scope.value === "local"
		? "包含所有直接关联。沿关系继续展开，遇到与中心同类型的实例或与同类实例共享的节点时停止。保留范围内的交叉关系。"
		: "沿入向、出向不限跳数遍历全部可达实例。箭头保持原始方向，关系数量按记录计算。"
);
const graph = computed(() => layoutNetwork(net.value, expanded.value));
const paths = computed(() => {
	const reverse = new Set(graph.value.links.map(w => JSON.stringify([w.target.key, w.source.key])));
	return graph.value.links.map(link => {
		const text = link.name.length > 9 ? link.name.slice(0, 7) + "…" : link.name;
		return {
			...wirePath(link, reverse.has(JSON.stringify([link.source.key, link.target.key]))),
			link,
			text,
			width: text.length * 13 + 9
		};
	});
});
const color = (c: Cluster) => factTypeColor(c.members[0]!.objectTypeRef);
function shortName(label: string) {
	const prefix = props.root.displayName;
	const rest = label.startsWith(prefix) ? label.slice(prefix.length).replace(/^[ ·、_-]+/, "") : "";
	return rest.length >= 4 ? rest : label;
}
const label = (n: Cluster) => (n.members.length === 1 ? n.members[0]!.displayName : n.title);
const expandable = computed(() => graph.value.cards.filter(c => c.members.length > 1));
const hover = shallowRef<Cluster>(),
	hoverLink = shallowRef<Wire>(),
	pinned = shallowRef<Wire>();
const query = ref(""),
	filter = ref(""),
	member = ref(""),
	page = ref(1),
	size = 12;
type Item = FactSummary | FactRelationGroup;
const selection = shallowRef<{ title: string; items: Item[]; card?: Cluster }>();
const panel = computed(() => !!(selection.value || member.value));
const items = computed(() => {
	const q = filter.value.toLowerCase();
	const data = selection.value?.items ?? [];
	return q
		? data.filter(item =>
				"instanceId" in item
					? matchesNode(item, q)
					: item.relationName.toLowerCase().includes(q) ||
						matchesNode(props.index.nodes.get(item.sourceInstanceId)!, q) ||
						matchesNode(props.index.nodes.get(item.targetInstanceId)!, q)
			)
		: data;
});
const trail = computed(() => pathSteps(net.value, member.value));
const active = computed(() => {
	const cards = new Set<Cluster>(),
		links = new Set<Wire>();
	const picked = hover.value ?? (graph.value.owners.get(member.value) || selection.value?.card);
	const edge = hoverLink.value ?? pinned.value;
	if (hoverLink.value || (!hover.value && !member.value && edge)) {
		if (edge) {
			links.add(edge);
			cards.add(edge.source);
			cards.add(edge.target);
		}
	} else if (picked) {
		cards.add(picked);
		for (const w of graph.value.links) {
			if (
				(w.source === picked || w.target === picked) &&
				(!member.value ||
					hover.value ||
					w.groups.some(g => g.sourceInstanceId === member.value || g.targetInstanceId === member.value))
			) {
				links.add(w);
				cards.add(w.source);
				cards.add(w.target);
			}
		}
		if (!hover.value)
			for (const step of trail.value) {
				const w = graph.value.links.find(l => l.groups.includes(step.edge));
				if (w) {
					links.add(w);
					cards.add(w.source);
					cards.add(w.target);
				}
			}
	} else if (query.value) {
		const hits = new Set(items.value);
		for (const c of graph.value.cards) if (c.members.some(n => hits.has(n))) cards.add(c);
		for (const w of graph.value.links)
			if (w.groups.some(g => hits.has(g))) {
				links.add(w);
				cards.add(w.source);
				cards.add(w.target);
			}
	}
	return { cards, links, on: cards.size > 0 };
});
function close() {
	query.value = "";
	filter.value = "";
	member.value = "";
	selection.value = undefined;
	pinned.value = undefined;
	page.value = 1;
}
function showCard(c: Cluster) {
	close();
	if (c.members.length === 1) member.value = c.members[0]!.instanceId;
	else selection.value = { title: c.title, items: c.members, card: c };
}
function showLink(link: Wire) {
	close();
	pinned.value = link;
	selection.value = { title: link.name + " · " + link.count + " 条记录", items: link.groups };
}
const customGroups = computed(() => net.value.edges.filter(e => e.modelStatus === "CUSTOM"));
const deviations = computed(() => net.value.edges.filter(e => e.modelStatus === "DEVIATION"));
function showReview(custom: boolean) {
	close();
	selection.value = custom ? { title: "模型外关系", items: customGroups.value } : { title: "偏离模型的关系", items: deviations.value };
}
function showAll(edges: boolean) {
	close();
	selection.value = edges ? { title: "图内关系组", items: net.value.edges } : { title: "图内实例", items: net.value.nodes };
}
function selectMember(id: string) {
	member.value = id;
	if (expanded.value.size) locate(id);
}
function firstMatch() {
	const v = items.value[0];
	if (v && "instanceId" in v) selectMember(v.instanceId);
}
function recenter(id: string) {
	close();
	wide.value = false;
	emit("center", id);
}
watch(filter, () => (page.value = 1));
watch(query, q => {
	if (!q.trim()) return;
	const s = q.trim().toLowerCase();
	member.value = "";
	pinned.value = undefined;
	page.value = 1;
	filter.value = "";
	selection.value = {
		title: "图内查找",
		items: [
			...net.value.nodes.filter(n => matchesNode(n, s)),
			...net.value.edges.filter(e => e.relationName.toLowerCase().includes(s))
		]
	};
});
watch(
	() => query.value.trim(),
	s => {
		if (!s && selection.value?.title === "图内查找") close();
	}
);
function expand(c: Cluster) {
	if (graph.value.cards.length + c.members.length - 1 > MAX_CARDS) return limitMessage();
	close();
	expanded.value.add(c.key);
}
function limitMessage() {
	ElMessage.info("当前范围较大。为保持流畅，画布最多同时展开 " + MAX_CARDS + " 个卡片，可点击分组分页浏览全部成员。");
}
function toggleAll() {
	if (!expanded.value.size && net.value.nodes.length > MAX_CARDS) return limitMessage();
	close();
	expanded.value = expanded.value.size ? new Set() : new Set(expandable.value.map(c => c.key));
}

const board = ref<HTMLDivElement>(),
	x = ref(0),
	y = ref(0),
	zoom = ref(1),
	dragging = ref(false);
function fit() {
	const el = board.value,
		g = graph.value;
	if (!el?.clientWidth || !el.clientHeight) return;
	zoom.value = Math.min(1.35, el.clientWidth / g.width, el.clientHeight / g.height);
	x.value = (el.clientWidth - g.width * zoom.value) / 2 - g.left * zoom.value;
	y.value = (el.clientHeight - g.height * zoom.value) / 2 - g.top * zoom.value;
}
function scale(factor: number, cx = (board.value?.clientWidth ?? 0) / 2, cy = (board.value?.clientHeight ?? 0) / 2) {
	const z = Math.max(0.02, Math.min(3.5, zoom.value * factor));
	x.value = cx + ((x.value - cx) * z) / zoom.value;
	y.value = cy + ((y.value - cy) * z) / zoom.value;
	zoom.value = z;
}
function locate(id: string) {
	const card = graph.value.owners.get(id),
		el = board.value;
	if (!card || !el) return;
	zoom.value = Math.max(zoom.value, 1.1);
	x.value = el.clientWidth / 2 - card.x * zoom.value;
	y.value = el.clientHeight / 2 - card.y * zoom.value;
}
function wheel(ev: WheelEvent) {
	const rect = board.value!.getBoundingClientRect();
	scale(Math.exp(-Math.max(-400, Math.min(400, ev.deltaY)) * 0.0018), ev.clientX - rect.left, ev.clientY - rect.top);
}
let pan: { id: number; x: number; y: number; left: number; top: number } | undefined,
	block = false;
function down(e: PointerEvent) {
	if (e.button !== 0) return;
	block = false;
	pan = { id: e.pointerId, x: e.clientX, y: e.clientY, left: x.value, top: y.value };
}
function move(e: PointerEvent) {
	if (!pan || pan.id !== e.pointerId || !e.buttons) return;
	const dx = e.clientX - pan.x,
		dy = e.clientY - pan.y;
	if (!dragging.value && Math.hypot(dx, dy) < 4) return;
	board.value?.setPointerCapture(e.pointerId);
	dragging.value = true;
	x.value = pan.left + dx;
	y.value = pan.top + dy;
}
function up() {
	block = dragging.value;
	dragging.value = false;
	pan = undefined;
}
function catchDrag(e: MouseEvent) {
	if (block) {
		e.stopPropagation();
		block = false;
	}
}
function handleKey(e: KeyboardEvent) {
	if (e.key === "Escape" && !document.querySelector(".el-overlay:not([style*='display: none'])")) {
		if (panel.value) close();
		else wide.value = false;
	}
}
let observer: ResizeObserver;
watch(net, () => {
	close();
	expanded.value = new Set();
	hover.value = undefined;
	hoverLink.value = undefined;
});
watch(graph, () => nextTick(fit));
onMounted(() => {
	observer = new ResizeObserver(fit);
	observer.observe(board.value!);
	fit();
	window.addEventListener("keydown", handleKey);
});
onBeforeUnmount(() => {
	observer?.disconnect();
	window.removeEventListener("keydown", handleKey);
});
defineExpose({ scope, net, fit, wide });
</script>
<style scoped>
.fact-network {
	position: relative;
	display: flex;
	flex: 1;
	min-width: 0;
	min-height: 0;
	container: network / inline-size;
	background: #f8faff;
}

.fact-network.wide {
	position: fixed;
	inset: 0;
	z-index: 1450;
}

.map-pane {
	display: flex;
	flex: 1;
	flex-direction: column;
	min-width: 0;
	container: map / inline-size;
	background-color: #f8faff;
	background-image: radial-gradient(#d6e1f4 0.8px, transparent 1px);
	background-size: 18px 18px;
}

.net-head {
	min-width: 0;
	padding: 13px 17px 2px;
}

.net-title {
	display: block;
	max-width: 100%;
	font-size: 18px;
	font-weight: 650;
	line-height: 27px;
	text-align: left;
}

.net-counts {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	column-gap: 3px;
	font-size: 12px;
	line-height: 20px;
	color: #536f98;
	white-space: nowrap;
}

.net-counts .el-icon {
	margin-left: 4px;
	vertical-align: middle;
}

.review-legend { margin-left: 8px; }
.review-legend.custom { color: #2476ce; border-bottom: 1px dashed; }
.review-legend.deviation { color: #b45c05; border-bottom: 1px solid; }
.net-title:hover,
.net-counts button:hover {
	color: var(--blue);
}

.net-query {
	width: clamp(150px, 18cqw, 210px);
}

.net-board {
	position: relative;
	flex: 1;
	min-height: 0;
	overflow: hidden;
	touch-action: none;
	cursor: grab;
	user-select: none;
}

.net-board.dragging,
.net-board.dragging * {
	cursor: grabbing;
}

.world {
	position: absolute;
	top: 0;
	left: 0;
	width: 0;
	height: 0;
	transform-origin: 0 0;
}

.wires {
	position: absolute;
	top: 0;
	left: 0;
	overflow: visible;
}

.wire {
	color: #5074a4;
	cursor: pointer;
}

.wire .line {
	pointer-events: none;
	fill: none;
	stroke: #8ca8d6;
	stroke-width: 1.6;
}

.wire.custom .line { stroke: #2476ce; stroke-dasharray: 6 4; }
.wire.deviation .line { stroke: #d97706; }
.wire .hit {
	fill: none;
	stroke: transparent;
	stroke-width: 14;
}

.wire.lit .line,
.wire:hover .line {
	stroke: var(--blue);
	stroke-width: 2.5;
}

.wire.lit,
.wire:hover {
	color: var(--blue);
}

.wire text {
	font-size: 12.5px;
	font-weight: 500;
	fill: currentColor;
}

.wire rect {
	fill: #f8faff;
}

.wire.weak {
	opacity: 0.16;
}

.node {
	position: absolute;
	display: flex;
	flex-direction: column;
	gap: 4px;
	align-items: stretch;
	justify-content: center;
	padding: 9px 12px;
	font-size: 13px;
	line-height: 17px;
	color: #465e7f;
	text-align: left;
	white-space: normal;
	background: #fff;
	border: 1px solid #d1def1;
	border-radius: 11px;
	box-shadow: 0 3px 9px #18366f09;
}

.node-title {
	display: flex;
	gap: 7px;
	align-items: center;
	font-size: 15px;
	line-height: 20px;
	color: #1c3759;
}

.node-title .el-icon {
	font-size: 18px;
	color: var(--c);
}

.node-title b {
	padding: 0 6px;
	margin-left: auto;
	font-size: 12px;
	color: color-mix(in srgb, var(--c) 77%, black);
	background: color-mix(in srgb, var(--c) 12%, white);
	border-radius: 5px;
}

.node.hub {
	gap: 7px;
	align-items: center;
	color: white;
	background: linear-gradient(130deg, #4689ff, #2456ed);
	border-color: #2867ec;
	box-shadow:
		0 0 0 5px #dce9ff,
		0 5px 18px #275bba26;
}

.node.hub .node-title {
	font-size: 19px;
	line-height: 26px;
	color: #fff;
}

.node.hub span {
	max-width: 100%;
}

.node.hub .el-icon {
	font-size: 21px;
	color: white;
}

.node.weak {
	opacity: 0.42;
}

.node:hover,
.node.lit {
	border-color: #5592f5;
	box-shadow: 0 0 0 3px #3478e92b;
}

footer {
	flex: none;
	min-height: 49px;
	padding: 0 14px;
	background: #fff;
	border-top: 1px solid var(--line);
}

.net-help {
	font-size: 12px;
	color: #627999;
}

.zoom-tools {
	gap: 2px;
}

.percent {
	min-width: 49px;
}

.net-side {
	z-index: 2;
	width: clamp(306px, 28%, 390px);
	overflow: auto;
	overflow-wrap: anywhere;
	background: white;
	border-left: 1px solid var(--line);
}

.side-title {
	position: sticky;
	top: 0;
	z-index: 1;
	padding: 10px 15px;
	background: white;
	border-bottom: 1px solid var(--line);
}

.side-tools {
	display: grid;
	gap: 10px;
	padding: 14px 16px 8px;
}

.trail {
	display: grid;
	gap: 5px;
	padding: 11px 13px;
	margin: 11px 15px 0;
	background: #f2f6ff;
	border-radius: 8px;
}

.trail button,
.net-pair button {
	color: #215ac1;
	text-align: left;
}

.net-result,
.net-pair {
	display: block;
	width: 100%;
	padding: 12px 16px;
	line-height: 1.6;
	text-align: left;
	border-bottom: 1px solid #eaf0f9;
}

.net-result:hover {
	color: var(--blue);
	background: #f2f6ff;
}

.net-result small {
	display: block;
}

.net-pair .fw-row {
	margin-bottom: 5px;
}

.net-side .el-pagination {
	justify-content: center;
	padding: 12px 4px;
}

@container network (max-width:830px) {
	.net-side {
		position: absolute;
		top: 0;
		right: 0;
		bottom: 0;
		width: min(350px, 96%);
		box-shadow: -4px 0 24px #27457114;
	}
}

@container map (max-width:760px) {
	.net-help {
		display: none;
	}

	.zoom-tools {
		gap: 0;
	}
}

@container map (max-width:570px) {
	.net-head {
		flex-wrap: wrap;
		padding: 8px;
	}

	.net-head .fw-fill {
		flex-basis: 100%;
	}

	.net-query {
		flex: 1;
		min-width: 60px;
	}

	footer {
		gap: 3px;
		padding: 0 4px;
	}

	footer .fw-icon {
		width: 24px;
	}

	.percent {
		min-width: 41px;
	}
}
</style>
