package com.xiyuan.ontology.eventmodel;

import static com.xiyuan.ontology.eventmodel.EventJson.*;
import static com.xiyuan.ontology.eventmodel.FlowEngine.text;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Instant;
import java.util.UUID;
import com.xiyuan.ontology.rulemodel.RuleService;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import com.xiyuan.ontology.eventmodel.storage.EventModelStore;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ObjectNode;

/** Flow activities have their own identity and history. They never bind to an object or a fact. */
@Service
public class FlowService {
	private final EventModelStore store;
	private final Path templates;
	private final RuleService rules;

	public FlowService(EventModelStore store, RuleService rules,
			@Value("${xiyuan.flow.examples:${xiyuan.default-data-dir:${user.dir}/../workspace-data}/../../ontology/model-packages/flow-examples}") String examples) {
		this.store = store;
		this.rules=rules;
		this.templates = Path.of(examples).normalize();
	}

	public ObjectNode catalog() {
		var catalog = store.read(root -> {
			var result = object();
			result.set("flows", root.withArray("flows"));
			result.set("runs", root.withArray("flowRuns"));
			return result;
		});
		var examples = catalog.putArray("examples");
		var options=catalog.putArray("rules");
		var fixed=available();
		for(var rule:fixed) {
			var view=options.addObject().put("name",text(rule,"name")).put("ref",text(rule,"ref"));
			view.set("inputs",rule.path("inputs"));
			view.set("conclusions",rule.path("config").path("conclusions"));
		}
		var warnings = catalog.putArray("warnings");
		if (Files.isDirectory(templates)) {
			try (var files = Files.list(Files.isDirectory(templates.resolve("v2")) ? templates.resolve("v2") : templates)) {
				for (var path : files.filter(p -> p.toString().endsWith(".json")).sorted().toList()) {
					try {
						var model = JSON.readTree(Files.readString(path));
						FlowChecks.shape(model);
						examples.add(model);
					} catch (IOException | RuntimeException error) { warnings.add("无法读取示例 " + path.getFileName()); }
				}
			} catch (IOException error) { warnings.add("无法读取示例目录"); }
		}
		return catalog;
	}

	private ObjectNode available() {
		return FlowExpressions.publishedRules(rules.publishedDecisions());
	}
	private ObjectNode prepare(ObjectNode model) {
		FlowChecks.shape(model);
		expect(!model.has("_rules"),422,"FLOW_RESERVED","规则快照仅由服务端生成");
		if (!FlowDecision.modern(model)) return model;
		var compiled=model.deepCopy();
		var fixed=compiled.putObject("_rules");
		var names=new java.util.HashSet<String>();
		for(var path:model.path("transitions")) collect(path.path("when"),names);
		if(!names.isEmpty()) {
			var catalog=available();
			for(String key:names) if(catalog.has(key)) fixed.set(key,catalog.path(key));
		}
		return compiled;
	}
	private static void collect(JsonNode n,java.util.Set<String> names) {
		if("RULE".equals(text(n,"kind"))) names.add(text(n,"ref"));
		for(var part:n.path("args")) collect(part,names);
		for(String key:java.util.List.of("left","right")) if(n.has(key)) collect(n.path(key),names);
	}
	public ObjectNode check(ObjectNode model) { return FlowChecks.check(prepare(model)); }

	public ObjectNode simulate(ObjectNode request) {
		expect(request.path("model").isObject() && request.path("input").isObject(),422,"FLOW_SAMPLE","缺少方案或样本");
		var model=prepare((ObjectNode)request.path("model"));
		expect(FlowDecision.modern(model),422,"FLOW_FORMAT","试算需要通用方案");
		var report=FlowChecks.check(model,false);
		expect(report.path("passed").asBoolean(),422,"FLOW_CHECK",report.path("issues").path(0).asText("请检查定义"));
		var state=text(request,"state");
		expect(model.path("states").valueStream().anyMatch(s->state.equals(text(s,"code")) && !s.path("final").asBoolean()),422,"FLOW_STATE","请选可用起始状态");
		var input=(ObjectNode)request.path("input");
		var event=FlowEngine.trigger(model,text(input,"trigger"));
		expect(!event.isNull(),422,"FLOW_TRIGGER","未找到触发");
		if(!input.has("source")) input.put("source",text(event,"source"));
		var run=FlowEngine.start(model,request).put("state",state);
		return FlowEngine.apply(model,run,input,array().add(run),"trial");
	}

