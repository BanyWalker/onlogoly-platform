package com.xiyuan.ontology.objectfact.service;

import java.util.*;
import com.xiyuan.ontology.objectfact.api.FactException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ArrayNode;
import tools.jackson.databind.node.ObjectNode;

import static com.xiyuan.ontology.objectfact.service.ProvenanceService.*;

/** Applies a single review to a private candidate. No nested storage writes. */
final class VerificationBatch {
	private final ObjectNode state, board, event;
	private final FactCatalog catalog;
	private final FactCommands instances;
	private final RelationRecordService relations;
	private final String actor;
	private final Set<String> docs;
	private final Map<String,String> resolved = new HashMap<>();
	private final Set<String> writes = new HashSet<>();
	private final ArrayNode changes;

	VerificationBatch(ObjectNode state, FactCatalog catalog, FactCommands instances, RelationRecordService relations,
			String actor, Set<String> docs, ObjectNode event) {
		this.state=state; this.catalog=catalog; this.instances=instances; this.relations=relations;
		this.actor=actor; this.docs=docs; this.event=event;
		board=state.withObject("provenance"); changes=event.putArray("changes");
	}

	private String resolve(String id) { return resolved.getOrDefault(id,id); }
	private ObjectNode entity(String group, String field, String id) {
		for (var r : state.path(group)) if (id.equals(r.path(field).asString())) return (ObjectNode) r;
		throw new FactException(409,"PROVENANCE_TARGET","对应记录已不存在，请重新选择");
	}

	private void sources(JsonNode item, List<String> allowed, boolean needed) {
		var list=ids(item.path("sources"));
		require(allowed.containsAll(list) && docs.containsAll(list), "资料不属于当前线索或已失效");
		if (needed && !allowed.isEmpty()) require(!list.isEmpty(), "请指定本项依据");
	}

	private ObjectNode change(JsonNode item,String kind,String target,JsonNode before,JsonNode after) {
		ObjectNode c=pick(item,"id","text","loc","sources","field","name","date","times","other","rel","type","subject");
		c.put("kind",kind).put("target",target);
		if (before!=null && !before.isMissingNode()) c.set("before",before.deepCopy());
		if (after!=null && !after.isMissingNode()) c.set("after",after.deepCopy());
		changes.add(c);
		return c;
	}

