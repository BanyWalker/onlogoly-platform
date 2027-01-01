package com.xiyuan.ontology.objectfact.service;

import static com.xiyuan.ontology.objectfact.service.ProvenanceService.*;
import com.xiyuan.ontology.modeling.model.*;
import com.xiyuan.ontology.modeling.storage.*;
import com.xiyuan.ontology.modeling.storage.json.JsonModelStorage;
import com.xiyuan.ontology.objectfact.storage.FactStorage;
import java.nio.file.*;
import java.time.Instant;
import java.util.*;
import org.springframework.core.io.DefaultResourceLoader;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.*;

/**
 * Offline conversion of an isolated workspace copy. Publish the copy only after verifying
 * both stores and the profile. There is deliberately no HTTP handler or automatic migration.
 */
public final class EvidenceMigration {
	private static final JsonMapper M = JsonMapper.builder().build();
	private final ObjectNode plan, profile;
	private final String type, actor, separator;
	private final Map<String,String> mapping = new LinkedHashMap<>(), codes = new HashMap<>(), urls = new HashMap<>();
	private final Set<String> removeNames = new HashSet<>(), removeKeys = new HashSet<>();
	private final Map<String,String> refs = new HashMap<>();
	private final ObjectNode requirements = JSON.objectNode();
	private final Map<String,JsonNode> signatures = new HashMap<>();

	private EvidenceMigration(ObjectNode plan, ObjectNode profile) {
		this.plan=plan; this.profile=profile;
		actor=text(plan,"actor");
		type=text(profile,"sourceType");
		separator=text(profile,"sourceSeparator");
		removeNames.add(text(profile.path("common"),"materials"));
		removeNames.add(text(profile.path("common"),"source"));
		if (plan.has("urlField")) removeNames.add(text(plan,"urlField"));
		for (var key : profile.path("relationMetadata").propertyNames())
			if (Set.of("@evidence","@location").contains(profile.path("relationMetadata").path(key).asString())) removeKeys.add(key);
	}

	public static void main(String[] args) throws Exception {
		if (args.length!=2) throw new IllegalArgumentException("Expected a staging directory and a migration manifest");
		Path dir=Path.of(args[0]).toRealPath(), cfg=dir.resolve("fact-provenance.json");
		require(Files.exists(dir.resolve(".offline-copy")) && Files.isRegularFile(dir.resolve(".store/current.json"))
			&& Files.isRegularFile(dir.resolve(".facts-store/current.json")), "仅允许转换已标记的离线副本");
		var plan=(ObjectNode)M.readTree(Path.of(args[1]).toFile());
		var tool=new EvidenceMigration(plan,(ObjectNode)M.readTree(cfg.toFile()));
		String ws=text(plan,"workspace");
		try (var models=new JsonModelStorage(dir.toString(),ws,new DefaultResourceLoader())) {
			models.initialize();
			var facts=new FactStorage(dir);
			try {
				require(facts.isAvailable() && facts.read(st -> !st.has("evidence") &&
					st.path("revision").asLong()==plan.path("revision").asLong(-1)), "事实修订已变动或资料已迁移");
				models.write(ws,session -> {
					require(session.metadata().commitVersion()==plan.path("modelVersion").asLong(-1),"建模版本不匹配");
					tool.convert(session,session.objects());
					tool.convert(session,session.relations());
					session.audit().append(new AuditEvent(UUID.randomUUID().toString(),"DETACH_EVIDENCE",ws,Instant.now(),Map.of("actor",tool.actor)));
					return null;
				});
				facts.write(plan.path("revision").asLong(),tool::convert);
				M.writerWithDefaultPrettyPrinter().writeValue(cfg.toFile(),tool.profile);
				M.writerWithDefaultPrettyPrinter().writeValue(dir.resolve("source-mapping.json").toFile(),tool.mapping);
			} finally { facts.close(); }
		}
	}

	@SuppressWarnings("unchecked")
	private static Map<String,Object> map(JsonNode v) { return M.convertValue(v,Map.class); }

	private void rename(ObjectNode item, String key) {
		if (!item.path(key).isString()) return;
		String label=item.path(key).asString();
		for (String k : plan.path("labels").propertyNames()) label=label.replace(k,plan.path("labels").path(k).asString());
		item.put(key,label);
	}

