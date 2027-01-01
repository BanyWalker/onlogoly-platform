package com.xiyuan.ontology.objectfact.service;

import java.time.Instant;
import java.util.*;
import org.springframework.stereotype.Service;
import com.xiyuan.ontology.modeling.ModelingReadFacade;
import com.xiyuan.ontology.objectfact.api.FactException;
import com.xiyuan.ontology.objectfact.storage.FactStorage;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ObjectNode;
import static com.xiyuan.ontology.objectfact.service.TemporalCatalog.JSON;

/** One revision for the catalog, type assignments, instance values and their input facts. */
@Service
public class MetricService {
	private final FactStorage storage;
	private final ModelingReadFacade models;
	private static final String CATALOG = "metricCatalog";
	private static final String VALUES = "metricValues";
	private record Version(String metric, int v) {}
	private record Assignment(String type, String metric) {}

	public MetricService(FactStorage storage, ModelingReadFacade models) {
		this.storage = storage;
		this.models = models;
	}

	public ObjectNode read() {
		return models.withReferenceRead(() -> storage.readBusiness(state -> {
			var schema = FactCatalog.load(models);
			ObjectNode result = JSON.objectNode().put("revision", state.path("revision").asLong()).put("modelVersion", schema.version);
			result.set("catalog", state.has(CATALOG) ? state.get(CATALOG) : JSON.objectNode());
			result.set("values", state.has(VALUES) ? state.get(VALUES) : JSON.arrayNode());
			result.set("temporal", TemporalCatalog.config(state));
			result.set("seriesShapes", seriesShapes(state));
			result.set("temporalEntries", state.has("temporalEntries") ? state.get("temporalEntries") : JSON.arrayNode());
			var dims = result.putArray("classificationDimensions");
			for (var d : state.path(FactClassifications.KEY)) {
				var dim = (ObjectNode)d.deepCopy();
				dim.remove("links");
				dims.add(dim);
			}
			var types = result.putArray("types");
			var relations = result.putArray("relations");
			schema.objects.values().forEach(types::add);
			schema.relations.values().forEach(relations::add);
			// Keep only the columns needed for resolving sources and selecting owners.
			var instances = result.putArray("instances");
			for (var obj : state.path("instances")) {
				var item = instances.addObject().put("displayName", FactQueries.summary(obj, schema).path("displayName").asString());
				for (var key : List.of("instanceId", "objectTypeRef", "propertyValues", "referenceLinks"))
					if (obj.has(key)) item.set(key, obj.get(key));
			}
			var rows = result.putArray("records");
			for (var row : state.path("relationInstances")) {
				var item = rows.addObject().put("recordId", row.path("relationId").asString())
					.put("sourceKey", row.path("sourceInstanceId").asString()).put("targetKey", row.path("targetInstanceId").asString());
				for (var key : List.of("relationTypeRef", "propertyValues", "referenceLinks"))
					if (row.has(key)) item.set(key, row.get(key));
			}
			return result;
		}));
	}

	private static void require(boolean ok, String reason) {
		if (!ok) throw new FactException(422, "METRIC_INVALID", reason);
	}

	private static void checkRevision(Long revision) {
		if (revision == null) throw new FactException(400, "OF_REVISION_REQUIRED", "请携带工作区修订号");
	}

	private static ObjectNode result(JsonNode state) {
		return JSON.objectNode().put("revision", state.path("revision").asLong() + 1);
	}

	public ObjectNode save(ObjectNode input, Long revision) {
		checkRevision(revision);
		return models.withReferenceRead(() -> storage.write(revision, state -> {
			var model = FactCatalog.load(models);
			if (model.version != input.path("modelVersion").asLong(-1))
				throw new FactException(409, "METRIC_SCHEMA_CHANGED", "类型定义已更新，请刷新后重试");
			var data = input.path("catalog");
			validateCatalog(state, data, model);
			state.set(CATALOG, data);
			return result(state);
		}));
	}

	static void validateMigration(ObjectNode state, ObjectNode catalog, FactCatalog schema) {
		validateCatalog(state, catalog, schema);
		var assigned = new HashSet<Assignment>();
		for (var link : catalog.path("bindings"))
			if (!link.path("pending").asBoolean(false))
				assigned.add(new Assignment(link.path("typeId").asString(), link.path("metric").asString()));
		for (var slot : state.path("temporal").path("seriesBindings")) {
			require(TemporalCatalog.contains(catalog.path("knownSeries"), slot.path("id").asString()), "目录缺少原指标使用位置");
			require(assigned.contains(new Assignment(slot.path("typeId").asString(), "series-" + slot.path("metricId").asString())),
				"迁移后指标未关联原使用类型");
		}
	}

