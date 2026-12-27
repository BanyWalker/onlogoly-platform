package com.xiyuan.ontology.eventmodel;

import static com.xiyuan.ontology.eventmodel.EventJson.*;
import static com.xiyuan.ontology.eventmodel.FlowEngine.*;
import java.util.*;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ArrayNode;
import tools.jackson.databind.node.ObjectNode;

/** Structural checks, reachability in both directions and executable acceptance cases. */
final class FlowChecks {
	private FlowChecks() {}

	static void shape(JsonNode definition) {
		expect(definition.isObject() && definition.toString().length() <= 524288, 422, "FLOW_SIZE", "请提供 512K 字符以内的流转定义");
		expect(!definition.has("formatVersion") || definition.path("formatVersion").isIntegralNumber() && FlowDecision.modern(definition),
				422,"FLOW_VERSION","不支持的流转格式版本");
		for (String key : FlowDecision.modern(definition) ? List.of("states","triggers","transitions","cases","variables","calculations") : List.of("states", "triggers", "transitions", "cases")) {
			var items = definition.path(key);
			expect(items.isArray() && items.size() <= 200 && items.valueStream().allMatch(JsonNode::isObject),
					422, "FLOW_FORMAT", key + " 应为至多 200 个条目的数组");
		}
		for (var t : definition.path("triggers"))
			expect(t.path("fields").isArray() && t.path("fields").size() <= 50 && t.path("fields").valueStream().allMatch(JsonNode::isObject),
					422, "FLOW_FORMAT", "触发字段应为至多 50 个条目的数组");
		for (var c : definition.path("cases"))
			expect(c.path("steps").isArray() && c.path("steps").size() <= 100 && c.path("steps").valueStream().allMatch(JsonNode::isObject),
					422, "FLOW_FORMAT", "案例步骤应为至多 100 个条目的数组");
	}

	static ObjectNode check(JsonNode model) { return check(model,true); }

