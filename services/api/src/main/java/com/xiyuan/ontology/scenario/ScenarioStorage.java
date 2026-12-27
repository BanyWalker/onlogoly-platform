package com.xiyuan.ontology.scenario;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.security.MessageDigest;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.List;
import java.util.Locale;
import java.util.UUID;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ArrayNode;
import tools.jackson.databind.node.JsonNodeFactory;
import tools.jackson.databind.node.ObjectNode;
import tools.jackson.databind.json.JsonMapper;

/** R1 场景定义存储：草稿、检查报告、不可变发布版本与运行记录分开保存。 */
@Service
public class ScenarioStorage {
	private final Path documentPath;
	private final JsonMapper mapper = JsonMapper.builder().findAndAddModules().build();
	private ObjectNode document;

	public ScenarioStorage(@Value("${xiyuan.workspace.dir}") String workspaceDir) {
		this.documentPath = Path.of(workspaceDir).resolve("scenarios.json");
		this.document = load();
		if (!document.has("scenarios")) {
			document.putArray("scenarios");
			persist();
		}
	}

	public synchronized ObjectNode list(String query, String status, String launchType) {
		String needle = query == null ? "" : query.trim().toLowerCase(Locale.ROOT);
		ArrayNode items = JsonNodeFactory.instance.arrayNode();
		for (JsonNode node : document.withArray("scenarios")) {
			ObjectNode scenario = (ObjectNode) node;
			ObjectNode summary = summary(scenario);
			if (!needle.isBlank() && !contains(summary.path("scenarioId").asText(), needle) && !contains(summary.path("name").asText(), needle) && !contains(summary.path("goal").asText(), needle)) continue;
			if (status != null && !status.isBlank() && !status.equals(summary.path("status").asText())) continue;
			if (launchType != null && !launchType.isBlank() && !hasLauncher(scenario, launchType)) continue;
			items.add(summary);
		}
		return JsonNodeFactory.instance.objectNode().set("items", items).put("total", items.size());
	}

	public synchronized ObjectNode get(String scenarioId) { return bundle(find(scenarioId)); }

	public synchronized ObjectNode create(ObjectNode body) {
		String name = required(body, "name");
		String id = body.path("scenarioId").asText("").trim();
		if (id.isBlank()) id = "SC-" + UUID.randomUUID().toString().replace("-", "").substring(0, 10).toUpperCase(Locale.ROOT);
		if (findOrNull(id) != null) throw new ScenarioFailure(409, "SCENARIO_ID_NOT_UNIQUE", "场景标识已存在：" + id);
		JsonNode definition = body.path("definition");
		if (!definition.isObject()) throw new ScenarioFailure(400, "SCENARIO_DEFINITION_REQUIRED", "场景定义必须是 JSON 对象");
		ObjectNode scenario = JsonNodeFactory.instance.objectNode();
		scenario.put("scenarioId", id).put("name", name).put("draftRevision", 1).put("generation", 1).put("createdAt", now()).put("updatedAt", now());
		scenario.set("definition", definition.deepCopy());
		if (body.has("name") && !body.path("name").asText("").isBlank()) scenario.put("name", body.path("name").asText().trim());
		scenario.set("launchers", body.path("launchers").isArray() ? body.path("launchers").deepCopy() : JsonNodeFactory.instance.arrayNode());
		scenario.putArray("releases");
		scenario.putArray("runs");
		scenario.putArray("validationReports");
		document.withArray("scenarios").add(scenario);
		persist();
		return bundle(scenario);
	}

	public synchronized ObjectNode save(String scenarioId, String etag, ObjectNode body) {
		ObjectNode scenario = find(scenarioId);
		match(scenario, etag);
		JsonNode definition = body.path("definition");
		if (!definition.isObject()) throw new ScenarioFailure(400, "SCENARIO_DEFINITION_REQUIRED", "场景定义必须是 JSON 对象");
		scenario.set("definition", definition.deepCopy());
		if (body.has("name") && !body.path("name").asText("").isBlank()) scenario.put("name", body.path("name").asText().trim());
		if (body.path("launchers").isArray()) scenario.set("launchers", body.path("launchers").deepCopy());
		scenario.put("draftRevision", scenario.path("draftRevision").asInt(1) + 1).put("generation", scenario.path("generation").asLong(1) + 1).put("updatedAt", now());
		scenario.withArray("validationReports").removeAll();
		persist();
		return bundle(scenario);
	}