	ObjectNode process(ObjectNode original,ObjectNode body,boolean commit) {
		require(!original.path("closed").asBoolean(false),"线索已完成");
		var task=original.deepCopy();
		var allowed=ids(task.path("sources"));
		var names=ids(body.path("names"));
		var seen=new HashSet<String>();
		require(body.path("news").isArray() && body.path("items").isArray(),"请提供核实项与新增实例");
		task.put("saved",true).put("at",event.path("operatedAt").asString());
		task.remove(List.of("draft","editing"));
		if (body.hasNonNull("draft")) {
			require(!commit && body.path("draft").isObject(),"请先保存或取消当前编辑");
			task.set("draft",body.path("draft").deepCopy());
			task.put("editing",body.path("editing").asString(""));
		}
		var news=task.putArray("news");
		for (var p : body.path("news")) {
			String key=text(p,"id");
			require(key.startsWith("TMP-") && seen.add(key) && names.contains(key),"新增实例标识无效或重复");
			sources(p,allowed,true);
			String name=text(p,"name"), type=text(p,"type");
			var def=catalog.objects.get(type);
			require(FactCatalog.active(def) && !def.path("isAbstract").asBoolean(false),"请选择有效的对象类型");
			require(p.path("values").isObject(),"请填写实例属性");
			var clean=pick(p,"id","type","name","values","loc","sources");
			if (!commit) { news.add(clean); continue; }
			for (var obj : state.path("instances")) require(!name.equals(obj.path("displayName").asString("")) ||
				!type.equals(obj.path("objectTypeRef").asString()), "已有同名实例，请确认后关联");
			var create=JSON.objectNode().put("objectTypeRef",type).put("displayName",name);
			create.set("propertyValues",p.path("values"));
			var made=instances.createIn(state,catalog,create,actor);
			String id=text(made,"instanceId");
			resolved.put(key,id);
			task.withArray("created").add(clean.put("id",id).put("record","obj:"+id));
			change(p,"新增实例","obj:"+id,null,made.path("displayName"));
		}
		var linked=task.putArray("names");
		for (String n:names) {
			if (!seen.contains(n)) FactCommands.find(state,n);
			linked.add(resolve(n));
		}
		for (var p:task.path("created")) require(linked.valueStream().anyMatch(n->n.equals(p.path("id"))),"请保留已创建的实例");
		var items=task.putArray("items");
		for (var i:original.path("items")) if (i.has("done")) {
			items.add(i); seen.add(text(i,"id"));
			for (String k:List.of("subject","other")) if(!i.path(k).asString("").isBlank())
				require(names.contains(text(i,k)),"请保留已提交核实项涉及的实例");
		}
		boolean open=false;
		for (var raw:body.path("items")) {
			require(raw instanceof ObjectNode && seen.add(text(raw,"id")) && !raw.has("done"),"核实项重复或已处理");
			var i=(ObjectNode)raw.deepCopy();
			i.remove(List.of("target","done","before","after"));
			String kind=text(i,"kind");
			require(Set.of("attribute","series","history","relation","detail","link","edit","unmatched").contains(kind),"请选择有效的关联方式");
			boolean skip=i.path("skip").asBoolean(false), pending="unmatched".equals(kind);
			text(i,"text");
			sources(i,allowed,!skip && !pending);
			for (String key:List.of("subject","other")) if(!i.path(key).asString("").isBlank()) {
				String ref=text(i,key);
				require(names.contains(ref),"请先关联涉及实例");
				i.put(key,resolve(ref));
			}
			items.add(i);
			if (!commit || pending && !skip) { open=true; continue; }
			ObjectNode saved;
			if (skip) saved=change(i,"本次不采纳","",null,null);
			else {
				String subject=text(i,"subject");
				saved=switch(kind) {
					case "attribute" -> property(i, subject);
					case "series" -> series(i,subject,null);
					case "history" -> history(i,subject);
					case "relation","detail" -> edge(i,subject,"relation".equals(kind));
					case "link","edit" -> existing(i,"edit".equals(kind),subject);
					default -> throw new FactException(422,"PROVENANCE_KIND","请选择关联方式");
				};
			}
			i.remove("form");
			i.put("done",skip?"本次不采纳":"已"+text(saved,"kind")).put("target",saved.path("target").asString());
			for (String key:List.of("before","after")) if(saved.has(key)) i.set(key,saved.path(key));
		}
		if (commit) {
			require(!changes.isEmpty(),"没有可提交的变更");
			task.put("closed",!open);
		}
		return task;
	}

	private static boolean equalValue(JsonNode a, JsonNode b) {
		return a.equals(b) || a.isNumber() && b.isNumber() && a.decimalValue().compareTo(b.decimalValue())==0;
	}

	private void guard(JsonNode item,String id,JsonNode old) {
		require(writes.add(id),"同一笔取值不能重复修改，请合并核实项");
		if (!old.isMissingNode()) require(equalValue(old,item.path("expected")),"原值已变化，请重新核对");
		else require(!item.hasNonNull("expected"),"原值已变化，请重新核对");
		require(item.hasNonNull("val") && !equalValue(item.path("val"),old),"取值为空或没有变化，可选择关联依据");
	}

	private ObjectNode property(ObjectNode item,String id) {
		var instance=FactCommands.find(state,id);
		String field=text(item,"field");
		var type=catalog.objects.get(text(instance,"objectTypeRef"));
		var attr=type==null?null:FactCatalog.attribute(type,field);
		require(attr!=null && attr.path("name").asString().equals(field),"实例属性不存在");
		var old=instance.path("propertyValues").path(field);
		String target="attr:"+id+":"+field;
		guard(item,target,old);
		var patch=JSON.objectNode();
		patch.putObject("propertyValues").set(field,item.path("val"));
		if(item.has("times")) {
			var edit=pick(item,"bindingId","planId","times").put("action","capture");
			patch.putArray("temporalChanges").add(edit);
		}
		instances.editIn(state,catalog,id,patch,actor);
		return change(item,old.isMissingNode()?"补充属性":"修改属性",target,old,item.path("val"));
	}

