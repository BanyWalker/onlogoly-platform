package com.xiyuan.ontology.objectfact.service;

import java.io.IOException;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;

import com.xiyuan.ontology.modeling.AttributeTypes;
import com.xiyuan.ontology.objectfact.api.FactException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ArrayNode;
import tools.jackson.databind.node.JsonNodeFactory;
import tools.jackson.databind.node.ObjectNode;

/** Version ids are immutable. The family id groups versions for editing and removal. */
final class TemporalCatalog {
	private TemporalCatalog() {}
	static final JsonNodeFactory JSON = JsonNodeFactory.instance;
	private static final ObjectNode DEFAULTS = defaults();

	private static ObjectNode defaults() {
		try (var in = TemporalCatalog.class.getResourceAsStream("/seed/temporal.json")) {
			return (ObjectNode) JsonMapper.builder().build().readTree(in);
		} catch (IOException e) { throw new IllegalStateException("无法读取时序模板", e); }
	}
	static ObjectNode config(JsonNode state) {
		if (!(state.path("temporal") instanceof ObjectNode existing)) return DEFAULTS.deepCopy();
		if (!existing.has("timeZone")) existing.set("timeZone", DEFAULTS.path("timeZone"));
		return existing;
	}
	static void require(boolean condition, String message) {
		if (!condition) throw new FactException(422, "TEMPORAL_INVALID", message);
	}
	static String text(JsonNode input, String key, int max, boolean required) {
		JsonNode node = input.path(key);
		require(node.isString() || node.isMissingNode(), "请填写文本：" + key);
		String value = node.asString("").strip();
		require(value.length() <= max && (!required || !value.isEmpty()), "请检查名称、说明和字段长度：" + key);
		return value;
	}
	static ObjectNode get(JsonNode rows, String id) {
		for (JsonNode row : rows) if (id.equals(row.path("id").asString())) return (ObjectNode) row;
		throw new FactException(409, "TEMPORAL_STALE", "指定的定义或记录已变更，请刷新后重试");
	}
	static boolean contains(JsonNode list, String id) {
		return list.valueStream().anyMatch(v -> id.equals(v.asString()));
	}
	static String id() { return UUID.randomUUID().toString(); }