	private void convert(ModelWriteSession session, DefinitionRepository.Writable repo) {
		for (var def : repo.findAll()) {
			boolean edge=def.kind()==ModelDefinition.Kind.RELATION;
			String id=def.id();
			boolean drop=edge ? id.equals(text(plan,"support")) || id.equals(text(plan,"trail")) : id.equals(type);
			ObjectNode old=M.valueToTree(def.properties());
			var body=old.deepCopy();
			var shape=edge ? body.path("recordSchema") : body;
			if (!drop && shape.path("attributes") instanceof ArrayNode attrs) {
				for (int i=attrs.size()-1;i>=0;i--) {
					var a=attrs.get(i);
					if (edge && a.path("referenceTarget").valueStream().anyMatch(t->type.equals(t.asString()))) {
						require(a.path("referenceTarget").size()==1 && refs.putIfAbsent(id,text(a,"id"))==null,"混合资料引用需单独核对");
						require(!shape.path("identitySpec").path("attributes").valueStream().anyMatch(k->k.equals(a.path("id"))),"资料引用参与了业务标识");
						requirements.set(id,a.path("cardinality").deepCopy());
						attrs.remove(i);
					} else if (edge ? removeKeys.contains(a.path("id").asString()) : removeNames.contains(a.path("name").asString())) attrs.remove(i);
				}
			}
			if (!drop) {
				rename(body,"condition");
				for (var a : shape.path("attributes")) rename((ObjectNode)a,"valueSemantics");
				for (var c : body.path("staticConstraints")) rename((ObjectNode)c,"inputVersion");
			}
			if (edge && !drop) signatures.put(id,body.deepCopy().put("id",id));
			if (!drop && body.equals(old)) continue;
			int rev=def.revision();
			var key=def.elementKey();
			var now=Instant.now();
			if (session.revisions().findByElementKey(key).stream().noneMatch(r->r.revision()==rev))
				session.revisions().append(new RevisionRecord(key,id,rev,"SNAPSHOT_BEFORE_CHANGE","资料迁移前",actor,now,
					map(old.put("id",id).put("revision",rev)),Map.of()));
			if (drop) { repo.delete(key); continue; }
			body.put("updatedBy",actor).put("updatedAt",now.toString()).put("changeReason","资料依据由事实管理维护");
			repo.save(new ModelDefinition(key,def.kind(),id,rev+1,map(body)));
			session.revisions().append(new RevisionRecord(key,id,rev+1,"UPDATE","资料依据由事实管理维护",actor,now,
				map(body.put("id",id).put("revision",rev+1)),Map.of()));
		}
	}

	private String mapped(String id) {
		String key=mapping.get(id);
		require(key!=null,"未找到资料映射 "+id);
		return key;
	}

	private ArrayNode replace(JsonNode list) {
		var result=JSON.arrayNode();
		for (var id : list) result.add(mapped(id.asString()));
		return result;
	}

	private void register(ObjectNode state,JsonNode item) {
		var values=item.path("propertyValues");
		var fields=profile.path("sourceMap");
		var doc=EvidenceLedger.document(text(item,"displayName"),text(values,text(fields,"url")));
		String id="SRC-"+UUID.randomUUID();
		String url=text(doc,"url");
		require(urls.putIfAbsent(url,id)==null && codes.putIfAbsent(text(values,text(fields,"code")),id)==null,"资料名称或链接存在歧义");
		mapping.put(text(item,"instanceId"),id);
		EvidenceLedger.documents(state).set(id,doc);
	}

	private void supporting(ObjectNode st, String target, JsonNode values, String loc, String ref, String url) {
		var related=new LinkedHashSet<String>();
		for (var v : values) {
			String key=codes.get(v.asString().split(java.util.regex.Pattern.quote(separator),2)[0]);
			require(key!=null,"资料说明缺少可核对的映射 "+target);
			related.add(key);
		}
		if (!url.isEmpty()) {
			require(urls.containsKey(url),"来源链接未登记");
			related.add(urls.get(url));
		}
		if (ref.contains(separator)) for (String code : ref.substring(0,ref.indexOf(separator)).split(" "))
			if (codes.containsKey(code)) related.add(codes.get(code));
		for (var key : EvidenceLedger.primaryIds(st,target)) related.remove(key.asString());
		if (related.isEmpty() && (loc.isEmpty() || !EvidenceLedger.primaryIds(st,target).isEmpty())) return;
		var link=JSON.objectNode().put("role","support").put("loc",loc).put("migrated",true);
		link.set("sources", M.valueToTree(related));
		EvidenceLedger.add(st,target,link);
	}

	private void detach(ObjectNode st, JsonNode item, String key) {
		var props=(ObjectNode)item.path("propertyValues");
		var fields=profile.path("common");
		supporting(st,key,props.path(text(fields,"materials")),props.path(text(fields,"source")).asString(""),"",
				props.path(plan.path("urlField").asString("")).asString(""));
		props.remove(removeNames);
		if (item.path("binding").path("attributes") instanceof ObjectNode attrs) attrs.remove(removeNames);
	}

