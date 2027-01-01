package com.xiyuan.ontology.objectfact.service;

import static com.xiyuan.ontology.objectfact.service.TemporalCatalog.*;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.*;
import java.util.stream.Collectors;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ObjectNode;

/** Invariants shared by normal writes, imports, migration and startup. No business type ids here. */
public final class SeriesIntegrity {
	private SeriesIntegrity() {}

	public static boolean creationDisabled(JsonNode state, String type) {
		return contains(state.path("temporal").path("seriesRules").path("retiredObjects"), type);
	}

	static void requireCreationAllowed(JsonNode state, String type) {
		require(!creationDisabled(state, type), "该类型已停用实例建档，请使用指标管理或时序记录");
	}

	static Map<String, JsonNode> index(JsonNode rows, String key) {
		Map<String, JsonNode> found = new LinkedHashMap<>();
		for (JsonNode row : rows) {
			String id = text(row, key, 256, true);
			require(found.putIfAbsent(id, row) == null, "时序编号重复：" + id);
		}
		return found;
	}

	public static void validate(ObjectNode state) {
		EvidenceLedger.validate(state);
		JsonNode config = state.path("temporal");
		if (!config.has("seriesBindings")) {
			require(!config.has("seriesDefinitions"), "历史指标缺少挂接配置");
			for (JsonNode e : state.path("temporalEntries")) require(!e.has("metricId"), "缺少指标挂接配置");
			return;
		}
		var nodes = index(state.path("instances"), "instanceId");
		var edges = index(state.path("relationInstances"), "relationId");
		var bindings = index(config.path("seriesBindings"), "id");
		var entries = index(state.path("temporalEntries"), "id");
		var plans = index(config.path("plans"), "id");
		var normal = index(config.path("bindings"), "id");
		var rules = config.path("seriesRules");
		var archived = archivedDefinitions(state, bindings, plans);
		for (var id : archived.keySet())
			require(!nodes.containsKey(id) && !entries.containsKey(id), "历史指标编号已占用：" + id);
		Map<String, JsonNode> clocks = new HashMap<>();
		Set<String> legacy = new HashSet<>(), revised = new HashSet<>();
		Set<List<String>> keys = new HashSet<>();
		Set<String> resolved = new HashSet<>();
		for (var b : bindings.values()) verifyFormula(b, bindings, resolved, new HashSet<>());
		for (var b : bindings.values()) {
			String metricId = b.path("metricId").asString();
			var metric = archived.getOrDefault(metricId, nodes.get(metricId));
			require(metric != null && metric.path("objectTypeRef").equals(rules.path("metricType")), "指标定义已失效");
			var props = metric.path("propertyValues");
			require(props.path(rules.path("versionKey").asString()).equals(b.path("metricVersion"))
				&& props.path(rules.path("unitKey").asString()).equals(b.path("unit")), "已使用的指标版本和单位不可覆盖");
			require(!normal.containsKey(b.path("id").asString()) && plans.containsKey(b.path("planId").asString()), "指标方案已失效");
		}
		for (var e : entries.values()) {
			String binding = e.path("bindingId").asString(), owner = e.path("ownerId").asString();
			if (bindings.containsKey(binding)) continue;
			var base = normal.get(binding);
			require(base != null && !e.has("metricId") && plans.containsKey(e.path("planId").asString()), "时间记录缺少关联或方案");
			boolean relation = "relation".equals(base.path("target").asString());
			require((relation ? edges : nodes).containsKey(owner), "时间记录所属方已失效");
			TemporalEntries.validateTimes(config, e.path("planId").asString(), e.path("times"));
			if (relation && base.path("attributeId").asString().isEmpty())
				require(edges.get(owner).path("relationTypeRef").equals(base.path("typeId")) && clocks.put(owner,e)==null, "关系时间重复或类型错误");
		}
		for (var node : nodes.values()) {
			requireCreationAllowed(state, node.path("objectTypeRef").asString());
			checkRefs(node, "objectTypeRef", "instanceId", entries, config);
		}
		for (var edge : edges.values()) {
			String type = edge.path("relationTypeRef").asString();
			require(!contains(rules.path("retiredRelations"), type), "已退役的关系不能重新导入");
			checkRefs(edge, "relationTypeRef", "relationId", entries, config);
			var mapping = config.path("dateMappings").path(type);
			if (mapping.isObject()) checkDate(edge, mapping, clocks.get(edge.path("relationId").asString()), nodes);
		}
		for (var e : entries.values()) {
			var b = bindings.get(e.path("bindingId").asString());
			if (b == null) continue;
			String owner = text(e,"ownerId",256,true), plan = text(e,"planId",80,true);
			boolean relation = "relation".equals(b.path("target").asString());
			var parent = (relation ? edges : nodes).get(owner);
			require(parent != null && parent.path(relation ? "relationTypeRef" : "objectTypeRef").equals(b.path("typeId")), "时序记录所属方不存在或类型不符：" + owner);
			require(b.path("planId").asString().equals(plan) && b.path("metricId").equals(e.path("metricId"))
				&& b.path("metricVersion").equals(e.path("metricVersion")) && b.path("unit").equals(e.path("unit").path("name"))
				&& !e.path("current").asBoolean(false), "取值与指标版本、单位或时间方案不匹配");
			number(e);
			require(e.path("revision").asString("").matches("[1-9][0-9]{0,8}") && (e.has("previousId") || "1".equals(e.path("revision").asString())), "记录修订号无效");
			JsonNode times = e.path("times");
			if (relation) {
				var clock = clocks.get(owner);
				require(clock != null && clock.path("id").equals(e.path("timeRef")) && clock.path("planId").equals(e.path("planId"))
					&& !e.has("times"), "关系指标必须共用整笔时间");
				times = clock.path("times");
				var sourceKey = config.path("dateMappings").path(b.path("typeId").asString()).path("sourceField");
				if (config.path("dateMappings").path(b.path("typeId").asString()).path("sharedEvidence").asBoolean(false))
					require(EvidenceLedger.primaryIds(state,"edge:"+owner).equals(EvidenceLedger.primaryIds(state,"time:"+e.path("id").asString())), "记录与所属明细须引用同一来源资料");
				if (sourceKey.isString())
					require(parent.path("referenceLinks").path(sourceKey.asString()).equals(e.path("sourceIds")), "记录与所属明细须引用同一来源版本");
				var endpoints = List.of(parent.path("sourceInstanceId"), parent.path("targetInstanceId"));
				require(endpoints.contains(e.path("subjectId")) && endpoints.stream().allMatch(id -> id.equals(e.path("subjectId"))
					|| contains(e.path("scopeIds"),id.asString())), "统计对象或对手与关系不一致");
			} else {
				require(!e.has("timeRef"), "对象取值不能复用其他明细的时间");
				require(e.path("subjectId").equals(e.path("ownerId")) || contains(e.path("scopeIds"),owner), "所属方与观察对象不一致时须注明限定范围");
			}
			require(times.isObject() && times.equals(TemporalEntries.validateTimes(config, plan, times)), "时间值不完整");
			var fields = rules.path("timeKeys").path(plan);
			require(!fields.isEmpty(), "未定义指标的业务时间字段");
			List<String> key = new ArrayList<>(List.of(owner, b.path("id").asString(), text(e,"series",512,true)));
			for (var field : fields) key.add(text(times,field.asString(),19,true));
			require(fields.size()==1 || key.get(key.size()-2).compareTo(key.getLast()) <= 0, "统计期间起止倒置");
			key.add(text(e,"revision",32,true));
			require(keys.add(key), "同一序列、时间和修订号已有取值，请使用更正");
			String old = e.path("legacyId").asString("");
			require(old.isEmpty() || (!nodes.containsKey(old) && !archived.containsKey(old) && !entries.containsKey(old) && legacy.add(old)), "旧实例编号已占用");
			boolean independent = state.has("evidence");
			if (independent) require(!e.has("sourceIds") && !e.has("provenance"),"时序依据应存放在事实管理");
			var sources = independent ? EvidenceLedger.primaryIds(state,"time:"+e.path("id").asString()) : e.path("sourceIds");
			require(nodes.containsKey(e.path("subjectId").asString("")) && (!sources.isEmpty() || (independent && e.has("calculation"))), "缺少观察对象或来源");
			for (String field : List.of("sourceIds","disclosedBy","scopeIds","venueIds")) {
				if (!e.has(field)) continue;
				require(e.path(field).isArray(), "引用须为列表");
				Set<String> ids = new HashSet<>();
				for (var id : e.path(field)) {
					var ref = nodes.get(id.asString(""));
					require(ref != null && ids.add(id.asString()) && contains(rules.path("types").path(field),ref.path("objectTypeRef").asString()), "引用不存在、类型不符或重复：" + id);
					if ("sourceIds".equals(field) && times.has(rules.path("published").asString()))
						require(ref.path("propertyValues").path(rules.path("sourceDate").asString()).equals(times.path(rules.path("published").asString())), "公开日与来源不一致");
				}
			}
			if (e.has("previousId")) {
				var prev = entries.get(e.path("previousId").asString());
				for (var field : fields) require(prev != null && prev.path("times").path(field.asString()).equals(e.path("times").path(field.asString())), "更正不能改变业务期间");
				require(prev != null && revised.add(e.path("previousId").asString()) && sameScope(prev,e)
					&& prev.path("series").equals(e.path("series")) && prev.path("bindingId").equals(e.path("bindingId"))
					&& prev.path("revision").asLong()+1 == e.path("revision").asLong(), "更正必须沿用上一版本的序列和口径");
			}
			checkInputs(e,b,entries);
		}
	}

