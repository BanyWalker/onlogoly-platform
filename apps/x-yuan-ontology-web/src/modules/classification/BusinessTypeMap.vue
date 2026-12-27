<script setup lang="ts">
import { computed, ref, onMounted, nextTick, watch, onBeforeUnmount } from "vue";

interface Item {
	dimensionId: string;
	dimension: string;
	termId: string;
	name: string;
	code: string;
	path: string;
	count: number;
	total: number;
	description?: string;
}
const props = defineProps<{
	groups: { id: string; name: string; items: Item[] }[];
	initialOwner: string;
	initialDim?: string;
	initialTerm?: string;
	initialQuery?: string;
	back: string;
	writable: boolean;
}>();
const emit = defineEmits<{
	close: [];
	action: [kind: "list" | "add" | "create", owner: string, dimension: string, term: string];
}>();
const root = ref<HTMLElement>(),
	board = ref<HTMLElement>(),
	query = ref(props.initialQuery ?? "");
const ownerId = ref(props.initialOwner),
	dimId = ref(props.initialDim),
	termId = ref(props.initialTerm);
const owner = computed(() => props.groups.find(g => g.id === ownerId.value) ?? props.groups[0]);
const dimensions = computed(() => {
	const map = new Map<string, { id: string; name: string; items: Item[] }>();
	const q = query.value.trim().toLowerCase();
	for (const t of owner.value?.items ?? []) {
		if (q && ![t.name, t.code, t.dimension, t.termId, t.path, owner.value?.name].some(s => s?.toLowerCase().includes(q)))
			continue;
		const group = map.get(t.dimensionId) ?? { id: t.dimensionId, name: t.dimension, items: [] };
		group.items.push(t);
		map.set(t.dimensionId, group);
	}
	return [...map.values()];
});
const dim = computed(() => dimensions.value.find(g => g.id === dimId.value) ?? dimensions.value[0]);
const selected = computed(() => dim.value?.items.find(t => t.termId === termId.value) ?? dim.value?.items[0]);
const pageSize = 12;
const currentPage = computed(() =>
	Math.floor(Math.max(0, dim.value?.items.findIndex(t => t === selected.value) ?? 0) / pageSize)
);
const visible = computed(() => dim.value?.items.slice(currentPage.value * pageSize, (currentPage.value + 1) * pageSize) ?? []);
function changePage(step: number) {
	const target = dim.value?.items[(currentPage.value + step) * pageSize];
	if (!target) return;
	dimId.value = target.dimensionId;
	termId.value = target.termId;
	reveal();
}
function changeOwner() {
	query.value = "";
	dimId.value = undefined;
	termId.value = undefined;
}
function chooseDimension(id: string) {
	dimId.value = id;
	termId.value = undefined;
}
function action(kind: "list" | "add" | "create") {
	const t = selected.value;
	if (t && owner.value) emit("action", kind, owner.value.id, t.dimensionId, t.termId);
}
const level = ref<HTMLElement>();
const observer = new ResizeObserver(() => position());
function position() {
	const el = level.value;
	if (!el) return;
	const buttons = Array.from(el.querySelectorAll<HTMLElement>(".bt-dim"));
	const active = el.querySelector<HTMLElement>(".bt-dim.active");
	if (!active || !buttons.length) return;
	const center = (b: HTMLElement) => b.offsetTop + b.offsetHeight / 2;
	const offset = center(active) - el.offsetHeight / 2;
	el.style.setProperty("--start", Math.min(0, offset) + "px");
	el.style.setProperty("--length", Math.abs(offset) + "px");
	el.style.setProperty("--first", center(buttons[0]!) + "px");
	el.style.setProperty("--last", el.offsetHeight - center(buttons.at(-1)!) + "px");
}
watch(level, el => {
	observer.disconnect();
	if (el) observer.observe(el);
});
onBeforeUnmount(() => observer.disconnect());
function reveal() {
	nextTick(() => {
		position();
		if (!board.value) return;
		const el = board.value.querySelector<HTMLElement>(".bt-node.active");
		if (el) el.scrollIntoView({ block: "nearest", inline: "nearest" });
	});
}
onMounted(() => {
	root.value?.focus({ preventScroll: true });
	reveal();
});
watch([dimId, ownerId, query], reveal);
</script>