	public synchronized ObjectNode validate(String scenarioId, String etag) {
		ObjectNode scenario = find(scenarioId);
		match(scenario, etag);
		ArrayNode issues = JsonNodeFactory.instance.arrayNode();
		JsonNode definition = scenario.path("definition");
		if (definition.path("goal").asText("").isBlank()) issue(issues, "SC_GOAL_REQUIRED", "ERROR", "请填写业务目标", null, "/goal");
		if (definition.path("completionCriteria").asText("").isBlank()) issue(issues, "SC_COMPLETION_REQUIRED", "ERROR", "请填写完成标准", null, "/completionCriteria");
		ArrayNode nodes = definition.path("nodes").isArray() ? (ArrayNode) definition.path("nodes") : JsonNodeFactory.instance.arrayNode();
		if (nodes.size() > 20) issue(issues, "SC_NODE_LIMIT", "ERROR", "场景最多支持20个节点", null, "/nodes");
		int starts = 0; boolean output = false;
		for (JsonNode node : nodes) {
			String type = node.path("type").asText("");
			String nodeId = node.path("id").asText("");
			if ("START".equals(type)) starts++;
			if ("OUTPUT".equals(type)) output = true;
			if ("RULE_CALL".equals(type) && node.path("config").path("ruleRef").asText("").isBlank()) issue(issues, "SC_RULE_REF_REQUIRED", "ERROR", "规则节点需要绑定已发布规则", nodeId, "/config/ruleRef");
			if ("FOR_EACH".equals(type) && node.path("config").path("collectionBinding").asText("").isBlank()) issue(issues, "SC_COLLECTION_REQUIRED", "ERROR", "循环节点需要绑定集合输入", nodeId, "/config/collectionBinding");
		}
		if (starts != 1) issue(issues, "SC_START_COUNT", "ERROR", "场景必须且只能有一个开始节点", null, "/nodes");
		if (!output) issue(issues, "SC_OUTPUT_MISSING", "ERROR", "场景至少需要一个输出节点", null, "/nodes");
		validatePlan(definition, nodes, issues);
		ObjectNode report = JsonNodeFactory.instance.objectNode().put("reportId", "REPORT-" + UUID.randomUUID().toString().replace("-", "").substring(0, 10).toUpperCase(Locale.ROOT)).put("draftRevision", scenario.path("draftRevision").asInt(1)).put("definitionHash", hash(definition)).put("passed", issues.isEmpty()).put("checkedAt", now());
		report.set("issues", issues);
		scenario.withArray("validationReports").add(report);
		persist();
		return report;
	}

