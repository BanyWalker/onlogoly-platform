package com.xiyuan.ontology.functionservice;

import static com.xiyuan.ontology.functionservice.FunctionJson.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import org.springframework.stereotype.Service;
import com.xiyuan.ontology.modeling.ModelingReadFacade;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ArrayNode;
import tools.jackson.databind.node.ObjectNode;

/** Real authoring/persistence; no simulated execution or manufactured test evidence. */
@Service
public class FunctionService {
	private final FunctionStore store;
	private final ModelingReadFacade modeling;
	private static final Set<String> DRAFT_FIELDS = Set.of("name","definition","domainId","ownerId","source","changeReason","language","sourceText","inputSchemaText","outputSchemaText","effect","dependencies","capabilities","resourcePolicy");
	public FunctionService(FunctionStore store, ModelingReadFacade modeling) { this.store=store; this.modeling=modeling; }
	public String storageProblem() { return store.problem(); }
	public ObjectNode runtimeStatus() {
		ObjectNode result=object().put("implemented",false).put("ready",false).put("code","FS_SANDBOX_NOT_IMPLEMENTED").put("message","实际运行沙箱暂未实现；调试执行、正式调用及运行证据生成不可用");
		result.set("pending",JSON.valueToTree(List.of("两语言语法检查与构建","隔离执行/资源限制/取消","API/MCP能力代理","写确认/幂等/副作用回执","真实测试证据与发布启用","性能/恢复/留存验证")));
		return result;
	}
	public ObjectNode list(Map<String,String> params, boolean sourceVisible) {
		int offset=number(params.getOrDefault("offset","0"),0,Integer.MAX_VALUE), limit=number(params.getOrDefault("limit","20"),1,100);
		List<ObjectNode> values=store.list("functions").stream().filter(f->matches(f,params)).sorted(Comparator.comparing((ObjectNode f)->f.path("createdAt").asText()).thenComparing(f->f.path("id").asText()).reversed()).toList();
		ObjectNode result=object().put("total",values.size()).put("offset",offset).put("limit",limit); ArrayNode items=result.putArray("items");
		values.stream().skip(offset).limit(limit).forEach(f->{ObjectNode row=object().put("id",f.path("id").asText()).put("revision",f.path("revision").asLong()).put("lifecycle",f.path("lifecycle").asText()).put("createdAt",f.path("createdAt").asText()).put("updatedAt",f.path("updatedAt").asText()).put("releaseCount",0);for(String k:List.of("name","definition","domainId","ownerId","language","effect"))row.set(k,f.path("draft").path(k));items.add(row);});
		return result;
	}
	private boolean matches(ObjectNode f,Map<String,String> p) {
		String q=p.getOrDefault("q","").toLowerCase(Locale.ROOT); if(!(f.path("id").asText()+" "+f.path("draft").path("name").asText()).toLowerCase(Locale.ROOT).contains(q))return false;
		for(String key:List.of("language","domainId","effect"))if(!p.getOrDefault(key,"").isBlank()&&!p.get(key).equals(f.path("draft").path(key).asText()))return false;
		return p.getOrDefault("lifecycle","").isBlank()||p.get("lifecycle").equals(f.path("lifecycle").asText());
	}
	private static int number(String value,int min,int max) {try{int n=Integer.parseInt(value);if(n<min||n>max)throw new NumberFormatException();return n;}catch(NumberFormatException e){throw new FunctionFailure(400,"FS_PAGE_INVALID","分页参数超出允许范围");}}
	public ObjectNode get(String id, boolean sourceVisible) {
		ObjectNode f=required(store.get("functions",id));
		if(!sourceVisible) { ((ObjectNode)f.path("draft")).remove("sourceText"); f.set("runtime",runtimeStatus()); f.put("canViewSource",false); return f; }
		f.put("canViewSource",true);
		f.set("cases",arrayOf("cases",id));f.set("candidates",arrayOf("candidates",id));f.set("releases",array());f.set("runs",array());f.set("runtime",runtimeStatus());
		return f;
	}
	private ArrayNode arrayOf(String bucket,String id){ArrayNode result=array();store.list(bucket).stream().filter(n->n.path("functionId").asText().equals(id)).sorted(Comparator.comparing(n->n.path("createdAt").asText())).forEach(result::add);return result;}
	public ObjectNode create(ObjectNode body,FunctionIdentity.Actor actor) {
		ObjectNode draft=body.has("initialDraft")?draft(body.path("initialDraft")):object();
		return store.transact(actor.id(),"CREATE",tx->{if(tx.list("functions").size()>=100)throw new FunctionFailure(409,"FS_FUNCTION_LIMIT","每个工作空间最多100个函数");String id=id("fn_");ObjectNode f=object().put("id",id).put("revision",1).put("lifecycle","ACTIVE").put("createdAt",now()).put("updatedAt",now()).put("createdBy",actor.id());f.set("draft",draft);tx.put("functions",id,f);history(tx,f,actor.id());return f.deepCopy();});
	}
	public ObjectNode save(String id,String etag,ObjectNode payload,FunctionIdentity.Actor actor) {
		ObjectNode d=draft(payload);
		return store.transact(actor.id(),"SAVE_DRAFT",tx->{ObjectNode f=active(tx,id);revision(f,etag);f.set("draft",d);f.put("revision",f.path("revision").asLong()+1).put("updatedAt",now());tx.put("functions",id,f);history(tx,f,actor.id());return f.deepCopy();});
	}
	public ObjectNode copy(String id,String etag,FunctionIdentity.Actor actor) {
		return store.transact(actor.id(),"COPY",tx->{ObjectNode f=required(tx.get("functions",id));revision(f,etag);if(tx.list("functions").size()>=100)throw new FunctionFailure(409,"FS_FUNCTION_LIMIT","函数数量达到上限");String copyId=id("fn_");ObjectNode value=object().put("id",copyId).put("revision",1).put("lifecycle","ACTIVE").put("createdAt",now()).put("updatedAt",now()).put("createdBy",actor.id());ObjectNode d=(ObjectNode)f.path("draft").deepCopy();d.put("name",d.path("name").asText("未命名函数")+" · 副本");value.set("draft",d);tx.put("functions",copyId,value);history(tx,value,actor.id());return value;});
	}
	public ArrayNode revisions(String id) {required(store.get("functions",id));return arrayOf("revisions",id);}
	private void history(FunctionStore.Transaction tx,ObjectNode f,String actor){ObjectNode h=object().put("id",f.path("id").asText()+"-"+f.path("revision").asLong()).put("functionId",f.path("id").asText()).put("revision",f.path("revision").asLong()).put("createdAt",now()).put("actor",actor);h.set("draft",f.path("draft").deepCopy());tx.put("revisions",h.path("id").asText(),h);}
	private ObjectNode draft(JsonNode value) {
		if(!value.isObject())throw new FunctionFailure(400,"FS_DRAFT_INVALID","草稿必须为JSON对象");
		if(value.toString().getBytes(StandardCharsets.UTF_8).length>2*1024*1024 || value.path("sourceText").asText().getBytes(StandardCharsets.UTF_8).length>256*1024)throw new FunctionFailure(413,"FS_DRAFT_TOO_LARGE","草稿或源码超过大小限制");
		for(String field:value.propertyNames()) {
			if(!DRAFT_FIELDS.contains(field))throw new FunctionFailure(400,"FS_DRAFT_FIELD_INVALID","不允许的草稿字段："+field);
			JsonNode n=value.path(field);boolean valid=Set.of("dependencies","capabilities").contains(field)?n.isArray():field.equals("resourcePolicy")?n.isObject():n.isString()||n.isNull();
			if(!valid)throw new FunctionFailure(400,"FS_DRAFT_FIELD_INVALID","草稿字段类型错误："+field);
		}
		return (ObjectNode)value.deepCopy();
	}
	public ObjectNode candidate(String id,long expectedRevision,FunctionIdentity.Actor actor) {
		return store.transact(actor.id(),"CANDIDATE",tx->{ObjectNode f=active(tx,id);if(f.path("revision").asLong()!=expectedRevision)throw conflict(f);ObjectNode c=object().put("id",id("cand_")).put("functionId",id).put("draftRevision",expectedRevision).put("createdAt",now()).put("createdBy",actor.id()).put("definitionDigest",hash(f.path("draft"))).put("status","NOT_CHECKED");c.set("snapshot",f.path("draft").deepCopy());tx.put("candidates",c.path("id").asText(),c);return c;});
	}
	public ObjectNode check(String id,String candidateId,FunctionIdentity.Actor actor) {
		return store.transact(actor.id(),"STATIC_CHECK",tx->{active(tx,id);ObjectNode c=owned(tx.get("candidates",candidateId),id);JsonNode d=c.path("snapshot");ArrayNode errors=array();
			for(String field:List.of("name","definition","domainId","ownerId","source","language","effect","sourceText","inputSchemaText","outputSchemaText"))if(d.path(field).asText().isBlank())errors.add(object().put("location","/"+field).put("message","发布必填信息缺失"));
			if(!Set.of("JAVASCRIPT","PYTHON").contains(d.path("language").asText()))errors.add(object().put("location","/language").put("message","仅支持JavaScript/Python"));
			if(!Set.of("PURE","READ","WRITE").contains(d.path("effect").asText()))errors.add(object().put("location","/effect").put("message","请选择操作性质"));
			for(String field:List.of("inputSchemaText","outputSchemaText"))try{for(JsonNode e:FunctionSchema.check(parse(d.path(field).asText())))errors.add(object().put("location","/"+field+e.path("location").asText()).put("message",e.path("message").asText()));}catch(FunctionFailure e){errors.add(object().put("location","/"+field).put("message",e.getMessage()));}
			if(!d.path("dependencies").isEmpty())errors.add(object().put("location","/dependencies").put("message","批准依赖目录尚未接入"));
			if(!d.path("capabilities").isEmpty()||!d.path("effect").asText().equals("PURE"))errors.add(object().put("location","/capabilities").put("message","API/MCP可信能力代理尚未实现，不能认定清单可执行"));
			JsonNode resources=d.path("resourcePolicy");for(String key:List.of("timeoutSeconds","memoryMiB","tmpMiB"))if(resources.has(key)){JsonNode n=resources.path(key);int max=switch(key){case "timeoutSeconds"->60;case "memoryMiB"->512;default->64;};if(!n.isIntegralNumber()||n.asLong()<1||n.asLong()>max)errors.add(object().put("location","/resourcePolicy/"+key).put("message","资源配置超出范围"));}
			ObjectNode report=object().put("checkerVersion","fs-static-1").put("checkedAt",now()).put("definitionDigest",c.path("definitionDigest").asText()).put("staticStatus",errors.isEmpty()?"PASS":"FAIL").put("runtimeStatus","NOT_IMPLEMENTED").put("status","BLOCKED").put("message","仅完成元数据与契约静态检查；源码语法、构建、执行和发布证据均未验证");report.set("diagnostics",errors);c.set("report",report);c.put("status","BLOCKED");tx.put("candidates",candidateId,c);return c;});
	}
	public ObjectNode candidate(String id,String candidateId){required(store.get("functions",id));return owned(store.get("candidates",candidateId),id);}
	public ArrayNode cases(String id){required(store.get("functions",id));return arrayOf("cases",id);}
	public ObjectNode saveCase(String id,String caseId,String etag,ObjectNode body,FunctionIdentity.Actor actor) {
		if(body.toString().getBytes(StandardCharsets.UTF_8).length>512*1024)throw new FunctionFailure(413,"FS_CASE_TOO_LARGE","用例过大");
		if(body.path("name").asText().isBlank()||!Set.of("SUCCESS","EXPECTED_ERROR","BOUNDARY_PERMISSION").contains(body.path("category").asText())||!body.has("input")||!body.path("dataScope").asText().equals("ISOLATED"))throw new FunctionFailure(422,"FS_CASE_INVALID","用例需包含名称、分类、输入及ISOLATED数据范围");
		JsonNode expected=body.path("expected");if(!(expected.path("kind").asText().equals("JSON")&&expected.has("value"))&&!(expected.path("kind").asText().equals("ERROR")&&!expected.path("errorType").asText().isBlank()))throw new FunctionFailure(422,"FS_CASE_EXPECTED_INVALID","请提供预期JSON或错误类型");
		return store.transact(actor.id(),"SAVE_CASE",tx->{active(tx,id);ObjectNode value;if(caseId==null){if(tx.list("cases").stream().filter(c->c.path("functionId").asText().equals(id)).count()>=20)throw new FunctionFailure(409,"FS_CASE_LIMIT","每函数最多20个用例");value=object().put("id",id("case_")).put("functionId",id).put("revision",1).put("createdAt",now()).put("createdBy",actor.id());}else{value=owned(tx.get("cases",caseId),id);revision(value,etag);value.put("revision",value.path("revision").asLong()+1);}for(String field:List.of("name","category","input","expected","dataScope"))value.set(field,body.path(field).deepCopy());value.put("updatedAt",now());tx.put("cases",value.path("id").asText(),value);return value;});
	}
	public ObjectNode deleteCase(String id,String caseId,String etag,FunctionIdentity.Actor actor){return store.transact(actor.id(),"DELETE_CASE",tx->{active(tx,id);ObjectNode c=owned(tx.get("cases",caseId),id);revision(c,etag);tx.put("cases",caseId,null);return object().put("deleted",true);});}
	public ArrayNode references(String id) {
		required(store.get("functions",id));ArrayNode refs=array();
		try{for(JsonNode object:modeling.snapshot().path("objects"))for(JsonNode action:object.path("actions")){String serviceId=action.path("serviceId").asText();if(action.path("serviceType").asText().equals("FUNCTION")&&(serviceId.equals(id)||serviceId.startsWith(id+"@")))refs.add(object().put("type","OBJECT_ACTION").put("id",object.path("id").asText()).put("name",object.path("name").asText()));}}catch(Exception e){throw new FunctionFailure(503,"FS_REFERENCES_UNAVAILABLE","引用检查不可用，删除与归档暂时关闭");}
		return refs;
	}
	public ObjectNode archive(String id,String etag,FunctionIdentity.Actor actor){references(id);return store.transact(actor.id(),"ARCHIVE",tx->{ObjectNode f=required(tx.get("functions",id));revision(f,etag);f.put("lifecycle","ARCHIVED").put("revision",f.path("revision").asLong()+1).put("updatedAt",now());tx.put("functions",id,f);return f;});}
	public ObjectNode delete(String id,String etag,FunctionIdentity.Actor actor){ArrayNode refs=references(id);return store.transact(actor.id(),"DELETE",tx->{ObjectNode f=required(tx.get("functions",id));revision(f,etag);if(!refs.isEmpty()||tx.list("candidates").stream().anyMatch(c->c.path("functionId").asText().equals(id))||tx.list("runs").stream().anyMatch(c->c.path("functionId").asText().equals(id))||tx.list("releases").stream().anyMatch(c->c.path("functionId").asText().equals(id)))throw new FunctionFailure(409,"FS_DELETE_PROTECTED","有候选证据、发布版、运行或引用的函数仅可归档");tx.put("functions",id,null);for(String bucket:List.of("cases","revisions"))for(ObjectNode n:tx.list(bucket))if(n.path("functionId").asText().equals(id))tx.put(bucket,n.path("id").asText(),null);return object().put("deleted",true);});}
	public ObjectNode release(String id,ObjectNode body){required(store.get("functions",id));throw new FunctionFailure(409,"FS_RELEASE_GATES_BLOCKED","实际运行沙箱未实现，缺少语法/构建与同摘要三类测试证据，不能发布",runtimeStatus());}
	public ObjectNode executionUnavailable(String id){required(store.get("functions",id));throw new FunctionFailure(501,"FS_SANDBOX_NOT_IMPLEMENTED","实际运行沙箱暂未实现，未启动代码或生成运行记录",runtimeStatus());}
	private ObjectNode active(FunctionStore.Transaction tx,String id){ObjectNode f=required(tx.get("functions",id));if(!f.path("lifecycle").asText().equals("ACTIVE"))throw new FunctionFailure(409,"FS_ARCHIVED","归档函数不可编辑");return f;}
	private static ObjectNode required(ObjectNode n){if(n==null)throw new FunctionFailure(404,"FS_NOT_FOUND","函数服务资源不存在");return n;}
	private static ObjectNode owned(ObjectNode n,String id){n=required(n);if(!n.path("functionId").asText().equals(id))throw new FunctionFailure(404,"FS_NOT_FOUND","函数服务资源不存在");return n;}
	private static FunctionFailure conflict(ObjectNode f){return new FunctionFailure(409,"FS_REVISION_CONFLICT","修订冲突，本地内容未保存，请对比远端修订",f.deepCopy());}
	private static void revision(ObjectNode n,String etag){if(etag==null)throw new FunctionFailure(428,"FS_IF_MATCH_REQUIRED","修改需要If-Match修订号");if(!etag.matches("\"?[0-9]+\"?"))throw new FunctionFailure(400,"FS_IF_MATCH_INVALID","修订号格式错误");if(!etag.replace("\"","").equals(n.path("revision").asText()))throw conflict(n);}
}
