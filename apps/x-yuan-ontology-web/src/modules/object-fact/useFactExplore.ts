import { computed, ref, shallowRef, watch, type Ref } from "vue";
import { ElMessage } from "element-plus";
import type { FactSummary, FactRelationGroup } from "./types";
import { neighborhood, pathSteps, type FactIndex, type Scope } from "./network";
import {
	inventory,
	traverse,
	within,
	neighbors,
	references,
	pairPages,
	unique,
	ends,
	subset,
	includeSelected,
	CARD_NEIGHBORS
} from "./network-explore";
import { distribution } from "./distribution";
import { atlasSubset } from "./atlas";

export type Display = "group" | "atlas" | "rel" | "dense";
export function useFactExplore(
	props: {
		index: FactIndex;
		root: FactSummary;
		revision: number;
		startInOverview: boolean;
		appearance: (n: FactSummary) => { color: string };
	},
	scope: Ref<Scope>,
	close: () => void,
	selectedIds: () => ReadonlySet<string>
) {
	const mode = ref<Display>("group"),
		globalView = ref(props.startInOverview);
	const focus = computed(() => props.root.instanceId);
	const library = computed(() => inventory(props.index));
	const walk = computed(() => traverse(props.index, focus.value));
	const depth = ref(1),
		targetId = ref(""),
		links = ref("all");
	const range = computed(() => within(walk.value, depth.value));
	const kind = ref<"node" | "pairs" | "path">("node");
	const reach = computed(() => mode.value === "rel" && kind.value === "node" && (depth.value === 0 || depth.value >= 3));
	const target = computed(
		() => range.value.net.nodes.find(n => n.instanceId === targetId.value) ?? range.value.layers.at(-1)?.[0] ?? props.root
	);
	const steps = computed(() => pathSteps(range.value.net, target.value.instanceId));
	const limited = computed(() => depth.value >= 3 && kind.value === "node");
	const grouped = computed(() =>
		globalView.value
			? library.value.main
			: limited.value
				? range.value.net
				: scope.value === "connected"
					? walk.value.full
					: neighborhood(props.index, focus.value, "local")
	);
	const all = computed(() => (globalView.value ? library.value.full : grouped.value));
	const evidence = computed(() => references(props.index, {}));
	const batch = ref(0),
		direction = ref("all"),
		name = ref(""),
		search = ref(""),
		branch = ref("");
	const pairs = shallowRef<FactRelationGroup[]>([]),
		path = shallowRef<FactRelationGroup[]>([]),
		pathIds = shallowRef<string[]>([]);
	const visible = computed(() =>
		neighbors(props.index, focus.value, {
			direction: direction.value,
			name: name.value,
			search: search.value,
			branch: branch.value,
			depth: depth.value,
			page: batch.value
		})
	);
	const packed = computed(() => pairPages(pairs.value.filter(e => !name.value || name.value === e.relationName)));
	const selected = computed(() =>
		mode.value === "rel" && kind.value === "node" && !reach.value
			? [...selectedIds()].filter(id => id !== focus.value && props.index.nodes.has(id))
			: []
	);
	const selectedPage = ref(0);
	watch(selected, (ids, old) => {
		const last = Math.max(0, Math.ceil(ids.length / CARD_NEIGHBORS) - 1);
		selectedPage.value = ids.length > old.length ? last : Math.min(selectedPage.value, last);
	});
	const names = computed(() => (kind.value === "node" ? visible.value.names : unique(pairs.value.map(e => e.relationName))));
	const detail = computed(() => {
		const root = kind.value === "path" ? pathIds.value[0]! : focus.value;
		let ids: string[], edges: FactRelationGroup[];
		let selectionPages = 0;
		switch (kind.value) {
			case "node": {
				ids = visible.value.nodes.map(n => n.instanceId);
				edges = [...visible.value.edges];
				if (selected.value.length) {
					const result = includeSelected(
						props.index,
						root,
						ids,
						edges,
						selected.value,
						selectedPage.value,
						direction.value,
						name.value
					);
					ids = result.ids;
					edges = result.edges;
					selectionPages = result.pages;
				}
				break;
			}
			case "path":
				ids = pathIds.value;
				edges = path.value;
				break;
			default:
				edges = packed.value[batch.value] ?? [];
				ids = edges.flatMap(ends);
		}
		const nodes = unique(ids).map(id => props.index.nodes.get(id)!);
		return {
			net: subset(
				nodes,
				edges.filter(e => e.recordCount),
				root
			),
			edges,
			selectionPages,
			refs: edges.filter(e => !e.recordCount)
		};
	});
	const pages = computed(() =>
		kind.value === "node"
			? detail.value.selectionPages || Math.ceil(visible.value.total / visible.value.size)
			: packed.value.length
	);
	const currentPage = computed({
		get: () => (detail.value.selectionPages ? selectedPage.value : batch.value),
		set: (value: number) => {
			if (detail.value.selectionPages) selectedPage.value = value;
			else batch.value = value;
		}
	});
	const atlasRelation = ref("");
	const net = computed(() => {
		if (mode.value === "atlas") return atlasSubset(library.value.full, atlasRelation.value);
		if (mode.value !== "rel") return all.value;
		return reach.value ? range.value.net : detail.value.net;
	});
	const dense = computed(() =>
		distribution(
			grouped.value.nodes,
			props.appearance,
			globalView.value ? library.value.others.flatMap(p => p.nodes) : [],
			globalView.value ? library.value.isolated : []
		)
	);
	function resetFilter() {
		batch.value = 0;
		direction.value = "all";
		name.value = "";
		search.value = "";
		branch.value = "";
	}
	function level(i: number) {
		close();
		resetFilter();
		kind.value = "node";
		depth.value = i;
		if (i === 0 || i >= 3) scope.value = "connected";
		if (i === 1 || i === 2) {
			links.value = "all";
			targetId.value = "";
		} else if ((walk.value.dist.get(targetId.value) ?? Infinity) > (i || Infinity)) targetId.value = "";
	}
	function reset() {
		level(1);
		atlasRelation.value = "";
		path.value = [];
		pairs.value = [];
		pathIds.value = [];
	}
	function switchMode(next: Display) {
		close();
		atlasRelation.value = "";
		if (next === "atlas" && !globalView.value) {
			globalView.value = true;
			reset();
		}
		if (next === "rel" && globalView.value) {
			globalView.value = false;
			reset();
		}
		mode.value = next;
	}
	function home() {
		switchMode("group");
		globalView.value = true;
		reset();
	}
	function openPairs(edges: FactRelationGroup[]) {
		close();
		mode.value = "rel";
		resetFilter();
		pairs.value = edges;
		kind.value = "pairs";
	}
	function expandFrom(id: string) {
		level(2);
		branch.value = id;
	}
	function findPath(to: string, from = focus.value) {
		const graph = from === focus.value ? walk.value.full : neighborhood(props.index, from, "connected");
		const trail = pathSteps(graph, to);
		if (!trail.length) {
			ElMessage.info("没有找到这两个实例之间的路径");
			return false;
		}
		close();
		resetFilter();
		kind.value = "path";
		path.value = trail.map(s => s.edge);
		pathIds.value = [from, ...trail.map(s => s.id)];
		return true;
	}
	function chooseTarget(id: string) {
		if (!range.value.net.nodes.some(n => n.instanceId === id)) return false;
		close();
		targetId.value = id;
		return true;
	}
	watch(
		direction,
		() => {
			name.value = "";
		},
		{ flush: "sync" }
	);
	watch(
		[direction, name, search],
		() => {
			if (mode.value === "rel" && selectedIds().size) close();
			batch.value = 0;
			branch.value = "";
		},
		{ flush: "sync" }
	);
	watch([focus, () => props.index], reset);
	return {
		limited,
		mode,
		globalView,
		home,
		focus,
		library,
		grouped,
		walk,
		depth,
		targetId,
		links,
		range,
		kind,
		reach,
		target,
		steps,
		evidence,
		batch: currentPage,
		direction,
		name,
		search,
		branch,
		visible,
		pages,
		names,
		detail,
		net,
		atlasRelation,
		dense,
		level,
		switchMode,
		openPairs,
		expandFrom,
		findPath,
		chooseTarget,
		reset
	};
}
