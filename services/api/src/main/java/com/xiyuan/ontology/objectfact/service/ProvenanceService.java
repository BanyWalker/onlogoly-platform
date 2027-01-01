package com.xiyuan.ontology.objectfact.service;

import java.util.*;
import com.xiyuan.ontology.objectfact.api.FactException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ArrayNode;
import tools.jackson.databind.node.ObjectNode;
import tools.jackson.databind.node.JsonNodeFactory;

import java.nio.file.*;
import java.io.IOException;
import java.time.Instant;
import com.xiyuan.ontology.modeling.ModelingReadFacade;
import com.xiyuan.ontology.objectfact.storage.FactStorage;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import tools.jackson.databind.json.JsonMapper;

/** One workspace revision covers drafts, evidence, decisions and all mutations to facts. */
@Service
public class ProvenanceService {
	static final JsonNodeFactory JSON = JsonNodeFactory.instance;
	private final FactStorage storage;
	private final ModelingReadFacade models;
	private final FactCommands instances;
	private final RelationRecordService relations;
	private final Path profile;
	private final Path files;
	private final JsonMapper mapper = JsonMapper.builder().build();

	public ProvenanceService(FactStorage storage, ModelingReadFacade models, FactCommands instances,
			RelationRecordService relations, @Value("${xiyuan.workspace.dir}") String dir) {
		this.storage = storage; this.models = models; this.instances = instances; this.relations = relations;
		profile = Path.of(dir, "fact-provenance.json");
		files = Path.of(dir, ".facts-store", "attachments");
	}

	static void require(boolean ok, String message) {
		if (!ok) throw new FactException(422, "PROVENANCE_INVALID", message);
	}

	static String text(JsonNode node, String key) {
		String s = node.path(key).asString("").strip();
		require(node.path(key).isString() && !s.isEmpty(), "请填写必要内容（" + key + "）");
		return s;
	}

	static ObjectNode pick(JsonNode node, String... keys) {
		ObjectNode out = JSON.objectNode();
		for (String k : keys) if (node.has(k)) out.set(k, node.path(k).deepCopy());
		return out;
	}

	static List<String> ids(JsonNode array) {
		require(array.isArray(), "请提供标识列表");
		List<String> result = new ArrayList<>();
		for (var id : array) {
			require(id.isString() && !id.asString().isBlank() && !result.contains(id.asString()), "标识为空或重复");
			result.add(id.asString());
		}
		return result;
	}

	/** Optional semantic labels and read-only upstream feed are workspace data, never compiled into the UI. */
	private ObjectNode profile() {
		if (!Files.isRegularFile(profile)) return JSON.objectNode();
		try { return (ObjectNode) mapper.readTree(Files.readAllBytes(profile)); }
		catch (IOException | RuntimeException ex) { throw new FactException(500, "PROVENANCE_PROFILE", "无法读取工作空间事实展示配置"); }
	}

	private Set<String> documents(ObjectNode state, JsonNode cfg) {
		if (state.has("evidence")) return new LinkedHashSet<>(EvidenceLedger.documents(state).propertyNames());
		Set<String> types = new HashSet<>();
		for (var t : state.path("temporal").path("seriesRules").path("types").path("sourceIds")) types.add(t.asString());
		if (cfg.has("sourceType")) types.add(cfg.path("sourceType").asString());
		Set<String> docs = new HashSet<>();
		for (var obj : state.path("instances")) if (types.contains(obj.path("objectTypeRef").asString())) docs.add(obj.path("instanceId").asString());
		return docs;
	}

	private ObjectNode inbox(JsonNode board, JsonNode cfg, Set<String> docs) {
		var leads = JSON.objectNode();
		for (var entry : cfg.path("inbox")) {
			if (!docs.containsAll(ids(entry.path("sources")))) continue;
			String key = text(entry,"id");
			leads.set(key, newLead(entry, key, "自动接收"));
		}
		for (String key : board.path("tasks").propertyNames()) leads.set(key,board.path("tasks").path(key));
		return leads;
	}