	static ObjectNode change(ObjectNode state, FactCatalog catalog, ObjectNode input, String actor) {
		ObjectNode cfg = config(state);
		state.set("temporal", cfg);
		String action = text(input, "action", 16, true);
		String kind = text(input, "kind", 16, true);
		require(Set.of("fields","plans","bindings").contains(kind), "未知的时序配置");
		ArrayNode items = cfg.withArray(kind);
		String previousId = text(input, "id", 80, false);
		ObjectNode previous = previousId.isBlank() ? null : get(items, previousId);
		ObjectNode event = FactCommands.record(state, "TEMPORAL_CONFIG", actor).put("area", kind).put("action", action);
		if (previous != null) event.set("before", previous.deepCopy());
		if ("delete".equals(action)) {
			require(previous != null, "请选择要删除的配置");
			if ("bindings".equals(kind)) {
				require(!used(state, previousId), "已有时序记录，不能解除关联");
				items.removeIf(row -> previousId.equals(row.path("id").asString()));
			} else {
				String family = previous.path("family").asString();
				Set<String> ids = new HashSet<>();
				for (JsonNode v : items) if (family.equals(v.path("family").asString())) ids.add(v.path("id").asString());
				if ("fields".equals(kind)) {
					for (JsonNode plan : cfg.path("plans")) for (JsonNode ref : plan.path("fields"))
						require(!ids.contains(ref.asString()), "仍被方案“" + plan.path("name").asString() + "”引用");
				} else {
					for (JsonNode link : cfg.path("bindings")) require(!ids.contains(link.path("planId").asString()), "方案仍有关联，请先检查使用位置");
					for (JsonNode row : cfg.path("seriesBindings")) require(!ids.contains(row.path("planId").asString()), "指标仍在使用该方案");
					for (JsonNode row : state.path("metricCatalog").path("definitions"))
						require(!ids.contains(row.path("planId").asString("")), "指标定义仍在使用该方案");
					for (JsonNode row : state.path("temporalEntries")) require(!ids.contains(row.path("planId").asString()), "历史时序记录仍在使用该方案");
				}
				ArrayNode removed = event.putArray("versions");
				items.removeIf(row -> {
					if (!ids.contains(row.path("id").asString())) return false;
					removed.add(row.deepCopy());
					return true;
				});
			}
			return JSON.objectNode();
		}
		require("save".equals(action), "未知的时序操作");
		ObjectNode row;
		if ("bindings".equals(kind)) {
			row = bind(state, catalog, input, previous);
			if (previous != null) items.removeIf(item -> previousId.equals(item.path("id").asString()));
		} else {
			String name = text(input, "name", 80, true);
			String versionId = id();
			String family = previous == null ? versionId : previous.path("family").asString();
			int version = previous == null ? 1 : previous.path("version").asInt() + 1;
			for (JsonNode v : items) {
				if (family.equals(v.path("family").asString()))
					require(v.path("version").asInt() < version, "仅可修改最新版本");
				else require(!name.equals(v.path("name").asString()), "名称已使用，请输入其他名称");
			}
			boolean field = "fields".equals(kind);
			row = JSON.objectNode().put("id", versionId).put("family", family).put("version", version)
				.put("name", name).put("description", text(input, "description", 600, field));
			if (field) {
				String format = text(input, "format", 12, true);
				require(Set.of("year","month","date","datetime").contains(format), "不支持该时间格式");
				row.put("format", format);
			} else {
				JsonNode refs = input.path("fields");
				require(refs.isArray() && !refs.isEmpty(), "方案至少需要一个时间字段");
				Set<String> families = new HashSet<>();
				for (JsonNode ref : refs) {
					ObjectNode def = get(cfg.path("fields"), ref.asString(""));
					require(families.add(def.path("family").asString()), "同一时间字段只能选择一个版本");
				}
				String start = text(input, "start", 80, false), end = text(input, "end", 80, false);
				require((start.isEmpty() || contains(refs, start)) && (end.isEmpty() || contains(refs, end))
					&& (start.isEmpty() || !start.equals(end)), "起止标记必须使用方案中的不同字段");
				row.set("fields", refs.deepCopy());
				row.put("start", start).put("end", end);
			}
		}
		items.add(row);
		event.set("after", row.deepCopy());
		return row;
	}

	static boolean used(JsonNode state, String bindingId) {
		for (JsonNode r : state.path("temporalEntries")) if (bindingId.equals(r.path("bindingId").asString())) return true;
		return false;
	}

	static boolean supportsRelation(JsonNode cfg, JsonNode plan) {
		String start = plan.path("start").asString(""), end = plan.path("end").asString("");
		Set<String> dates = new HashSet<>();
		for (JsonNode ref : plan.path("fields")) {
			String format = get(cfg.path("fields"), ref.asString()).path("format").asString();
			if ("date".equals(format) || "datetime".equals(format)) dates.add(ref.asString());
		}
		return start.isEmpty() && end.isEmpty() ? !dates.isEmpty() : dates.contains(start) && dates.contains(end);
	}

	static boolean sameLocation(JsonNode a, JsonNode b) {
		return List.of("target","typeId","attributeId").stream().allMatch(k -> a.path(k).equals(b.path(k)));
	}