	private static void validateCatalog(ObjectNode state, JsonNode data, FactCatalog schema) {
		require(data.path("definitions").isArray() && data.path("bindings").isArray()
			&& data.path("categories").isObject() && data.path("domains").isObject()
			&& data.path("knownSeries").isArray(), "指标目录格式不正确");
		var definitions = validateDefinitions(data, state.path(CATALOG), state);
		validateLinks(schema, data, definitions, state);
		for (var id : data.path("categories").propertyNames())
			require(definitions.containsKey(new Version(id, 1)), "指标分类无效");
		validateCategories(state, data);
	}

	private static String text(JsonNode obj, String key, int max) {
		return TemporalCatalog.text(obj, key, max, true);
	}

	private static Map<Version, JsonNode> validateDefinitions(JsonNode data, JsonNode old, JsonNode state) {
		Map<Version, JsonNode> definitions = new HashMap<>();
		var max = new HashMap<String, Integer>();
		var previous = new HashMap<Version, JsonNode>();
		for (var d : old.path("definitions")) previous.put(new Version(d.path("id").asString(), d.path("v").asInt()), d);
		// Legacy workspaces project v1 from each slot. An archived definition has one explicit v1.
		var archived = SeriesIntegrity.index(state.path("temporal").path("seriesDefinitions"), "instanceId");
		for (var link : state.path("temporal").path("seriesBindings")) {
			if (archived.containsKey(link.path("metricId").asString())) continue;
			String id = "series-" + link.path("metricId").asString();
			definitions.put(new Version(id, 1), link);
			max.put(id, 1);
		}
		for (var d : data.path("definitions")) {
			String id = text(d, "id", 128);
			int v = d.path("v").asInt();
			var key = new Version(id, v);
			require(id.matches("[a-zA-Z0-9_-]+") && v > 0 && d.path("v").isIntegralNumber() && definitions.put(key, d) == null, "指标编号或版本无效");
			max.merge(id, v, Math::max);
			if (previous.containsKey(key)) {
				require(previous.get(key).equals(d), "已发布的指标版本不可覆盖，请创建新版本");
				continue;
			}
			text(d, "name", 128);
			text(d, "desc", 4000);
			validateType(d, data);
			String mode = text(d, "mode", 10);
			require(Set.of("direct", "ref", "calc").contains(mode) && d.path("els").isArray() && d.path("dims").isArray(), "请检查取值方式和输入元素");
			if (mode.equals("calc")) {
				text(d, "formula", 4096);
				require(!d.path("els").isEmpty(), "计算指标需要输入元素");
			}
			if (mode.equals("ref")) require(d.path("els").size() == 1, "引用取值需指定一项引用内容");
			var seen = new HashSet<String>();
			for (var p : d.path("els")) {
				String code = text(p, "key", 2);
				require(code.matches("[A-Z]") && seen.add(code), "输入代号重复或无效");
				text(p, "name", 128);
				require(Set.of("数值","整数","布尔值","枚举","日期和时间","文本","实例引用").contains(p.path("type").asString("")), "输入类型不支持");
			}
			var dims = new HashSet<String>();
			for (var dim : d.path("dims")) require(dim.isString() && !dim.asString().isBlank() && dims.add(dim.asString()), "取值维度为空或重复");
			if (!d.path("planId").asString("").isEmpty()) {
				var plan = TemporalCatalog.get(TemporalCatalog.config(state).path("plans"), d.path("planId").asString());
				require(mode.equals("direct") && plan.path("fields").equals(d.path("timeFields")), "时序方案已变更");
			} else require(d.path("plan").asString("").isEmpty() && d.path("timeFields").isEmpty(), "时序方案无效");
		}
		for (String id : archived.keySet())
			require(definitions.containsKey(new Version("series-" + id, 1)), "存量时序使用的指标首版不能删除");
		var names = new HashSet<String>();
		for (var entry : max.entrySet()) {
			require(entry.getValue() <= definitions.size(), "版本号无效");
			for (int i = 1; i <= entry.getValue(); i++) require(definitions.containsKey(new Version(entry.getKey(), i)), "指标版本不连续");
			var current = definitions.get(new Version(entry.getKey(), entry.getValue()));
			if (current.has("mode")) require(names.add(text(current, "name", 128)), "指标名称重复");
		}
		for (var key : previous.keySet()) {
			if (max.containsKey(key.metric())) require(definitions.containsKey(key), "不能丢弃已有版本");
			else for (var b : old.path("bindings")) require(!key.metric().equals(b.path("metric").asString()), "请先解除类型关联");
		}
		for (var row : state.path(VALUES)) require(definitions.containsKey(version(row)), "已有记录的定义不可删除");
		for (var domain : old.path("domains").properties())
			require(domain.getValue().equals(data.path("domains").path(domain.getKey())), "已使用的枚举值域不能覆盖");
		return definitions;
	}

