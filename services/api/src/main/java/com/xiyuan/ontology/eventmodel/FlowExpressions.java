package com.xiyuan.ontology.eventmodel;

import static com.xiyuan.ontology.eventmodel.EventJson.*;
import static com.xiyuan.ontology.eventmodel.FlowEngine.*;
import java.util.*;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ArrayNode;
import tools.jackson.databind.node.ObjectNode;
import java.math.BigDecimal;

/** Closed, typed expression language. A null value represents missing knowledge, never zero. */
final class FlowExpressions {
	record Type(String name, String unit) {
		static Type of(JsonNode field) {
			String type = text(field, "type");
			if (type.isEmpty()) type = text(field, "dataType");
			return new Type(switch (type) { case "Integer", "Decimal" -> "Number"; default -> type; }, text(field,"unit"));
		}
	}
	record Value(Type type, JsonNode data) {
		boolean missing() { return data == null || data.isNull() || data.isMissingNode(); }
		String truth() { return missing() ? "UNKNOWN" : data.asBoolean() ? "TRUE" : "FALSE"; }
	}
	static final Type BOOL = new Type("Boolean","");
	static final Type TIME = new Type("DateTime","");
	static void require(boolean ok, String reason) { expect(ok,422,"FLOW_EXPRESSION",reason); }
	static void keys(JsonNode node, String fields) {
		require(node.isObject(),"请检查条件或字段结构");
		var allowed = Arrays.asList(fields.split(" "));
		for (String key : node.propertyNames()) require(allowed.contains(key),"不支持的定义字段 · "+key);
	}
	static Value value(Type type, JsonNode data) {
		if (data != null && !data.isMissingNode() && !data.isNull()) {
			boolean valid = switch (type.name) {
				case "Number" -> data.isNumber() && Double.isFinite(data.asDouble()) &&
					BigDecimal.valueOf(data.asDouble()).compareTo(data.decimalValue())==0 && data.decimalValue().precision()<=16 && Math.abs((long)data.decimalValue().scale())<320;
				case "DateTime" -> data.isString() && time(data.asString()) != null;
				case "Boolean" -> data.isBoolean();
				case "String" -> data.isString() && !data.asString().isBlank();
				default -> false;
			};
			require(valid,"取值类型、时间或数值精度不符合要求 · "+type.name+" "+type.unit);
		}
		return new Value(type,data);
	}
	static Value bool(boolean b) { return value(BOOL,JSON.getNodeFactory().booleanNode(b)); }
	static Value number(Type type, BigDecimal n) {
		var plain=n.stripTrailingZeros();
		require(plain.scale()>-16 && plain.scale()<=16,"数值超出可安全记录的精度");
		// Keep the same numeric encoding after the JSON store is reloaded, including 40 and 1e-8.
		double encoded=plain.doubleValue();
		require(Double.isFinite(encoded) && BigDecimal.valueOf(encoded).compareTo(plain)==0,"数值超出可安全记录的精度");
		var factory=JSON.getNodeFactory();
		return value(type,plain.scale()<=0 ? factory.numberNode(plain.toBigIntegerExact()) : factory.numberNode(encoded));
	}
	static void match(Type a, Type b) { require(a.equals(b),"类型或单位不匹配 · "+a.name+" "+a.unit+" / "+b.name+" "+b.unit); }

	private final Map<String,Value> bindings = new LinkedHashMap<>();
	private final JsonNode rules;
	private final ArrayNode trace;
	FlowExpressions(JsonNode rules, ArrayNode trace) { this.rules=rules; this.trace=trace; }
	void bind(String id, Value item) { require(bindings.putIfAbsent(id,item)==null,"重复取值 · "+id); }
	Value eval(JsonNode n) { return eval(n,0); }
	private static Value literal(JsonNode n) {
		var type=Type.of(n);
		var raw=n.path("value");
		if (Set.of("Integer","Decimal").contains(text(n,"dataType")) && raw.isString()) {
			try { return number(type,new BigDecimal(raw.asString())); }
			catch (NumberFormatException invalid) { throw new EventFailure(422,"FLOW_LITERAL","数值常量无效"); }
		}
		return value(type,raw);
	}
	private Value eval(JsonNode n, int depth) {
		require(depth<20,"表达式嵌套过深");
		String kind=text(n,"kind"), op=text(n,"op");
		switch (kind) {
			case "VAR", "PARAM_REF": {
				keys(n,kind.equals("VAR")?"kind binding nodeId":"kind parameterKey nodeId");
				String id=kind.equals("VAR")?text(n,"binding"):"param."+text(n,"parameterKey");
				require(bindings.containsKey(id),"找不到输入或计算值 · "+id);
				return bindings.get(id);
			}
			case "LITERAL": {
				keys(n,"kind dataType value unit nodeId");
				require(n.hasNonNull("value"),"请填写比较值");
				return literal(n);
			}
			case "LOGICAL": {
				keys(n,"kind op args nodeId");
				JsonNode args=n.path("args");
				require(args.isArray() && !args.isEmpty() && Set.of("AND","OR","NOT").contains(op) &&
						(!op.equals("NOT") || args.size()==1),"条件组为空或组合方式不正确");
				boolean yes=false,no=false,unknown=false;
				for (var arg:args) {
					var v=eval(arg,depth+1); match(BOOL,v.type);
					if (v.missing()) unknown=true;
					else if (v.data.asBoolean()) yes=true; else no=true;
				}
				if (op.equals("AND") && no) return bool(false);
				if (op.equals("OR") && yes) return bool(true);
				return unknown ? value(BOOL,null) : bool(op.equals("NOT") ? no : yes);
			}
			case "COMPARE", "ADD", "SUBTRACT": {
				keys(n,kind.equals("COMPARE")?"kind op left right nodeId":"kind left right nodeId");
				var a=eval(n.path("left"),depth+1);
				var b=eval(n.path("right"),depth+1);
				match(a.type,b.type);
				boolean numeric=a.type.name.equals("Number"), date=a.type.equals(TIME);
				if (!kind.equals("COMPARE")) {
					boolean duration=date && kind.equals("SUBTRACT");
					require(numeric || duration,"加减需要同单位数值或两个时间相减");
					Type target=duration?new Type("Number","s"):a.type;
					if (a.missing()||b.missing()) return value(target,null);
					if (duration) {
						var d=java.time.Duration.between(time(b.data.asString()),time(a.data.asString()));
						return number(target,BigDecimal.valueOf(d.getSeconds()).add(BigDecimal.valueOf(d.getNano(),9)));
					}
					return number(target,kind.equals("ADD")?a.data.decimalValue().add(b.data.decimalValue()):a.data.decimalValue().subtract(b.data.decimalValue()));
				}
				require(Set.of("EQ","NE").contains(op) || (numeric || date) && Set.of("LT","LE","GT","GE").contains(op),"不支持该比较方式 · "+op);
				Value result=value(BOOL,null);
				if (!a.missing() && !b.missing()) {
					int c=numeric?a.data.decimalValue().compareTo(b.data.decimalValue()):
						date?time(a.data.asString()).compareTo(time(b.data.asString())):a.data.asString().compareTo(b.data.asString());
					result=bool(switch(op) {case "EQ"->c==0; case "NE"->c!=0; case "LT"->c<0; case "LE"->c<=0; case "GE"->c>=0; default->c>0;});
				}
				if (trace!=null) {
					var t=trace.addObject().put("left",text(n.path("left"),"binding")).put("right",text(n.path("right"),"binding"))
							.put("op",op).put("unit",a.type.unit).put("truth",result.truth());
					if (!a.missing()) t.set("a",a.data);
					if (!b.missing()) t.set("b",b.data);
				}
				return result;
			}
			case "RULE": return rule(n);
			default: throw new EventFailure(422,"FLOW_NODE","未支持的条件或计算 · "+kind);
		}
	}

