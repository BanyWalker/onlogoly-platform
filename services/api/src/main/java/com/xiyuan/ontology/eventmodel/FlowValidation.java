package com.xiyuan.ontology.eventmodel;

import static com.xiyuan.ontology.eventmodel.EventJson.*;
import static com.xiyuan.ontology.eventmodel.FlowEngine.*;
import java.util.*;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ArrayNode;
import tools.jackson.databind.node.ObjectNode;
import static com.xiyuan.ontology.eventmodel.FlowExpressions.*;
import static com.xiyuan.ontology.eventmodel.FlowDecision.*;

final class FlowValidation {
	private static void field(JsonNode f) {
		String k=text(f,"name");
		require(FlowChecks.identifier(f,"name") && Set.of("Number","String","Boolean","DateTime").contains(text(f,"type")),"无效字段 · "+k);
		if (f.has("options")) {
			var opts=f.path("options");
			require(text(f,"type").equals("String") && opts.isArray() && !opts.isEmpty() &&
				opts.valueStream().allMatch(v->v.isString()&&!v.asString().isBlank()) && opts.valueStream().distinct().count()==opts.size(),"枚举选项为空或重复 · "+k);
		}
		require(!f.has("required") || f.path("required").isBoolean(),"必填设置须为布尔值 · "+k);
		require(!f.has("locked") || f.path("locked").isBoolean(),"只读设置须为布尔值 · "+k);
		if(f.hasNonNull("initial")) checkField(f,f.path("initial"));
	}

	static void validate(JsonNode model, Set<String> states,Set<String> finals,ArrayNode issues) {
		try {
			keys(model,"formatVersion code name dimension owner goal scope variables calculations triggers states transitions cases _rules");
			require(!text(model,"dimension").isEmpty(),"请注明本方案管理的状态维度");
			for(var s:model.path("states")) {
				keys(s,"code label initial final");
				for(String flag:List.of("initial","final")) require(!s.has(flag)||s.path(flag).isBoolean(),"初态与终态需为布尔值");
			}
			for(var f:model.path("variables")) {
				keys(f,"name label type required unit initial locked options");
				field(f);
			}
			for(var c:model.path("calculations")) {
				keys(c,"name label type unit trigger value");
				field(c);
				require(text(c,"trigger").isEmpty() || !trigger(model,text(c,"trigger")).isNull(),"计算引用的触发不存在");
			}
			for(var t:model.path("triggers")) {
				keys(t,"kind code name source fields recordOnly");
				require(!t.has("recordOnly") || t.path("recordOnly").isBoolean(),"仅登记开关不正确");
				require(!t.path("recordOnly").asBoolean() || "EVENT".equals(text(t,"kind")),"操作请求需要明确处理路径");
				for(var f:t.path("fields")) {
					keys(f,"name label type required unit equals options");
					field(f);
				}
				context(model,text(t,"code"),object(),object(),null);
			}
			for(var c:model.path("cases")) {
				keys(c,"name values steps");
				for(var s:c.path("steps")) keys(s,"trigger eventId source occurredAt knownAt evidence payload expected state expectedValues pathId");
			}
		} catch(EventFailure e){issues.add(e.getMessage());return;}
		var ids=new HashSet<String>();
		var groups=new LinkedHashMap<String,List<JsonNode>>();
		for(var p:model.path("transitions")) {
			String from=text(p,"from"), to=text(p,"to"),code=text(p,"trigger"),id=text(p,"id");
			String at=from+" · "+code+" · "+id;
			try {
				keys(p,"id trigger from to when effect result assign emit");
				require(FlowChecks.identifier(p,"id") && ids.add(id),"路径标识缺失或重复");
				require(states.contains(from) && states.contains(to) && !finals.contains(from),"无效状态或从终态出发");
				require(!trigger(model,code).isNull() && !trigger(model,code).path("recordOnly").asBoolean(),"触发不存在或仅用于登记");
				String outcome=text(p,"result");
				require(Set.of("APPLIED","RECORDED","DENIED","REVIEW").contains(outcome) && !text(p,"effect").isEmpty(),"需配置处理结果和说明");
				require(p.path("assign").isArray(),"写入项须为数组");
				require("APPLIED".equals(outcome) || from.equals(to) && p.path("assign").isEmpty() && text(p,"emit").isEmpty(),"未应用的路径不能变更状态、写入字段或产生结果事件");
				var scope=context(model,code,object(),object(),null);
				var when=p.path("when");
				String kind=text(when,"kind");
				if(Set.of("ALWAYS","ELSE").contains(kind)) keys(when,"kind");
				else match(BOOL,scope.eval(when).type());
				checkAssignments(model,p,scope,null);
				var group=groups.computeIfAbsent(from+"/"+code,k->new ArrayList<>());
				for(var other:group) {
					String prev=text(other.path("when"),"kind");
					boolean fallback=kind.equals("ELSE") ^ prev.equals("ELSE");
					require(!prev.equals("ALWAYS") && !kind.equals("ALWAYS") && (fallback || exclusive(when,other.path("when"))),
							"与路径 "+text(other,"id")+" 条件重叠或无法证明互斥，请划清范围或使用一个兜底分支");
				}
				group.add(p);
			} catch(EventFailure e){ issues.add(at+" · "+e.getMessage()); }
		}
		for(var g:groups.values()) if(g.size()==1 && "ELSE".equals(text(g.getFirst().path("when"),"kind"))) issues.add("兜底分支需要至少一个条件分支");
	}