<template>
	<section
		ref="root"
		class="bt-map"
		tabindex="-1"
		aria-label="业务类型拓扑"
		@keydown.esc.stop="query ? (query = '') : emit('close')"
	>
		<div class="bt-bar">
			<button class="bt-back" @click="emit('close')">
				<svg viewBox="0 0 24 24"><path d="M19 12H5m7-7-7 7 7 7" /></svg>返回{{ back }}
			</button>
			<span class="bt-rule"></span>
			<strong>业务类型</strong>
			<select v-model="ownerId" aria-label="切换关联对象类型" @change="changeOwner">
				<option v-for="g in groups" :key="g.id" :value="g.id">{{ g.name }} · {{ g.items.length }} 种</option>
			</select>
			<slot name="source" />
			<label class="bt-search">
				<svg viewBox="0 0 24 24">
					<circle cx="10.5" cy="10.5" r="7" />
					<path d="m16 16 5 5" />
				</svg>
				<input v-model="query" type="search" aria-label="搜索业务类型" placeholder="搜索业务类型、维度或编码" />
			</label>
		</div>
		<div v-if="owner && dim" ref="board" class="bt-board">
			<div class="bt-flow">
				<div class="bt-heading">
					<span>对象类型</span><span>分类维度</span
					><span
						>业务类型 <small>{{ dim.items.length }} 种</small></span
					>
				</div>
				<div class="bt-network">
					<div class="bt-origin">
						<svg viewBox="0 0 24 24"><path d="m12 2 9 5v10l-9 5-9-5V7l9-5ZM3 7l9 5 9-5M12 12v10M7 5l9 5" /></svg>
						<strong>{{ owner.name }}</strong>
						<small>{{ new Set(owner.items.map(t => t.dimensionId)).size }} 个维度 · {{ owner.items.length }} 种</small>
					</div>
					<div ref="level" class="bt-level">
						<button
							v-for="d in dimensions"
							:key="d.id"
							class="bt-dim"
							:class="{ active: d.id === dim.id }"
							:aria-pressed="d.id === dim.id"
							@click="chooseDimension(d.id)"
						>
							<span>{{ d.name }}</span
							><b>{{ d.items.length }}</b>
						</button>
					</div>
					<div class="bt-types" :class="{ single: dim.items.length < 5 }">
						<button
							v-for="t in visible"
							:key="t.termId"
							class="bt-node"
							:class="{ active: t === selected }"
							:aria-pressed="t === selected"
							:data-business-term="t.termId"
							:title="t.path + ' · ' + t.count + ' 个实例'"
							@click="
								dimId = dim.id;
								termId = t.termId;
							"
							@dblclick="action('list')"
						>
							<svg viewBox="0 0 24 24">
								<path d="M9 14 15 8M7 11l-2 2a4.2 4.2 0 0 0 6 6l3-3M17 13l2-2a4.2 4.2 0 0 0-6-6l-3 3" />
							</svg>
							<span>{{ t.name }}</span
							><small>{{ t.count }} 实例</small>
						</button>
						<div v-if="dim.items.length > pageSize" class="bt-pages">
							<button aria-label="上一页" :disabled="!currentPage" @click="changePage(-1)">‹</button>
							<span>{{ currentPage + 1 }} / {{ Math.ceil(dim.items.length / pageSize) }}</span>
							<button aria-label="下一页" :disabled="(currentPage + 1) * pageSize >= dim.items.length" @click="changePage(1)">
								›
							</button>
						</div>
					</div>
				</div>
			</div>
		</div>
		<div v-else class="bt-empty">没有匹配的业务类型<button v-if="query" @click="query = ''">清除搜索</button></div>
		<div v-if="selected && owner" class="bt-info">
			<div class="bt-detail">
				<strong>{{ selected.name }}</strong
				><code v-if="selected.code">{{ selected.code }}</code>
				<div>
					{{ owner.name }} · {{ selected.dimension }} / {{ selected.path
					}}<span v-if="selected.total > selected.count"> · 另有 {{ selected.total - selected.count }} 个仅分类</span>
				</div>
				<p v-if="selected.description">{{ selected.description }}</p>
			</div>
			<div class="bt-actions">
				<slot name="actions" :item="selected" :owner="owner.id" />
				<button @click="action('list')">查看实例 ({{ selected.count }})</button>
				<button v-if="writable" @click="action('add')">添加已有实例</button>
				<button v-if="writable" class="bt-new" @click="action('create')">＋ 新建{{ selected.name }}</button>
			</div>
		</div>
	</section>