	public ObjectNode sources() { return storage.documents(); }

	public ObjectNode trace(String target) {
		require(!target.isBlank() && target.length() < 1024, "请提供业务记录标识");
		return storage.trace(target);
	}

	// A feed may supply references, but never a file, untrusted content or model attributes.
	private static String receiveSource(ObjectNode state, JsonNode source) {
		require(state.has("evidence"),"当前工作空间尚未迁移来源资料");
		var docs = EvidenceLedger.documents(state);
		var doc = EvidenceLedger.document(text(source,"name"),text(source,"url"));
		for (String key : docs.propertyNames()) if (docs.get(key).equals(doc)) return key;
		String id = "SRC-"+UUID.randomUUID();
		docs.set(id,doc);
		return id;
	}

	private static void recordEvidence(ObjectNode state,ObjectNode event) {
		if (!state.has("evidence")) return;
		for (var change : event.path("changes")) {
			String key = change.path("target").asString("");
			if (key.isBlank() ||
					"暂无法确认".equals(change.path("kind").asString(""))) continue;
			var info = pick(change,"sources","loc","field");
			if (key.startsWith("time:")) info.remove("field");
			info.put("at",event.path("operatedAt").asString()).put("operation",event.path("operationId").asString());
			if (event.has("lead")) info.set("lead",event.path("lead"));
			if (!info.has("sources")) info.putArray("sources");
			var rows = state.path("evidence").path("links").path(key);
			if (change.path("createsEvidence").asBoolean(false)) {
				require(rows.size()==1 && rows.path(0).path("sources").equals(info.path("sources")), "未能记录核验依据");
				if (info.path("loc").asString("").isBlank()) info.remove("loc");
				((ObjectNode)rows.path(0)).setAll(info);
			} else EvidenceLedger.add(state,key,info.put("role","verification"));
		}
	}

	public ObjectNode view() {
		return models.withReferenceRead(() -> storage.read(state -> {
			var cfg = profile();
			var catalog = FactCatalog.load(models);
			var out = pick(state,"revision","temporal","temporalEntries","provenance");
			var board = out.withObject("provenance");
			if (state.has("evidence")) {
				var evidence = state.path("evidence");
				out.set("documents",evidence.path("documents"));
				out.set("evidenceLinks",evidence.path("links"));
				out.set("requirements",evidence.path("requirements"));
				out.set("corrections",evidence.path("corrections"));
			}
			board.set("tasks", inbox(board,cfg,documents(state,cfg)));
			cfg.remove("inbox");
			out.set("profile",cfg);
			out.put("modelVersion",catalog.version);
			var data = out.putArray("instances");
			for (var row : state.path("instances")) data.add(pick(row,"instanceId","objectTypeRef","displayName","propertyValues","sourceRef","recordRefs","createdAt","updatedAt"));
			var links = out.putArray("relations");
			for (var row : state.path("relationInstances")) links.add(pick(row,"relationId","relationTypeRef","customName","sourceInstanceId","targetInstanceId","propertyValues","referenceLinks","recordRefs","recordRevision","sourceRef","createdAt","updatedAt"));
			var objects = out.putArray("types");
			for (var type : catalog.objects.values()) {
				var item = pick(type,"id","name","attributes","ancestorIds","identitySpec","isAbstract","lifecycle","status");
				if (SeriesIntegrity.creationDisabled(state, type.path("id").asString())) item.put("creationDisabled", true);
				objects.add(item);
			}
			var relTypes = out.putArray("relationTypes");
			for (var type : catalog.relations.values()) relTypes.add(pick(type,"id","name","sourceType","targetType","recordSchema","recordPolicy","status"));
			var events = out.putArray("events");
			for (var e : state.path("records")) if (e.path("recordKind").asString("").equals("PROVENANCE")) events.add(e);
			return out;
		}));
	}