	/** Archived snapshots identify the exact historical definition. They are never valid business endpoints. */
	private static Map<String, JsonNode> archivedDefinitions(JsonNode state, Map<String, JsonNode> bindings,
			Map<String, JsonNode> plans) {
		var archive = state.path("temporal").path("seriesDefinitions");
		if (archive.isMissingNode()) return Map.of();
		require(archive.isArray(), "历史指标定义须为列表");
		var snapshots = index(archive, "instanceId");
		Map<String, JsonNode> originals = new HashMap<>();
		for (var def : state.path("metricCatalog").path("definitions")) {
			if (def.path("v").asInt() != 1) continue;
			String id = text(def, "id", 128, true);
			require(originals.putIfAbsent(id, def) == null, "指标首版重复：" + id);
		}
		Set<String> used = new HashSet<>();
		for (var binding : bindings.values()) {
			String id = binding.path("metricId").asString();
			if (!snapshots.containsKey(id)) continue;
			used.add(id);
			var v1 = originals.get("series-" + id);
			require(v1 != null, "缺失历史指标首版，请恢复完整工作空间：" + id);
			var plan = plans.get(binding.path("planId").asString());
			require(plan != null && v1.path("planId").equals(binding.path("planId"))
					&& v1.path("timeFields").equals(plan.path("fields"))
					&& v1.path("unit").equals(binding.path("unit"))
					&& v1.path("name").equals(binding.path("name"))
					&& "direct".equals(v1.path("mode").asString("")) && "数值".equals(v1.path("type").asString(""))
					&& v1.path("snapshot").asBoolean(false) == binding.path("readOnly").asBoolean(false),
				"指标首版与原有挂接不符：" + id);
		}
		require(used.size() == snapshots.size(), "历史定义缺少对应的时序挂接");
		return snapshots;
	}