	private static void validatePlan(JsonNode definition, ArrayNode nodes, ArrayNode issues) {
		var ids = new java.util.HashSet<String>();
		var reachable = new java.util.HashSet<String>();
		var canFinish = new java.util.HashSet<String>();
		for (var node : nodes) {
			String id = node.path("id").asText("");
			var config = node.path("config");
			if (id.isBlank() || !ids.add(id)) issue(issues, "SC_NODE_ID", "ERROR", "节点标识须唯一且非空", id, "/id");
			switch (node.path("type").asText("")) {
				case "START" -> reachable.add(id);
				case "OUTPUT" -> canFinish.add(id);
				case "RULE_CALL" -> {
					if (!config.path("releaseRevision").isIntegralNumber() || config.path("releaseRevision").asInt() < 1)
						issue(issues, "SC_RULE_VERSION", "ERROR", "请指定规则发布修订", id, "/config/releaseRevision");
					if (!config.path("inputBindings").isObject() || config.path("inputBindings").isEmpty())
						issue(issues, "SC_RULE_INPUT", "ERROR", "请填写规则输入映射", id, "/config/inputBindings");
				}
				case "ROUTE" -> {
					if (config.path("routeField").asText("").isBlank() || config.path("fallback").asText("").isBlank())
						issue(issues, "SC_ROUTE", "ERROR", "请填写判断字段和兜底分支", id, "/config/routeField");
				}
				case "FACT_READ" -> {
					if (config.path("factPlan").asText("").isBlank()) issue(issues, "SC_READ", "ERROR", "请指定读取计划", id, "/config/factPlan");
				}
				case "FOR_EACH" -> { /* collection binding checked above */ }
				default -> issue(issues, "SC_NODE_TYPE", "ERROR", "节点类型无效", id, "/type");
			}
		}
		var edges = definition.path("controlEdges");
		var pending = new java.util.HashSet<>(ids);
		for (var edge : edges) if (!ids.contains(edge.path("from").asText("")) || !ids.contains(edge.path("to").asText("")))
			issue(issues, "SC_EDGE", "ERROR", "控制线引用了不存在的节点", null, "/controlEdges");
		for (int i = 0; i < ids.size(); i++) {
			var roots = new java.util.HashSet<>(pending);
			for (var edge : edges) {
				String from = edge.path("from").asText(""), to = edge.path("to").asText("");
				if (reachable.contains(from)) reachable.add(to);
				if (canFinish.contains(to)) canFinish.add(from);
				if (pending.contains(from)) roots.remove(to);
			}
			pending.removeAll(roots);
		}
		if (!pending.isEmpty()) issue(issues, "SC_CYCLE", "ERROR", "控制线存在环路，请调整连接", null, "/controlEdges");
		for (String id : ids) if (!reachable.contains(id) || !canFinish.contains(id))
			issue(issues, "SC_DISCONNECTED", "ERROR", "节点未接入从开始到输出的路径，请检查控制线", id, "/controlEdges");
		for (String key : List.of("inputs", "outputs")) {
			var names = new java.util.HashSet<String>();
			for (var field : definition.path(key)) {
				String name = field.path("key").asText("").strip();
				if (name.isEmpty() || !names.add(name)) issue(issues, "SC_FIELD_KEY", "ERROR", "输入或输出键为空或重复", null, "/" + key);
			}
		}
	}

	public synchronized ObjectNode publish(String scenarioId, String etag, String reportId) {
		ObjectNode scenario = find(scenarioId);
		match(scenario, etag);
		ObjectNode report = latestReport(scenario, reportId);
		if (report == null) throw new ScenarioFailure(409, "SC_VALIDATION_REQUIRED", "请先对当前草稿执行检查");
		if (!report.path("passed").asBoolean(false)) throw new ScenarioFailure(422, "SC_VALIDATION_FAILED", "定义检查未通过，不能发布");
		if (report.path("draftRevision").asInt(-1) != scenario.path("draftRevision").asInt(-2) || !hash(scenario.path("definition")).equals(report.path("definitionHash").asText())) throw new ScenarioFailure(409, "SC_VALIDATION_STALE", "检查报告已过期，请重新检查");
		int revision = scenario.path("releases").size() + 1;
		ObjectNode release = JsonNodeFactory.instance.objectNode().put("releaseRevision", revision).put("draftRevision", scenario.path("draftRevision").asInt(1)).put("definitionHash", report.path("definitionHash").asText()).put("publishedAt", now()).put("publishedBy", "scenario-local-modeler");
		release.set("definition", scenario.path("definition").deepCopy());
		release.set("validationReport", report.deepCopy());
		scenario.withArray("releases").add(release);
		scenario.put("generation", scenario.path("generation").asLong(1) + 1).put("updatedAt", now());
		persist();
		return release;
	}

	public synchronized ArrayNode runs(String scenarioId) { return (ArrayNode) find(scenarioId).path("runs").deepCopy(); }