	private ObjectNode newLead(JsonNode request, String key, String origin) {
		var row = pick(request,"title","text","loc","sources","type");
		row.put("title",text(row,"title")).put("origin",origin).put("id",key).put("closed",false);
		if (!row.has("type")) row.put("type","文字");
		if (!row.has("text")) row.put("text","");
		if (!row.has("sources")) row.putArray("sources");
		for (String k : List.of("news","names","items","created")) row.putArray(k);
		return row;
	}

	private static String docStatus(String id, JsonNode tasks, JsonNode board) {
		for (var t : tasks) for (var d : t.path("sources")) if (d.asString().equals(id)) return "已登记";
		var log = board.path("journal").path(id);
		return log.isEmpty() ? "待处理" : log.path(log.size()-1).path("state").asString();
	}

	private void sources(ObjectNode board, JsonNode request, String action, ObjectNode tasks, Set<String> docs,
			ObjectNode event, ObjectNode result) {
		boolean register = "register".equals(action), restore = "restore".equals(action);
		var selected = ids(request.path("sources"));
		require(!selected.isEmpty() && docs.containsAll(selected), "请选择现有来源资料");
		String reason = register || restore ? "" : text(request,"reason");
		String next = register ? "已登记" : restore ? "待处理" : "不予登记";
		String required = register || "reject".equals(action) ? "待处理" : "不予登记";
		if (restore || "reason".equals(action)) require(selected.size()==1,"请选择一份资料");
		String id = register ? "CL-"+UUID.randomUUID() : "";
		for (String d : selected) {
			require(required.equals(docStatus(d,tasks,board)), "资料登记状态已变化，请刷新");
			var journal = board.withObject("journal").withArray(d);
			journal.addObject().put("at",event.path("operatedAt").asString()).put("actor",event.path("operatedBy").asString())
				.put("state",next).put("action",action).put("lead",id).put("reason",reason);
		}
		if (register) {
			board.withObject("tasks").set(id,newLead(request,id,"资料登记").put("type","来源资料"));
			result.put("lead",id);
		}
		event.set("sources",request.path("sources"));
		event.put("reason",reason).put("title",register ? text(request,"title") : String.join("、",selected));
	}

	public ObjectNode submit(ObjectNode body, String actor, Long revision, boolean preview) {
		return submit(body,actor,revision,preview,null);
	}

