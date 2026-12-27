package com.xiyuan.ontology.eventmodel;

import static com.xiyuan.ontology.eventmodel.EventJson.*;
import static com.xiyuan.ontology.eventmodel.FlowEngine.*;
import java.util.*;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ArrayNode;
import tools.jackson.databind.node.ObjectNode;
import static com.xiyuan.ontology.eventmodel.FlowExpressions.*;

/** The same pure decision is used for samples, previews and the final optimistic write. */
final class FlowDecision {
	static boolean modern(JsonNode m) { return m.path("formatVersion").asInt()==2; }
	static ObjectNode initial(JsonNode m, JsonNode input) {
		require(!input.hasNonNull("target"),"请使用方案声明的活动字段");
		JsonNode supplied=input.path("values");
		require(supplied.isMissingNode()||supplied.isObject(),"活动字段应为键值对");
		var fields=m.path("variables");
		for (String k:supplied.propertyNames())
			require(fields.valueStream().anyMatch(f->text(f,"name").equals(k)),"未声明活动字段 · "+k);
		var out=object();
		for (var f:fields) {
			String k=text(f,"name");
			var v=supplied.has(k)?supplied.path(k):f.path("initial");
			require(!f.path("required").asBoolean() || (!v.isMissingNode() && !v.isNull()),"缺少活动字段 · "+k);
			if (!v.isMissingNode() && !v.isNull()) {
				checkField(f,v);
				out.set(k,v);
			}
		}
		return out;
	}
	static void checkField(JsonNode f,JsonNode v) {
		value(Type.of(f),v);
		if (f.has("options")) require(f.path("options").valueStream().anyMatch(v::equals),"不在可选值内 · "+text(f,"name"));
	}
	static FlowExpressions context(JsonNode m, String code, JsonNode before, JsonNode input, ArrayNode trace) {
		var expr=new FlowExpressions(m.path("_rules"),trace);
		for (var f:m.path("variables")) {
			String k=text(f,"name");
			expr.bind("activity."+k,value(Type.of(f),before.path(k)));
		}
		for (var f:trigger(m,code).path("fields")) {
			String k=text(f,"name");
			expr.bind("event."+k,value(Type.of(f),input.path("payload").path(k)));
		}
		for (String k:List.of("occurredAt","knownAt")) expr.bind("time."+k,value(TIME,input.path(k)));
		for (var c:m.path("calculations")) if (text(c,"trigger").isEmpty() || code.equals(text(c,"trigger"))) {
			var result=expr.eval(c.path("value"));
			match(Type.of(c),result.type());
			expr.bind("calc."+text(c,"name"),result);
		}
		return expr;
	}
	static void checkAssignments(JsonNode m,JsonNode path,FlowExpressions scope,ObjectNode updates) {
		Set<String> names=new HashSet<>();
		for(var a:path.path("assign")) {
			keys(a,"field value");
			String id=text(a,"field");
			var f=m.path("variables").valueStream().filter(field->text(field,"name").equals(id)).findFirst().orElse(null);
			require(f!=null && !f.path("locked").asBoolean() && names.add(id),"写入字段不存在、只读或重复 · "+id);
			Value v=scope.eval(a.path("value"));
			match(Type.of(f),v.type());
			if(updates!=null) {
				if(v.missing()) throw new EventFailure(422,"FLOW_UNKNOWN","缺少写入依据 · "+id);
				checkField(f,v.data());
				updates.set(id,v.data());
			}
		}
	}
	static String payloadProblem(JsonNode event, JsonNode input) {
		String issue=fieldProblem(event,input.path("payload"));
		if(!issue.isEmpty()) return issue;
		try {
			for(var f:event.path("fields")) if(input.path("payload").has(text(f,"name")))
				checkField(f,input.path("payload").path(text(f,"name")));
		} catch(EventFailure invalid) { return invalid.getMessage(); }
		return "";
	}
	static ObjectNode decide(JsonNode m,JsonNode before,JsonNode input,String state) {
		String code=text(input,"trigger");
		var event=trigger(m,code);
		var out=object().put("from",state).put("to",state);
		out.set("before",before);
		var branches=out.putArray("branches");
		String issue=payloadProblem(event,input);
		if(!issue.isEmpty()) return finish(out,"FIELD",issue);
		if(event.path("recordOnly").asBoolean()) return finish(out,"RECORDED","已登记事实，无状态变更");
		try {
			var scope=context(m,code,before,input,null);
			JsonNode hit=null,otherwise=null;
			boolean unknown=false,conflict=false;
			for(var p:m.path("transitions")) {
				if(!code.equals(text(p,"trigger")) || !state.equals(text(p,"from"))) continue;
				var condition=p.path("when");
				var row=branches.addObject().put("id",text(p,"id")).put("effect",text(p,"effect"));
				String k=text(condition,"kind");
				if ("ELSE".equals(k)) { otherwise=p;row.put("truth","SKIPPED"); continue; }
				var detail=row.putArray("tests");
				Value result="ALWAYS".equals(k)?bool(true):context(m,code,before,input,detail).eval(condition);
				match(BOOL,result.type());
				row.put("truth",result.truth());
				if(result.missing()) unknown=true;
				else if(result.data().asBoolean()) {
					conflict|=hit!=null;
					hit=p;
				}
			}
			if(branches.isEmpty()) return finish(out,"PATH","当前状态无适用路径");
			if(conflict) return finish(out,"AMBIGUOUS","多个分支同时成立，停止变更");
			if(unknown) return finish(out,"UNKNOWN","条件依据不足，暂不能确定唯一分支");
			if(hit==null && otherwise!=null) {
				hit=otherwise;
				for(var row:branches) if("SKIPPED".equals(text(row,"truth"))) ((ObjectNode)row).put("truth","TRUE");
			}
			if(hit==null) return finish(out,"UNMATCHED","所有转移条件均不成立");
			String outcome=text(hit,"result");
			if("APPLIED".equals(outcome)) {
				var updates=object();
				checkAssignments(m,hit,scope,updates);
				out.set("updates",updates);
				out.put("to",text(hit,"to"));
				if(!text(hit,"emit").isEmpty()) out.put("emitted",text(hit,"emit"));
			}
			out.put("pathId",text(hit,"id"));
			return finish(out,outcome,text(hit,"effect"));
		} catch(EventFailure failure) {
			return finish(out,"FLOW_UNKNOWN".equals(failure.code())?"UNKNOWN":"ERROR",failure.getMessage());
		}
	}
	private static ObjectNode finish(ObjectNode out,String result,String reason) {
		return out.put("outcome",result).put("message",reason);
	}
	static ObjectNode apply(JsonNode m, ObjectNode run, ObjectNode input, ObjectNode entry, java.time.Instant at) {
		var decision=decide(m,run.path("values"),input,text(run,"state"));
		entry.setAll(decision);
		if("APPLIED".equals(text(decision,"outcome"))) {
			String next=text(decision,"to");
			var values=(ObjectNode)run.path("values").deepCopy();
			values.setAll((ObjectNode)decision.path("updates"));
			run.set("values",values);
			run.put("state",next).put("lastAt",at.toString()).put("terminal",
				m.path("states").valueStream().anyMatch(s->next.equals(text(s,"code")) && s.path("final").asBoolean()));
		}
		return entry;
	}
}