	private static void validateType(JsonNode d, JsonNode data) {
		String type = text(d, "type", 12);
		require(Set.of("数值","整数","布尔值","枚举").contains(type), "无效的指标结果类型");
		if (type.equals("数值")) require(d.path("prec").isInt() && d.path("prec").asInt() >= 0
			&& d.path("prec").asInt() <= 8, "显示精度应为 0 至 8 位小数");
		if (type.equals("枚举")) {
			var items = data.path("domains").path(text(d, "domain", 100)).path("items");
			require(items.isArray() && items.size() >= 2, "请定义枚举选项");
			for (var item : items) require(item.isArray() && item.size() == 2 && item.path(0).isString() && item.path(1).isString(), "枚举选项无效");
		}
	}

	private static Version version(JsonNode row) {
		return new Version(text(row, "metric", 128), row.path("version").asInt());
	}

	private static void validateLinks(FactCatalog schema, JsonNode data, Map<Version, JsonNode> definitions, JsonNode state) {
		var active = new HashSet<Assignment>();
		var all = new HashSet<Assignment>();
		var dependencies = new HashMap<Assignment, Set<Assignment>>();
		for (var b : data.path("bindings")) {
			String type = text(b, "typeId", 200);
			var key = version(b);
			var metric = definitions.get(key);
			var pair = new Assignment(type, key.metric());
			require(metric != null && all.add(pair) && (schema.objects.containsKey(type) || schema.relations.containsKey(type)), "关联的指标版本或类型无效，或存在重复关联");
			if (b.path("pending").asBoolean(false)) continue;
			active.add(pair);
			if ("ref".equals(metric.path("mode").asString("")))
				require(hasField(schema, state, type, text(b, "field", 512), ""), "引用字段不属于当前类型");
			if (!"calc".equals(metric.path("mode").asString(""))) continue;
			for (var p : metric.path("els")) {
				var source = b.path("sources").path(p.path("key").asString());
				String kind = text(source, "kind", 20);
				require(Set.of("对象属性","关系属性","源对象属性","目标对象属性","时序记录","已有指标","固定参数").contains(kind), "输入来源无效");
				if (kind.equals("固定参数")) {
					require(!p.path("many").asBoolean(false) && !Set.of("枚举", "实例引用").contains(p.path("type").asString())
						&& !source.path("value").asString("").isBlank(), "固定参数必须为可填写的单值");
				} else {
					String id = text(source, "id", 512);
					if (kind.equals("已有指标")) dependencies.computeIfAbsent(pair, k -> new HashSet<>()).add(new Assignment(type, id));
					else require(hasField(schema, state, type, id, kind), "取数来源不属于当前类型，请重新绑定");
				}
			}
		}
		for (var entry : dependencies.values()) require(active.containsAll(entry), "依赖指标尚未在该类型关联");
		while (!dependencies.isEmpty()) {
			boolean removed = dependencies.values().removeIf(list -> list.stream().noneMatch(dependencies::containsKey));
			require(removed, "存在循环引用");
		}
	}

	private static boolean attribute(JsonNode attrs, String id) {
		return attrs.valueStream().anyMatch(a -> id.equals(a.path("id").asString()));
	}