	static ObjectNode check(JsonNode model,boolean cases) {
		shape(model);
		var report = object();
		var issues = report.putArray("issues");
		var results = report.putArray("results");
		if (!identifier(model, "code")) issues.add("流转代码须以字母开头，最多 64 位，可含数字、点、下划线及连字符");
		if (text(model, "name").isBlank() || text(model, "scope").isBlank() || text(model, "owner").isBlank() || text(model, "goal").isBlank())
			issues.add("请补齐名称、主体范围、负责人和业务目标");
		Set<String> states = new LinkedHashSet<>(), initial = new HashSet<>(), finals = new HashSet<>();
		for (var s : model.path("states")) {
			String code = text(s, "code");
			if (!identifier(s, "code") || !states.add(code) || text(s, "label").isBlank()) issues.add("状态需要名称和唯一英文代码 · " + code);
			if (s.path("initial").asBoolean()) initial.add(code);
			if (s.path("final").asBoolean()) finals.add(code);
		}
		if (states.size() < 2 || states.size() > 50 || initial.size() != 1 || finals.isEmpty() || !Collections.disjoint(initial, finals))
			issues.add("请设置 2 至 50 个状态、唯一初态和至少一个不同的终态");
		Map<String, Boolean> measured = new HashMap<>();
		for (var t : model.path("triggers")) {
			String code = text(t, "code"), qty = text(t, "quantityField");
			if (!identifier(t, "code") || measured.put(code, !qty.isEmpty()) != null || text(t, "name").isBlank()
					|| text(t, "source").isBlank() || !Set.of("EVENT", "REQUEST").contains(text(t, "kind")))
				issues.add("触发须配置唯一英文代码、类型、名称和来源 · " + code);
			Set<String> names = new HashSet<>();
			boolean numeric = false;
			for (var f : t.path("fields")) {
				String field = text(f, "name"), type = text(f, "type");
				if (!identifier(f, "name") || !names.add(field) || !Set.of("String", "Number", "Boolean", "DateTime").contains(type))
					issues.add(code + " 的载荷字段重复或无效 · " + field);
				if (field.equals(qty) && type.equals("Number") && f.path("required").asBoolean()) numeric = true;
				if (!text(f, "equals").isEmpty() && !(type.equals("String") || type.equals("Boolean") && Set.of("true", "false").contains(text(f, "equals"))))
					issues.add("准入值仅支持文本或布尔值 true / false · " + field);
			}
			if (!qty.isEmpty() && (!numeric || !"EVENT".equals(text(t, "kind")) || text(model, "unit").isEmpty()))
				issues.add(code + " 须从来源事件选择必填数值作为增量，并指定统一计量单位");
		}
		if (FlowDecision.modern(model)) FlowValidation.validate(model,states,finals,issues);
		else {
		for (var p:model.path("transitions")) for(String key:p.propertyNames())
			if (!Set.of("from","to","trigger","guard","effect").contains(key)) issues.add("旧格式不支持此路径字段 · "+key);
		record Path(String from, String trigger) {}
		Map<Path,Set<String>> guards = new LinkedHashMap<>();
		Set<String> unused = new TreeSet<>(measured.keySet());
		for (var t : model.path("transitions")) {
			String from = text(t, "from"), to = text(t, "to"), code = text(t, "trigger"), guard = text(t, "guard");
			String at = from + " → " + to + " · " + code;
			if (!states.contains(from) || !states.contains(to) || finals.contains(from)) issues.add("路径引用无效状态或从终态出发 · " + at);
			if (!measured.containsKey(code) || text(t, "effect").isBlank()) issues.add("请配置触发和效果 · " + at);
			if (!guards.computeIfAbsent(new Path(from, code), k -> new HashSet<>()).add(guard)) issues.add("同一状态和触发存在重叠条件 · " + at);
			unused.remove(code);
		}
		guards.forEach((path, values) -> {
			boolean progress = Boolean.TRUE.equals(measured.get(path.trigger()));
			if (!values.equals(progress ? Set.of("BELOW_TARGET", "TARGET_REACHED") : Set.of("NONE")))
				issues.add(path.from() + " · " + path.trigger() + (progress ? " 需同时配置低于目标与达到目标" : " 只能配置一条不累计路径"));
		});
		if (!unused.isEmpty()) issues.add("触发尚未配置路径 · " + String.join("、", unused));
		}
		if (issues.isEmpty()) {
			checkReachable(states, initial, model.path("transitions"), false, issues);
			checkReachable(states, finals, model.path("transitions"), true, issues);
		}
		if (issues.isEmpty() && cases) {
			if (FlowDecision.modern(model)) trial(model,report,issues,results);
			else rehearse(model, issues, results);
		}
		return report.put("passed", issues.isEmpty());
	}

	static boolean identifier(JsonNode node, String key) {
		String code = text(node, key);
		return code.matches("[A-Za-z][A-Za-z0-9._-]{0,63}") && code.equals(node.path(key).asString("")) &&
				!Set.of("constructor", "prototype", "toString", "valueOf").contains(code);
	}

	private static void checkReachable(Set<String> all, Set<String> start, JsonNode transitions, boolean reverse, ArrayNode issues) {
		var seen = new HashSet<>(start);
		boolean changed;
		do {
			changed = false;
			for (var t : transitions) if (seen.contains(text(t, reverse ? "to" : "from")))
				changed |= seen.add(text(t, reverse ? "from" : "to"));
		} while (changed);
		for (var code : all) if (!seen.contains(code)) issues.add(code + (reverse ? " 没有可到达的终态" : " 无法从初态到达"));
	}

