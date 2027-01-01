package com.xiyuan.ontology.objectfact.service;

import static com.xiyuan.ontology.objectfact.service.TemporalCatalog.*;
import java.time.Instant;
import java.util.*;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ObjectNode;

/** Pinned values and references share the owner's fact transaction and revision. */
final class SeriesRecords {
	private SeriesRecords() {}

	static ObjectNode change(ObjectNode state, ObjectNode input, String actor) {
		var cfg = state.path("temporal");
		String ownerId = text(input,"ownerId",256,true);
		var owner = findOwner(state,ownerId);
		boolean edge = owner.has("relationId");
		String type = owner.path(edge ? "relationTypeRef" : "objectTypeRef").asString();
		String action = text(input,"action",20,true);
		var event = FactCommands.record(state,"TEMPORAL_SERIES",actor).put("action",action).put("ownerId",ownerId);
		if ("reference".equals(action)) {
			String field = text(input,"field",128,true);
			var spec = cfg.path("recordFields").path(type).path(field);
			require(spec.isObject() && !spec.path("owned").asBoolean(false), "请选择可编辑的记录引用");
			var refs = input.path("ids");
			require(refs.isArray(),"请提供精确的记录版本列表");
			event.put("field",field);
			if (owner.path("recordRefs").has(field)) event.set("before",owner.path("recordRefs").path(field).deepCopy());
			owner.withObject("recordRefs").set(field,refs.deepCopy());
			event.set("after",refs.deepCopy());
			touch(owner);
			return JSON.objectNode().put("id",ownerId);
		}
		boolean revise = "revise".equals(action);
		require(revise || "append".equals(action),"未知的时序操作");
		var binding = get(cfg.path("seriesBindings"), text(input,"bindingId",128,true));
		require(binding.path("typeId").asString().equals(type) && edge=="relation".equals(binding.path("target").asString()), "指标不适用于该位置");
		require(!binding.path("readOnly").asBoolean(false),"计算结果仅允许按输入版本复算");
		var row = JSON.objectNode();
		if (revise) {
			var old = get(state.path("temporalEntries"),text(input,"entryId",128,true));
			require(ownerId.equals(old.path("ownerId").asString()) && old.path("bindingId").equals(binding.path("id")), "原始版本不属于该位置");
			row.setAll((ObjectNode)old.deepCopy());
			row.remove(List.of("legacyId","publication","provenance","origin","assessment","calculation"));
			row.put("previousId",old.path("id").asString()).put("revision",Long.toString(old.path("revision").asLong()+1));
			var unit = row.withObject("unit");
			unit.remove(List.of("rawText","scale","valueBasis"));
		} else {
			row.put("revision","1").put("series",text(input,"series",512,true));
			row.put("ownerId",ownerId).put("ownerType",type).put("bindingId",binding.path("id").asString())
				.put("metricId",binding.path("metricId").asString()).put("planId",binding.path("planId").asString())
				.put("current",false).put("subjectId",input.path("subjectId").asString(ownerId));
			for(String key:List.of("metricVersion","planVersion")) row.set(key,binding.path(key));
			var unit = row.putObject("unit").put("name",binding.path("unit").asString());
			if (input.has("currency")) unit.put("currency",text(input,"currency",20,true));
			if (input.has("rowId")) row.put("rowId",text(input,"rowId",256,true));
			if (input.has("dimensions")) {
				require(input.path("dimensions").isObject(), "口径须为字段集合");
				row.set("dimensions",input.path("dimensions").deepCopy());
			}
			for (String key : List.of("scopeIds","venueIds","disclosedBy")) if(input.has(key)) row.set(key,input.path(key).deepCopy());
		}
		row.put("id",id()).put("value",text(input,"value",128,true));
		require(input.path("sourceIds").isArray() && !input.path("sourceIds").isEmpty(),"请选择来源资料");
		String loc = text(input,"locator",2000,true);
		String at = Instant.now().toString();
		if (state.has("evidence")) {
			row.put("recordedAt",at);
			EvidenceLedger.primary(state,"time:"+row.path("id").asString(),input.path("sourceIds"),loc).put("at",at);
		} else {
			row.set("sourceIds",input.path("sourceIds").deepCopy());
			row.putObject("provenance").put("recordedAt",at).put("locator",loc);
		}
		if (edge) {
			var clock = state.path("temporalEntries").valueStream().filter(v->ownerId.equals(v.path("ownerId").asString())
				&& !v.has("metricId") && get(cfg.path("bindings"),v.path("bindingId").asString()).path("attributeId").asString().isEmpty()).findFirst();
			require(clock.isPresent() && !input.has("times"),"关系记录须使用明细时间");
			row.put("timeRef",clock.get().path("id").asString());
			var fields = cfg.path("recordFields").path(type);
			for(String key:fields.propertyNames()) if(fields.path(key).path("owned").asBoolean(false)){
				var previous = owner.path("recordRefs").path(key);
				require(previous.isMissingNode() || previous.isEmpty() || (revise && previous.path(0).equals(row.path("previousId"))), "明细已有取值，请更正原版本");
				owner.withObject("recordRefs").putArray(key).add(row.path("id").asString());
				touch(owner);
			}
		} else {
			var times=TemporalEntries.validateTimes(cfg,row.path("planId").asString(),input.path("times"));
			if (revise) for(var field:cfg.path("seriesRules").path("timeKeys").path(row.path("planId").asString()))
				require(row.path("times").path(field.asString()).equals(times.path(field.asString())), "更正不能改变原业务时间");
			row.set("times",times);
		}
		state.withArray("temporalEntries").add(row);
		event.put("bindingId",binding.path("id").asString()).set("after",row.deepCopy());
		return row;
	}

	private static void touch(ObjectNode owner) {
		owner.put("updatedAt",Instant.now().toString());
		if(owner.has("relationId"))owner.put("recordRevision",owner.path("recordRevision").asInt()+1);
	}

	private static ObjectNode findOwner(ObjectNode state,String id) {
		for(var row:state.path("relationInstances")) if(id.equals(row.path("relationId").asString()))return (ObjectNode)row;
		return FactCommands.find(state,id);
	}

	// A topology replacement may round-trip history, but may not silently truncate or overwrite it.
	static void restore(ObjectNode state, JsonNode body, FactCatalog catalog) {
		boolean configured = state.path("temporal").has("seriesBindings");
		if (!configured && !body.has("temporal")) return;
		require(body.path("temporal").isObject() && body.path("temporalEntries").isArray(),"请使用含时序配置和记录的完整导出");
		if (configured) {
			require(state.path("temporal").equals(body.path("temporal")), "时序配置已变化，请重新导出");
			var restored = SeriesIntegrity.index(body.path("temporalEntries"),"id");
			for(var row:state.path("temporalEntries"))
				require(row.equals(restored.get(row.path("id").asString())), "导入不能删除或改写既有时序版本");
		}
		var cfg=body.path("temporal");
		require(cfg.path("seriesBindings").isArray() && cfg.path("bindings").isArray(), "时序配置格式错误");
		for (var b:cfg.path("bindings")) validateLocation(catalog,b);
		SeriesIntegrity.schema(cfg,catalog);
		state.set("temporal",cfg.deepCopy());
		state.set("temporalEntries",body.path("temporalEntries").deepCopy());
	}
}