</template>
<style scoped>
.bt-map {
	position: absolute;
	inset: 0;
	z-index: 60;
	display: flex;
	flex-direction: column;
	container-type: size;
	overflow: hidden;
	font:
		14px/1.5 "Microsoft YaHei UI",
		"PingFang SC",
		sans-serif;
	color: #193452;
	outline: none;
	background: #f6f9fe;

	--bt-green: #067e6a;
	--bt-wire: #67bda9;
}

.bt-map * {
	box-sizing: border-box;
}

.bt-map button,
.bt-map select,
.bt-map input {
	padding: 8px 13px;
	font: inherit;
	color: inherit;
	cursor: pointer;
	outline-offset: 2px;
	background: white;
	border: 1px solid #d2dfed;
	border-radius: 8px;
}

.bt-map button:hover {
	color: #1c63d8;
	background: #f4f9ff;
	border-color: #78a6ee;
}

.bt-map svg {
	flex: none;
	width: 18px;
	height: 18px;
	fill: none;
	stroke: currentcolor;
	stroke-width: 1.9;
	stroke-linecap: round;
	stroke-linejoin: round;
}

.bt-bar,
.bt-search,
.bt-map button,
.bt-actions,
.bt-info,
.bt-empty {
	display: flex;
	gap: 9px;
	align-items: center;
}

.bt-bar,
.bt-info {
	flex-wrap: wrap;
	gap: 14px;
	padding: 14px 24px;
	background: white;
	border-bottom: 1px solid #dae4f1;
}

.bt-map .bt-back {
	padding-left: 0;
	color: #265cc4;
	border: 0;
}

.bt-rule {
	height: 20px;
	border-left: 1px solid #d7e0ee;
}

.bt-bar strong,
.bt-detail strong {
	font-size: 17px;
}

.bt-bar select {
	max-width: 230px;
	font-weight: 500;
}

.bt-search {
	padding: 0 12px;
	margin-left: auto;
	color: #647996;
	background: #f7f9fc;
	border: 1px solid #dce5f0;
	border-radius: 8px;
}

.bt-search input {
	width: 215px;
	padding: 8px 0;
	color: #243a58;
	cursor: text;
	background: none;
	border: 0;
}