	private void convertEdge(ObjectNode st,ObjectNode edge) {
		String id=text(edge,"relationTypeRef"), key="edge:"+text(edge,"relationId");
		var props=edge.path("propertyValues");
		String loc="",ref=edge.path("sourceRef").asString("");
		JsonNode evidence=JSON.arrayNode();
		for (String field : removeKeys) {
			if (profile.path("relationMetadata").path(field).asString().equals("@location")) loc=props.path(field).asString("");
			else evidence=props.path(field);
		}
		if (loc.isBlank()) loc=ref;
		if (id.equals(text(plan,"trail"))) {
			st.withObject("evidence").withArray("corrections").addObject()
				.put("from",mapped(text(edge,"sourceInstanceId"))).put("to",mapped(text(edge,"targetInstanceId")))
				.put("loc",loc).put("note",props.path(text(plan,"correctionField")).asString(""));
			return;
		}
		if (id.equals(text(plan,"support"))) {
			var link=JSON.objectNode().put("role","support").put("loc",loc).put("migrated",true)
				.put("note",props.path(text(plan,"usageField")).asString(""));
			link.putArray("sources").add(mapped(text(edge,"sourceInstanceId")));
			EvidenceLedger.add(st,"obj:"+text(edge,"targetInstanceId"),link);
			return;
		}
		if (refs.containsKey(id) && edge.path("referenceLinks") instanceof ObjectNode links) {
			var sources=replace(links.path(refs.get(id)));
			if (!sources.isEmpty()) EvidenceLedger.primary(st,key,sources,loc).put("migrated",true);
			links.remove(refs.get(id));
		}
		supporting(st,key,evidence,loc,ref,"");
		if (props instanceof ObjectNode p) p.remove(removeKeys);
		edge.put("sourceRef","IMPORT");
		if (signatures.containsKey(id)) edge.put("binding",FactCatalog.relationSignature(signatures.get(id)));
		st.withArray("relationInstances").add(edge);
	}

	private ObjectNode convert(ObjectNode st) {
		EvidenceLedger.initialize(st);
		var ledger=st.withObject("evidence");
		ledger.set("requirements",requirements);
		var old=st.remove("instances");
		var instances=st.putArray("instances");
		for (var item : old) {
			if (type.equals(item.path("objectTypeRef").asString())) register(st,item);
			else instances.add(item);
		}
		require(mapping.size()==plan.path("sourceCount").asInt(-1),"资料数量发生变化");
		for (var item : instances) detach(st,item,"obj:"+text(item,"instanceId"));
		var temporal=st.withObject("temporal");
		for (var item : temporal.path("seriesDefinitions")) detach(st,item,"metric:"+text(item,"instanceId"));
		var edges=st.remove("relationInstances");
		st.putArray("relationInstances");
		for (var row : edges) convertEdge(st,(ObjectNode)row);
		for (var row : st.path("temporalEntries")) if (row.has("metricId")) {
			String key="time:"+text(row,"id");
			var e=(ObjectNode)row;
			var meta=e.remove("provenance");
			var loc=meta.path("locator").asString("");
			var link=EvidenceLedger.primary(st,key,replace(e.remove("sourceIds")),loc).put("migrated",true);
			if (meta.has("recordedAt")) e.set("recordedAt",meta.path("recordedAt"));
			if (meta.has("methodNote")) link.set("note",meta.path("methodNote"));
			supporting(st,key,meta.path("evidence"),loc,"","");
		}
		var rules=temporal.withObject("seriesRules");
		rules.remove("sourceDate");
		rules.withObject("types").remove("sourceIds");
		for (var row : temporal.path("dateMappings")) if (row.has("sourceField")) {
			((ObjectNode)row).remove(List.of("sourceField","sourceDate"));
			((ObjectNode)row).put("sharedEvidence",true);
		}
		for (var lead : profile.path("inbox")) ((ObjectNode)lead).set("sources",replace(lead.path("sources")));
		require(st.path("provenance").isEmpty(),"已有核验历史需先核对映射");
		profile.remove(List.of("sourceType","sourceMap","sourceSeparator"));
		profile.withObject("common").remove(List.of("materials","source"));
		for (String key: List.of("objectMetadata","relationMetadata")) profile.withObject(key).remove(removeKeys);
		st.remove("lastCheck");
		var event=FactCommands.record(st,"EVIDENCE_MIGRATION",actor).put("sourceCount",mapping.size())
			.put("targets",ledger.path("links").size()).put("modelVersion",plan.path("modelVersion").asLong()+1);
		return event;
	}
}
