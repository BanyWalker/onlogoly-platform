import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const { scenarios, source } = JSON.parse(readFileSync(new URL("../../ontology/model-packages/ops/fixtures/scenarios.json", import.meta.url), "utf8"));

const args = process.argv.slice(2);
let baseUrl = "http://127.0.0.1:8080";
let dryRun = false;
for (let index = 0; index < args.length; index++) {
	if (args[index] === "--dry-run") dryRun = true;
	else if (args[index] === "--base-url" && args[index + 1]) baseUrl = args[++index];
	else throw new Error(`未知或不完整的参数：${args[index]}`);
}
baseUrl = baseUrl.replace(/\/+$/, "");
assert(["http:", "https:"].includes(new URL(baseUrl).protocol), "基础地址必须是 HTTP/HTTPS");

function validateFixtures() {
	assert.equal(new Set(scenarios.map(item => item.scenarioId)).size, scenarios.length, "场景标识必须唯一");
	for (const scenario of scenarios) {
		assert(scenario.name.startsWith("【示例】"), `${scenario.scenarioId} 缺少示例标识`);
		const { definition, launchers } = scenario;
		assert(typeof definition.domainRef === "string" && definition.domainRef.trim(), "场景须声明所属领域");
		assert(definition.goal.trim() && definition.completionCriteria.trim());
		assert.equal(definition.nodes.filter(node => node.type === "START").length, 1);
		assert(definition.nodes.some(node => node.type === "OUTPUT"));
		assert(definition.nodes.length <= 20);
		assert.equal(new Set(definition.inputs.map(input => input.key)).size, definition.inputs.length);
		assert.equal(new Set(definition.outputs.map(output => output.key)).size, definition.outputs.length);
		assert.equal(new Set(definition.nodes.map(node => node.id)).size, definition.nodes.length);
		const nodeIds = new Set(definition.nodes.map(node => node.id));
		for (const edge of definition.controlEdges) assert(nodeIds.has(edge.from) && nodeIds.has(edge.to));
		for (const node of definition.nodes) {
			if (node.type === "RULE_CALL") {
				assert(node.config.ruleRef);
				assert.equal(node.config.releaseRevision, 0, "未发布规则不能伪造发布修订");
			}
			if (node.type === "FOR_EACH") assert(definition.inputs.some(input => input.shape === "MANY" && node.config.collectionBinding === `inputs.${input.key}`));
		}
		for (const input of definition.inputs) if (input.shape === "MANY") assert(input.max <= 50);
		for (const launcher of launchers) {
			assert.equal(launcher.enabled, launcher.type === "MANUAL", "自动触发配置默认未启用");
			if (launcher.type === "SCHEDULE") {
				assert(launcher.config.timeZone, "定时入口须声明时区");
				new Intl.DateTimeFormat("en", { timeZone: launcher.config.timeZone });
				assert(launcher.config.startDate && launcher.config.query);
				if (launcher.config.frequency === "INTERVAL") assert(launcher.config.intervalValue > 0 && launcher.config.intervalUnit);
				else assert(/^\d{2}:\d{2}$/.test(launcher.config.at));
			}
		}
	}
}

async function request(path, body) {
	const response = await fetch(`${baseUrl}/api/v1${path}`, {
		method: body ? "POST" : "GET",
		headers: body ? { "Content-Type": "application/json; charset=utf-8" } : {},
		body: body ? JSON.stringify(body) : undefined,
		signal: AbortSignal.timeout(15000)
	});
	const payload = await response.json();
	if (!response.ok) throw new Error(`${path}：HTTP ${response.status} ${payload.message ?? payload.error?.message ?? "请求失败"}`);
	assert(Object.hasOwn(payload, "data"), `${path} 响应缺少 data`);
	return payload.data;
}

async function seed() {
	validateFixtures();
	const nodeCount = scenarios.reduce((count, item) => count + item.definition.nodes.length, 0);
	const launcherCount = scenarios.reduce((count, item) => count + item.launchers.length, 0);
	console.log(`${source} 校验通过：${scenarios.length} 个场景、${nodeCount} 个节点、${launcherCount} 个入口。`);
	if (dryRun) return;

	// 通过运行中的后端写入，保持内存与磁盘一致；已有同 ID 场景完全跳过，保护用户修改。
	const existing = new Set((await request("/scenarios")).items.map(item => item.scenarioId));
	const pending = scenarios.filter(item => !existing.has(item.scenarioId));
	if (pending.length) {
		const [catalog, ruleCatalog] = await Promise.all([request("/facts/object-types"), request("/rule-model/resources?kind=RULE&limit=200")]);
		const types = new Map(catalog.types.map(type => [type.id, type]));
		const rules = new Set(ruleCatalog.items.map(rule => rule.id));
		for (const { scenarioId, definition } of pending) {
			for (const input of definition.inputs) {
				if (!input.typeRef) continue;
				const type = types.get(input.typeRef.id);
				assert(type, `${scenarioId} 缺少对象类型依赖 ${input.typeRef.id}，未开始写入`);
				assert.equal(type.revision, input.typeRef.revision, `${scenarioId} 对象类型修订与合成数据不一致，未开始写入`);
			}
			for (const node of definition.nodes) if (node.type === "RULE_CALL") assert(rules.has(node.config.ruleRef), `${scenarioId} 缺少规则草稿 ${node.config.ruleRef}，未开始写入`);
		}
	}
	for (const scenario of pending) {
		await request("/scenarios", scenario);
		console.log(`已创建 ${scenario.scenarioId} ${scenario.name}`);
	}
	const stored = await request("/scenarios");
	const ids = new Set(stored.items.map(item => item.scenarioId));
	for (const scenario of scenarios) assert(ids.has(scenario.scenarioId), `未找到导入后的场景 ${scenario.scenarioId}`);
	console.log(`新增 ${pending.length} 个，跳过已有 ${scenarios.length - pending.length} 个；当前共 ${stored.total} 个场景。`);
}

seed().catch(error => { console.error(error.message); process.exitCode = 1; });