	// Match source ids against the same type and endpoint paths exposed by the editor.
	private static boolean hasField(FactCatalog schema, JsonNode state, String type, String id, String kind) {
		boolean reference = kind.isEmpty();
		if (reference || kind.equals("时序记录")) {
			for (var link : state.path("temporal").path("bindings"))
				if (link.has("attributeId") && id.equals("time_" + link.path("id").asString())
					&& (type.equals(link.path("typeId").asString()) || TemporalCatalog.contains(link.path("scope"), type))) return true;
		}
		if (schema.objects.containsKey(type)) {
			if ((reference || kind.equals("对象属性")) && attribute(schema.objects.get(type).path("attributes"), id)) return true;
			if (!reference && !kind.equals("关系属性")) return false;
			for (var relation : schema.relations.values()) for (var side : List.of("source", "target")) {
				if (!endpoint(relation.path(side + "Type"), type)) continue;
				String prefix = "edge_" + relation.path("id").asString() + "_" + side;
				if (id.equals(prefix) || id.startsWith(prefix + "_") && attribute(relation.path("recordSchema")
						.path("attributes"), id.substring(prefix.length() + 1))) return true;
			}
			return false;
		}
		var relation = schema.relations.get(type);
		if (reference || kind.equals("关系属性")) return attribute(relation.path("recordSchema").path("attributes"), id);
		if (!Set.of("源对象属性", "目标对象属性").contains(kind)) return false;
		String side = kind.equals("源对象属性") ? "source" : "target";
		return id.startsWith(side + "_") && schema.objects.entrySet().stream().anyMatch(obj ->
			endpoint(relation.path(side + "Type"), obj.getKey())
				&& attribute(obj.getValue().path("attributes"), id.substring(side.length() + 1)));
	}

	private static boolean endpoint(JsonNode ref, String type) {
		return ref.isArray() ? TemporalCatalog.contains(ref, type) : type.equals(ref.asString(""));
	}

	static void validateCategories(JsonNode state, JsonNode data) {
		for (var assignment : data.path("categories").properties()) {
			require(assignment.getValue().isObject(), "指标分类无效");
			for (var selection : assignment.getValue().properties()) {
				var dim = TemporalCatalog.get(state.path(FactClassifications.KEY), selection.getKey());
				var items = selection.getValue();
				require(items.isArray() && (dim.path("multi").asBoolean(false) || items.size() <= 1), "请检查分类选择数量");
				for (var item : items) {
					TemporalCatalog.get(dim.path("terms"), item.asString(""));
					if (dim.path("leaf").asBoolean(false)) require(dim.path("terms").valueStream()
						.noneMatch(term -> item.equals(term.path("parentId"))), "请选择末级分类");
				}
			}
		}
	}

	// One native metric may be used by multiple types. Reuse its time and dimension
	// keys without creating a duplicate definition or rewriting any existing entry.
	private static ObjectNode seriesShapes(JsonNode state) {
		var result = JSON.objectNode();
		var config = state.path("temporal");
		var dimensions = new HashMap<String, Set<String>>();
		for (var row : state.path("temporalEntries")) {
			if (!row.has("metricId")) continue;
			var keys = dimensions.computeIfAbsent(row.path("metricId").asString(), k -> new HashSet<>());
			for (String dim : List.of("rawCategory", "scope"))
				if (!row.path("dimensions").path(dim).asString("").isBlank()) keys.add(dim);
		}
		for (var slot : config.path("seriesBindings")) {
			String id = slot.path("metricId").asString();
			if (result.has(id)) continue;
			var plan = TemporalCatalog.get(config.path("plans"), slot.path("planId").asString());
			var shape = result.putObject(id).put("type", "数值").put("mode", "direct").put("proof", "必填")
				.put("planId", slot.path("planId").asString()).put("snapshot", slot.path("readOnly").asBoolean(false));
			shape.set("timeFields", plan.path("fields"));
			var dims = shape.putArray("dims");
			for (String dim : List.of("rawCategory", "scope"))
				if (dimensions.getOrDefault(id, Set.of()).contains(dim)) dims.add(dim);
		}
		return result;
	}

	private static JsonNode recordingDefinition(JsonNode state, Version key, String type) {
		// An explicit catalog v1 still owns historical values in the original series store.
		if (key.v() == 1 && key.metric().startsWith("series-")) {
			for (var slot : state.path("temporal").path("seriesBindings"))
				require(!key.metric().equals("series-" + slot.path("metricId").asString()) || !type.equals(slot.path("typeId").asString()),
					"存量时序记录请通过时序接口更正");
		}
		for (var definition : state.path(CATALOG).path("definitions"))
			if (key.metric().equals(definition.path("id").asString()) && key.v() == definition.path("v").asInt()) return definition;
		require(key.v() == 1 && key.metric().startsWith("series-"), "找不到指标定义");
		String id = key.metric().substring("series-".length());
		var shape = seriesShapes(state).path(id);
		require(shape.isObject(), "找不到指标来源");
		return shape;
	}