	public ObjectNode save(String id, String etag, ObjectNode draft, String actor) {
		FlowChecks.shape(draft);
		expect(!draft.has("_rules"),422,"FLOW_RESERVED","不允许上传规则快照");
		expect(!text(draft, "name").isEmpty(), 422, "FLOW_NAME", "请填写流转名称");
		return store.write(root -> {
			var flows = root.withArray("flows");
			var flow = id == null ? flows.addObject().put("id", UUID.randomUUID().toString()).put("revision", 0) : find(flows, id);
			if (id != null) revision(etag, flow.path("revision").asLong());
			if (!flow.withArray("publications").isEmpty())
				expect(flow.path("draft").path("code").equals(draft.path("code")), 409, "FLOW_FIXED", "已发布的流转代码不可修改");
			if (!text(draft, "code").isEmpty()) for (var other : flows)
				expect(other == flow || !text(draft, "code").equals(text(other.path("draft"), "code")), 409, "FLOW_CODE", "流转代码已存在，请更换代码或编辑原方案");
			flow.set("draft", draft.deepCopy());
			flow.remove("review");
			return touch(flow, actor);
		});
	}

	public ObjectNode approve(String id, String etag, boolean publish, String actor) {
		return store.write(root -> {
			var flow = find(root.path("flows"), id);
			revision(etag, flow.path("revision").asLong());
			var draft = flow.path("draft");
			var compiled=prepare((ObjectNode)draft);
			var report = FlowChecks.check(compiled);
			expect(report.path("passed").asBoolean(), 422, "FLOW_CHECK", "请先通过定义检查和案例验收");
			var signature = object().put("actor", actor).put("at", Instant.now().toString()).put("digest", hash(compiled));
			if (!publish) flow.set("review", signature);
			else {
				expect(signature.path("digest").equals(flow.path("review").path("digest")), 422, "FLOW_REVIEW", "请先签认当前版本的定义和案例");
				var versions = flow.withArray("publications");
				expect(versions.isEmpty() || !versions.get(versions.size()-1).path("digest").equals(signature.path("digest")),
						409, "FLOW_UNCHANGED", "当前内容已经发布");
				signature.put("revision", versions.size()+1);
				signature.set("definition", draft.deepCopy());
				if(compiled.has("_rules")) signature.set("rules",compiled.path("_rules"));
				signature.set("review", flow.path("review").deepCopy());
				signature.set("report", report);
				versions.add(signature);
			}
			return touch(flow, actor);
		});
	}

	public ObjectNode remove(String id, String etag) {
		return store.write(root -> {
			var flows = root.withArray("flows");
			var flow = find(flows, id);
			revision(etag, flow.path("revision").asLong());
			expect(flow.path("publications").isEmpty(), 409, "FLOW_FIXED", "已发布的方案必须保留");
			for (int i = 0; i < flows.size(); i++) if (flows.get(i) == flow) { flows.remove(i); break; }
			return object().put("deleted", true);
		});
	}

	public ObjectNode start(ObjectNode input, String actor) {
		return store.write(root -> {
			String id = text(input, "id"), flowId = text(input, "flowId");
			var at = FlowEngine.time(text(input, "startedAt"));
			expect(id.matches("[A-Za-z0-9_-]{1,128}") && !text(input, "subject").isEmpty() && !text(input, "goal").isEmpty()
					&& input.path("version").isIntegralNumber() && input.path("version").canConvertToInt() && at != null, 422, "FLOW_ACTIVITY",
					"请填写活动标识（字母、数字、下划线或连字符）、主体、目标、修订和带时区的开始时间");
			var runs = root.withArray("flowRuns");
			for (var other : runs) expect(!id.equals(text(other, "id")), 409, "FLOW_EXISTS", "活动标识已存在");
			int version = input.path("version").asInt();
			var model = published(root, flowId, version);
			var run = FlowEngine.start(model, input).put("revision", 0).put("id", id).put("flowId", flowId).put("version", version)
					.put("subject", text(input, "subject")).put("goal", text(input, "goal")).put("participants", text(input, "participants"))
					.put("startedAt", at.toString()).put("lastAt", at.toString()).put("startedBy", actor).put("createdAt", Instant.now().toString());
			runs.add(run);
			return touch(run, actor);
		});
	}