	public synchronized ObjectNode trial(String scenarioId, String etag, ObjectNode input, String operationKey) {
		ObjectNode scenario = find(scenarioId);
		match(scenario, etag);
		ObjectNode safeInput = input == null ? JsonNodeFactory.instance.objectNode() : input;
		String inputHash = hash(safeInput);
		if (operationKey != null && !operationKey.isBlank()) {
			for (JsonNode existing : scenario.path("runs")) {
				if (!operationKey.equals(existing.path("operationKey").asText(""))) continue;
				if (!inputHash.equals(existing.path("inputHash").asText(""))) throw new ScenarioFailure(409, "SC_OPERATION_CONFLICT", "同一业务操作键已提交了不同输入，请生成新键后重试");
				return trialResponse((ObjectNode) existing);
			}
		}
		String runId = "RUN-" + UUID.randomUUID().toString().replace("-", "").substring(0, 12).toUpperCase(Locale.ROOT);
		ObjectNode run = JsonNodeFactory.instance.objectNode().put("runId", runId).put("scenarioId", scenarioId).put("mode", "TRIAL").put("status", "COMPLETED").put("acceptedAt", now()).put("finishedAt", now()).put("message", "只读输入检查结束，未执行规则或外部动作");
		var problems = run.putArray("inputIssues");
		var definition = scenario.path("definition");
		run.put("definitionHash", hash(definition));
		for (var field : definition.path("inputs")) {
			String key = field.path("key").asText("");
			var value = safeInput.path(key);
			if (value.isMissingNode() && "VALUE".equals(field.path("kind").asText())) {
				var subjects = definition.path("inputs").valueStream().filter(f -> "OBJECT".equals(f.path("kind").asText())).findFirst();
				if (subjects.isPresent()) {
					var rows = safeInput.path(subjects.get().path("key").asText());
					if (rows.isArray()) {
						for (int i=0; i<rows.size(); i++) checkInput(field, rows.get(i).path(key), problems, key+" 第 "+(i+1)+" 项");
					} else if (rows.isObject()) checkInput(field, rows.path(key), problems, key);
					continue;
				}
			}
			checkInput(field, value, problems, key);
		}
		if (operationKey != null && !operationKey.isBlank()) run.put("operationKey", operationKey);
		run.put("inputHash", inputHash);
		ObjectNode result = JsonNodeFactory.instance.objectNode().put("inputCount", safeInput.size()).put("definitionRevision", scenario.path("draftRevision").asInt(1)).put("deliveryStatus", "OBSERVED");
		result.put("inputCheckPassed", problems.isEmpty()).put("rulesExecuted", false).put("actionsExecuted", false);
		run.set("result", result);
		scenario.withArray("runs").add(run);
		persist();
		return trialResponse(run);
	}

	private static void checkInput(JsonNode field, JsonNode value, ArrayNode issues, String label) {
		if (value.isMissingNode() || value.isNull() || "NOT_PROVIDED".equals(value.asText("")) || value.isArray() && value.isEmpty()) {
			if (field.path("required").asBoolean()) issues.add(label + " 缺少必填输入");
			return;
		}
		if ("UNKNOWN".equals(value.asText(""))) {
			if (!field.path("unknownAllowed").asBoolean()) issues.add(label + " 不允许未知值");
			return;
		}
		boolean many = "MANY".equals(field.path("shape").asText());
		if (many != value.isArray()) { issues.add(label + " 单值或集合形态不符"); return; }
		for (var item : many ? value.valueStream().toList() : List.of(value)) {
			boolean valid = "OBJECT".equals(field.path("kind").asText())
				? item.isObject() && !item.path("objectRef").asText("").isBlank()
				: switch (field.path("dataType").asText("").toLowerCase(Locale.ROOT)) {
					case "integer", "int" -> item.isIntegralNumber();
					case "number", "decimal" -> item.isNumber();
					case "boolean" -> item.isBoolean();
					case "string" -> item.isString();
					default -> true;
				};
			if (!valid) issues.add(label + " 输入类型或对象标识不符");
		}
	}

	private ObjectNode trialResponse(ObjectNode run) {
		ObjectNode response = JsonNodeFactory.instance.objectNode();
		response.set("run", run.deepCopy());
		response.set("outputs", run.path("result").deepCopy()).putArray("inputIssues");
		if (run.has("inputIssues")) response.set("inputIssues", run.path("inputIssues").deepCopy());
		return response;
	}

	private ObjectNode bundle(ObjectNode scenario) {
		ObjectNode result = summary(scenario);
		result.put("generation", scenario.path("generation").asLong(1));
		result.set("definition", scenario.path("definition").deepCopy());
		result.set("launchers", scenario.path("launchers").deepCopy());
		result.set("releases", scenario.path("releases").deepCopy());
		result.set("runs", scenario.path("runs").deepCopy());
		return result;
	}