	private ObjectNode history(ObjectNode item,String id) {
		var input=JSON.objectNode();
		var op=pick(item,"bindingId","planId","times").put("action","append");
		op.set("value",item.path("val"));
		require(item.hasNonNull("val") && !op.path("times").isEmpty(),"请填写历史取值和业务时间");
		input.putArray("temporalChanges").add(op);
		int size=state.path("temporalEntries").size();
		instances.editIn(state,catalog,id,input,actor);
		var row=state.path("temporalEntries").path(size);
		require(row.has("id"),"没有生成时序记录");
		return change(item,"新增时序记录","time:"+text(row,"id"),null,item.path("val"));
	}

	private ObjectNode edge(ObjectNode item,String id,boolean create) {
		String other=text(item,"other"), ref=text(item,"rel");
		var type=catalog.relations.get(ref);
		require(FactCatalog.active(type),"关系类型不存在或已停用");
		String sourceType=text(FactCommands.find(state,id),"objectTypeRef");
		String targetType=text(FactCommands.find(state,other),"objectTypeRef");
		require(catalog.assignable(sourceType,text(type,"sourceType")) && FactCatalog.targets(type).stream()
			.anyMatch(t->catalog.assignable(targetType,t)), "关系两端类型与定义不符");
		boolean exists=state.path("relationInstances").valueStream().anyMatch(r->ref.equals(r.path("relationTypeRef").asString()) &&
			id.equals(r.path("sourceInstanceId").asString()) && other.equals(r.path("targetInstanceId").asString()));
		require(create!=exists,exists?"关系已经存在，请改为关系明细":"双方尚无此关系，请改为新增关系");
		var input=JSON.objectNode().put("relationTypeRef",ref).put("sourceInstanceId",id).put("targetInstanceId",other);
		if (RelationRecords.enabled(type)) {
			require(item.path("values").isObject(),"请填写关系明细");
			input.set("propertyValues",item.path("values"));
			if(item.has("refs")) input.set("referenceLinks",item.path("refs"));
		} else require(create,"该关系尚未配置明细");
		if (item.has("bindingId")) input.putArray("temporalChanges").add(pick(item,"bindingId","planId","times").put("action","capture"));
		if (state.has("evidence")) {
			input.set("evidenceIds",item.path("sources"));
			input.put("locator",item.path("loc").asString(""));
		} else if (!item.path("loc").asString("").isBlank()) input.put("sourceRef",text(item,"loc"));
		var row=relations.createIn(state,catalog,input,actor,null,null);
		return change(item,create?"新增关系":"新增明细","edge:"+text(row,"relationId"),null,row.path("propertyValues")).put("createsEvidence",true);
	}

	private ObjectNode series(ObjectNode item,String owner,JsonNode old) {
		boolean revise=old!=null;
		var input=pick(item,"bindingId","times","series","dimensions","currency");
		input.put("ownerId",owner).put("action",revise?"revise":"append").put("value",text(item,"val"));
		input.set("sourceIds",item.path("sources"));
		input.put("locator",item.path("loc").asString("").isBlank()?text(item,"text"):text(item,"loc"));
		if(revise) {
			guard(item,"time:"+text(old,"id"),old.path("value"));
			input.put("entryId",text(old,"id")).put("bindingId",text(old,"bindingId"));
			input.remove("times");
			if(!old.has("timeRef")) {
				var times=(ObjectNode)old.path("times").deepCopy();
				var rules=state.path("temporal").path("seriesRules");
				String key=rules.path("published").asString("");
				if(!state.has("evidence") && !key.isBlank() && times.has(key) && !item.path("sources").isEmpty()) {
					var src=FactCommands.find(state,item.path("sources").path(0).asString());
					times.set(key,src.path("propertyValues").path(rules.path("sourceDate").asString()));
				}
				input.set("times",times);
			}
		}
		var added=SeriesRecords.change(state,input,actor);
		return change(item,revise?"修改取值":"新增时序记录","time:"+text(added,"id"),revise?old.path("value"):null,added.path("value")).put("createsEvidence",true);
	}