	public ObjectNode register(String id, String etag, ObjectNode input, String actor,boolean preview) {
		String token=text(input,"previewToken");
		input.remove("previewToken");
		expect(!input.has("intakeOnly") || input.path("intakeOnly").isBoolean(), 422, "FLOW_RECEIPT", "收件标记需为布尔值");
		expect(!input.has("receiptSeq") || (input.path("receiptSeq").isIntegralNumber() && input.path("receiptSeq").canConvertToInt()
				&& input.path("receiptSeq").asInt() > 0), 422, "FLOW_RECEIPT", "收件序号应为正整数");
		boolean intakeOnly = input.path("intakeOnly").asBoolean(false);
		int receiptSeq = input.path("receiptSeq").asInt(0);
		input.remove("intakeOnly");
		input.remove("receiptSeq");
		java.util.function.Function<ObjectNode,ObjectNode> apply=root -> {
			var runs = root.path("flowRuns");
			var run = find(runs, id);
			var model = published(root, text(run, "flowId"), run.path("version").asInt());
			long previous=run.path("revision").asLong();
			var entry = FlowEngine.apply(model, run, input, runs, actor, intakeOnly, receiptSeq);
			var stable=entry.deepCopy();
			stable.remove("recordedAt");
			var receipt=object().put("id",id).put("actor",actor).put("revision",previous);
			receipt.set("decision",stable);
			receipt.set("input",input);
			String decisionKey=hash(receipt);
			if(preview){
				revision(etag,previous);
				return stable.put("previewToken",decisionKey);
			}
			if (!"DUPLICATE".equals(text(entry, "outcome"))) {
				// Writes use a detached candidate. A stale caller cannot append even a rejected receipt.
				revision(etag,previous);
				if(FlowDecision.modern(model)) expect(decisionKey.equals(token),412,"FLOW_PREVIEW","输入或判定已变化，请重新预演");
				touch(run, actor);
			}
			var result = object().put("outcome", text(entry, "outcome")).put("message", text(entry, "message"));
			result.set("run", run);
			return result;
		};
		return preview ? store.read(apply) : store.write(apply);
	}

	public ObjectNode resolve(String id, String etag, int seq, ObjectNode input, String actor) {
		return store.write(root -> {
			var run = find(root.path("flowRuns"), id);
			revision(etag, run.path("revision").asLong());
			var entry = run.path("entries").path(seq-1);
			expect(entry.isObject() && !java.util.Set.of("RECORDED","APPLIED","DENIED","RECEIVED").contains(text(entry, "outcome")) && !entry.has("resolution") && !text(input, "note").isEmpty(),
					422, "FLOW_NOTE", "请选择待复核记录并填写处理依据");
			((ObjectNode)entry).putObject("resolution").put("note", text(input, "note")).put("actor", actor).put("at", Instant.now().toString());
			return touch(run, actor);
		});
	}

	private static ObjectNode touch(ObjectNode item, String actor) {
		return item.put("revision", item.path("revision").asLong()+1).put("updatedBy", actor).put("updatedAt", Instant.now().toString());
	}

	private static ObjectNode find(JsonNode items, String id) {
		for (var item : items) if (id.equals(text(item, "id"))) return (ObjectNode)item;
		throw new EventFailure(404, "FLOW_MISSING", "未找到对应的流转或活动");
	}

	private static JsonNode published(ObjectNode root, String id, int version) {
		var releases = find(root.path("flows"), id).path("publications");
		expect(version > 0 && version <= releases.size(), 422, "FLOW_REVISION", "未找到指定的发布修订");
		var release=releases.path(version-1);
		var model=(ObjectNode)release.path("definition").deepCopy();
		if(release.has("rules")) model.set("_rules",release.path("rules"));
		return model;
	}
}
