package com.xiyuan.ontology.functionservice;

import static com.xiyuan.ontology.functionservice.FunctionJson.*;
import java.util.Set;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ArrayNode;

/** Fixed JSON Schema subset; rejects unsupported keywords instead of silently accepting them. */
public final class FunctionSchema {
	private FunctionSchema() { }
	private static final Set<String> KEYS = Set.of("type","properties","required","additionalProperties","items","enum","minimum","maximum","minLength","maxLength","minItems","maxItems","title","description","examples");
	private static final Set<String> TYPES = Set.of("object","array","string","number","integer","boolean","null");
	public static ArrayNode check(JsonNode schema) { ArrayNode errors = array(); schema(schema, "", 0, errors); if(!schema.path("type").asText().equals("object")) error(errors,"/type","根类型必须为object"); return errors; }
	private static void error(ArrayNode errors, String path, String message) { errors.add(object().put("location", path).put("message", message)); }
	private static String pointer(String s) { return s.replace("~", "~0").replace("/", "~1"); }
	private static void schema(JsonNode s, String p, int depth, ArrayNode e) {
		if(!s.isObject() || depth > 8) { error(e,p,"契约必须为对象，嵌套最多8层"); return; }
		for(String k : s.propertyNames()) if(!KEYS.contains(k)) error(e,p+"/"+pointer(k),"不支持的Schema关键字");
		String type = s.path("type").asText(); if(!TYPES.contains(type)) error(e,p+"/type","必须指定支持的单一类型");
		if(s.has("properties")) { if(!s.path("properties").isObject()) error(e,p+"/properties","properties必须为对象"); else s.path("properties").properties().forEach(x -> schema(x.getValue(),p+"/properties/"+pointer(x.getKey()),depth+1,e)); }
		if(s.has("items")) schema(s.path("items"),p+"/items",depth+1,e);
		if(type.equals("array") && !s.has("items")) error(e,p+"/items","数组必须声明items");
		if(s.has("additionalProperties") && !s.path("additionalProperties").isBoolean()) error(e,p+"/additionalProperties","仅支持布尔值");
		if(s.has("required")) { if(!s.path("required").isArray()) error(e,p+"/required","required必须为数组"); else { var names = new java.util.HashSet<String>(); for(JsonNode n:s.path("required")) if(!n.isString() || !names.add(n.asText()) || !s.path("properties").has(n.asText())) error(e,p+"/required","required需为已声明且不重复的属性名"); } }
		if(s.has("enum") && (!s.path("enum").isArray() || s.path("enum").isEmpty())) error(e,p+"/enum","enum必须为非空数组");
		for(String k:Set.of("minimum","maximum")) if(s.has(k) && !s.path(k).isNumber()) error(e,p+"/"+k,"必须为数值");
		for(String k:Set.of("minLength","maxLength","minItems","maxItems")) if(s.has(k) && (!s.path(k).isIntegralNumber() || s.path(k).asLong()<0)) error(e,p+"/"+k,"必须为非负整数");
		for(String[] pair: new String[][]{{"minimum","maximum"},{"minLength","maxLength"},{"minItems","maxItems"}}) if(s.has(pair[0]) && s.has(pair[1]) && s.path(pair[0]).decimalValue().compareTo(s.path(pair[1]).decimalValue())>0) error(e,p,"最小值不得大于最大值");
	}
	public static ArrayNode validate(JsonNode schema, JsonNode value) { ArrayNode errors=array(); validate(schema,value,"",errors); return errors; }
	private static void validate(JsonNode s, JsonNode v, String p, ArrayNode e) {
		boolean matches = switch(s.path("type").asText()) { case "object" -> v.isObject(); case "array" -> v.isArray(); case "string" -> v.isString(); case "number" -> v.isNumber(); case "integer" -> v.isNumber() && v.decimalValue().stripTrailingZeros().scale()<=0; case "boolean" -> v.isBoolean(); case "null" -> v.isNull(); default -> false; };
		if(!matches) { error(e,p,"类型不符："+s.path("type").asText()); return; }
		if(s.has("enum") && s.path("enum").valueStream().noneMatch(v::equals)) error(e,p,"不在enum范围内");
		if(v.isObject()) {
			for(JsonNode n:s.path("required")) if(!v.has(n.asText())) error(e,p+"/"+pointer(n.asText()),"缺少必填字段");
			v.properties().forEach(x->{ String q=p+"/"+pointer(x.getKey()); if(s.path("properties").has(x.getKey())) validate(s.path("properties").path(x.getKey()),x.getValue(),q,e); else if(!s.path("additionalProperties").asBoolean(false)) error(e,q,"不允许额外字段"); });
		}
		if(v.isArray()) { for(int i=0;i<v.size();i++) validate(s.path("items"),v.get(i),p+"/"+i,e); bounds(s,v.size(),"minItems","maxItems",p,e); }
		if(v.isString()) bounds(s,v.asText().codePointCount(0,v.asText().length()),"minLength","maxLength",p,e);
		if(v.isNumber()) { if(s.has("minimum")&&v.decimalValue().compareTo(s.path("minimum").decimalValue())<0) error(e,p,"小于minimum"); if(s.has("maximum")&&v.decimalValue().compareTo(s.path("maximum").decimalValue())>0) error(e,p,"大于maximum"); }
	}
	private static void bounds(JsonNode s,int n,String min,String max,String p,ArrayNode e) { if(s.has(min)&&n<s.path(min).asLong())error(e,p,"小于"+min); if(s.has(max)&&n>s.path(max).asLong())error(e,p,"大于"+max); }
}