	// Conservative proof of disjointness. Unproven intersections are never resolved by array order.
	private static boolean exclusive(JsonNode a,JsonNode b) {
		if("LOGICAL".equals(text(a,"kind"))) {
			var args=a.path("args");
			return switch(text(a,"op")) {
				case "AND" -> args.valueStream().anyMatch(x->exclusive(x,b));
				case "OR" -> args.valueStream().allMatch(x->exclusive(x,b));
				default -> equivalent(args.path(0),b);
			};
		}
		if("LOGICAL".equals(text(b,"kind"))) return exclusive(b,a);
		if("RULE".equals(text(a,"kind")) && "RULE".equals(text(b,"kind")))
			return a.path("ref").equals(b.path("ref")) && a.path("inputs").equals(b.path("inputs")) && !a.path("result").equals(b.path("result"));
		if(!"COMPARE".equals(text(a,"kind"))||!"COMPARE".equals(text(b,"kind"))) return false;
		var x=a.path("right");var y=b.path("right");
		int left=mask(text(a,"op")),right=mask(text(b,"op"));
		if(!equivalent(a.path("left"),b.path("left"))) {
			return equivalent(a.path("left"),y) && equivalent(x,b.path("left")) && (left & ((right&2)|((right&4)>>2)|((right&1)<<2)))==0;
		}
		if(equivalent(x,y)) return (left & right)==0;
		if(!"LITERAL".equals(text(x,"kind")) || !"LITERAL".equals(text(y,"kind"))) return false;
		JsonNode u=x.path("value"),v=y.path("value");
		if(!u.isNumber() && !Type.of(x).equals(TIME)) return left==2 && right==2 && !u.equals(v);
		int cmp=u.isNumber()?u.decimalValue().compareTo(v.decimalValue()):time(u.asString()).compareTo(time(v.asString()));
		return cmp==0?(left&right)==0:cmp<0?(left&4)==0&&(right&1)==0:(right&4)==0&&(left&1)==0;
	}
	private static int mask(String op) {
		return switch(op){ case "LT"->1;case "EQ"->2;case "LE"->3;case "GT"->4;case "NE"->5;case "GE"->6;default->7; };
	}
	private static boolean equivalent(JsonNode a,JsonNode b) {
		return a.equals(b) || "VAR".equals(text(a,"kind")) && a.path("kind").equals(b.path("kind")) && a.path("binding").equals(b.path("binding"));
	}
}