	private ObjectNode submit(ObjectNode body, String actor, Long revision, boolean preview, ObjectNode file) {
		if (revision==null) throw new FactException(400,"OF_REVISION_REQUIRED","请携带事实修订号");
		var cfg = profile();
		return models.withReferenceRead(() -> {
			var catalog = FactCatalog.load(models);
			java.util.function.Function<ObjectNode,ObjectNode> work = state -> {
				if (revision!=state.path("revision").asLong() || (body.has("modelVersion") && body.path("modelVersion").asLong()!=catalog.version))
					throw new FactException(409,"OF_REVISION_CONFLICT","模型或事实已更新，请刷新后重新核对");
				String action = text(body,"action");
				var result = JSON.objectNode().put("revision",revision+(preview?0:1));
				if (!cfg.has("sourceType")) EvidenceLedger.initializeIfIndependent(state);
				var board = state.withObject("provenance");
				var docs = documents(state,cfg);
				var tasks = inbox(board,cfg,docs);
				var event = FactCommands.record(state,"PROVENANCE",actor).put("action",action);
				var batch = new VerificationBatch(state,catalog,instances,relations,actor,docs,event);
				switch(action) {
					case "source" -> {
						String key = receiveSource(state,body);
						result.put("source",key);
						event.put("title",text(body,"name")).putArray("sources").add(key);
					}
					case "manual", "receive" -> {
						boolean receive = "receive".equals(action);
						String id = receive ? "EXT-"+text(body,"externalId") : "CL-"+UUID.randomUUID();
						require(!tasks.has(id),"该线索已接收，请勿重复登记");
						require(!receive || id.length()<=260 && id.matches("[\\p{L}\\p{N}_.:-]+"),"外部标识格式无效");
						var task = newLead(body,id,receive?"自动接收":"手工录入");
						if (receive && body.has("documents")) {
							require(body.path("documents").isArray(), "请提供来源资料列表");
							for (var doc : body.path("documents")) {
								String key = receiveSource(state,doc);
								docs.add(key);
								task.withArray("sources").add(key);
							}
						}
						require(docs.containsAll(ids(task.path("sources"))),"来源资料不存在");
						for(String source:ids(task.path("sources"))) require(!"不予登记".equals(docStatus(source,tasks,board)),"请先恢复不予登记的资料");
						require(file!=null || !task.path("text").asString("").isBlank() || !task.path("sources").isEmpty(),"请提供原文、附件或来源资料");
						if (file!=null) task.set("file",file);
						task.put("at",event.path("operatedAt").asString());
						board.withObject("tasks").set(id,task);
						event.put("title",text(task,"title"));
						result.put("lead",id);
					}
					case "register","reject","reason","restore" -> sources(board,body,action,tasks,docs,event,result);
					case "draft","commit" -> {
						String id = text(body,"id");
						require(tasks.has(id) && !tasks.path(id).path("closed").asBoolean(false),"线索不存在或已处理");
						var task = batch.process((ObjectNode)tasks.path(id),body,"commit".equals(action));
						board.withObject("tasks").set(id,task);
						event.put("title",text(task,"title"));
						result.put("lead",id);
					}
					case "check" -> batch.recheck(body);
					default -> throw new FactException(400,"PROVENANCE_ACTION","不支持的事实管理操作");
				}
				if (result.has("lead")) event.put("lead",result.path("lead").asString());
				recordEvidence(state,event);
				if (preview) SeriesIntegrity.validate(state);
				result.set("changes",event.withArray("changes"));
				return result;
			};
			return preview ? storage.read(work) : storage.write(revision,work);
		});
	}
	private static final Map<String,String> FILE_TYPES = Map.of("image/png","图片","image/jpeg","图片","image/webp","图片","image/gif","图片","application/pdf","文档","video/mp4","视频","video/webm","视频");

	public ObjectNode upload(org.springframework.web.multipart.MultipartFile file, String title, String text, List<String> sources,
			String actor, Long revision) throws IOException {
		String type = file.getContentType();
		require(type!=null && FILE_TYPES.containsKey(type) && !file.isEmpty(), "请选择有效的 PDF、图片或视频");
		String name = Objects.toString(file.getOriginalFilename(),"附件");
		var request = JSON.objectNode().put("action","manual").put("title",title.isBlank()?name:title).put("text",text).put("type",FILE_TYPES.get(type));
		if (sources!=null) sources.forEach(request.putArray("sources")::add);
		String id = UUID.randomUUID().toString();
		var info = JSON.objectNode().put("id",id).put("name",name).put("mime",type);
		Files.createDirectories(files);
		Path target = files.resolve(id);
		try {
			try (var in = file.getInputStream()) { Files.copy(in,target); }
			return submit(request,actor,revision,false,info);
		} catch (IOException | RuntimeException e) {
			Files.deleteIfExists(target);
			throw e;
		}
	}

	public org.springframework.http.ResponseEntity<org.springframework.core.io.Resource> attachment(String id) {
		var file = storage.read(state -> state.path("provenance").path("tasks").path(id).path("file"));
		if (!file.has("id")) throw new FactException(404,"PROVENANCE_FILE","线索附件不存在");
		Path path = files.resolve(UUID.fromString(text(file,"id")).toString());
		if (!Files.isRegularFile(path)) throw new FactException(404,"PROVENANCE_FILE","原始文件不存在");
		return org.springframework.http.ResponseEntity.ok().header("X-Content-Type-Options","nosniff")
			.header("Content-Security-Policy","default-src 'none'; sandbox")
			.contentType(org.springframework.http.MediaType.parseMediaType(text(file,"mime")))
			.body(new org.springframework.core.io.FileSystemResource(path));
	}
}
