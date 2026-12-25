package com.xiyuan.ontology.rulemodel;

import com.xiyuan.ontology.modeling.AttributeTypes;
import static com.xiyuan.ontology.rulemodel.RuleJson.*;
import java.math.BigDecimal;
import com.xiyuan.ontology.modeling.TemporalValues;
import java.util.*;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ArrayNode;
import tools.jackson.databind.node.ObjectNode;

/** Static definition and evidence checks only. This class never evaluates a condition. */
public final class RuleValidator {
	public static final String VERSION = "RULE-CHECKER-1.0";
	private final ObjectNode resource;
	private final ObjectNode state;
	private final ObjectNode catalog;
	private final ArrayNode issues = array();
	private final Map<String, Type> inputs = new HashMap<>();
	private final Map<String, Type> parameters = new HashMap<>();
	private final Set<String> nodeIds = new HashSet<>();
	private final Map<String, String> targets = new LinkedHashMap<>();
	private final Set<String> outcomes = new HashSet<>();
	private final ArrayNode dependencies = array();
	private JsonNode payload;
	private record Type(String name, String unit, boolean many, String owner, int revision, int hops) {
		Type scalar() { return new Type(name, unit, false, owner, revision, hops); }
	}
	private static Type simple(String name) { return new Type(name, "", false, "", 0, 0); }
	public RuleValidator(ObjectNode resource, ObjectNode state, ObjectNode catalog) { this.resource = resource; this.state = state; this.catalog = catalog; }
	public ObjectNode validate() {
		payload = resource.path("payload");
		if (!payload.isObject()) error("RULE_DEFINITION_INVALID", "/", "定义需要是 JSON 对象；原始草稿已保留");
		else {
			for (String field : List.of("id", "name", "domainId", "description")) required(payload.path("meta"), field, "/meta", "RULE_META_REQUIRED");
			String id = payload.path("meta").path("id").asText("");
			if (!resource.path("officialId").asText(id).equals(id)) error("RULE_ID_LOCKED", "/meta/id", "已发布标识不能更改");
			for (JsonNode other : state.path("resources")) if (!other.path("resourceKey").equals(resource.path("resourceKey")) && !other.path("deleted").asBoolean(false) && id.equals(other.path("officialId").asText(""))) error("RULE_ID_DUPLICATE", "/meta/id", "正式标识已被使用");
			boolean domainExists = false; for (JsonNode domain : catalog.path("domains")) if (domain.path("domainId").asText("").equals(payload.path("meta").path("domainId").asText(""))) domainExists = true;
			if (!domainExists) error("RULE_REFERENCE_MISSING", "/meta/domainId", "请选择实际存在的领域");
			if ("RULESET".equals(resource.path("resourceKind").asText(""))) ruleSet();
			else { contract(); category(); cases(); }
		}
		ObjectNode report = object().put("checkerVersion", VERSION).put("scope", "静态定义、案例结构覆盖与签认证据检查；未执行规则");
		report.set("issues", issues); report.put("passed", issues.isEmpty()); report.set("dependencies", dependencies);
		return report;
	}
	private void contract() {
		JsonNode common = payload.path("common"); Set<String> aliases = new HashSet<>();
		if (!common.path("inputs").isArray() || common.path("inputs").isEmpty()) error("RULE_INPUT_CONTRACT_INVALID", "/common/inputs", "至少声明一项输入");
		int i = 0;
		for (JsonNode input : common.path("inputs")) {
			String path = "/common/inputs/" + i++, key = input.path("inputKey").asText(""), alias = input.path("alias").asText("");
			if (key.isBlank() || inputs.containsKey(key) || !alias.matches("[A-Za-z_][A-Za-z0-9_]*") || !aliases.add(alias)) error("RULE_INPUT_ALIAS_DUPLICATE", path, "输入需有唯一稳定键和合法、唯一别名");
			String mode = input.path("mode").asText(""); boolean many = "MANY".equals(mode);
			if (!Set.of("ONE", "MANY").contains(mode) || !input.path("min").canConvertToInt() || input.path("min").asInt(0) < 0 || (!input.path("max").asText("").equals("N") && (!input.path("max").canConvertToInt() || input.path("max").asInt(0) < input.path("min").asInt(0)))) error("RULE_INPUT_CONTRACT_INVALID", path, "请声明 ONE/MANY 和合法数量范围");
			if (!many && (input.path("min").asInt(0) > 1 || input.path("max").asInt(0) != 1)) error("RULE_INPUT_CONTRACT_INVALID", path, "单值输入最大数量必须为1");
			if ("OBJECT".equals(input.path("kind").asText(""))) {
				JsonNode ref = input.path("typeRef"), definition = resolve("objects", ref, path + "/typeRef");
				inputs.put(key, new Type("ObjectRef", "", many, ref.path("ownerKey").asText(""), ref.path("ownerRevision").asInt(0), 0));
				if (definition != null && "deprecated".equals(definition.path("status").asText(""))) error("RULE_REFERENCE_MISSING", path, "所选对象定义已废弃");
			} else if ("VALUE".equals(input.path("kind").asText("")) && !many) {
				String type = input.path("dataType").asText(""); if (!Set.of("String", "Integer", "Decimal", "Boolean", "Date", "DateTime").contains(type)) error("RULE_INPUT_CONTRACT_INVALID", path, "上下文输入需要受支持的基础类型");
				inputs.put(key, new Type(type, input.path("unit").asText(""), false, "", 0, 0));
			} else error("RULE_INPUT_CONTRACT_INVALID", path, "输入类型或形态不受支持");
		}
		for (JsonNode parameter : common.path("parameters")) {
			String key = parameter.path("parameterKey").asText(""), path = "/common/parameters";
			for (String field : List.of("parameterKey", "name", "meaning", "dataType", "mode")) required(parameter, field, path, "RULE_PARAMETER_INVALID");
			if (parameters.containsKey(key)) error("RULE_PARAMETER_INVALID", path, "参数稳定键重复");
			Type type = new Type(parameter.path("dataType").asText(""), parameter.path("unit").asText(""), false, "", 0, 0); parameters.put(key, type);
			if ("FIXED".equals(parameter.path("mode").asText(""))) value(parameter.path("value"), type, path + "/value");
			else if (!"PROVIDER_CONSTRAINT".equals(parameter.path("mode").asText("")) || (!parameter.has("min") && !parameter.has("max"))) error("RULE_PARAMETER_INVALID", path, "外部取值参数需声明范围");
			if (Set.of("Integer", "Decimal").contains(type.name)) {
				try {
					BigDecimal min = parameter.has("min") && !parameter.path("min").asText("").isBlank() ? new BigDecimal(parameter.path("min").asText("")) : null;
					BigDecimal max = parameter.has("max") && !parameter.path("max").asText("").isBlank() ? new BigDecimal(parameter.path("max").asText("")) : null;
					if (min != null && max != null && min.compareTo(max) > 0) throw new NumberFormatException();
					if ("FIXED".equals(parameter.path("mode").asText(""))) { BigDecimal v = new BigDecimal(parameter.path("value").asText("")); if ((min != null && v.compareTo(min) < 0) || (max != null && v.compareTo(max) > 0)) throw new NumberFormatException(); }
				} catch (NumberFormatException e) { error("RULE_PARAMETER_INVALID", path, "参数值或范围不合法"); }
			}
			evidence(parameter.path("evidenceRefs"), path);
		}
		if (!"TRI_STATE_V1".equals(common.path("unknownPolicy").asText(""))) error("RULE_UNKNOWN_POLICY_MISSING", "/common/unknownPolicy", "未知策略需为 TRI_STATE_V1");
	}
	private void category() {
		JsonNode config = payload.path("categoryConfig"); String category = payload.path("category").asText("");
		switch (category) {
			case "Constraint" -> {
				Type target = inputs.get(config.path("targetInputKey").asText(""));
				if (target == null || !target.name.equals("ObjectRef") || target.many) error("RULE_LOCATION_INVALID", "/categoryConfig/targetInputKey", "约束需绑定一个单对象输入");
				if (!"OBJECT".equals(config.path("location").asText(""))) error("RULE_LOCATION_INVALID", "/categoryConfig/location", "本版支持对象位置约束，属性/关系位置请保留为草稿");
				if (config.hasNonNull("precondition")) condition(config.path("precondition"), "/categoryConfig/precondition", "PRECONDITION");
				condition(config.path("assertion"), "/categoryConfig/assertion", "ASSERTION");
				required(config, "violationDescription", "/categoryConfig", "RULE_CATEGORY_FIELD_MISSING"); outcomes.addAll(Set.of("SATISFIED", "VIOLATED"));
			}
			case "Decision", "Classification" -> {
				if (category.equals("Decision")) {
					resultDefinitions(config.path("conclusions"), "conclusionKey", "/categoryConfig/conclusions");
					if (!outcomes.contains(config.path("defaultRef").asText(""))) error("RULE_DEFAULT_MISSING", "/categoryConfig/defaultRef", "请选择有效的默认结论");
				} else {
					if (!"CUSTOM".equals(config.path("categorySource").path("kind").asText(""))) error("RULE_CLASSIFICATION_SOURCE_INVALID", "/categoryConfig/categorySource", "本版发布支持规则自定义类别；外部术语和枚举来源尚未接入");
					resultDefinitions(config.path("customCategories"), "categoryKey", "/categoryConfig/customCategories");
					if (!Set.of("SINGLE_FIRST", "MULTI").contains(config.path("policy").asText(""))) error("RULE_CLASSIFICATION_POLICY_MISSING", "/categoryConfig/policy", "请选择单类别或多类别策略");
					if (!"UNCLASSIFIED".equals(config.path("unmatchedOutcome").asText("")) && !outcomes.contains(config.path("defaultCategoryRef").asText(""))) error("RULE_DEFAULT_CATEGORY_INVALID", "/categoryConfig/defaultCategoryRef", "未匹配时需返回未分类或当前类别");
				}
				if (!config.path("steps").isArray() || config.path("steps").isEmpty()) error("RULE_STEP_ORDER_MISSING", "/categoryConfig/steps", "至少配置一个条件分支");
				Set<String> steps = new HashSet<>(); boolean normal = false; int i = 0;
				for (JsonNode step : config.path("steps")) {
					String p = "/categoryConfig/steps/" + i++, stepId = step.path("stepId").asText("");
					if (stepId.isBlank() || !steps.add(stepId)) error("RULE_NODE_ID_DUPLICATE", p, "分支稳定键缺失或重复");
					if ("exception".equals(step.path("kind").asText("")) && normal) error("RULE_EXCEPTION_PARTITION_INVALID", p, "例外分支需在普通分支之前");
					if (!"exception".equals(step.path("kind").asText(""))) normal = true;
					if (!outcomes.contains(step.path("resultRef").asText(""))) error("RULE_CONCLUSION_REF_MISSING", p + "/resultRef", "请选择当前定义中的结果");
					condition(step.path("when"), p + "/when", null); targets.put(stepId, step.path("resultRef").asText(""));
				}
			}
			case "Eligibility" -> {
				// A label is not a trusted, fixed terminology definition.
				error("RULE_ACTIVITY_SOURCE_UNAVAILABLE", "/categoryConfig/activityRef", "活动术语固定版本提供者尚未交付；资格规则可编辑保存，接入后才能正式发布");
				condition(config.path("admission"), "/categoryConfig/admission", "ADMISSION");
				for (JsonNode exclusion : config.path("exclusions")) condition(exclusion, "/categoryConfig/exclusions", "EXCLUSION");
				outcomes.addAll(Set.of("ELIGIBLE", "NOT_ELIGIBLE"));
			}
			default -> error("RULE_CATEGORY_REQUIRED", "/category", "请选择四类规则之一");
		}
	}
	private void resultDefinitions(JsonNode definitions, String key, String path) {
		if (!definitions.isArray() || definitions.isEmpty()) error("RULE_CONCLUSION_REF_MISSING", path, "至少定义一项业务结果"); Set<String> codes = new HashSet<>();
		for (JsonNode item : definitions) {
			for (String field : List.of(key, "name", "code", "meaning")) required(item, field, path, "RULE_CATEGORY_FIELD_MISSING");
			if (!outcomes.add(item.path(key).asText("")) || !codes.add(item.path("code").asText("")) || Set.of("NEED_REVIEW", "UNKNOWN").contains(item.path("code").asText(""))) error("RULE_CONCLUSION_DUPLICATE", path, "结果键和代码需唯一；未知不能作为业务结论");
		}
	}
	private void condition(JsonNode node, String path, String target) {
		Type type = expression(node, path, new HashMap<>(inputs), false, 0);
		if (type != null && !Set.of("Boolean", "Bool3").contains(type.name)) error("RULE_EXPRESSION_TYPE_MISMATCH", path, "条件需要布尔表达式");
		if (target != null) targets.put(node.path("nodeId").asText(""), target);
	}
	private Type expression(JsonNode node, String path, Map<String, Type> scope, boolean inQuantifier, int depth) {
		if (depth > 40) { error("RULE_EXPRESSION_UNSUPPORTED", path, "表达式嵌套超过40层"); return null; }
		String id = node.path("nodeId").asText(""), kind = node.path("kind").asText("");
		if (!node.isObject() || id.isBlank()) { error("RULE_EXPRESSION_UNSUPPORTED", path, "缺少表达式节点或稳定 nodeId"); return null; }
		if (!nodeIds.add(id)) error("RULE_NODE_ID_DUPLICATE", path, "表达式 nodeId 重复");
		Type left, right;
		switch (kind) {
			case "VAR": left = scope.get(node.path("binding").asText("")); if (left == null) error("RULE_SCOPE_INVALID", path, "输入或局部变量不在当前作用域"); return left;
			case "PARAM_REF": left = parameters.get(node.path("parameterKey").asText("")); if (left == null) error("RULE_PARAMETER_INVALID", path, "参数不存在"); return left;
			case "LITERAL": left = new Type(node.path("dataType").asText(""), node.path("unit").asText(""), false, "", 0, 0); value(node.path("value"), left, path); if (left.name.equals("Enumeration")) validateEnumLiteral(node, path); return left;
			case "FIELD":
				left = expression(node.path("receiver"), path + "/receiver", scope, inQuantifier, depth + 1);
				if (left == null) return null;
				if (left.many || !left.name.equals("ObjectRef")) error("RULE_EXPRESSION_TYPE_MISMATCH", path, "字段接收者需为单对象，请用量词处理集合成员");
				JsonNode ref = node.path("attributeRef"), owner = resolve("objects", ref, path + "/attributeRef");
				if (!left.owner.equals(ref.path("ownerKey").asText("")) || left.revision != ref.path("ownerRevision").asInt(0)) error("RULE_REFERENCE_MISSING", path, "属性所属对象固定版本与输入不一致");
				if (owner != null) for (JsonNode field : owner.path("attributes")) if (field.path("id").asText("").equals(ref.path("memberId").asText(""))) {
					if (Set.of("Reference", "FieldReference").contains(field.path("dataType").asText("")) || "N".equals(field.path("cardinality").path("max").asText("")) || field.path("cardinality").path("max").asInt(1) > 1) error("RULE_EXPRESSION_UNSUPPORTED", path, "引用属性及多值属性需要后续固定路径/投影适配，本版不能作为标量比较");
					return new Type(AttributeTypes.valueType(field), field.path("unit").asText(""), false, "", 0, left.hops);
				}
				error("RULE_REFERENCE_MISSING", path, "固定版本中不存在该属性"); return null;
			case "LOGICAL":
				int count = node.path("args").size(); String op = node.path("op").asText("");
				if (!Set.of("AND", "OR", "NOT").contains(op) || count < 1 || (op.equals("NOT") && count != 1)) error("RULE_EXPRESSION_UNSUPPORTED", path, "AND/OR至少一项，NOT只能有一项");
				for (JsonNode arg : node.path("args")) { left = expression(arg, path + "/args", scope, inQuantifier, depth + 1); if (left != null && (left.many || !Set.of("Boolean", "Bool3").contains(left.name))) error("RULE_EXPRESSION_TYPE_MISMATCH", path, "逻辑组成员需为布尔条件"); } return simple("Bool3");
			case "COMPARE", "SUBTRACT":
				left = expression(node.path("left"), path + "/left", scope, inQuantifier, depth + 1); right = expression(node.path("right"), path + "/right", scope, inQuantifier, depth + 1);
				if (left != null && right != null && (!compatible(left, right) || left.many || right.many)) error("RULE_EXPRESSION_TYPE_MISMATCH", path, "两侧类型、单位或集合形态不相容");
				if (left != null && right != null && left.name.equals("Enumeration") && !enumRef(node.path("left")).equals(enumRef(node.path("right")))) error("RULE_EXPRESSION_TYPE_MISMATCH", path, "枚举操作数必须来自同一属性固定版本");
				if (kind.equals("COMPARE") && left != null && !Set.of("EQ", "NE").contains(node.path("op").asText("")) && !Set.of("Integer", "Decimal", "Date", "DateTime").contains(left.name)) error("RULE_EXPRESSION_TYPE_MISMATCH", path, "大小比较需要数值或时间类型");
				if (kind.equals("COMPARE")) { if (!Set.of("EQ", "NE", "GT", "GE", "LT", "LE").contains(node.path("op").asText(""))) error("RULE_EXPRESSION_UNSUPPORTED", path, "比较操作符不受支持"); return simple("Bool3"); }
				if (left != null && !Set.of("Integer", "Decimal", "DateTime").contains(left.name)) error("RULE_EXPRESSION_TYPE_MISMATCH", path, "相减仅支持数值或时间");
				return left != null && left.name.equals("DateTime") ? new Type("Decimal", "s", false, "", 0, 0) : left;
			case "AGGREGATE":
				left = expression(node.path("source"), path + "/source", scope, inQuantifier, depth + 1);
				if (left != null && !left.many) error("RULE_EXPRESSION_TYPE_MISMATCH", path, "聚合需使用集合");
				return switch (node.path("op").asText("")) { case "COUNT" -> simple("Integer"); case "ALL_SAME" -> simple("Bool3"); case "MAX", "MIN" -> { if (left != null && !Set.of("Integer", "Decimal", "Date", "DateTime").contains(left.name)) error("RULE_EXPRESSION_TYPE_MISMATCH", path, "MAX/MIN需数值或时间集合"); yield left == null ? null : left.scalar(); } default -> { error("RULE_EXPRESSION_UNSUPPORTED", path, "聚合操作不受支持"); yield null; } };
			case "QUANTIFIER":
				if (inQuantifier) error("RULE_SCOPE_INVALID", path, "首期不支持嵌套量词");
				left = expression(node.path("source"), path + "/source", scope, inQuantifier, depth + 1);
				if (left == null || !left.many || !Set.of("EXISTS", "ALL").contains(node.path("op").asText(""))) error("RULE_SCOPE_INVALID", path, "量词需绑定集合及EXISTS/ALL操作");
				Map<String, Type> nested = new HashMap<>(scope); String binding = node.path("binding").asText("");
				if (binding.isBlank() || nested.containsKey(binding)) error("RULE_SCOPE_INVALID", path, "局部变量键缺失或与输入重复");
				if (left != null) nested.put(binding, left.scalar());
				right = expression(node.path("predicate"), path + "/predicate", nested, true, depth + 1); if (right != null && !Set.of("Boolean", "Bool3").contains(right.name)) error("RULE_EXPRESSION_TYPE_MISMATCH", path, "量词条件需为布尔类型"); return simple("Bool3");
			case "STRING_PREDICATE":
				String stringOp = node.path("op").asText(""); int size = stringOp.equals("STARTS_WITH") ? 2 : 1;
				if (!Set.of("STARTS_WITH", "IS_EMPTY", "NOT_EMPTY").contains(stringOp) || node.path("args").size() != size) error("RULE_EXPRESSION_UNSUPPORTED", path, "字符串条件参数不合法");
				for (JsonNode arg : node.path("args")) { left = expression(arg, path + "/args", scope, inQuantifier, depth + 1); if (left != null && (!left.name.equals("String") || left.many)) error("RULE_EXPRESSION_TYPE_MISMATCH", path, "此条件需要单值字符串"); } return simple("Bool3");
			default: error("RULE_EXPRESSION_UNSUPPORTED", path, "本版尚不支持此AST节点：" + kind); return null;
		}
	}
	private boolean compatible(Type a, Type b) { return (a.name.equals(b.name) || (Set.of("Integer", "Decimal").contains(a.name) && Set.of("Integer", "Decimal").contains(b.name))) && a.unit.equals(b.unit) && a.owner.equals(b.owner) && a.revision == b.revision; }
	private JsonNode enumRef(JsonNode expression) { return expression.path(expression.path("kind").asText("").equals("FIELD") ? "attributeRef" : "enumRef"); }
	private void validateEnumLiteral(JsonNode literal, String path) {
		JsonNode ref = literal.path("enumRef"), owner = resolve("objects", ref, path + "/enumRef");
		if (owner != null) for (JsonNode field : owner.path("attributes")) if (field.path("id").equals(ref.path("memberId")) && "Enumeration".equals(field.path("dataType").asText(""))) for (JsonNode choice : field.path("allowedValues")) {
			String code = choice.isString() ? choice.asText("") : choice.path("code").asText("");
			boolean deprecated = choice.isObject() && choice.path("deprecated").asBoolean(false);
			if (code.equals(literal.path("value").asText("")) && !deprecated) return;
		}
		error("RULE_EXPRESSION_TYPE_MISMATCH", path, "枚举常量不属于所选属性固定版本的可用代码");
	}
	private void value(JsonNode value, Type type, String path) {
		boolean valid = switch (type.name) {
			case "String", "Enumeration" -> value.isString();
			case "Boolean" -> value.isBoolean();
			case "Integer" -> value.isString() && value.asText("").matches("[+-]?\\d+");
			case "Decimal" -> { try { new BigDecimal(value.asText("")); yield value.isString(); } catch (Exception e) { yield false; } }
			case "Date", "DateTime" -> value.isString() && TemporalValues.valid(type.name, value.asText(""), true);
			default -> false;
		};
		if (!valid) error("RULE_EXPRESSION_TYPE_MISMATCH", path, "值与声明类型不相容（数值使用十进制字符串，时间需带偏移）");
	}
	private JsonNode resolve(String collection, JsonNode ref, String path) {
		for (JsonNode entry : catalog.path(collection)) if (entry.path("elementKey").asText("").equals(ref.path("ownerKey").asText("")) && entry.path("revision").asInt(0) == ref.path("ownerRevision").asInt(0)) {
			ObjectNode fixedContent = (ObjectNode) entry.deepCopy(); fixedContent.remove("historical");
			ObjectNode dependency = object().put("provider", "MODEL").put("ownerKey", ref.path("ownerKey").asText("")).put("ownerRevision", ref.path("ownerRevision").asInt(0)).put("contentHash", hash(fixedContent)); dependency.set("snapshot", fixedContent);
			if (!dependencies.toString().contains(dependency.path("contentHash").asText(""))) dependencies.add(dependency);
			if ("relations".equals(collection) || !payload.path("common").path("crossDomainReason").asText("").isBlank()) return entry;
			if (!entry.path("domainId").asText("").equals(payload.path("meta").path("domainId").asText(""))) error("RULE_CROSS_DOMAIN_UNDECLARED", path, "跨领域引用需填写使用理由");
			return entry;
		}
		error("RULE_REFERENCE_MISSING", path, "固定模型身份/修订不存在或暂不可用"); return null;
	}
	private void evidence(JsonNode refs, String path) {
		if (!refs.isArray() || refs.isEmpty()) error("RULE_EVIDENCE_MISSING", path, "至少选择一项固定版本的业务依据");
		for (JsonNode ref : refs) {
			JsonNode found = null;
			for (JsonNode item : resource.path("evidence")) if (item.path("evidenceKey").equals(ref.path("evidenceKey"))) for (JsonNode version : item.path("versions")) if (version.path("revision").asInt(0) == ref.path("evidenceRevision").asInt(0)) found = version.path("payload");
			if (found == null || found.path("source").asText("").isBlank() || found.path("content").asText("").isBlank()) error("RULE_EVIDENCE_MISSING", path, "依据修订不存在，或缺少来源和固定正文");
		}
	}
	private void cases() {
		Set<String> covered = new HashSet<>(), polarities = new HashSet<>(); int selected = 0;
		for (JsonNode c : resource.path("cases")) {
			if (!c.path("selected").asBoolean(true)) { if (c.path("selectionReason").asText("").isBlank()) error("RULE_CASE_COVERAGE_MISSING", "/cases", "归档案例需登记退出理由"); continue; } selected++;
			JsonNode p = c.path("payload"); String path = "/cases/" + c.path("caseKey").asText(""); int before = issues.size();
			for (String f : List.of("title", "reviewerKey")) required(p, f, path, "RULE_CASE_KIND_INVALID");
			boolean business = "BUSINESS".equals(p.path("kind").asText(""));
			if (!business && !"INPUT_VALIDATION".equals(p.path("kind").asText(""))) error("RULE_CASE_KIND_INVALID", path, "案例用途需为业务判断或输入校验");
			if (!Set.of("POSITIVE", "NEGATIVE", "BOUNDARY").contains(p.path("type").asText(""))) error("RULE_CASE_KIND_INVALID", path, "请选择正例、反例或边界");
			JsonNode expected = p.path("expected");
			if (!business) {
				if (!Set.of("INCOMPLETE", "INVALID").contains(expected.path("inputStatus").asText("")) || !p.path("expectedIssues").isArray() || p.path("expectedIssues").isEmpty()) error("RULE_CASE_EXPECTED_INCOMPATIBLE", path, "输入校验案例需声明输入问题及INCOMPLETE/INVALID预期");
				int start = issues.size(); observations(p, path); Set<String> actual = new TreeSet<>();
				for (int n = start; n < issues.size(); n++) actual.add(issues.get(n).path("code").asText(""));
				while (issues.size() > start) issues.remove(start);
				Set<String> declared = new TreeSet<>(); for (JsonNode issue : p.path("expectedIssues")) declared.add(issue.asText(""));
				String actualStatus = actual.stream().anyMatch(code -> !code.equals("RULE_INPUT_MISSING")) ? "INVALID" : "INCOMPLETE";
				if (actual.isEmpty() || !actual.equals(declared) || !actualStatus.equals(expected.path("inputStatus").asText(""))) error("RULE_CASE_EXPECTED_INCOMPATIBLE", path, "静态输入检查与声明的问题/输入状态不一致");
				if (expected.hasNonNull("outcome")) error("RULE_CASE_EXPECTED_INCOMPATIBLE", path, "输入校验案例不携带业务结果");
			} else {
				if (!"VALID".equals(expected.path("inputStatus").asText(""))) error("RULE_CASE_EXPECTED_INCOMPATIBLE", path, "业务案例输入状态需为VALID");
				String judgment = expected.path("judgmentStatus").asText(""), applicability = expected.path("applicability").asText("APPLICABLE");
				if (!Set.of("APPLICABLE", "NOT_APPLICABLE", "UNKNOWN").contains(applicability) || !Set.of("DETERMINED", "NEED_REVIEW", "NOT_APPLICABLE").contains(judgment)) error("RULE_CASE_EXPECTED_INCOMPATIBLE", path, "结果状态不合法");
				if ((!payload.path("category").asText("").equals("Constraint") && !applicability.equals("APPLICABLE")) || (applicability.equals("NOT_APPLICABLE") && !judgment.equals("NOT_APPLICABLE")) || (applicability.equals("UNKNOWN") && !judgment.equals("NEED_REVIEW")) || (applicability.equals("APPLICABLE") && judgment.equals("NOT_APPLICABLE"))) error("RULE_CASE_EXPECTED_INCOMPATIBLE", path, "适用性与判断状态不相容");
				if (!judgment.equals("DETERMINED") || !applicability.equals("APPLICABLE")) {
					if (expected.hasNonNull("outcome")) error("RULE_CASE_EXPECTED_INCOMPATIBLE", path, "不适用或未知结果不能携带业务结论");
				} else if (payload.path("categoryConfig").path("policy").asText("").equals("MULTI") && !expected.path("outcome").asText("").equals("UNCLASSIFIED")) {
					Set<String> chosen = new HashSet<>(); if (!expected.path("outcome").isArray() || expected.path("outcome").isEmpty()) error("RULE_CASE_EXPECTED_INCOMPATIBLE", path, "多类别结果需为非空稳定类别键数组");
					for (JsonNode outcome : expected.path("outcome")) if (!outcomes.contains(outcome.asText("")) || !chosen.add(outcome.asText(""))) error("RULE_CASE_EXPECTED_INCOMPATIBLE", path, "多类别结果含无效或重复类别");
				} else if (!outcomes.contains(expected.path("outcome").asText("")) && !(payload.path("category").asText("").equals("Classification") && expected.path("outcome").asText("").equals("UNCLASSIFIED"))) error("RULE_CASE_EXPECTED_INCOMPATIBLE", path, "预期结果不属于当前规则定义");
				observations(p, path);
			}
			evidence(p.path("evidenceRefs"), path);
			JsonNode review = latestReview(c.path("reviews"), p.path("reviewerKey").asText(""), RuleService.reviewToken(resource, c));
			if (review == null) error("RULE_REVIEW_MISSING", path, "缺少指定专家对当前语义、案例及依据版本的确认");
			else if (!"CONFIRMED".equals(review.path("verdict").asText(""))) error("RULE_REVIEW_REJECTED", path, "指定专家已否决当前版本");
			if (business && before == issues.size()) {
				polarities.add(p.path("type").asText(""));
				for (JsonNode coverage : p.path("coverageTargets")) {
					String target = coverage.path("targetKey").asText(""), expectedTarget = targets.get(target);
					if (expectedTarget == null) error("RULE_CASE_COVERAGE_MISSING", path, "覆盖目标不存在");
					else if (Set.of("ASSERTION", "PRECONDITION", "ADMISSION", "EXCLUSION").contains(expectedTarget) || expectedTarget.equals(expected.path("outcome").asText("")) || containsOutcome(expected.path("outcome"), expectedTarget)) covered.add(target);
				}
			}
		}
		if (selected == 0 || !polarities.containsAll(Set.of("POSITIVE", "NEGATIVE", "BOUNDARY"))) error("RULE_CASE_COVERAGE_MISSING", "/cases", "需有输入及预期合法、已签认的业务正例、反例和边界案例");
		for (String target : targets.keySet()) if (!covered.contains(target)) error("RULE_CASE_COVERAGE_MISSING", "/categoryConfig", "缺少条件/分支覆盖案例：" + target);
	}
	private boolean containsOutcome(JsonNode outcomes, String key) { for (JsonNode value : outcomes) if (key.equals(value.asText(""))) return true; return false; }
	private void observations(JsonNode p, String path) {
		for (JsonNode input : payload.path("common").path("inputs")) {
			String key = input.path("inputKey").asText(""), knowledge = p.path("observations").path("inputKnowledge").path(key).asText("");
			if (!Set.of("KNOWN", "UNKNOWN", "NOT_PROVIDED").contains(knowledge)) { error("RULE_INPUT_CONTRACT_INVALID", path, "案例需逐项声明输入观测状态"); continue; }
			if (knowledge.equals("NOT_PROVIDED") && input.path("min").asInt(0) > 0) error("RULE_INPUT_MISSING", path, "必需输入尚未提供");
			if (!knowledge.equals("KNOWN")) continue;
			JsonNode binding = p.path("observations").path("inputBindings").path(key); Type type = inputs.get(key); if (type == null) continue;
			if (type.name.equals("ObjectRef")) {
				if (type.many) {
					if (!binding.isArray() || binding.size() < input.path("min").asInt(0) || (!input.path("max").asText("").equals("N") && binding.size() > input.path("max").asInt(0))) error("RULE_INPUT_CONTRACT_INVALID", path, "案例集合形态或基数不合法");
					if (!Set.of("COMPLETE", "UNKNOWN").contains(p.path("observations").path("inputCompleteness").path(key).asText(""))) error("RULE_INPUT_CONTRACT_INVALID", path, "集合需声明完整性，完整空集合与未知必须区分");
					for (JsonNode item : binding) objectObservation(item, type, path);
				} else objectObservation(binding, type, path);
			} else value(binding, type, path);
		}
		for (JsonNode parameter : payload.path("common").path("parameters")) {
			JsonNode observed = p.path("observations").path("parameters").path(parameter.path("parameterKey").asText(""));
			if (observed.isMissingNode()) continue;
			if (parameter.path("mode").asText("").equals("FIXED") && !observed.equals(parameter.path("value"))) error("RULE_PARAMETER_INVALID", path, "案例不能覆盖固定参数值");
			Type type = parameters.get(parameter.path("parameterKey").asText("")); if (type != null) value(observed, type, path);
		}
	}
	private void objectObservation(JsonNode binding, Type type, String path) {
		if (!binding.isObject() || !binding.path("objectTypeRef").path("ownerKey").asText("").equals(type.owner) || binding.path("objectTypeRef").path("ownerRevision").asInt(0) != type.revision || !binding.path("properties").isObject()) { error("RULE_INPUT_CONTRACT_INVALID", path, "对象观测需包含固定objectTypeRef及properties"); return; }
		JsonNode definition = null; for (JsonNode object : catalog.path("objects")) if (object.path("elementKey").asText("").equals(type.owner) && object.path("revision").asInt(0) == type.revision) definition = object;
		if (definition != null) for (JsonNode field : definition.path("attributes")) if (field.path("required").asBoolean(false) && !binding.path("properties").has(field.path("id").asText(""))) error("RULE_INPUT_MISSING", path, "对象观测缺少必需属性：" + field.path("id").asText(""));
		if (definition != null) for (String key : binding.path("properties").propertyNames()) {
			JsonNode attribute = null; for (JsonNode item : definition.path("attributes")) if (item.path("id").asText("").equals(key)) attribute = item;
			if (attribute == null) { error("RULE_INPUT_CONTRACT_INVALID", path, "案例含固定模型中不存在的属性：" + key); continue; }
			JsonNode observation = binding.path("properties").path(key); if (observation.isObject() && Set.of("UNKNOWN", "NOT_PROVIDED", "NOT_APPLICABLE").contains(observation.path("knowledge").asText(""))) continue;
			value(observation, new Type(AttributeTypes.valueType(attribute), attribute.path("unit").asText(""), false, "", 0, 0), path + "/properties/" + key);
			if (attribute.path("dataType").asText("").equals("Enumeration")) {
				boolean allowed = false;
				for (JsonNode option : attribute.path("allowedValues")) {
					String code = option.isString() ? option.asText("") : option.path("code").asText("");
					boolean deprecated = option.isObject() && option.path("deprecated").asBoolean(false);
					if (code.equals(observation.asText("")) && !deprecated) { allowed = true; break; }
				}
				if (!allowed) error("RULE_INPUT_ENUM_INVALID", path, "案例枚举值不属于固定模型定义");
			}
		}
	}
	private JsonNode latestReview(JsonNode reviews, String subject, String token) { JsonNode result = null; for (JsonNode review : reviews) if (subject.equals(review.path("subject").asText("")) && token.equals(review.path("targetVersion").asText("")) && !"NOTE".equals(review.path("verdict").asText(""))) result = review; return result; }
	private void ruleSet() {
		if (!Set.of("ORDERED", "UNORDERED").contains(payload.path("compositionType").asText(""))) error("RULESET_COMPOSITION_UNSUPPORTED", "/compositionType", "规则集仅组织成员和次序，不计算AND/OR聚合结果");
		if (!payload.path("members").isArray() || payload.path("members").isEmpty()) error("RULESET_MEMBER_INVALID", "/members", "规则集至少选择一个已发布规则");
		Set<String> keys = new HashSet<>();
		for (JsonNode member : payload.path("members")) {
			String key = member.path("resourceKey").asText(""); JsonNode publication = null;
			for (JsonNode r : state.path("resources")) if (key.equals(r.path("resourceKey").asText("")) && "RULE".equals(r.path("resourceKind").asText(""))) for (JsonNode p : r.path("publications")) if (p.path("releaseRevision").asInt(0) == member.path("releaseRevision").asInt(0)) publication = p;
			if (!keys.add(key) || publication == null) error("RULESET_MEMBER_INVALID", "/members", "成员重复或固定发布版本不存在");
			else { ObjectNode dep = object().put("provider", "RULE_PUBLICATION").put("resourceKey", key).put("releaseRevision", member.path("releaseRevision").asInt(0)).put("contentHash", hash(publication)); dep.set("snapshot", publication.deepCopy()); dependencies.add(dep); }
		}
		Map<String, Set<String>> graph = new HashMap<>(); for (String key : keys) graph.put(key, new HashSet<>());
		for (JsonNode edge : payload.path("orderEdges")) {
			String from = edge.path("from").asText(""), to = edge.path("to").asText("");
			if (!keys.contains(from) || !keys.contains(to) || !"ORDERED".equals(payload.path("compositionType").asText(""))) error("RULESET_MEMBER_INVALID", "/orderEdges", "次序边仅能连接当前有序规则集成员"); else graph.get(from).add(to);
		}
		for (String key : keys) if (cycle(key, graph, new HashSet<>(), new HashSet<>())) { error("RULESET_ORDER_CYCLE", "/orderEdges", "成员次序存在循环"); break; }
	}
	private boolean cycle(String key, Map<String, Set<String>> graph, Set<String> visited, Set<String> active) { if (active.contains(key)) return true; if (!visited.add(key)) return false; active.add(key); for (String next : graph.getOrDefault(key, Set.of())) if (cycle(next, graph, visited, active)) return true; active.remove(key); return false; }
	private void required(JsonNode node, String field, String path, String code) { if (!node.path(field).isString() || node.path(field).asText("").isBlank()) error(code, path + "/" + field, "请补充" + field); }
	private void error(String code, String path, String message) { issues.add(object().put("severity", "ERROR").put("code", code).put("jsonPointer", path).put("resourceKey", resource.path("resourceKey").asText("")).put("message", message)); }
}
