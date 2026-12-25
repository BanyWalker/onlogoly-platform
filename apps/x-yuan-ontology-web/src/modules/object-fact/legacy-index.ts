import { factApi } from "./api";
import type { FactCatalog, FactGraph, FactRelationGroup, FactSummary } from "./types";

// During a rolling upgrade older servers expose a lossless export but cap graph reads
// at 500 nodes. Only a missing index endpoint uses this path. Record drawers resolve
// the authoritative group ID from the source detail, never from a client-side hash.
export async function loadLegacyIndex(schema: FactCatalog): Promise<FactGraph | null> {
	const data = await factApi.export();
	const after = await factApi.catalog();
	if (after.revision !== schema.revision) return null;
	return fromExport(data, schema);
}

export function fromExport(data: Record<string, unknown>, schema: FactCatalog): FactGraph {
	if (!Array.isArray(data.instances) || !Array.isArray(data.relations)) throw new Error("旧版服务没有返回完整拓扑");
	const types = new Map(schema.types.map(t => [t.id, t]));
	const domains = new Map(schema.domains.map(d => [d.domainId, d]));
	const names = new Map(schema.relations.map(r => [r.id, r.name]));
	const ids = new Set<string>();
	const nodes: FactSummary[] = data.instances.map(row => {
		const k = row.instanceKey;
		if (!k || ids.has(k)) throw new Error("实例编号缺失或重复，请检查数据");
		ids.add(k);
		const type = types.get(row.objectTypeRef),
			domainId = type?.domainId ?? "",
			domain = domains.get(domainId);
		return {
			instanceId: k,
			instanceKey: k,
			displayName: row.displayName,
			objectTypeRef: row.objectTypeRef,
			typeName: type?.name ?? row.objectTypeRef,
			domainId,
			domainName: domain?.name ?? domainId,
			domainColor: domain?.color ?? "",
			businessIdentity: row.businessIdentity ?? {},
			businessIdentityText: Object.values(row.businessIdentity ?? {}).join(" · "),
			sourceRef: row.sourceRef,
			marks: row.marks ?? []
		};
	});
	const groups = new Map<string, FactRelationGroup>();
	for (const r of data.relations) {
		if (!ids.has(r.sourceKey) || !ids.has(r.targetKey) || !r.recordId) throw new Error("关系端点或记录编号缺失，请检查数据");
		const key = "lookup:" + JSON.stringify([r.relationTypeRef, r.sourceKey, r.targetKey]);
		let group = groups.get(key);
		if (!group) {
			group = {
				groupId: key,
				relationTypeRef: r.relationTypeRef,
				relationName: names.get(r.relationTypeRef) ?? r.relationTypeRef,
				sourceInstanceId: r.sourceKey,
				targetInstanceId: r.targetKey,
				sourceRef: r.sourceRef,
				recordCount: 0,
				recordIds: [],
				recordPreview: []
			};
			groups.set(key, group);
		}
		group.recordCount++;
		group.recordIds.push(r.recordId);
	}
	return {
		revision: schema.revision,
		nodes,
		edges: [...groups.values()],
		instanceCount: nodes.length,
		relationCount: data.relations.length,
		total: nodes.length,
		truncated: false
	};
}
