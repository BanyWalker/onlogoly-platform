import { computed, ref, shallowRef, watch, type Ref } from "vue";
import { ElMessage } from "element-plus";
import { factApi } from "./api";
import type { FactSummary, FactRelationGroup } from "./types";
import { indexFacts, neighborhood, pathSteps, type FactIndex, type Scope } from "./network";
import {
	inventory,
	traverse,
	within,
	neighbors,
	references,
	pairPages,
	unique,
	ends,
	citation,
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
	const kind = ref<"node" | "pairs" | "path" | "citation">("node");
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
	const evidence = shallowRef(references(props.index, {})),
		proofStatus = ref<"ready" | "waiting" | "failed">("waiting");
	const proof = ref(""),
		showProof = ref<boolean>(),
		proofPage = ref(0),
		batch = ref(0),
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
	const owners = computed(() => visible.value.nodes.filter(n => evidence.value.refs.has(n.instanceId)));
	const preferred = computed(() => {
		const candidates = owners.value.filter(n => evidence.value.codes.has(n.instanceId));
		return (
			candidates.find(n => n.instanceId === focus.value) ??
			((props.index.adjacent.get(focus.value)?.length ?? 0) <= 3 ? candidates[0] : undefined)
		);
	});
	const anchor = computed(() => owners.value.find(n => n.instanceId === proof.value) ?? preferred.value ?? owners.value[0]);
	const showing = computed(() => showProof.value ?? !!preferred.value);
	const documents = computed(() => evidence.value.refs.get(anchor.value?.instanceId ?? "") ?? []);
	const proofSize = computed(() => Math.max(1, Math.min(3, 9 - visible.value.nodes.length)));
	const citations = computed(() => [
		...(evidence.value.citedBy.get(focus.value) ?? []).map(id => citation(focus.value, id)),
		...(evidence.value.usedBy.get(focus.value) ?? [])
	]);
	const packed = computed(() =>
		pairPages(kind.value === "citation" ? citations.value : pairs.value.filter(e => !name.value || name.value === e.relationName))
	);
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
				const docs = showing.value
					? documents.value.slice(proofPage.value * proofSize.value, (proofPage.value + 1) * proofSize.value)
					: [];
				ids.push(...docs);
				edges = [...visible.value.edges, ...docs.map(d => citation(d, anchor.value!.instanceId))];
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
				if (kind.value === "citation") ids.unshift(root);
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
		proofPage.value = 0;
		direction.value = "all";
		name.value = "";
		search.value = "";
		branch.value = "";
		proof.value = "";
		showProof.value = undefined;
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
		if (!props.index.adjacent.get(focus.value)?.length && citations.value.length) kind.value = "citation";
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
	function findPath(to: string, includeRefs: boolean, from = focus.value) {
		let graph = from === focus.value ? walk.value.full : neighborhood(props.index, from, "connected");
		if (includeRefs) {
			const raw = library.value.full;
			const refs = [...evidence.value.refs].flatMap(([n, ds]) => ds.map(d => citation(d, n)));
			const index = indexFacts({
				nodes: raw.nodes,
				edges: [...raw.edges, ...refs],
				total: raw.nodes.length,
				truncated: false,
				instanceCount: raw.nodes.length,
				relationCount: raw.records,
				revision: props.revision
			});
			graph = neighborhood(index, from, "connected");
		}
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
			proofPage.value = 0;
			branch.value = "";
		},
		{ flush: "sync" }
	);
	watch(batch, () => {
		proofPage.value = 0;
	});
	watch([focus, () => props.index], reset);
	// The lightweight index omits scalar properties. Read a single snapshot lazily,
	// only accepting it while the same graph revision is still active.
	const requested = ref(false);
	watch(mode, v => {
		if (v === "rel") requested.value = true;
	});
	watch([requested, () => props.index], async ([active, index], _, onCleanup) => {
		let stale = false;
		onCleanup(() => {
			stale = true;
		});
		proofStatus.value = "waiting";
		evidence.value = references(index, {});
		if (!active) return;
		try {
			const data = await factApi.export();
			if (stale) return;
			const { revision } = await factApi.catalog();
			if (stale) return;
			if (revision !== props.revision || !Array.isArray(data.instances)) throw Error();
			evidence.value = references(index, data);
			proofStatus.value = "ready";
			if (
				mode.value === "rel" &&
				kind.value === "node" &&
				depth.value === 1 &&
				!index.adjacent.get(focus.value)?.length &&
				citations.value.length
			)
				kind.value = "citation";
		} catch {
			if (!stale) proofStatus.value = "failed";
		}
	});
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
		proofStatus,
		proof,
		showProof,
		proofPage,
		batch: currentPage,
		direction,
		name,
		search,
		branch,
		visible,
		owners,
		anchor,
		showing,
		documents,
		proofSize,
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
