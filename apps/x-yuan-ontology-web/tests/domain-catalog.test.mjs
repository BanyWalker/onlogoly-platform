import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createServer } from "vite";
let server, options;
before(async () => {
	server = await createServer({
		server: { middlewareMode: true, hmr: false, ws: false },
		optimizeDeps: { noDiscovery: true, include: [] },
		appType: "custom"
	});
	options = await server.ssrLoadModule("/src/components/domain/domain-options.ts");
});
after(async () => server?.close());
const domains = [
	{ id: "tm-ops", code: "OPS", name: "智能运维", description: "", termCount: 0 },
	{ id: "tm-data", code: "DATA", name: "数据治理", description: "", termCount: 0 }
];
test("directory stable ID, legacy code and historical name resolve to one current option", () => {
	for (const value of ["tm-ops", "DOMAIN-OPS", "OPS", "智能运维"])
		assert.equal(options.resolveDomain(value, domains)?.id, "tm-ops");
	assert.equal(options.resolveDomain("missing", domains), undefined);
});
test("opening an editor preserves old values; an explicit different choice uses the stable directory identity", () => {
	assert.equal(options.selectedValue(domains[0], "DOMAIN-OPS", domains), "DOMAIN-OPS");
	assert.equal(options.selectedValue(domains[1], "DOMAIN-OPS", domains), "tm-data");
	assert.equal(options.selectedValue(domains[0], "", domains), "tm-ops");
});
test("object/rule/filter bindings retain model identities and ignore historical revisions", () => {
	const bindings = [
		{ domainId: "DOMAIN-OPS", name: "旧运维名称" },
		{ domainId: "old-data", name: "数据治理", historical: true }
	];
	assert.equal(options.selectedValue(domains[0], "", domains, bindings), "DOMAIN-OPS");
	assert.equal(options.selectedValue(domains[1], "", domains, bindings), "tm-data");
	assert.equal(options.resolveDomain("DOMAIN-OPS", domains, bindings)?.name, "智能运维");
});
test("adopted directory identities survive renames and deleted links never map by a reused name", () => {
	const bindings = [{ domainId: "model-key", terminologyDomainId: "tm-ops", name: "原名称" }];
	const renamed = [{ ...domains[0], name: "新名称", code: "NEW_OPS" }, domains[1]];
	assert.equal(options.resolveDomain("model-key", renamed, bindings)?.id, "tm-ops");
	assert.equal(options.selectedValue(renamed[0], "", renamed, bindings), "model-key");
	assert.equal(
		options.resolveDomain("model-key", [{ ...domains[0], id: "another-domain", name: "原名称" }], bindings),
		undefined
	);
});

test("object canvas uses current directory names instead of cached graph text", async () => {
	const { useObjectModelStore } = await server.ssrLoadModule("/src/modules/object-model/store.ts");
	const { objectModelApi } = await server.ssrLoadModule("/src/modules/object-model/api.ts");
	const { terminologyApi } = await server.ssrLoadModule("/src/modules/terminology/api.ts");
	const { createPinia } = await server.ssrLoadModule("pinia");
	const previousGraph = objectModelApi.fetchGraph;
	const previousDomains = terminologyApi.domains;
	try {
		objectModelApi.fetchGraph = async () => ({ layoutRevision: 1, objects: [], relations: [], domains: [{ domainId: "tm-ops", terminologyDomainId: "tm-ops", name: "过期副本", objectCount: 3 }] });
		terminologyApi.domains = async () => ({ items: domains });
		const store = useObjectModelStore(createPinia());
		await store.loadGraph();
		assert.equal(store.domainNameMap.get("tm-ops"), "智能运维");
		assert.equal(store.domains[0].objectCount, 3);
		assert.equal(store.domainNameMap.get("tm-data"), "数据治理");
		terminologyApi.domains = async () => ({ items: [{ ...domains[0], name: "目录已更名", code: "NEW_OPS" }] });
		await store.loadGraph();
		assert.equal(store.domainNameMap.get("tm-ops"), "目录已更名");
		assert.equal(store.domains[0].code, "NEW_OPS");
		assert.equal(store.domainNameMap.has("tm-data"), false);
	} finally {
		objectModelApi.fetchGraph = previousGraph;
		terminologyApi.domains = previousDomains;
	}
});
