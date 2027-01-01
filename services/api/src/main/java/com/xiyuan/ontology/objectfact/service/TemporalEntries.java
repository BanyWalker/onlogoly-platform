package com.xiyuan.ontology.objectfact.service;

import static com.xiyuan.ontology.objectfact.service.TemporalCatalog.*;

import java.time.DateTimeException;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.Year;
import java.time.YearMonth;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

import com.xiyuan.ontology.objectfact.validate.FactValidator;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ObjectNode;

/** Part of the original instance / relation write transaction. No migration on read or binding. */
final class TemporalEntries {
	private TemporalEntries() {}

	static void apply(ObjectNode state, FactCatalog catalog, ObjectNode owner, ObjectNode before, JsonNode body, String actor) {
		boolean relation = owner.has("relationId");
		String type = owner.path(relation ? "relationTypeRef" : "objectTypeRef").asString();
		String ownerId = owner.path(relation ? "relationId" : "instanceId").asString();
		Map<String, List<JsonNode>> edits = new HashMap<>();
		require(!body.has("temporalChanges") || body.path("temporalChanges").isArray(), "时序记录须为数组");
		for (JsonNode edit : body.path("temporalChanges")) {
			String binding = text(edit, "bindingId", 80, true);
			var batch = edits.computeIfAbsent(binding, ignored -> new ArrayList<>());
			require(!relation || batch.isEmpty(), "同一关系位置不可重复提交");
			require(batch.isEmpty() || !"capture".equals(edit.path("action").asString("capture")), "当前值只能在首条记录中补录");
			batch.add(edit);
		}
		for (JsonNode link : state.path("temporal").path("bindings")) {
			if (!matches(link, relation, type, catalog)) continue;
			applyBatch(state, catalog, owner, before, actor, link, edits.remove(link.path("id").asString()));
		}
		require(edits.isEmpty(), "该实例未关联所选时序方案，请刷新后重试");
		if (relation && body.has("temporalChanges")) syncRelationDate(state, catalog, owner, body, type, ownerId);
	}

	private static void applyBatch(ObjectNode state, FactCatalog catalog, ObjectNode owner, ObjectNode before,
			String actor, JsonNode link, List<JsonNode> batch) {
		boolean detail = link.path("attributeId").asString().isEmpty();
		if (detail && batch == null) return;
		boolean relation = owner.has("relationId");
		JsonNode attr = validateLocation(catalog, link);
		String key = detail ? "" : attr.path(relation ? "id" : "name").asString();
		JsonNode prior = before == null || detail ? null : before.path("propertyValues").get(key);
		JsonNode next = detail ? null : owner.path("propertyValues").get(key);
		boolean changed = !java.util.Objects.equals(prior, next);
		if (batch == null && !changed) return;

		String binding = link.path("id").asString();
		String ownerId = owner.path(relation ? "relationId" : "instanceId").asString();
		JsonNode cfg = state.path("temporal");
		// Index only records that belong to this instance and binding, once for the entire batch.
		Map<String, ObjectNode> existing = new HashMap<>();
		ObjectNode current = null;
		for (JsonNode item : state.path("temporalEntries")) {
			if (!ownerId.equals(item.path("ownerId").asString()) || !binding.equals(item.path("bindingId").asString())) continue;
			if (detail || item.path("current").asBoolean(false)) current = (ObjectNode) item;
			existing.put(item.path("id").asString(), (ObjectNode) item);
		}
		if (current != null && !detail && !current.path("value").equals(prior)) {
			current.put("current", false);
			current = null;
		}

		// A direct edit without temporal commands implicitly captures the new scalar.
		if (batch == null) batch = List.of(JSON.objectNode().put("action", "capture").put("planId", link.path("planId").asString()));
		for (JsonNode change : batch) {
			String operation = change.path("action").asString("capture");
			require(!changed || "capture".equals(operation), "请分开提交当前值修改和历史记录");
			String planId = link.path("planId").asString();
			ObjectNode selected = existing.get(change.path("entryId").asString(""));
			boolean capture = "capture".equals(operation);
			boolean updateTime = "times".equals(operation);
			boolean select = "select".equals(operation);
			boolean add = "append".equals(operation);
			require(add || updateTime || select || capture, "未知的时序操作");
			require(!(detail && (add || select)), "整笔关系的时间请在原明细上维护");
			if (select || updateTime) require(selected != null, "时序记录与当前实例或关联不匹配");
			if (updateTime) planId = selected.path("planId").asString();
			if (capture && !changed && current != null)
				require(planId.equals(current.path("planId").asString()), "这条记录使用旧版方案，请在时序记录中编辑原记录的时间");
			if (!select) require(planId.equals(change.path("planId").asString()), "时序方案已变更，请刷新后填写");
			ObjectNode event = FactCommands.record(state, "TEMPORAL_ENTRY", actor).put("action", operation)
				.put("ownerId", ownerId).put("bindingId", binding);
			if (current != null) event.put("previousCurrent", current.path("id").asString());
			if (updateTime || (capture && current != null && !changed)) {
				ObjectNode entry = updateTime ? selected : current;
				event.set("before", entry.deepCopy());
				ObjectNode times = validateTimes(cfg, planId, change.path("times"));
				if (capture) {
					ObjectNode merged = ((ObjectNode) entry.path("times")).deepCopy();
					merged.setAll(times);
					for (String field : change.path("times").propertyNames())
						if (change.path("times").path(field).asString().isBlank()) merged.remove(field);
					times = validateTimes(cfg, planId, merged);
				}
				entry.set("times", times);
				event.set("after", entry.deepCopy());
				continue;
			}
			boolean promote = !detail && (capture || select || change.path("makeCurrent").asBoolean(false));
			// Only preserve a pre-existing scalar when a user actually replaces it.
			if (promote && current == null && prior != null && (changed || !capture)) {
				ObjectNode saved = insert(state, ownerId, binding, planId, prior, JSON.objectNode());
				event.set("preserved", saved.deepCopy());
			}
			if (promote && current != null) current.put("current", false);
			if (capture && !detail && next == null) {
				require(change.path("times").isMissingNode() || change.path("times").isEmpty(), "请先填写属性值");
				event.put("action", "unset");
				current = null;
				prior = null;
				changed = false;
				continue;
			}
			JsonNode value = detail ? null : capture ? next : select ? selected.path("value") : change.path("value");
			if (!detail) {
				require(!value.isMissingNode(), "请填写属性值");
				ObjectNode schema = JSON.objectNode(), values = JSON.objectNode();
				schema.putArray("attributes").add(attr);
				values.set(key, value);
				var issues = new FactValidator().values(values, schema, ownerId, relation, catalog, null, null);
				if (!issues.isEmpty()) require(false, issues.getFirst().message());
			}
			ObjectNode row = select ? selected : insert(state, ownerId, binding, planId, value, validateTimes(cfg, planId, change.path("times")));
			if (promote) {
				current = row;
				prior = value;
				changed = false;
				row.put("current", true);
				owner.withObject("propertyValues").set(key, value.deepCopy());
			}
			event.set("after", row.deepCopy());
		}
	}