	private static void trial(JsonNode model,ObjectNode report,ArrayNode issues,ArrayNode results) {
		var covered=new LinkedHashSet<String>();
		var negatives=new HashSet<String>();
		for(var sample:model.path("cases")) {
			String name=text(sample,"name");
			var result=results.addObject().put("name",name);
			var checks=result.putArray("checks");
			int prior=issues.size();
			if(name.isEmpty()||sample.path("steps").isEmpty()) issues.add("请填写案例名称和步骤");
			try {
				var run=start(model,sample);
				var runs=array().add(run);
				for(var step:sample.path("steps")) {
					ObjectNode input=(ObjectNode)step.deepCopy();
					input.remove(List.of("expected","state","pathId","expectedValues"));
					if(!input.has("source")) input.put("source",text(trigger(model,text(step,"trigger")),"source"));
					var actual=apply(model,run,input,runs,"trial");
					String path=text(actual,"pathId");
					if(!path.isEmpty()) covered.add(path);
					for(var b:actual.path("branches")) if("FALSE".equals(text(b,"truth"))) negatives.add(text(b,"id"));
					var expected=step.path("expectedValues");
					boolean matches=text(step,"expected").equals(text(actual,"outcome")) && text(step,"state").equals(text(run,"state"))
						&& text(step,"pathId").equals(path) && (!step.has("expectedValues") || expected.isObject());
					for(String field:expected.propertyNames()) {
						var a=run.path("values").path(field);var b=expected.path(field);
						matches &= a.isNumber()&&b.isNumber()?a.decimalValue().compareTo(b.decimalValue())==0:a.equals(b);
					}
					for(String changed:actual.path("updates").propertyNames()) if(!expected.has(changed)) {
						matches=false;issues.add(name+" 第 "+(checks.size()+1)+" 步请断言变更后的字段 · "+changed);
					}
					var row=checks.addObject().put("passed",matches).put("state",text(run,"state"));
					for(String k:List.of("pathId","outcome","branches","updates","message","emitted")) if(actual.has(k)) row.set(k,actual.path(k));
					row.set("values",run.path("values"));
					if(!matches) issues.add(name+" 第 "+checks.size()+" 步的路径、处理结果、状态或活动值不符合预期");
				}
			} catch(EventFailure ex){issues.add(name+" · "+ex.getMessage());}
			result.put("passed",prior==issues.size());
		}
		var coverage=report.putObject("coverage").put("total",model.path("transitions").size()).put("hit",covered.size());
		var missed=coverage.putArray("missed");var negative=coverage.putArray("missingNegative");
		for(var path:model.path("transitions")) {
			String id=text(path,"id");
			if(!covered.contains(id)) {missed.add(id);issues.add("未命中路径 · "+id);}
			if(!Set.of("ALWAYS","ELSE").contains(text(path.path("when"),"kind"))&&!negatives.contains(id)){
				negative.add(id);issues.add("缺少条件为假的样本 · "+id);
			}
		}
	}

	private static void rehearse(JsonNode model, ArrayNode issues, ArrayNode results) {
		boolean applied = false, rejected = false;
		for (var sample : model.path("cases")) {
			String name = text(sample, "name");
			var result = results.addObject().put("name", name);
			var checks = result.putArray("checks");
			int before = issues.size();
			if (name.isEmpty() || sample.path("steps").isEmpty()) issues.add("请填写案例名称和步骤");
			try {
				var run = start(model, sample);
				// Every case starts in isolation. Expected values never affect the submitted report.
				var runs = array().add(run);
				for (var step : sample.path("steps")) {
					ObjectNode input = (ObjectNode)step.deepCopy();
					input.remove(List.of("expected", "state", "completed"));
					if (!input.has("source")) input.put("source", text(trigger(model, text(step, "trigger")), "source"));
					var actual = apply(model, run, input, runs, "trial");
					String outcome = text(actual, "outcome");
					boolean correct = outcome.equals(text(step, "expected")) && text(run, "state").equals(text(step, "state"))
							&& (!run.has("target") || step.path("completed").isNumber()
								&& step.path("completed").decimalValue().compareTo(run.path("completed").decimalValue()) == 0);
					checks.addObject().put("passed", correct).put("outcome", outcome).put("message", text(actual, "message"))
							.put("state", text(run, "state")).put("completed", run.path("completed").asDouble());
					if (!correct) issues.add(name + " 第 " + checks.size() + " 步与预期不符");
					applied |= outcome.equals("APPLIED");
					rejected |= !Set.of("APPLIED", "DUPLICATE").contains(outcome);
				}
			} catch (EventFailure failure) { issues.add(name + " · " + failure.getMessage()); }
			result.put("passed", issues.size() == before);
		}
		if (!applied || !rejected) issues.add("验收案例须覆盖允许和拒绝两种结果");
	}
}