	private ObjectNode summary(ObjectNode scenario) {
		int releases = scenario.path("releases").size();
		String currentHash = hash(scenario.path("definition"));
		String releaseHash = releases == 0 ? "" : scenario.path("releases").get(releases - 1).path("definitionHash").asText("");
		String status = releases == 0 ? "DRAFT" : currentHash.equals(releaseHash) ? "PUBLISHED" : "CHANGED";
		ObjectNode result = JsonNodeFactory.instance.objectNode().put("scenarioId", scenario.path("scenarioId").asText()).put("name", scenario.path("name").asText()).put("goal", scenario.path("definition").path("goal").asText()).put("status", status).put("draftRevision", scenario.path("draftRevision").asInt(1)).put("releaseRevision", releases).put("updatedAt", scenario.path("updatedAt").asText());
		result.set("launchers", scenario.path("launchers").deepCopy());
		ArrayNode runs = (ArrayNode) scenario.path("runs");
		if (!runs.isEmpty()) result.set("latestRun", runs.get(runs.size() - 1).deepCopy());
		return result;
	}

	private ObjectNode find(String id) { ObjectNode result = findOrNull(id); if (result == null) throw new ScenarioFailure(404, "SCENARIO_NOT_FOUND", "场景不存在：" + id); return result; }
	private ObjectNode findOrNull(String id) { for (JsonNode node : document.withArray("scenarios")) if (id.equals(node.path("scenarioId").asText())) return (ObjectNode) node; return null; }
	private static boolean contains(String value, String needle) { return value.toLowerCase(Locale.ROOT).contains(needle); }
	private static boolean hasLauncher(ObjectNode scenario, String type) { for (JsonNode launcher : scenario.path("launchers")) if (type.equals(launcher.path("type").asText())) return true; return false; }
	private static String required(ObjectNode body, String field) { String value = body.path(field).asText("").trim(); if (value.isBlank()) throw new ScenarioFailure(400, "SC_REQUIRED_MISSING", "缺少必填字段：" + field); return value; }
	private static void match(ObjectNode scenario, String etag) { if (etag == null || etag.isBlank()) throw new ScenarioFailure(428, "SC_IF_MATCH_REQUIRED", "请提供当前场景修订"); String value = etag.replace("\"", ""); if (!value.equals(Long.toString(scenario.path("generation").asLong(1)))) throw new ScenarioFailure(412, "SC_REVISION_CONFLICT", "场景已被其他编辑者更新，请刷新后重试"); }
	private static ObjectNode latestReport(ObjectNode scenario, String reportId) { ArrayNode reports = scenario.withArray("validationReports"); for (int i = reports.size() - 1; i >= 0; i--) { ObjectNode report = (ObjectNode) reports.get(i); if (reportId == null || reportId.isBlank() || reportId.equals(report.path("reportId").asText())) return report; } return null; }
	private static void issue(ArrayNode issues, String code, String severity, String message, String nodeId, String fieldPath) { ObjectNode issue = JsonNodeFactory.instance.objectNode().put("code", code).put("severity", severity).put("message", message); if (nodeId != null && !nodeId.isBlank()) issue.put("nodeId", nodeId); if (fieldPath != null) issue.put("fieldPath", fieldPath); issues.add(issue); }
	private String hash(JsonNode node) { try { byte[] digest = MessageDigest.getInstance("SHA-256").digest(mapper.writeValueAsString(node).getBytes(StandardCharsets.UTF_8)); return HexFormat.of().formatHex(digest); } catch (Exception exception) { throw new IllegalStateException("场景定义摘要计算失败", exception); } }
	private static String now() { return Instant.now().toString(); }
	private ObjectNode load() { try { if (Files.exists(documentPath)) { JsonNode value = mapper.readTree(Files.readString(documentPath, StandardCharsets.UTF_8)); if (value instanceof ObjectNode object) return object; } } catch (IOException exception) { throw new IllegalStateException("场景定义文件读取失败", exception); } return JsonNodeFactory.instance.objectNode(); }
	private void persist() { try { Files.createDirectories(documentPath.getParent()); Path tmp = documentPath.resolveSibling(documentPath.getFileName() + ".tmp"); Files.writeString(tmp, mapper.writerWithDefaultPrettyPrinter().writeValueAsString(document), StandardCharsets.UTF_8); Files.move(tmp, documentPath, StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING); } catch (IOException exception) { throw new IllegalStateException("场景定义文件写入失败", exception); } }
}