	private static void syncRelationDate(ObjectNode state, FactCatalog catalog, ObjectNode owner, JsonNode body,
		String type, String ownerId) {
		var mapping = state.path("temporal").path("dateMappings").path(type);
		if (!mapping.isObject()) return;
		String field = mapping.path("attribute").asString();
		// Preserve identity keys. Explicitly supplied legacy dates must agree with the canonical clock.
		var schema = catalog.relations.get(type).path("recordSchema");
		if (body.path("propertyValues").has(field) || contains(schema.path("identitySpec").path("attributes"),field)) return;
		for (var row : state.path("temporalEntries")) {
			if (!ownerId.equals(row.path("ownerId").asString()) || row.has("metricId")) continue;
			if (!get(state.path("temporal").path("bindings"),row.path("bindingId").asString()).path("attributeId").asString().isEmpty()) continue;
			String date = mapping.path("fields").valueStream().map(k -> text(row.path("times"),k.asString(),19,true))
				.collect(java.util.stream.Collectors.joining(mapping.path("separator").asString("")));
			owner.withObject("propertyValues").put(field,date);
		}
	}

	private static ObjectNode insert(ObjectNode state, String owner, String binding, String plan, JsonNode value, ObjectNode times) {
		ObjectNode row = state.withArray("temporalEntries").addObject().put("id", id()).put("ownerId", owner)
			.put("bindingId", binding).put("planId", plan).put("current", false);
		if (value != null) row.set("value", value.deepCopy());
		row.set("times", times);
		return row;
	}

	static ObjectNode validateTimes(JsonNode cfg, String planId, JsonNode times) {
		ObjectNode plan = get(cfg.path("plans"), planId);
		ObjectNode result = JSON.objectNode();
		if (times.isMissingNode()) return result;
		require(times.isObject(), "时间值格式有误");
		for (String fieldId : times.propertyNames()) {
			require(contains(plan.path("fields"), fieldId), "时间字段不属于当前方案");
			JsonNode field = get(cfg.path("fields"), fieldId);
			String value = text(times, fieldId, 19, false);
			if (value.isBlank()) continue;
			boolean valid;
			try {
				valid = switch (field.path("format").asString()) {
					case "year" -> value.matches("[0-9]{4}") && Year.parse(value).getValue() > 0;
					case "month" -> value.length() == 7 && YearMonth.parse(value).getYear() > 0;
					case "date" -> value.length() == 10 && LocalDate.parse(value).getYear() > 0;
					case "datetime" -> value.length() == 10 ? LocalDate.parse(value).getYear() > 0
						: value.matches("[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}(:[0-9]{2})?") && LocalDateTime.parse(value).getYear() > 0;
					default -> false;
				};
			} catch (DateTimeException error) { valid = false; }
			require(valid, "请检查“" + field.path("name").asString() + "”的时间格式");
			result.put(fieldId, value);
		}
		String from = result.path(plan.path("start").asString("")).asString("");
		String to = result.path(plan.path("end").asString("")).asString("");
		int common = Math.min(from.length(), to.length());
		require(from.substring(0, common).compareTo(to.substring(0, common)) <= 0, "结束时间不能早于开始时间");
		return result;
	}

	/** Explicit owner deletion archives its history in the same operation ledger, never reattaches it to reused ids. */
	static void detach(ObjectNode state, String owner, String actor) {
		for (var row : state.path("metricValues"))
			require(owner != null && !owner.equals(row.path("ownerId").asString()), "所属方仍有指标记录，不能直接删除");
		if (!state.has("temporalEntries")) return;
		if (owner != null) for (var row : state.path("temporalEntries"))
			require(!row.has("metricId") || !owner.equals(row.path("ownerId").asString()), "所属方仍有指标记录，不能直接删除");
		var removed = JSON.arrayNode();
		state.withArray("temporalEntries").removeIf(r -> {
			if (owner != null && !owner.equals(r.path("ownerId").asString())) return false;
			removed.add(r);
			return true;
		});
		if (!removed.isEmpty()) FactCommands.record(state, "TEMPORAL_ARCHIVE", actor).set("entries", removed);
	}
}
