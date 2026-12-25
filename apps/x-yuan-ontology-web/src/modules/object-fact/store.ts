import { isInstanceReference } from "@/modules/object-model/types";
import { defineStore } from "pinia";
import { computed, markRaw, ref } from "vue";
import type { GraphObject, GraphRelation } from "@/modules/object-model/types";
import { relationshipLayout, type Positions } from "@/modules/object-model/canvas-layout";
import { layoutEngine } from "@/modules/object-model/layout-engine";
import { factApi } from "./api";
import { loadLegacyIndex } from "./legacy-index";
import { factTypeColor } from "./presentation";
import { displayValue } from "./form";
import { factTypeFamily, factTypeFilter } from "./type-hierarchy";
import type { FactCatalog, FactDetail, FactError, FactGraph, FactList, FactRole, FactTypeItem } from "./types";

export const useObjectFactStore = defineStore("object-fact", () => {
	const catalog = ref<FactCatalog>({ types: [], relations: [], domains: [], revision: 0, instanceCount: 0, relationCount: 0 });
	const list = ref<FactList>({ items: [], total: 0, page: 1, pageSize: 50, revision: 0, instanceCount: 0, relationCount: 0 });
	const workbench = ref(false);
	const graph = ref<FactGraph>({
		nodes: [],
		edges: [],
		total: 0,
		truncated: false,
		revision: 0,
		instanceCount: 0,
		relationCount: 0
	});
	const selected = ref<FactDetail | null>(null);
	const loading = ref(false);
	const detailLoading = ref(false);
	const error = ref<FactError | null>(null);
	const role = ref<FactRole>("MODELER");
	const filters = ref({ types: [] as string[], domain: "", q: "", mark: "", page: 1, includeSubtypes: false });
	const focus = ref("");
	const hops = ref(1);
	const positions = ref<Positions>({});
	const autoLayoutVersion = ref(0);
	let generation = 0,
		selectionGeneration = 0;
	const revision = computed(() =>
		workbench.value ? graph.value.revision : Math.max(catalog.value.revision, list.value.revision, graph.value.revision)
	);
	const writable = computed(() => role.value === "MODELER");
	const colors = computed(
		() =>
			new Map(
				catalog.value.domains.map((domain, index) => [
					domain.domainId,
					domain.color ?? ["#38A6F2", "#14b8a6", "#8b7ee8", "#e5a149"][index % 4]
				])
			)
	);
	const domains = computed(() => new Map(catalog.value.domains.map(domain => [domain.domainId, domain.name])));
	const typeItems = computed<FactTypeItem[]>(() => {
		const directCounts = new Map(catalog.value.types.map(type => [type.id, type.instanceCount ?? 0]));
		const items = new Map(
			catalog.value.types.map(type => [
				type.id,
				{
					id: type.id,
					name: type.name,
					color: factTypeColor(type.id),
					isAbstract: type.isAbstract,
					parentTypeId: type.parentTypeId,
					directInstanceCount: directCounts.get(type.id) ?? 0,
					instanceCount:
						type.isAbstract || filters.value.includeSubtypes
							? factTypeFamily(catalog.value.types, type.id).reduce((total, id) => total + (directCounts.get(id) ?? 0), 0)
							: (directCounts.get(type.id) ?? 0)
				}
			])
		);
		// Facts whose model definition was removed remain discoverable.
		for (const node of graph.value.nodes) {
			if (items.has(node.objectTypeRef)) continue;
			items.set(node.objectTypeRef, {
				id: node.objectTypeRef,
				name: node.typeName,
				color: factTypeColor(node.objectTypeRef),
				isAbstract: false,
				parentTypeId: undefined,
				directInstanceCount: graph.value.nodes.filter(item => item.objectTypeRef === node.objectTypeRef).length,
				instanceCount: graph.value.nodes.filter(item => item.objectTypeRef === node.objectTypeRef).length
			});
		}
		return [...items.values()];
	});
	const objects = computed<GraphObject[]>(() =>
		graph.value.nodes.map((node, index) => ({
			id: node.instanceId,
			name: node.displayName,
			tooltip: node.fullName ?? node.displayName,
			displayCode: node.businessIdentityText,
			color: factTypeColor(node.objectTypeRef),
			badgeLabel: node.typeName,
			markLabel: node.marks.some(mark => mark.markKind === "invalidRef") ? "引用失效" : node.marks.length ? "待复核" : "",
			domainId: node.domainId,
			identityAttrNames: Object.keys(node.businessIdentity),
			completeness: "complete",
			status: "active",
			revision: 1,
			layout: positions.value[node.instanceId] ?? { x: 72 + (index % 4) * 370, y: 64 + Math.floor(index / 4) * 196 }
		}))
	);
	const relations = computed<GraphRelation[]>(() =>
		graph.value.edges.map(edge => {
			const definition = catalog.value.relations.find(value => value.id === edge.relationTypeRef);
			const label = edge.recordCount > 1 ? `${edge.relationName} · ${edge.recordCount}条记录` : edge.relationName;
			const previews = (edge.recordPreview ?? []).map(record => {
				const values = (definition?.recordSchema?.attributes ?? []).filter(attribute => !isInstanceReference(attribute) && record.propertyValues?.[attribute.id] !== undefined).slice(0, 4).map(attribute => `${attribute.name}：${displayValue(record.propertyValues?.[attribute.id], attribute)}`);
				return `${record.recordId ?? record.relationId}${values.length ? ` · ${values.join('；')}` : ''}`;
			});
			return {
				id: edge.groupId,
				modelStatus: edge.modelStatus,
				name: label,
				tooltip: `${edge.relationName} · ${edge.recordCount}条记录\n${previews.join('\n')}\n点击查看关系记录`,
				showCardinality: false,
				sourceType: edge.sourceInstanceId,
				targetType: edge.targetInstanceId,
				sourceCardinality: { min: 0, max: 1 },
				targetCardinality: { min: 0, max: 1 },
				compositionKind: definition?.compositionKind ?? "Association",
				annotation: { label, showLabel: true },
				status: "active",
				revision: 1
			};
		})
	);
	const highlightedIds = computed(() => {
		const q = filters.value.q.trim().toLowerCase();
		return new Set(
			graph.value.nodes
				.filter(
					node =>
						q &&
						`${node.displayName} ${node.fullName ?? ""} ${node.businessIdentityText} ${node.instanceId}`.toLowerCase().includes(q)
				)
				.map(node => node.instanceId)
		);
	});
	function layout(direction: "horizontal" | "vertical") {
		positions.value = { ...positions.value, ...relationshipLayout(objects.value, relations.value, direction) };
	}
	async function refresh() {
		const token = ++generation;
		loading.value = true;
		error.value = null;
		try {
			if (workbench.value) {
				// A partial canvas response must never be used as the connected component.
				for (let attempt = 0; attempt < 2; attempt++) {
					const schema = await factApi.catalog();
					if (token !== generation) return;
					const snapshot = schema.instanceCount > 500
						? (await factApi.graphIndex()) ?? (await loadLegacyIndex(schema))
						: await factApi.graph({ limit: 500 });
					if (token !== generation) return;
					if (!snapshot || snapshot.revision !== schema.revision) continue;
					if (snapshot.truncated || snapshot.nodes.length !== schema.instanceCount ||
						snapshot.edges.reduce((count, group) => count + group.recordCount, 0) !== schema.relationCount) {
						throw { code: "INCOMPLETE_GRAPH", message: "拓扑未完整加载，请刷新或检查事实索引服务", details: [], retryable: true };
					}
					catalog.value = schema;
					graph.value = markRaw(snapshot);
					return;
				}
				throw { code: "REVISION_CHANGED", message: "加载期间工作空间发生变化，请刷新", details: [], retryable: true };
			}
			const { types, ...queryFilters } = filters.value;
			const typeFilter = factTypeFilter(catalog.value.types, types).join(",");
			const [nextCatalog, nextList, nextGraph] = await Promise.all([
				factApi.catalog(),
				factApi.list({ ...queryFilters, type: typeFilter, pageSize: 50 }),
				factApi.graph({
					types: typeFilter,
					domains: filters.value.domain,
					q: filters.value.q,
					mark: filters.value.mark,
					focus: focus.value,
					hops: hops.value,
					includeSubtypes: filters.value.includeSubtypes
				})
			]);
			if (token !== generation) return;
			catalog.value = nextCatalog;
			list.value = nextList;
			graph.value = nextGraph;
			if (nextGraph.nodes.some(node => !positions.value[node.instanceId])) {
				const nextPositions = await layoutEngine.layout(objects.value, relations.value, "horizontal");
				if (token !== generation) return;
				positions.value = { ...positions.value, ...nextPositions };
				autoLayoutVersion.value++;
			}
		} catch (caught) {
			if (token === generation) error.value = caught as FactError;
		} finally {
			if (token === generation) loading.value = false;
		}
	}
	async function select(id: string) {
		const token = ++selectionGeneration;
		detailLoading.value = true;
		try {
			const detail = await factApi.detail(id);
			if (token !== selectionGeneration) return;
			selected.value = detail;
			if (!workbench.value && !graph.value.nodes.some(node => node.instanceId === id)) {
				focus.value = id;
				filters.value.types = [];
				filters.value.domain = "";
				filters.value.q = "";
				filters.value.mark = "";
				await refresh();
			}
		} finally {
			if (token === selectionGeneration) detailLoading.value = false;
		}
	}
	function clearSelection() {
		selectionGeneration++;
		selected.value = null;
		detailLoading.value = false;
	}
	return {
		workbench,
		catalog,
		list,
		graph,
		selected,
		loading,
		detailLoading,
		error,
		role,
		writable,
		filters,
		focus,
		hops,
		positions,
		autoLayoutVersion,
		revision,
		colors,
		domains,
		typeItems,
		objects,
		relations,
		highlightedIds,
		refresh,
		select,
		clearSelection,
		layout
	};
});