	private static boolean sameScope(JsonNode fields, JsonNode keys, JsonNode stored) {
		if (stored.size() != keys.size()) return false;
		for (int i = 0; i < keys.size(); i++)
			if (!"published".equals(fields.path(i).asString("")) && !keys.path(i).equals(stored.path(i))) return false;
		return true;
	}

	/** Values are append-only. The server derives the owner, audit sequence and timestamp. */
	public ObjectNode record(ObjectNode request, Long revision, String actor) {
		checkRevision(revision);
		return models.withReferenceRead(() -> storage.write(revision, state -> {
			String owner = text(request, "ownerId", 200);
			String type = text(request, "typeId", 200);
			var key = version(request);
			var catalog = state.path(CATALOG);
			boolean object = state.path("instances").valueStream().anyMatch(n -> owner.equals(n.path("instanceId").asString())
				&& type.equals(n.path("objectTypeRef").asString()));
			require(object || state.path("relationInstances").valueStream().anyMatch(n -> owner.equals(n.path("relationId").asString())
				&& type.equals(n.path("relationTypeRef").asString())), "记录所属对象或关系不存在");
			require(catalog.path("bindings").valueStream().anyMatch(b -> type.equals(b.path("typeId").asString())
				&& key.equals(version(b)) && !b.path("pending").asBoolean(false)), "该类型未关联此指标版本");
			var metric = recordingDefinition(state, key, type);
			require("direct".equals(metric.path("mode").asString()) && !metric.path("snapshot").asBoolean(false), "只能填写直接记录的指标");
			String proof = TemporalCatalog.text(request, "proof", 4000, "必填".equals(metric.path("proof").asString("")));
			var value = request.path("value");
			boolean valid = switch (metric.path("type").asString()) {
				case "整数" -> value.isIntegralNumber() && Math.abs(value.asDouble()) <= 9007199254740991d;
				case "数值" -> value.isNumber() && Double.isFinite(value.asDouble());
				case "布尔值" -> value.isBoolean();
				case "枚举" -> catalog.path("domains").path(metric.path("domain").asString())
					.path("items").valueStream().anyMatch(pair -> pair.path(0).equals(value));
				default -> false;
			};
			require(valid, "取值与指标结果类型不符");
			var keys = request.path("keys");
			var fields = metric.path("timeFields");
			require(keys.isArray() && keys.size() == fields.size() + metric.path("dims").size(), "时间和维度数量不符");
			for (int i = 0; i < keys.size(); i++) {
				String id = fields.path(i).asString("");
				require(keys.get(i).isString() && keys.get(i).asString().length() <= 512
					&& (!keys.get(i).asString().isBlank() || Set.of("published","stop").contains(id)), "请完整填写时间与取值维度");
			}
			if (!fields.isEmpty()) {
				var times = JSON.objectNode();
				for (int i = 0; i < fields.size(); i++) times.set(fields.get(i).asString(), keys.get(i));
				TemporalEntries.validateTimes(TemporalCatalog.config(state), metric.path("planId").asString(), times);
			}
			EvidenceLedger.initializeIfIndependent(state);
			var values = state.withArray(VALUES);
			int last = 0;
			for (var row : values) if (owner.equals(row.path("ownerId").asString()) && key.equals(version(row))
					&& type.equals(row.path("typeId").asString()) && sameScope(fields, keys, row.path("keys"))) last = row.path("revision").asInt();
			require(last == request.path("previousRevision").asInt(-1), "记录已存在或已更正，请刷新后重试");
			var row = values.addObject().put("ownerId", owner).put("typeId", type).put("metric", key.metric())
				.put("version", key.v()).put("revision", last + 1)
				.put("actor", actor).put("date", Instant.now().toString());
			if (state.has("evidence")) {
				String id = "value:"+UUID.randomUUID();
				row.put("valueId",id);
				if (!proof.isBlank()) EvidenceLedger.primary(state,id,JSON.arrayNode(),proof).put("at",row.path("date").asString());
			} else row.put("proof",proof);
			row.set("keys", keys);
			row.set("value", value);
			var response = result(state);
			response.set("row", row);
			return response;
		}));
	}
}
