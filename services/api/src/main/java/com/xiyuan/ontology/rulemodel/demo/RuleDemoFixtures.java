package com.xiyuan.ontology.rulemodel.demo;

import static com.xiyuan.ontology.rulemodel.RuleJson.*;
import java.nio.charset.StandardCharsets;
import java.util.UUID;
import com.xiyuan.ontology.rulemodel.RuleFailure;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ArrayNode;
import tools.jackson.databind.node.ObjectNode;

/** Authored synthetic examples. No execution results, reviews or publications are fabricated. */
public final class RuleDemoFixtures {
	private RuleDemoFixtures() { }
	public static final String SEED = "rule-demo-v1";
	public static String key(String name) { return UUID.nameUUIDFromBytes((SEED + "/" + name).getBytes(StandardCharsets.UTF_8)).toString(); }
	public static ArrayNode build(ObjectNode catalog) {
		JsonNode model = null, field = null;
		for (JsonNode candidate : catalog.path("objects")) {
			if (candidate.path("historical").asBoolean(false) || "deprecated".equals(candidate.path("status").asText(""))) continue;
			for (JsonNode attribute : candidate.path("attributes")) if ("String".equals(attribute.path("dataType").asText(""))) {
				model = candidate; field = attribute; break;
			}
			if (model != null) break;
		}
		if (model == null) throw new RuleFailure(409, "RULE_DEMO_MODEL_REQUIRED", "导入规则示例需要一个含字符串属性的实际对象定义");
		String domain = model.path("domainId").asText("");
		ArrayNode examples = array(); examples.add(constraint(model, field, domain)); examples.add(decision(domain)); examples.add(classification(domain)); examples.add(eligibility(domain));
		ObjectNode set = example("triage-set", "RULESET", "RULESET-DEMO-TRIAGE", "【示例】告警研判规则集", "", domain,
			"组织“告警升级响应判定”和“告警处置类别”。示例成员尚未发布，请先选择专家完成案例复核并发布规则，再在成员页选择固定发布版本。");
		ObjectNode p = (ObjectNode) set.path("payload"); p.put("compositionType", "UNORDERED"); p.putArray("members"); p.putArray("orderEdges"); p.put("conflictNotes", "响应决策与分类各自输出业务结论，规则集只组织成员，不合并判断结果。");
		examples.add(set); return examples;
	}
	private static ObjectNode example(String seedKey, String kind, String id, String name, String category, String domain, String description) {
		ObjectNode e = object().put("seedKey", SEED + "/" + seedKey).put("resourceKey", key(seedKey)).put("resourceKind", kind);
		ObjectNode p = e.putObject("payload"); p.putObject("meta").put("id", id).put("name", name).put("domainId", domain).put("description", description);
		p.put("category", category); ObjectNode common = p.putObject("common"); common.putArray("inputs"); common.putArray("parameters"); common.put("unknownPolicy", "TRI_STATE_V1"); p.putObject("categoryConfig");
		e.putArray("cases"); e.putArray("evidence"); return e;
	}
	private static ObjectNode valueInput(String name, String alias, String dataType, String unit) { return object().put("inputKey", alias).put("name", name).put("alias", alias).put("kind", "VALUE").put("dataType", dataType).put("mode", "ONE").put("min", 1).put("max", 1).put("unit", unit); }
	private static ObjectNode variable(String binding, String id) { return object().put("nodeId", id).put("kind", "VAR").put("binding", binding); }
	private static ObjectNode literal(String type, Object value, String id, String unit) { ObjectNode node = object().put("nodeId", id).put("kind", "LITERAL").put("dataType", type).put("unit", unit); node.set("value", MAPPER.valueToTree(value)); return node; }
	private static ObjectNode compare(String id, String op, JsonNode left, JsonNode right) { ObjectNode node = object().put("nodeId", id).put("kind", "COMPARE").put("op", op); node.set("left", left); node.set("right", right); return node; }
	private static ObjectNode logical(String id, String op, JsonNode... children) { ObjectNode node = object().put("nodeId", id).put("kind", "LOGICAL").put("op", op); ArrayNode args = node.putArray("args"); for (JsonNode child : children) args.add(child); return node; }
	private static ObjectNode result(String key, String identity, String name, String code, String meaning) { return object().put(key, identity).put("name", name).put("code", code).put("meaning", meaning); }
	private static ObjectNode step(String id, String name, String kind, JsonNode when, String result) { ObjectNode step = object().put("stepId", id).put("name", name).put("kind", kind).put("resultRef", result); step.set("when", when); return step; }
	private static String evidence(ObjectNode e, String title, String content) {
		String id = key(e.path("seedKey").asText("") + "/evidence"); ObjectNode entry = object().put("evidenceKey", id);
		entry.set("payload", object().put("title", title).put("source", "合成测试数据 · 规则建模示例 v1（不作为正式业务制度）").put("content", content)); e.withArray("evidence").add(entry); return id;
	}
	private static ObjectNode sample(ObjectNode e, String name, String title, String polarity, JsonNode outcome, ObjectNode bindings, String evidenceKey, String... targets) {
		ObjectNode sample = object().put("caseKey", key(e.path("seedKey").asText("") + "/" + name)); ObjectNode p = sample.putObject("payload");
		p.put("title", title).put("kind", "BUSINESS").put("type", polarity).put("reviewerKey", ""); p.putArray("evidenceRefs").addObject().put("evidenceKey", evidenceKey).put("evidenceRevision", 1);
		ArrayNode coverage = p.putArray("coverageTargets"); for (String target : targets) coverage.addObject().put("targetKey", target).put("kind", "Constraint".equals(e.path("payload").path("category").asText("")) ? "ASSERTION" : "STEP");
		ObjectNode observations = p.putObject("observations"); observations.set("inputBindings", bindings); ObjectNode knowledge = observations.putObject("inputKnowledge"); for (String binding : bindings.propertyNames()) knowledge.put(binding, "KNOWN"); observations.putObject("inputCompleteness");
		ObjectNode expected = p.putObject("expected").put("inputStatus", "VALID").put("applicability", "APPLICABLE").put("judgmentStatus", "DETERMINED"); expected.set("outcome", outcome);
		e.withArray("cases").add(sample); return p;
	}
	private static JsonNode text(String value) { return MAPPER.valueToTree(value); }
	private static ObjectNode constraint(JsonNode model, JsonNode field, String domain) {
		ObjectNode e = example("constraint", "RULE", "RULE-DEMO-NAME-PRESENT", "【示例】对象必需文本完整性", "Constraint", domain, "检查对象的指定文本属性是否为空。固定引用当前工作空间中的实际对象与属性版本；正例、反例和边界均为合成观测，等待指定专家核对。");
		ObjectNode ref = object().put("ownerKey", model.path("elementKey").asText("")).put("ownerRevision", model.path("revision").asInt(1));
		((ObjectNode) e.path("payload").path("common")).withArray("inputs").add(object().put("inputKey", "subject").put("name", model.path("name").asText("对象")).put("alias", "subject").put("kind", "OBJECT").put("mode", "ONE").put("min", 1).put("max", 1).set("typeRef", ref));
		ObjectNode memberRef = ref.deepCopy().put("memberId", field.path("id").asText("")); ObjectNode left = object().put("nodeId", "subject-field").put("kind", "FIELD"); left.set("receiver", variable("subject", "subject-var")); left.set("attributeRef", memberRef);
		ObjectNode config = (ObjectNode) e.path("payload").path("categoryConfig"); config.put("targetInputKey", "subject").put("location", "OBJECT").put("violationDescription", field.path("name").asText("指定属性") + "不能为空字符串"); config.set("assertion", compare("required-text", "NE", left, literal("String", "", "empty-text", "")));
		String source = evidence(e, "对象文本完整性示例口径", "指定文本为非空字符串时满足约束，为空字符串时违反；未知观测保持待复核。此口径只用于测试和页面演示。");
		ObjectNode values = object(); for (JsonNode attribute : model.path("attributes")) {
			if (!attribute.path("required").asBoolean(false) && !attribute.path("id").equals(field.path("id"))) continue;
			String id = attribute.path("id").asText(""); String type = attribute.path("dataType").asText("");
			if (type.equals("Enumeration") && !attribute.path("allowedValues").isEmpty()) { JsonNode choice = attribute.path("allowedValues").get(0); values.put(id, choice.isString() ? choice.asString() : choice.path("code").asString()); }
			else if (type.equals("Boolean")) values.put(id, false); else if (type.equals("DateTime")) values.put(id, "2026-10-20T10:00:00+08:00");
			else if (type.equals("Integer") || type.equals("Decimal")) values.put(id, "1"); else if (type.equals("String")) values.put(id, "示例值"); else values.set(id, object().put("knowledge", "UNKNOWN"));
		}
		int index = 0; for (String value : new String[] { "APP-DEMO-001", "", "A" }) {
			ObjectNode properties = values.deepCopy(); properties.put(field.path("id").asText(""), value); ObjectNode observation = object(); observation.set("objectTypeRef", ref.deepCopy()); observation.set("properties", properties);
			ObjectNode bindings = object(); bindings.set("subject", observation);
			sample(e, "case-" + index, new String[] { "指定文本已提供", "指定文本为空", "边界：最短非空文本" }[index], new String[] { "POSITIVE", "NEGATIVE", "BOUNDARY" }[index], text(index == 1 ? "VIOLATED" : "SATISFIED"), bindings, source, "required-text"); index++;
		} return e;
	}
	private static ObjectNode decision(String domain) {
		ObjectNode e = example("decision", "RULE", "RULE-DEMO-ALERT-RESPONSE", "【示例】告警升级响应判定", "Decision", domain, "先处理维护窗口例外；其余告警按严重程度分值和固定阈值选择优先或常规处置。例外优先，区内按首个命中返回，案例预期由专家核对。");
		ObjectNode common = (ObjectNode) e.path("payload").path("common"); common.withArray("inputs").add(valueInput("维护窗口内", "maintenance", "Boolean", "")).add(valueInput("严重程度分值", "severity", "Integer", "point"));
		String source = evidence(e, "告警响应分级示例口径", "维护窗口内优先返回维护观察；其他告警分值大于等于80时优先处置，否则常规处置。80为演示阈值，不代表生产标准。");
		ObjectNode parameter = object().put("parameterKey", "severity-threshold").put("name", "升级分值阈值").put("meaning", "触发优先处置的最低严重程度分值").put("dataType", "Integer").put("unit", "point").put("mode", "FIXED").put("value", "80").put("min", "0").put("max", "100"); parameter.putArray("evidenceRefs").addObject().put("evidenceKey", source).put("evidenceRevision", 1); common.withArray("parameters").add(parameter);
		ObjectNode config = (ObjectNode) e.path("payload").path("categoryConfig"); config.putArray("conclusions").add(result("conclusionKey", "observe", "维护观察", "MAINTENANCE_OBSERVE", "维护窗口内先观察并关联维护记录")).add(result("conclusionKey", "urgent", "优先处置", "URGENT_RESPONSE", "优先进入人工研判队列")).add(result("conclusionKey", "normal", "常规处置", "NORMAL_RESPONSE", "进入常规告警处理流程"));
		config.putArray("steps").add(step("maintenance-exception", "维护窗口例外", "exception", compare("maintenance-check", "EQ", variable("maintenance", "maintenance-var"), literal("Boolean", true, "maintenance-true", "")), "observe"))
			.add(step("severity-step", "达到升级阈值", "normal", compare("severity-check", "GE", variable("severity", "severity-var"), object().put("nodeId", "threshold-ref").put("kind", "PARAM_REF").put("parameterKey", "severity-threshold")), "urgent")); config.put("defaultRef", "normal");
		sample(e, "positive", "正例：严重度90，优先处置", "POSITIVE", text("urgent"), object().put("maintenance", false).put("severity", "90"), source, "severity-step");
		sample(e, "negative", "反例：严重度50，常规处置", "NEGATIVE", text("normal"), object().put("maintenance", false).put("severity", "50"), source);
		sample(e, "boundary", "边界：严重度恰好80", "BOUNDARY", text("urgent"), object().put("maintenance", false).put("severity", "80"), source, "severity-step");
		sample(e, "exception", "例外：维护窗口覆盖高严重度", "BOUNDARY", text("observe"), object().put("maintenance", true).put("severity", "95"), source, "maintenance-exception"); return e;
	}
	private static ObjectNode classification(String domain) {
		ObjectNode e = example("classification", "RULE", "RULE-DEMO-ALERT-TAGS", "【示例】告警处置类别", "Classification", domain, "根据生产环境和关键业务两个独立条件收集类别，同一告警可同时归入多个类别；全部未命中时返回未分类。");
		((ObjectNode) e.path("payload").path("common")).withArray("inputs").add(valueInput("部署环境", "environment", "String", "")).add(valueInput("关键业务", "criticalBusiness", "Boolean", ""));
		String source = evidence(e, "告警多类别示例口径", "生产环境归为重点保障，关键业务归为关键业务告警，两者可同时成立。收集去重后的全部类别，未知不能冒充已确定的部分结果。");
		ObjectNode config = (ObjectNode) e.path("payload").path("categoryConfig"); config.set("categorySource", object().put("kind", "CUSTOM")); config.put("policy", "MULTI").put("unmatchedOutcome", "UNCLASSIFIED");
		config.putArray("customCategories").add(result("categoryKey", "production", "重点保障", "PRODUCTION_SUPPORT", "生产环境的告警")).add(result("categoryKey", "critical", "关键业务", "CRITICAL_BUSINESS", "影响关键业务的告警"));
		config.putArray("steps").add(step("production-step", "生产环境", "category", compare("environment-check", "EQ", variable("environment", "environment-var"), literal("String", "production", "production-value", "")), "production"))
			.add(step("critical-step", "关键业务", "category", compare("critical-check", "EQ", variable("criticalBusiness", "critical-var"), literal("Boolean", true, "critical-true", "")), "critical"));
		sample(e, "positive", "正例：生产环境且关键业务，双类别", "POSITIVE", array().add("production").add("critical"), object().put("environment", "production").put("criticalBusiness", true), source, "production-step", "critical-step");
		sample(e, "negative", "反例：测试环境非关键业务，未分类", "NEGATIVE", text("UNCLASSIFIED"), object().put("environment", "test").put("criticalBusiness", false), source);
		sample(e, "boundary", "边界：仅命中生产环境", "BOUNDARY", array().add("production"), object().put("environment", "production").put("criticalBusiness", false), source, "production-step"); return e;
	}
	private static ObjectNode eligibility(String domain) {
		ObjectNode e = example("eligibility", "RULE", "RULE-DEMO-CHANGE-ELIGIBILITY", "【示例】变更自动放行资格", "Eligibility", domain, "风险分值不高于30、人工确认已完成且未命中冻结窗口时，预期具备放行资格。活动术语尚待接入，本例保持草稿，不能直接用于生产审批。");
		((ObjectNode) e.path("payload").path("common")).withArray("inputs").add(valueInput("风险分值", "risk", "Integer", "point")).add(valueInput("人工确认已完成", "confirmed", "Boolean", "")).add(valueInput("冻结窗口内", "frozen", "Boolean", ""));
		String source = evidence(e, "变更放行资格示例口径", "风险分值不高于30且人工已确认为准入条件，冻结窗口为排除条件。活动术语和业务专家尚未绑定，仅用于规则建模演示。");
		ObjectNode config = (ObjectNode) e.path("payload").path("categoryConfig"); config.put("activityRef", "TERM-DEMO-CHANGE-AUTO-APPROVAL");
		config.set("admission", logical("admission", "AND", compare("risk-check", "LE", variable("risk", "risk-var"), literal("Integer", "30", "risk-thirty", "point")), compare("confirmed-check", "EQ", variable("confirmed", "confirmed-var"), literal("Boolean", true, "confirmed-true", ""))));
		config.putArray("exclusions").add(compare("freeze-exclusion", "EQ", variable("frozen", "freeze-var"), literal("Boolean", true, "freeze-true", "")));
		sample(e, "positive", "正例：低风险且已确认", "POSITIVE", text("ELIGIBLE"), object().put("risk", "20").put("confirmed", true).put("frozen", false), source, "admission");
		sample(e, "negative", "反例：风险超过阈值", "NEGATIVE", text("NOT_ELIGIBLE"), object().put("risk", "60").put("confirmed", true).put("frozen", false), source, "admission");
		sample(e, "boundary", "边界：风险恰好30", "BOUNDARY", text("ELIGIBLE"), object().put("risk", "30").put("confirmed", true).put("frozen", false), source, "admission");
		sample(e, "exclusion", "排除：命中冻结窗口", "BOUNDARY", text("NOT_ELIGIBLE"), object().put("risk", "20").put("confirmed", true).put("frozen", true), source, "freeze-exclusion");
		for (JsonNode c : e.path("cases")) for (JsonNode target : c.path("payload").path("coverageTargets")) ((ObjectNode) target).put("kind", target.path("targetKey").asText("").equals("admission") ? "ADMISSION" : "EXCLUSION"); return e;
	}
}
