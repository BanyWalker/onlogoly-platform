import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createServer } from "vite";

let server, model;
before(async () => {
	server = await createServer({
		server: { middlewareMode: true, hmr: false, ws: false },
		optimizeDeps: { noDiscovery: true, include: [] },
		appType: "custom"
	});
	model = await server.ssrLoadModule("/src/modules/terminology/model.ts");
});
after(async () => server?.close());
const catalog = {
	schemaVersion: 1,
	revision: 1,
	domains: [{ id: "d1", name: "运维", code: "OPS", description: "业务运行" }],
	vocabularies: [{ id: "v1", name: "运维基础", description: "常用概念" }],
	terms: [
		{ id: "t1", name: "告警", definition: "异常通知", aliases: ["报警", "Alert"], domainIds: ["d1"], vocabularyIds: ["v1"] },
		{ id: "t2", name: "服务", definition: "软件单元", aliases: [], domainIds: ["d1"], vocabularyIds: [] },
		{ id: "t3", name: "服务", definition: "客户履约", aliases: [], domainIds: ["d2"], vocabularyIds: ["v1"] }
	]
};
test("query uses alias, definition and normalized keywords with intersection filters", () => {
	assert.deepEqual(
		model.queryRows(catalog, "terms", { keyword: "ＡＬＥＲＴ", domainId: "d1", vocabularyId: "v1" }).map(t => t.id),
		["t1"]
	);
	assert.equal(model.queryRows(catalog, "terms", { keyword: "客户", domainId: "d1", vocabularyId: "v1" }).length, 0);
	assert.equal(model.queryRows(catalog, "terms", model.blankQuery()).length, 3);
	assert.equal(model.queryRows(catalog, "terms", { ...model.blankQuery(), keyword: "服务" }).length, 2);
	assert.equal(model.queryRows(catalog, "domains", { ...model.blankQuery(), keyword: "OPS" }).length, 1);
	assert.equal(model.queryRows(catalog, "vocabularies", { ...model.blankQuery(), keyword: "常用" }).length, 1);
});
test("aliases preserve text while removing normalized duplicates and primary name", () => {
	assert.deepEqual(model.parseAliases(" 告警，ＡＬＥＲＴ; alert；报警\n报警", "告警"), ["ＡＬＥＲＴ", "报警"]);
});
test("five business fields accept no vocabulary and do not merge same name terms", () => {
	const form = { ...model.blankForm(), name: "服务", definition: "另一种含义", domainIds: ["d1", "d1"] };
	assert.deepEqual(model.validateForm("terms", form, catalog, ""), {});
	assert.deepEqual(model.payload("terms", form), {
		name: "服务",
		definition: "另一种含义",
		aliases: [],
		domainIds: ["d1"],
		vocabularyIds: []
	});
	form.domainIds = [];
	assert.ok(model.validateForm("terms", form, catalog, "").domainIds);
});
test("Unicode code point limits reject overflow without truncating input", () => {
	const form = { ...model.blankForm(), name: "😀".repeat(200), definition: "义".repeat(10000), domainIds: ["d1"] };
	assert.deepEqual(model.validateForm("terms", form, catalog, ""), {});
	form.name += "😀";
	form.definition += "义";
	form.aliasText = Array.from({ length: 51 }, (_, i) => `alias${i}`).join(",");
	const errors = model.validateForm("terms", form, catalog, "");
	assert.ok(errors.name);
	assert.ok(errors.definition);
	assert.ok(errors.aliases);
	assert.equal(model.characterCount(form.name), 201);
});
test("group and domain validation enforce unique names, valid codes and live options", () => {
	const form = { ...model.blankForm(), name: " 运维 ", code: "OPS" };
	assert.ok(model.validateForm("domains", form, catalog, "").name);
	assert.ok(model.validateForm("domains", form, catalog, "").code);
	assert.deepEqual(model.validateForm("domains", form, catalog, "d1"), {});
	form.name = "其他";
	form.code = "ops";
	assert.ok(model.validateForm("domains", form, catalog, "").code);
	form.domainIds = ["deleted"];
	form.vocabularyIds = ["deleted"];
	const errors = model.validateForm("terms", form, catalog, "");
	assert.ok(errors.domainIds);
	assert.ok(errors.vocabularyIds);
});