.bt-board,
.bt-empty {
	display: flex;
	flex: 1;
	min-height: 0;
	overflow: auto;
	background:
		radial-gradient(#d7e4f2 0.9px, transparent 1px) 0 0/20px 20px,
		#f8fbff;
}

.bt-empty {
	justify-content: center;
}

.bt-flow {
	width: min(100%, 1430px);
	padding: 28px clamp(26px, 4cqw, 74px) 40px;
	margin: auto;

	--gap: clamp(52px, 6.5cqw, 114px);
	--cols: minmax(148px, 1fr) minmax(190px, 1.36fr) minmax(285px, 3.25fr);
}

.bt-heading,
.bt-network {
	display: grid;
	grid-template-columns: var(--cols);
	gap: var(--gap);
	align-items: center;
}

.bt-heading {
	margin-bottom: 28px;
	font-weight: 550;
	color: #627994;
	text-align: center;
	letter-spacing: 1px;
}

.bt-heading small {
	margin-left: 6px;
	color: var(--bt-green);
}

.bt-origin,
.bt-dim,
.bt-node,
.bt-types,
.bt-level {
	position: relative;
}

.bt-origin {
	display: grid;
	gap: 7px;
	justify-items: center;
	padding: 22px 10px;
	color: white;
	text-align: center;
	overflow-wrap: anywhere;
	background: linear-gradient(122deg, #3878f2, #2157d7);
	border-radius: 15px;
	box-shadow: 0 5px 16px #2166e423;
}

.bt-origin strong {
	font-size: 20px;
}

.bt-origin small {
	font-size: 13px;
	color: #e1eeff;
}

.bt-origin svg {
	width: 26px;
	height: 26px;
	stroke-width: 1.6;
}

.bt-level,
.bt-types {
	display: grid;
	gap: 14px;
	min-width: 0;
}

.bt-dim,
.bt-node {
	text-align: left;
	overflow-wrap: anywhere;
	white-space: normal;
	box-shadow: 0 2px 5px #2f537509;
}

.bt-map .bt-dim {
	justify-content: space-between;
	min-height: 48px;
	padding: 9px 14px;
	white-space: normal;
}

.bt-dim b {
	padding: 1px 7px;
	font-size: 13px;
	color: #596e87;
	background: #edf2f8;
	border-radius: 5px;
}

.bt-map .bt-dim.active {
	font-weight: 600;
	color: #205bcc;
	background: #eff6ff;
	border: 1.6px solid #427cf0;
}

.bt-dim.active b {
	color: white;
	background: #2964e5;
}

.bt-types {
	grid-template-columns: repeat(2, minmax(0, 1fr));
	gap: 14px 18px;
	align-content: center;
	padding: 20px;
	background: #eaf8f5cc;
	border: 1px solid #b1ded4;
	border-radius: 16px;
}

.bt-types.single {
	grid-template-columns: minmax(0, 1fr);
}

.bt-map .bt-node {
	justify-content: flex-start;
	min-height: 57px;
	padding: 12px 13px;
	font-size: 15px;
	font-weight: 550;
	white-space: normal;
	border-color: #b4dbd3;
	border-radius: 10px;
}

.bt-node svg {
	color: #169780;
}

.bt-node small {
	flex: none;
	margin-left: auto;
	font-size: 12px;
	font-weight: 400;
	color: #51796f;
}

.bt-map .bt-node.active,
.bt-map .bt-node:hover {
	color: #02745f;
	background: #fff;
	border-color: #11967f;
	box-shadow: 0 0 0 2px #129e8223;
}

.bt-node.active small {
	padding: 2px 5px;
	color: #057561;
	background: #e4f8f1;
	border-radius: 5px;
}

.bt-origin::after,
.bt-dim::before,
.bt-dim.active::after,
.bt-level::before,
.bt-types::before {
	position: absolute;
	pointer-events: none;
	content: "";
}

.bt-origin::after,
.bt-dim::before,
.bt-dim.active::after,
.bt-types::before {
	top: 50%;
	width: calc(var(--gap) / 2 + 2px);
	border-top: 1.6px solid #97b4e0;
}

.bt-origin::after,
.bt-dim.active::after {
	left: 100%;
}

.bt-dim::before,
.bt-types::before {
	right: 100%;
}

.bt-level::before {
	top: var(--first);
	bottom: var(--last);
	left: calc(var(--gap) / -2);
	border-left: 1.5px solid #97b4e0;
}

.bt-dim.active::after,
.bt-types::before {
	border-top: 2px dashed var(--bt-wire);
}

.bt-level:has(.bt-dim:nth-child(2))::after {
	position: absolute;
	top: calc(50% + var(--start));
	right: calc(var(--gap) / -2);
	height: var(--length);
	content: "";
	border-right: 2px dashed var(--bt-wire);
}

.bt-info {
	justify-content: space-between;
	border-top: 1px solid #dce6ef;
	border-bottom: 0;
	box-shadow: 0 -3px 14px #1c426805;
}

.bt-detail {
	flex: 1;
	min-width: min(300px, 100%);
	overflow-wrap: anywhere;
}

.bt-detail code {
	padding: 3px 6px;
	margin-left: 10px;
	color: #54718b;
	background: #ecf1f8;
	border-radius: 5px;
}

.bt-detail div,
.bt-detail p {
	margin: 4px 0 0;
	font-size: 13px;
	color: #47607d;
}

.bt-detail p {
	max-height: 60px;
	overflow: auto;
	color: #657990;
}

.bt-actions {
	flex-wrap: wrap;
}

.bt-map .bt-new {
	color: white;
	white-space: normal;
	background: #2463e9;
	border-color: #2463e9;
}

.bt-map .bt-new:hover {
	background: #134fce;
}

@container (max-width:1080px) {
	.bt-flow {
		--cols: 150px 192px minmax(236px, 1fr);
		--gap: 48px;
	}

	.bt-types {
		grid-template-columns: 1fr;
		gap: 9px;
		padding: 12px;
	}

	.bt-map .bt-node {
		min-height: 44px;
		padding: 8px 12px;
	}

	.bt-bar,
	.bt-info {
		gap: 8px;
		padding: 10px 16px;
	}
}

@container (max-width:770px) {
	.bt-network {
		display: flex;
		flex-direction: column;
		gap: 16px;
		align-items: stretch;
	}

	.bt-heading,
	.bt-level::before,
	.bt-level::after,
	.bt-map button::before,
	.bt-map button::after,
	.bt-types::before,
	.bt-origin::after {
		display: none;
	}

	.bt-origin {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: center;
		padding: 12px;
	}

	.bt-level {
		display: flex;
		gap: 7px;
		overflow: auto;
	}

	.bt-map .bt-dim {
		flex: none;
		min-height: 38px;
	}

	.bt-flow {
		padding: 15px;
	}

	.bt-bar strong,
	.bt-rule {
		display: none;
	}

	.bt-search {
		width: 100%;
		margin: 0;
	}

	.bt-search input {
		width: 100%;
	}

	.bt-map .bt-actions button {
		padding: 6px;
		font-size: 12px;
	}

	.bt-info {
		max-height: 38%;
		overflow: auto;
	}
}

.bt-pages {
	display: flex;
	grid-column: 1/-1;
	gap: 10px;
	align-items: center;
	justify-content: center;
	color: #315b54;
}

.bt-pages button {
	padding: 0 10px;
	font-size: 18px;
}

.bt-pages button:disabled {
	cursor: default;
	opacity: 0.45;
}

@container (min-width:900px) and (max-width:1080px) {
	.bt-types {
		grid-template-columns: repeat(2, minmax(0, 1fr));
	}

	.bt-map .bt-node {
		padding: 6px;
		font-size: 13px;
	}

	.bt-node svg {
		display: none;
	}
}

@container (min-width:771px) and (max-height:840px) {
	.bt-flow {
		padding-block: 16px;
	}

	.bt-heading {
		margin-bottom: 16px;
	}

	.bt-level,
	.bt-types {
		gap: 9px;
	}

	.bt-map .bt-dim {
		min-height: 39px;
		padding: 6px 11px;
	}

	.bt-map .bt-node {
		min-height: 48px;
		padding: 8px 10px;
	}

	.bt-types {
		padding: 15px;
	}

	.bt-bar,
	.bt-info {
		padding-block: 9px;
	}
}

@container (min-width:771px) and (max-height:710px) {
	.bt-level {
		gap: 6px;
	}

	.bt-map .bt-dim {
		min-height: 36px;
	}

	.bt-heading {
		margin-bottom: 11px;
	}

	.bt-types {
		padding: 10px;
	}

	.bt-map .bt-node {
		min-height: 42px;
	}

	.bt-flow {
		padding-block: 10px;
	}
}

@container (min-width:771px) and (max-width:899px) {
	.bt-types {
		align-content: start;
		max-height: 55cqh;
		overflow-y: auto;
	}

	.bt-dim.active::after {
		width: calc(var(--gap) + 2px);
		clip-path: polygon(0 0, 50% 0, 50% 100%, 0 100%);
	}
}
</style>