	private static ObjectNode bind(ObjectNode state, FactCatalog catalog, JsonNode input, ObjectNode previous) {
		ObjectNode cfg = config(state);
		String target = text(input, "target", 12, true);
		require("object".equals(target) || "relation".equals(target), "未知的关联位置");
		String typeId = text(input, "typeId", 256, true);
		String attrId = text(input, "attributeId", 256, "object".equals(target));
		String planId = text(input, "planId", 80, true);
		ObjectNode plan = get(cfg.path("plans"), planId);
		if ("relation".equals(target)) require(supportsRelation(cfg, plan), "关系方案需含日期或时刻，标记区间时请指定完整的起止字段");
		ObjectNode row = JSON.objectNode().put("target", target).put("typeId", typeId).put("attributeId", attrId)
			.put("id", previous == null ? id() : previous.path("id").asString()).put("planId", planId);
		ArrayNode scope = row.putArray("scope");
		require(input.path("scope").isArray() || !input.has("scope"), "适用范围须为类型列表");
		for (JsonNode type : input.path("scope")) {
			require(type.isString() && !contains(scope, type.asString()), "适用类型无效或重复");
			scope.add(type.asString());
		}
		JsonNode attr = validateLocation(catalog, row);
		if (attr != null) row.set("valueSchema", valueSchema(attr, "object".equals(target)));
		if (previous != null) {
			require(sameLocation(previous, row), "不可改变原关联位置");
			if (used(state, previous.path("id").asString())) {
				JsonNode old = previous.path("scope");
				require(scope.isEmpty() || (!old.isEmpty() && old.valueStream().allMatch(t -> contains(scope, t.asString()))),
					"已有记录，不能缩小适用范围");
			}
		} else {
			for (JsonNode item : cfg.path("bindings")) require(!sameLocation(item, row), "该位置已关联方案，请刷新后修改");
		}
		return row;
	}

	// Only pin the information needed to interpret the stored value and its original key.
	private static ObjectNode valueSchema(JsonNode attr, boolean object) {
		ObjectNode schema = JSON.objectNode().put("dataType", attr.path("dataType").asString());
		if (object) schema.put("name", attr.path("name").asString());
		schema.put("multiple", !"1".equals(attr.path("cardinality").path("max").asString("1")));
		if (attr.hasNonNull("timeZonePolicy")) schema.put("timeZonePolicy", attr.path("timeZonePolicy").asString());
		return schema;
	}

	static JsonNode validateLocation(FactCatalog catalog, JsonNode link) {
		boolean obj = "object".equals(link.path("target").asString());
		String typeId = link.path("typeId").asString();
		JsonNode type = (obj ? catalog.objects : catalog.relations).get(typeId);
		require(FactCatalog.active(type), "关联的类型已不存在或已停用");
		for (JsonNode item : link.path("scope")) {
			require(obj && FactCatalog.active(catalog.objects.get(item.asString())) && catalog.assignable(item.asString(), typeId), "适用范围必须在当前类型及其子类型内");
		}
		String attrId = link.path("attributeId").asString();
		if (attrId.isEmpty() && !obj) return null;
		JsonNode schema = obj ? type : type.path("recordSchema");
		JsonNode attr = FactCatalog.attribute(schema, attrId);
		require(attr != null && attrId.equals(attr.path("id").asString()) && !attr.path("inherited").asBoolean(false), "请关联定义该属性的类型");
		require(!AttributeTypes.instanceReference(attr) && !AttributeTypes.fieldReference(attr)
			&& attr.path("readOnlyNature").asString("").isBlank()
			&& !contains(schema.path("identitySpec").path("attributes"), attrId)
			&& !contains(schema.path("identitySpec").path("attributes"), attr.path("name").asString()), "标识、引用或只读属性由原模型维护");
		require(!link.has("valueSchema") || link.path("valueSchema").equals(valueSchema(attr, obj)),
			"时序关联使用的属性名、取值类型或单多值约束发生变化");
		return attr;
	}

	static boolean matches(JsonNode link, boolean relation, String type, FactCatalog catalog) {
		if (relation != "relation".equals(link.path("target").asString())) return false;
		String owner = link.path("typeId").asString();
		if (relation) return owner.equals(type);
		return catalog.assignable(type, owner) && (link.path("scope").isEmpty() || contains(link.path("scope"), type));
	}
}