	// Only decision rules with scalar inputs, fixed parameters and an executable AST are eligible.
	private Value rule(JsonNode n) {
		keys(n,"kind ref inputs result nodeId");
		var r=rules.path(text(n,"ref"));
		require(r.isObject(),"规则修订不存在或尚不可执行 · "+text(n,"ref"));
		var inputs=n.path("inputs");
		require(inputs.isObject() && inputs.size()==r.path("inputs").size(),"规则输入映射不完整");
		var local=new FlowExpressions(object(),trace);
		for (var f:r.path("inputs")) {
			String id=text(f,"inputKey");
			JsonNode binding=inputs.path(id);
			require(Set.of("VAR","LITERAL").contains(text(binding,"kind")),"请绑定规则输入 · "+text(f,"name"));
			Value v=eval(binding,1);
			match(Type.of(f),v.type);
			if ("Integer".equals(text(f,"dataType")) && !v.missing()) require(v.data.decimalValue().stripTrailingZeros().scale()<=0,"规则输入须为整数");
			local.bind(id,v);
		}
		String result=text(n,"result");
		require(r.path("config").path("conclusions").valueStream().anyMatch(c->result.equals(text(c,"conclusionKey"))),"请指定规则的有效结论");
		String hit=local.decision(r);
		Value test=hit==null?value(BOOL,null):bool(result.equals(hit));
		if (trace!=null) trace.addObject().put("rule",text(n,"ref")).put("name",text(r,"name")).put("expected",result)
				.put("actual",hit).put("truth",test.truth());
		return test;
	}
	private String decision(JsonNode r) {
		for (var p:r.path("parameters")) {
			require("FIXED".equals(text(p,"mode")),"不支持外部参数");
			bind("param."+text(p,"parameterKey"),literal(p));
		}
		String result=null;
		boolean unknown=false;
		for (var step:r.path("config").path("steps")) {
			var test=eval(step.path("when"));
			match(BOOL,test.type);
			if (result==null && !unknown) {
				if (test.missing()) unknown=true;
				else if (test.data.asBoolean()) result=text(step,"resultRef");
			}
		}
		return unknown?null:result==null?text(r.path("config"),"defaultRef"):result;
	}
	static ObjectNode publishedRules(JsonNode root) {
		var rules=object();
		for (var pub:root) {
				var payload=pub.path("sourcePayload");
				if (!"Decision".equals(text(payload,"category"))) continue;
				String key=text(pub,"resourceKey")+"@"+pub.path("releaseRevision").asInt();
				var r=object().put("ref",key).put("name",text(payload.path("meta"),"name"));
				r.set("inputs",payload.path("common").path("inputs"));
				r.set("parameters",payload.path("common").path("parameters"));
				r.set("config",payload.path("categoryConfig"));
				try {
					var f=new FlowExpressions(object(),null);
					for (var input:r.path("inputs")) {
						require("VALUE".equals(text(input,"kind")) && !"MANY".equals(text(input,"mode")) &&
							Set.of("Decimal","Integer","String","DateTime","Boolean").contains(text(input,"dataType")),"不支持的输入类型");
						f.bind(text(input,"inputKey"),value(Type.of(input),null));
					}
					f.decision(r);
					rules.set(key,r);
				} catch (EventFailure unsupported) { /* Keep static-only releases out of the executable catalog. */ }
			}
		return rules;
	}
}
