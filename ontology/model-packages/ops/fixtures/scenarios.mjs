// FIX-SC-OPS-001：运维场景合成数据，只提供编排草稿，不预造发布或运行结果。
export const source = "FIX-SC-OPS-001";

const objectInput = (key, name, id, shape = "MANY", revision = 1) => ({
	key, name, kind: "OBJECT", shape, typeRef: { id, revision },
	min: 1, max: shape === "MANY" ? 50 : 1, required: true, sourcePolicy: "MANUAL_SELECTION"
});
const valueInput = (key, name, dataType, unit) => ({
	key, name, kind: "VALUE", shape: "ONE", dataType, required: true,
	sourcePolicy: "MANUAL_INPUT", ...(unit ? { unit } : {})
});
const result = (key, name, dataType, semantic, shape = "MANY") => ({
	key, name, kind: "VALUE", shape, dataType, nullable: false, semantic
});
const step = (type, name, config) => ({ type, name, config });
const read = (name, factPlan) => step("FACT_READ", name, { factPlan, readOnce: true, sourceRevision: "current" });
const each = (collectionBinding) => step("FOR_EACH", "逐对象整理结果", { collectionBinding, itemKey: "objectRef", itemPipeline: [] });
const rule = (name, ruleRef, inputBindings) => step("RULE_CALL", `${name}（待绑定发布修订）`, {
	ruleRef, releaseRevision: 0, inputBindings, parameterBindings: {}
});
const output = (name, resultBindings, evidenceBindings) => step("OUTPUT", name, { resultBindings, evidenceBindings });
const schedule = (name, query, config) => ({
	type: "SCHEDULE", name, enabled: false,
	config: { timeZone: "Asia/Shanghai", startDate: "2026-10-23", inputMode: "QUERY", query, ...config }
});

function scenario(key, name, goal, completionCriteria, inputs, outputs, steps, extraLaunchers = []) {
	const scenarioId = `SC-DEMO-OPS-${key}`;
	const nodes = [step("START", "接收场景输入", { inputContractRef: "scenario.inputs" }), ...steps]
		.map((node, index) => ({ id: `${scenarioId}-N${index + 1}`, ...node }));
	return {
		scenarioId, name: `【示例】${name}`,
		definition: {
			schemaVersion: "sc-draft/1", goal, completionCriteria, ownerRoles: ["SCENARIO_EDITOR"], domainRef: "DOMAIN-OPS",
			inputs, outputs, nodes,
			controlEdges: nodes.slice(0, -1).map((node, index) => ({ from: node.id, to: nodes[index + 1].id }))
		},
		launchers: [{ type: "MANUAL", name: "值班人员人工发起", enabled: true, config: {} }, ...extraLaunchers]
			.map((launcher, index) => ({ launcherId: `${scenarioId}-L${index + 1}`, ...launcher }))
	};
}