	static void schema(JsonNode config, FactCatalog catalog) {
		for (var binding : config.path("seriesBindings")) {
			boolean relation = "relation".equals(binding.path("target").asString());
			var type = (relation ? catalog.relations : catalog.objects).get(binding.path("typeId").asString());
			require(FactCatalog.active(type), "时序指标的所属类型不存在或已停用");
		}
		for (String type : config.path("recordFields").propertyNames())
			require(catalog.objects.containsKey(type) || catalog.relations.containsKey(type), "记录引用所属类型不存在：" + type);
		for (String type : config.path("dateMappings").propertyNames()) {
			var relation = catalog.relations.get(type);
			require(relation != null && FactCatalog.attribute(relation.path("recordSchema"), config.path("dateMappings").path(type).path("attribute").asString()) != null, "关系日期来源字段不存在：" + type);
		}
	}

	private static boolean sameScope(JsonNode a, JsonNode b) {
		return List.of("ownerId","subjectId","rowId","scopeIds","timeRef").stream().allMatch(k -> a.path(k).equals(b.path(k)));
	}

	private static BigDecimal number(JsonNode entry) {
		String raw = text(entry,"value",128,true);
		try {
			BigDecimal value = new BigDecimal(raw);
			require(Math.abs((long)value.scale()) <= 128, "数值精度超出范围");
			return value;
		} catch (NumberFormatException invalid) {
			throw new com.xiyuan.ontology.objectfact.api.FactException(422,"TEMPORAL_INVALID","请填写有效的十进制数值");
		}
	}

