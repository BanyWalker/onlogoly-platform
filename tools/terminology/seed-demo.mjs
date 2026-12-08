import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";
const { domains, vocabularies, terms } = JSON.parse(readFileSync(new URL("../../terminology/fixtures/demo.json", import.meta.url), "utf8"));

let baseUrl = "http://127.0.0.1:8080", dryRun = false;
const args = process.argv.slice(2);
for (let i = 0; i < args.length; i++) {
	if (args[i] === "--dry-run") dryRun = true;
	else if (args[i] === "--base-url" && args[i + 1]) baseUrl = args[++i];
	else throw new Error(`未知或不完整的参数：${args[i]}`);
}
baseUrl = baseUrl.replace(/\/+$/, "");
assert(["http:", "https:"].includes(new URL(baseUrl).protocol), "基础地址须为HTTP/HTTPS");
const norm = value => value.normalize("NFKC").trim().toLowerCase();
function unique(values, label) { assert.equal(new Set(values).size, values.length, `${label}重复`); }
function validate() {
	unique(domains.map(d => d.code), "领域编码"); unique(domains.map(d => norm(d.name)), "领域名称");
	unique(vocabularies.map(v => norm(v.name)), "词表名称"); unique(terms.map(t => t.key), "示例键");
	for (const d of domains) assert(/^[A-Z][A-Z0-9_-]{1,31}$/.test(d.code));
	for (const entry of [...domains, ...vocabularies, ...terms]) {
		assert(entry.name.trim() && [...entry.name].length <= 200);
		if ("description" in entry) assert([...entry.description].length <= 2000);
	}
	for (const t of terms) {
		assert(t.definition.trim() && [...t.definition].length <= 10000);
		assert(t.domainCodes.length && t.domainCodes.every(c => domains.some(d => d.code === c)));
		assert(t.vocabularyNames.every(n => vocabularies.some(v => v.name === n)));
		assert(t.aliases.length <= 50 && t.aliases.every(a => a.trim() && [...a].length <= 200));
		unique([norm(t.name), ...t.aliases.map(norm)], `${t.key}别名`);
	}
}
async function request(path, body, revision) {
	const response = await fetch(`${baseUrl}${path}`, {
		method: body ? "POST" : "GET",
		headers: body ? { "Content-Type": "application/json; charset=utf-8", "If-Match": `"${revision}"` } : {},
		body: body ? JSON.stringify(body) : undefined,
		signal: AbortSignal.timeout(15000)
	});
	const value = await response.json();
	if (!response.ok) throw new Error(`HTTP ${response.status}：${value.message ?? "请求失败"}。已创建内容保留，可重新执行补充。`);
	assert(value.data, "响应缺少data"); return value.data;
}
async function seed() {
	validate();
	console.log(`示例校验通过：${domains.length}个领域、${vocabularies.length}个词表、${terms.length}条术语。`);
	if (dryRun) return;
	const session = await request("/api/v1/terminology/session");
	assert(session.canEdit && session.storageAvailable, "当前工作空间不可编辑或存储不可用");
	const base = `/api/v1/workspaces/${encodeURIComponent(session.workspaceId)}/terminology`;
	let catalog = await request(base);
	// Detect name/code conflicts before any writes; never update existing user definitions.
	for (const d of domains) {
		const byName = catalog.domains.find(e => norm(e.name) === norm(d.name));
		assert(!byName || byName.code === d.code, `领域“${d.name}”已使用其他编码，请先明确映射`);
	}
	const output = new URL(`../../.tmp/terminology-seed/${new Date().toISOString().replace(/[:.]/g, "-")}/`, import.meta.url);
	await mkdir(output, { recursive: true });
	await writeFile(new URL("before.json", output), JSON.stringify(catalog, null, 2), "utf8");
	const created = { domains: 0, vocabularies: 0, terms: 0 };
	const add = async (kind, body) => { catalog = await request(`${base}/${kind}`, body, catalog.revision); created[kind]++; };
	for (const d of domains) if (!catalog.domains.some(e => e.code === d.code)) await add("domains", d);
	for (const v of vocabularies) if (!catalog.vocabularies.some(e => norm(e.name) === norm(v.name))) await add("vocabularies", v);
	for (const t of terms) {
		if (catalog.terms.some(e => norm(e.name) === norm(t.name) && norm(e.definition) === norm(t.definition))) continue;
		await add("terms", {
			name: t.name, definition: t.definition, aliases: t.aliases,
			domainIds: t.domainCodes.map(c => catalog.domains.find(d => d.code === c).id),
			vocabularyIds: t.vocabularyNames.map(n => catalog.vocabularies.find(v => norm(v.name) === norm(n)).id)
		});
	}
	const saved = await request(base);
	for (const t of terms) assert(saved.terms.some(e => norm(e.name) === norm(t.name) && norm(e.definition) === norm(t.definition)), `${t.key}未保存`);
	for (const kind of ["domains", "vocabularies"]) for (const item of saved[kind]) {
		const field = kind === "domains" ? "domainIds" : "vocabularyIds";
		assert.equal(item.termCount, saved.terms.filter(t => t[field].includes(item.id)).length, `${item.name}计数不一致`);
	}
	const domainIds = new Set(saved.domains.map(d => d.id)), vocabularyIds = new Set(saved.vocabularies.map(v => v.id));
	for (const t of saved.terms) assert(t.domainIds.length && t.domainIds.every(id => domainIds.has(id)) && t.vocabularyIds.every(id => vocabularyIds.has(id)), "存在无效关联");
	await writeFile(new URL("after.json", output), JSON.stringify(saved, null, 2), "utf8");
	console.log(JSON.stringify({ workspaceId: session.workspaceId, created, totals: { domains: saved.domains.length, vocabularies: saved.vocabularies.length, terms: saved.terms.length }, revision: saved.revision, backup: fileURLToPath(output) }, null, 2));
}
await seed();