	private ObjectNode existing(ObjectNode item,boolean edit,String subject) {
		String record=text(item,"record");
		String[] parts=record.split(":",3);
		require(parts.length>=2,"记录标识无效");
		String id=parts[1];
		String field=item.path("field").asString("");
		var row=switch(parts[0]) {
			case "obj","attr" -> FactCommands.find(state,id);
			case "edge" -> entity("relationInstances","relationId",id);
			case "time" -> entity("temporalEntries","id",id);
			default -> throw new FactException(422,"PROVENANCE_ID","记录类型无效");
		};
		if (subject!=null) require(subject.equals(row.path("instanceId").asString("")) || subject.equals(row.path("sourceInstanceId").asString("")) ||
			subject.equals(row.path("targetInstanceId").asString("")) || subject.equals(row.path("ownerId").asString("")) ||
			subject.equals(row.path("subjectId").asString("")),"所选记录不属于该实例");
		JsonNode before;
		switch(parts[0]) {
			case "attr" -> {
				require(parts.length==3,"请指定属性");
				item.put("field",parts[2]);
				before=row.path("propertyValues").path(parts[2]);
				require(!before.isMissingNode(),"属性已移除");
				if (edit) return property(item,id);
			}
			case "edge" -> {
				before=field.isBlank()?row.path("propertyValues"):row.path("propertyValues").path(field);
				require(field.isBlank() || !before.isMissingNode(),"关系字段不存在");
				if (edit) {
					require(!field.isBlank(),"请选择要修改的字段");
					guard(item,record+":"+field,before);
					var patch=JSON.objectNode();
					patch.putObject("propertyValues").set(field,item.path("val"));
					relations.updateIn(state,catalog,id,patch,actor);
					return change(item,"修改明细",record,before,item.path("val"));
				}
			}
			case "time" -> {
				before=row.path("value");
				if (edit || "确认无误".equals(item.path("outcome").asString(""))) {
					for (var e:state.path("temporalEntries")) {
						String previous=e.path("previousId").asString("");
						require(!id.equals(previous),"当前时序版本已被更正，请核对最新版本");
						for (var input:row.path("calculation").path("inputs"))
							require(!input.asString().equals(previous),"计算输入已变动，请重新核对输入");
					}
				}
				if(edit){
					require(row.has("metricId") && !row.has("calculation"),"该记录不允许直接改写，请到原时序入口维护");
					return series(item,text(row,"ownerId"),row);
				}
			}
			default -> {
				require(!edit,"实例基本信息请按具体属性修正");
				before=row.path("displayName");
			}
		}
		return change(item,"关联依据",record,null,before);
	}

	void recheck(ObjectNode request) {
		String outcome=text(request,"outcome");
		require(List.of("确认无误","修正取值","暂无法确认").contains(outcome),"请选择核验结论");
		var note=request.path("note").asString("").strip();
		var sources=ids(request.path("sources"));
		require(docs.containsAll(sources),"核验资料已失效");
		require(!note.isBlank() || "确认无误".equals(outcome) && (!sources.isEmpty() || !request.path("loc").asString("").isBlank()),"请填写核验说明或提供依据");
		var item=pick(request,"record","field","loc","sources","val","expected","note","outcome");
		item.put("text",note.isBlank()?outcome:note);
		var result=existing(item,"修正取值".equals(outcome),null);
		result.put("kind",outcome);
		String id=text(request,"record");
		var saved=pick(item,"field","sources","loc","note","outcome");
		saved.put("id",id).put("target",text(result,"target")).put("at",text(event,"operatedAt")).put("actor",text(event,"operatedBy"));
		for (String k:List.of("before","after")) if(result.has(k)) saved.set(k,result.path(k));
		board.withArray("checks").add(saved);
		event.put("title",outcome+" · "+id);
	}
}