	private static void verifyFormula(JsonNode binding, Map<String, JsonNode> bindings, Set<String> resolved, Set<String> visiting) {
		String id = binding.path("id").asString();
		if (resolved.contains(id)) return;
		require(visiting.add(id), "指标计算存在循环依赖");
		if (binding.has("formula")) {
			var formula = binding.path("formula");
			require(binding.path("readOnly").asBoolean(false) && Set.of("subtract","ratio").contains(formula.path("op").asString(""))
				&& formula.path("arguments").size()==2 && formula.path("scale").asInt(0)>=0 && formula.path("scale").asInt(0)<=128, "公式配置错误");
			for (var arg : formula.path("arguments")) {
				var source = bindings.get(arg.path("bindingId").asString());
				require(source!=null, "公式引用了不存在的指标");
				verifyFormula(source,bindings,resolved,visiting);
			}
		}
		visiting.remove(id);
		resolved.add(id);
	}

	private static void checkInputs(JsonNode e, JsonNode b, Map<String, JsonNode> entries) {
		var formula = b.path("formula");
		var inputs = e.path("calculation").path("inputs");
		if (!formula.isObject()) { require(inputs.isMissingNode(), "该指标未配置计算输入"); return; }
		require(inputs.isObject() && inputs.size()==2 && e.has("rowId"), "缺少计算输入或分类行");
		List<BigDecimal> numbers = new ArrayList<>();
		for (var part : formula.path("arguments")) {
			var input = entries.get(inputs.path(part.path("role").asString()).asString(""));
			require(input != null && input.path("bindingId").equals(part.path("bindingId")) && sameScope(input,e), "复算输入版本或分类行不匹配");
			for (JsonNode date : formula.path("dates"))
				require(input.path("times").path(date.asString()).equals(e.path("times").path(date.asString())), "输入期间不一致");
			numbers.add(number(input));
		}
		require(numbers.size()==2,"计算输入数量错误");
		var x = numbers.getFirst(); var y = numbers.getLast();
		boolean ratio = "ratio".equals(formula.path("op").asString());
		require(!ratio || y.signum()!=0, "计算分母为零");
		BigDecimal result = ratio ? x.multiply(formula.path("factor").decimalValue()).divide(y,formula.path("scale").asInt(),RoundingMode.HALF_UP) : x.subtract(y);
		require(result.compareTo(number(e))==0,"复算值与输入不一致");
	}

	private static void checkRefs(JsonNode owner, String typeKey, String idKey, Map<String,JsonNode> entries, JsonNode config) {
		JsonNode fields = config.path("recordFields").path(owner.path(typeKey).asString());
		var refs = owner.path("recordRefs");
		require(refs.isMissingNode() || refs.isObject(),"版本引用格式错误");
		for (String key : fields.propertyNames())
			require(!owner.path("referenceLinks").has(key) && !owner.path("propertyValues").has(key), "请使用记录版本引用");
		for (String key : refs.propertyNames()) {
			var spec = fields.path(key);
			var list = refs.path(key);
			require(spec.isObject() && list.isArray() && list.size()<=spec.path("max").asInt(Integer.MAX_VALUE), "引用位置或数量错误");
			Set<String> seen = new HashSet<>();
			for (var v : list) {
				var row = entries.get(v.asString(""));
				require(seen.add(v.asString()) && row!=null && row.has("metricId")
					&& (!spec.path("owned").asBoolean(false) || row.path("ownerId").equals(owner.path(idKey)))
					&& (!spec.has("bindingIds") || contains(spec.path("bindingIds"),row.path("bindingId").asString())), "引用的指标记录版本无效：" + v);
			}
		}
	}

	private static void checkDate(JsonNode edge, JsonNode map, JsonNode clock, Map<String,JsonNode> nodes) {
		var original = edge.path("propertyValues").path(map.path("attribute").asString());
		if (clock==null) { require(original.isMissingNode(),"请同时填写明细时间"); return; }
		var times = clock.path("times");
		String value = map.path("fields").valueStream().map(k -> text(times,k.asString(),19,true))
			.collect(Collectors.joining(map.path("separator").asString("")));
		require(value.equals(original.asString("")), "明细日期和时序不符，请在同一次操作中同步修改");
		if (map.path("sharedEvidence").asBoolean(false))
			require(times.has(map.path("published").asString()), "请填写关系公开日期");
		if (map.has("sourceField")) {
			var source = nodes.get(edge.path("referenceLinks").path(map.path("sourceField").asString()).path(0).asString(""));
			require(source!=null && times.has(map.path("published").asString()) && source.path("propertyValues").path(map.path("sourceDate").asString())
				.equals(times.path(map.path("published").asString())), "关系公开日期与资料不一致");
		}
	}
}