export const scenarios = [
	scenario("ALERT-TRIAGE", "告警升级研判", "对人工选择的单条告警，结合显式提供的维护窗口与严重程度分值，形成升级响应建议。", "保留告警身份、规则完整状态、响应建议及依据；未知或缺失输入单独说明。依赖规则发布后再绑定修订，不执行告警处置。", [
		objectInput("alert", "待研判告警", "OBJ-ALERT", "ONE"),
		valueInput("maintenance", "是否处于维护窗口", "Boolean"),
		valueInput("severity", "严重程度分值（人工提供，不由告警枚举换算）", "Integer", "point")
	], [result("response", "升级响应建议", "RuleResult", "保留 inputStatus、applicability、judgmentStatus、outcome 和解释", "ONE")], [
		read("读取告警身份与当前事实", "OBJ-ALERT.alertCode, OBJ-ALERT.metricName, OBJ-ALERT.severity, OBJ-ALERT.alertStatus, OBJ-ALERT.firedAt"),
		rule("告警升级响应判定", "RULE-DEMO-ALERT-RESPONSE", { maintenance: "inputs.maintenance", severity: "inputs.severity" }),
		output("输出响应建议与依据", ["inputs.alert", "rule.inputStatus", "rule.applicability", "rule.judgmentStatus", "rule.outcome", "rule.explanation"], ["facts.observationRef", "rule.releaseRef"])
	]),
	scenario("ALERT-TAGS", "告警处置类别识别", "根据人工提供的部署环境和关键业务标记，为单条告警给出处置类别，支持同时保留多个类别。", "输出完整类别列表与解释；未分类、待复核和输入问题分别保留。依赖规则仍为草稿，发布后再绑定修订。", [
		objectInput("alert", "待分类告警", "OBJ-ALERT", "ONE"),
		valueInput("environment", "部署环境（如 production）", "String"),
		valueInput("criticalBusiness", "是否为关键业务", "Boolean")
	], [result("categories", "处置类别与依据", "RuleResult", "保留多类别结果和完整规则状态，不把类别当作告警等级", "ONE")], [
		read("读取告警来源与身份", "OBJ-ALERT.alertCode, OBJ-ALERT.metricName, OBJ-ALERT.sourceSystem"),
		rule("识别告警处置类别", "RULE-DEMO-ALERT-TAGS", { environment: "inputs.environment", criticalBusiness: "inputs.criticalBusiness" }),
		output("输出完整分类结果", ["inputs.alert", "rule.inputStatus", "rule.applicability", "rule.judgmentStatus", "rule.outcome", "rule.explanation"], ["facts.observationRef", "rule.releaseRef"])
	]),
	scenario("DAILY-ALERTS", "每日未恢复告警巡检", "每天 09:00 汇总仍在触发或已确认但未恢复的告警，形成值班待办清单。", "逐条列出告警身份、状态、级别、触发时间和来源；保留取数时间与完整性说明，最多 50 条，不自动确认或关闭告警。", [
		objectInput("alerts", "未恢复告警集合", "OBJ-ALERT")
	], [result("openAlerts", "未恢复告警清单", "ObjectObservation", "每条告警保留原始枚举值、对象身份和事实观测引用")], [
		read("读取未恢复告警事实", "OBJ-ALERT.alertCode, OBJ-ALERT.alertStatus, OBJ-ALERT.severity, OBJ-ALERT.firedAt, OBJ-ALERT.sourceSystem"),
		each("inputs.alerts"),
		output("生成值班巡检清单", ["inputs.alerts", "facts.alertStatus", "facts.severity", "facts.firedAt", "facts.sourceSystem"], ["facts.observationRef", "facts.readAt", "facts.completeness"])
	], [schedule("每天 09:00 巡检", "OBJ-ALERT.alertStatus IN (FIRING, ACKNOWLEDGED)", { frequency: "DAILY", at: "09:00" })]),
	scenario("APP-QUALITY", "应用信息完整性检查", "每周一检查应用编码等必需信息是否完整，帮助资产负责人定位待补全记录。", "逐应用输出约束结果、缺失项与依据；本场景只形成检查结果，不修改应用信息。完整性规则发布后再绑定修订。", [
		objectInput("applications", "待检查应用集合", "OBJ-APPLICATION")
	], [result("qualityResults", "逐应用完整性结果", "RuleResult", "按应用身份保留完整约束状态及违反说明")], [
		read("读取应用必需信息", "OBJ-APPLICATION.applicationCode, OBJ-APPLICATION.businessDomain, OBJ-APPLICATION.ownerTeam, OBJ-APPLICATION.lifecycleStatus"),
		each("inputs.applications"),
		rule("检查对象必需文本", "RULE-DEMO-NAME-PRESENT", { subject: "$item" }),
		output("输出应用数据质量清单", ["item.objectRef", "rule.inputStatus", "rule.applicability", "rule.judgmentStatus", "rule.outcome", "rule.explanation"], ["facts.observationRef", "rule.releaseRef"])
	], [schedule("每周一 10:00 检查", "OBJ-APPLICATION.lifecycleStatus != RETIRED", { frequency: "WEEKLY", at: "10:00", weekdays: "1" })]),
	scenario("CHANGE-PRECHECK", "变更放行资格预检", "对单个变更工单，结合风险分值、人工确认和冻结窗口信息给出资格预检意见。", "输出资格、排除原因和依据；缺失上下文时单列输入问题。依赖规则发布后再绑定修订；结果仅供人工参考，不审批或执行变更。", [
		objectInput("workOrder", "待预检变更工单", "OBJ-WORKORDER", "ONE"),
		valueInput("risk", "风险分值", "Integer", "point"),
		valueInput("confirmed", "人工确认是否完成", "Boolean"),
		valueInput("frozen", "是否处于冻结窗口", "Boolean")
	], [result("eligibility", "放行资格预检结果", "RuleResult", "保留完整资格判定状态、排除说明和原始工单身份", "ONE")], [
		read("读取工单基本信息", "OBJ-WORKORDER.workOrderNo, OBJ-WORKORDER.workOrderType, OBJ-WORKORDER.workOrderStatus, OBJ-WORKORDER.assignee"),
		rule("预检变更放行资格", "RULE-DEMO-CHANGE-ELIGIBILITY", { risk: "inputs.risk", confirmed: "inputs.confirmed", frozen: "inputs.frozen" }),
		output("输出人工参考意见", ["inputs.workOrder", "rule.inputStatus", "rule.applicability", "rule.judgmentStatus", "rule.outcome", "rule.explanation"], ["facts.observationRef", "rule.releaseRef"])
	], [{ type: "INVOCATION", name: "变更平台调用（配置示例）", enabled: false, config: { inputBindings: { workOrder: "request.workOrder", risk: "request.risk", confirmed: "request.confirmed", frozen: "request.frozen" } } }]),
	scenario("ALERT-RECOVERY", "告警恢复事实复核", "收到告警状态变化后，读取告警当前事实供值班人员复核，区分事件携带状态与当前观测状态。", "输出告警身份、事件状态、当前状态与读取时间；不把当前观测当作历史事实，不自动关闭关联工单。", [
		objectInput("alert", "状态变化告警", "OBJ-ALERT", "ONE"),
		valueInput("eventStatus", "事件携带的告警状态", "String"),
		valueInput("eventOccurredAt", "事件发生时间（含时区）", "DateTime")
	], [result("recoveryObservation", "告警恢复复核材料", "ObjectObservation", "并列保留事件原值、当前观测与来源，交由人工复核", "ONE")], [
		read("重新读取告警当前状态", "OBJ-ALERT.alertCode, OBJ-ALERT.alertStatus, OBJ-ALERT.firedAt, OBJ-ALERT.sourceSystem"),
		output("输出事件与当前事实对照", ["inputs.alert", "inputs.eventStatus", "inputs.eventOccurredAt", "facts.alertStatus"], ["facts.observationRef", "facts.readAt"])
	], [{ type: "EVENT", name: "告警状态变化（配置示例）", enabled: false, config: { eventType: "ALERT_STATUS_CHANGED", filter: "newStatus = RESOLVED", inputBindings: { alert: "event.objectRef", eventStatus: "event.newStatus", eventOccurredAt: "event.occurredAt" } } }]),
	scenario("INSTANCE-WATCH", "服务实例周期观测", "每 15 分钟观测生产环境服务实例的运行状态，帮助值班人员查看降级或停止的实例。", "按实例身份输出环境、状态和部署版本，最多 50 个；空集合、缺失数据和取数截断分别说明，不自动重启实例。", [
		objectInput("instances", "待观测服务实例", "OBJ-SERVICE-INSTANCE")
	], [result("instanceObservations", "实例运行态清单", "ObjectObservation", "保留实例原始运行状态与部署版本，不新增健康评分")], [
		read("读取实例运行态", "OBJ-SERVICE-INSTANCE.instanceCode, OBJ-SERVICE-INSTANCE.environment, OBJ-SERVICE-INSTANCE.runtimeStatus, OBJ-SERVICE-INSTANCE.deployedVersion"),
		each("inputs.instances"),
		output("输出实例运行态观测", ["item.objectRef", "facts.environment", "facts.runtimeStatus", "facts.deployedVersion"], ["facts.observationRef", "facts.readAt", "facts.completeness"])
	], [schedule("每 15 分钟观测", "OBJ-SERVICE-INSTANCE.environment = PROD AND runtimeStatus IN (DEGRADED, STOPPED)", { frequency: "INTERVAL", intervalValue: 15, intervalUnit: "MINUTE" })]),
	scenario("MONTHLY-INVENTORY", "月度服务资产盘点", "每月 1 日 09:30 整理服务编码、版本、运行环境和责任团队，为月度资产核对提供材料。", "逐服务输出注册信息、当前版本、SLA 和责任团队，保留来源与读取时间；不自动修正资产信息或作出合规结论。", [
		objectInput("services", "待盘点服务集合", "OBJ-SERVICE", "MANY", 5)
	], [result("serviceInventory", "服务资产盘点清单", "ObjectObservation", "按服务身份保留原始字段，availabilitySla 使用原单位 %")], [
		read("读取服务资产登记信息", "OBJ-SERVICE.serviceCode, OBJ-SERVICE.serviceType, OBJ-SERVICE.runtime, OBJ-SERVICE.currentVersion, OBJ-SERVICE.availabilitySla, OBJ-SERVICE.ownerTeam"),
		each("inputs.services"),
		output("输出月度盘点材料", ["item.objectRef", "facts.serviceCode", "facts.currentVersion", "facts.availabilitySla", "facts.ownerTeam"], ["facts.observationRef", "facts.readAt", "facts.completeness"])
	], [schedule("每月 1 日 09:30 盘点", "OBJ-SERVICE.serviceCode IS NOT EMPTY", { frequency: "MONTHLY", monthDay: 1, at: "09:30" })])
];
