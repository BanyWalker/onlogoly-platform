import type {
	ScenarioDefinition,
	ScenarioInput,
	ScenarioLauncher,
	ScenarioNodeConfig,
	ScenarioNode,
	ScenarioNodeType,
	ScenarioOutput
} from "./types";

export const nodeTypeLabels: Record<ScenarioNodeType, string> = {
	START: "开始",
	FACT_READ: "读取事实",
	FOR_EACH: "逐对象循环",
	RULE_CALL: "调用规则",
	ROUTE: "条件路由",
	OUTPUT: "输出结果"
};

export const launcherTypeLabels: Record<string, string> = {
	MANUAL: "人工发起",
	INVOCATION: "接口调用",
	EVENT: "事件触发",
	SCHEDULE: "定时触发"
};

export function newId(prefix: string) {
	return `${prefix}-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
}

export function emptyDefinition(): ScenarioDefinition {
	return {
		schemaVersion: "sc-draft/1",
		goal: "",
		completionCriteria: "",
		ownerRoles: ["SCENARIO_EDITOR"],
		domainRef: "",
		inputs: [],
		outputs: [],
		nodes: [node("START", "场景开始")],
		controlEdges: []
	};
}

export function node(type: ScenarioNodeType, name?: string): ScenarioNode {
	const defaults: Record<ScenarioNodeType, ScenarioNodeConfig> = {
		START: { inputContractRef: "scenario.inputs" },
		FACT_READ: { factPlan: "", readOnce: true, sourceRevision: "current" },
		FOR_EACH: { collectionBinding: "", itemKey: "objectRef", itemPipeline: [] },
		RULE_CALL: { ruleRef: "", releaseRevision: 0, inputBindings: {}, parameterBindings: {} },
		ROUTE: { routeField: "", branches: [{ key: "MATCHED", label: "命中" }], fallback: "UNMATCHED" },
		OUTPUT: { resultBindings: [], evidenceBindings: [] }
	};
	return { id: newId("NODE"), type, name: name ?? nodeTypeLabels[type], config: structuredClone(defaults[type]) };
}

export function defaultInputs(): ScenarioInput[] {
	return [
		{
			key: "objects",
			name: "待处理对象",
			kind: "OBJECT",
			shape: "MANY",
			typeRef: { id: "Alert", revision: 1 },
			max: 50,
			required: true,
			sourcePolicy: "MANUAL_SELECTION"
		}
	];
}

export function defaultOutputs(): ScenarioOutput[] {
	return [
		{
			key: "delivery",
			name: "业务交付结果",
			kind: "STATUS",
			shape: "ONE",
			dataType: "DeliveryStatus",
			semantic: "每个对象的完整结果与证据引用"
		}
	];
}

export function demoDefinition(): ScenarioDefinition {
	const definition = emptyDefinition();
	definition.goal = "读取待处理告警，调用已发布规则并输出每个对象的业务结果";
	definition.completionCriteria = "所有选中对象均完成规则求值，输出结果和证据引用";
	definition.inputs = defaultInputs();
	definition.outputs = defaultOutputs();
	const read = node("FACT_READ", "读取告警事实");
	read.config.factPlan = "Alert.status, Alert.severity, Alert.maintenance";
	const each = node("FOR_EACH", "逐个处理告警");
	each.config.collectionBinding = "inputs.objects";
	const rule = node("RULE_CALL", "告警响应规则");
	rule.config.ruleRef = "RULE-DEMO-ALERT-RESPONSE";
	rule.config.releaseRevision = 1;
	rule.config.inputBindings = { alert: "$item" };
	const route = node("ROUTE", "按业务结果路由");
	route.config.routeField = "rule.outcome.code";
	const output = node("OUTPUT", "生成交付结果");
	output.config.resultBindings = ["objectRef", "rule.outcome", "rule.explanation"];
	definition.nodes = [definition.nodes[0], read, each, rule, route, output];
	definition.controlEdges = definition.nodes
		.slice(0, -1)
		.map((item, index) => ({ from: item.id, to: definition.nodes[index + 1].id }));
	return definition;
}

export function defaultLaunchers(): ScenarioLauncher[] {
	return [
		{ launcherId: newId("LAUNCH"), type: "MANUAL", name: "人工发起", enabled: true, config: { releaseRevision: "choose" } },
		{
			launcherId: newId("LAUNCH"),
			type: "SCHEDULE",
			name: "每日告警巡检",
			enabled: false,
			config: {
				releaseRevision: "choose",
				executionMode: "REPEAT",
				repeatRule: "DAILY",
				frequency: "DAILY",
				at: "09:00",
				timeZone: "Asia/Shanghai",
				timezone: "Asia/Shanghai",
				startDate: new Date().toISOString().slice(0, 10),
				endDate: "",
				missed: "SKIP",
				concurrency: "REJECT",
				inputMode: "QUERY",
				query: "status = OPEN"
			}
		}
	];
}

export function validateDefinition(definition: ScenarioDefinition) {
	const issues = [] as { code: string; severity: "ERROR" | "WARNING"; message: string; nodeId?: string; fieldPath?: string }[];
	if (!definition.goal.trim())
		issues.push({ code: "SC_GOAL_REQUIRED", severity: "ERROR", message: "请填写业务目标", fieldPath: "/goal" });
	if (!definition.completionCriteria.trim())
		issues.push({
			code: "SC_COMPLETION_REQUIRED",
			severity: "ERROR",
			message: "请填写完成标准",
			fieldPath: "/completionCriteria"
		});
	if (definition.nodes.length > 20)
		issues.push({ code: "SC_NODE_LIMIT", severity: "ERROR", message: "场景最多支持20个节点", fieldPath: "/nodes" });
	const starts = definition.nodes.filter(item => item.type === "START");
	if (starts.length !== 1)
		issues.push({ code: "SC_START_COUNT", severity: "ERROR", message: "场景必须且只能有一个开始节点", fieldPath: "/nodes" });
	if (!definition.nodes.some(item => item.type === "OUTPUT"))
		issues.push({ code: "SC_OUTPUT_MISSING", severity: "ERROR", message: "场景至少需要一个输出节点", fieldPath: "/nodes" });
	const nodeIds = new Set<string>();
	for (const item of definition.nodes) {
		if (nodeIds.has(item.id))
			issues.push({ code: "SC_NODE_DUPLICATED", severity: "ERROR", message: `节点标识重复：${item.id}`, nodeId: item.id });
		nodeIds.add(item.id);
		if (item.type === "RULE_CALL" && !String(item.config.ruleRef ?? "").trim())
			issues.push({
				code: "SC_RULE_REF_REQUIRED",
				severity: "ERROR",
				message: "规则节点需要绑定已发布规则",
				nodeId: item.id,
				fieldPath: "/config/ruleRef"
			});
		if (item.type === "FOR_EACH" && !String(item.config.collectionBinding ?? "").trim())
			issues.push({
				code: "SC_COLLECTION_REQUIRED",
				severity: "ERROR",
				message: "循环节点需要绑定集合输入",
				nodeId: item.id,
				fieldPath: "/config/collectionBinding"
			});
	}
	for (const edge of definition.controlEdges) {
		if (!nodeIds.has(edge.from) || !nodeIds.has(edge.to))
			issues.push({
				code: "SC_EDGE_ENDPOINT_MISSING",
				severity: "ERROR",
				message: "控制线引用了不存在的节点",
				fieldPath: "/controlEdges"
			});
	}
	return issues;
}
