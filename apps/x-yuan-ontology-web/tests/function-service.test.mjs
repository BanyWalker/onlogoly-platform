import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createServer } from "vite";
import { reactive } from "vue";

let server, model;
before(async () => {
	server = await createServer({
		server: { middlewareMode: true, hmr: false, ws: false },
		optimizeDeps: { noDiscovery: true, include: [] },
		appType: "custom"
	});
	model = await server.ssrLoadModule("/src/modules/function-service/model.ts");
});
after(async () => server?.close());

test("blank drafts preserve incomplete schemas and source without inventing results", () => {
	const draft = model.normalizeDraft({ sourceText: "function main( {", inputSchemaText: "{" });
	assert.equal(draft.sourceText, "function main( {");
	assert.equal(draft.inputSchemaText, "{");
	assert.equal(draft.name, "");
	assert.equal(draft.effect, "PURE");
	assert.equal(draft.resourcePolicy.timeoutSeconds, 10);
});
test("revision restore accepts reactive JSON and does not mutate the source", () => {
	const revision = reactive({ name: "before", capabilities: [{ capabilityId: "API-X" }] });
	const draft = model.normalizeDraft(revision);
	draft.capabilities[0].capabilityId = "API-Y";
	assert.equal(revision.capabilities[0].capabilityId, "API-X");
});
test("language examples keep main entry and only define source and contracts", () => {
	const js = model.sampleDraft("JAVASCRIPT"),
		py = model.sampleDraft("PYTHON");
	assert.match(js.sourceText, /export function main\(input, context\)/);
	assert.match(py.sourceText, /def main\(input, context\):/);
	assert.equal(JSON.parse(js.inputSchemaText).type, "object");
	assert.equal(js.resourcePolicy.timeoutSeconds, 10);
	assert.equal(js.effect, "PURE");
	assert.deepEqual(py.dependencies, []);
	assert.equal("runs" in js, false);
});
test("collection editing rejects non arrays while negative case inputs preserve null", () => {
	assert.deepEqual(model.parseArray("[]", "依赖清单"), []);
	assert.throws(() => model.parseArray("{}", "能力清单"), /JSON数组/);
	assert.throws(() => model.parseArray("[", "能力清单"), /JSON数组/);
	assert.equal(model.parseJson("null", "输入"), null);
	assert.throws(() => model.parseJson("", "输入"), /合法JSON/);
});
test("source coloring preserves every byte and treats markup as text", () => {
	const source = 'export function main(input, context) {\n  // <script>\n  return { text: "<b>hello</b>", n: 1 };\n}\n';
	const tokens = model.sourceTokens(source);
	assert.equal(tokens.map(t => t.text).join(""), source);
	assert.ok(tokens.some(t => t.kind === "keyword"));
	assert.ok(tokens.some(t => t.kind === "comment" && t.text.includes("<script>")));
});
