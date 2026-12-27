package com.xiyuan.ontology.eventmodel;

import static com.xiyuan.ontology.eventmodel.EventJson.*;
import java.time.Instant;
import java.util.HashSet;
import java.util.HashMap;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.stereotype.Service;
import com.xiyuan.ontology.eventmodel.storage.EventModelStore;
import com.xiyuan.ontology.modeling.ModelingReadFacade;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ArrayNode;
import tools.jackson.databind.node.ObjectNode;

@Service
public class EventModelService {
	private final EventModelStore store;
	private final ModelingReadFacade models;
	private <T> T referenceRead(java.util.function.Function<ObjectNode, T> action) { return models.withReferenceRead(() -> store.read(action)); }
	private <T> T referenceWrite(java.util.function.Function<ObjectNode, T> action) { return models.withReferenceRead(() -> store.write(action)); }

	public EventModelService(EventModelStore store, ModelingReadFacade models) { this.store = store; this.models = models; }
	public String problem() { return store.problem(); }
	public ObjectNode catalog() {
		var catalog = models.ruleCatalog();
		for (String field : new String[] { "objects", "relations", "domains" }) { var current = array(); for (var value : catalog.path(field)) if (!value.path("historical").asBoolean()) current.add(value); catalog.set(field, current); }
		return catalog;
	}
	public ObjectNode list(String kind, String q) {
		return referenceRead(state -> {
			var result = object(); var items = result.putArray("items");
			for (var value : state.path("resources")) if ((kind.isBlank() || kind.equals(value.path("kind").asText())) && (q.isBlank() || (value.path("payload").path("name").asText() + value.path("payload").path("code").asText()).toLowerCase(java.util.Locale.ROOT).contains(q.toLowerCase(java.util.Locale.ROOT)))) items.add(value);
			return result.put("total", items.size());
		});
	}
	public ObjectNode bundle(String key) { var catalog = catalog(); return referenceRead(state -> decorate(find(state, key), catalog)); }
	public ObjectNode create(ObjectNode body, String key, EventIdentity.Actor actor) {
		String kind = body.path("kind").asText("");
		expect(Set.of("EVENT_TYPE", "STATE_MACHINE").contains(kind), 400, "EVT_KIND_INVALID", "定义类型无效");
		var catalog = catalog();
		return referenceWrite(state -> {
			var prior = operation(state, key, actor.subject(), hash(body)); if (prior != null) return decorate(find(state, prior.path("resourceKey").asText()), catalog);
			var resource = object().put("resourceKey", "EVT-" + UUID.randomUUID()).put("kind", kind).put("revision", 1).put("createdBy", actor.subject()).put("updatedAt", Instant.now().toString());
			resource.set("payload", body.has("payload") ? body.path("payload").deepCopy() : object());
			resource.set("cases", array()); resource.putArray("publications"); resource.putArray("reports");
			state.withArray("resources").add(resource);
			remember(state, key, actor, hash(body), object().put("resourceKey", resource.path("resourceKey").asText()));
			audit(state, actor, "CREATE", resource.path("resourceKey").asText()); return decorate(resource, catalog);
		});
	}
	public ObjectNode save(String key, String etag, ObjectNode body, EventIdentity.Actor actor) {
		expect(body.has("payload") && body.path("cases").isArray(), 400, "EVT_BODY_INVALID", "需要 payload 和 cases 数组");
		var catalog = catalog();
		return referenceWrite(state -> {
			var resource = find(state, key); revision(etag, resource.path("revision").asLong());
			if (!resource.path("publications").isEmpty()) expect(resource.path("payload").path("code").equals(body.path("payload").path("code")), 409, "EVT_CODE_IMMUTABLE", "首次发布后定义代码不可修改");
			resource.set("payload", body.path("payload").deepCopy()); resource.set("cases", body.path("cases").deepCopy());
			resource.put("revision", resource.path("revision").asLong() + 1).put("updatedAt", Instant.now().toString());
			audit(state, actor, "SAVE_DRAFT", key); return decorate(resource, catalog);
		});
	}
	public ObjectNode check(String key, String etag) {
		var catalog = catalog();
		return referenceRead(state -> {
			var resource = find(state, key);
			revision(etag, resource.path("revision").asLong());
			var report = object().put("at", Instant.now().toString()).put("reportId", UUID.randomUUID().toString());
			report.set("issues", validate(resource, catalog, state));
			return report;
		});
	}
	public ObjectNode review(String key, String etag, ObjectNode body, EventIdentity.Actor actor) {
		var catalog = catalog();
		return referenceWrite(state -> {
			var resource = find(state, key); revision(etag, resource.path("revision").asLong());
			expect(body.path("token").asText("").equals(token(resource, catalog)), 412, "EVT_REVIEW_STALE", "定义、案例或依赖已改变，请重新审阅");
			expect(!resource.path("cases").isEmpty(), 422, "EVT_CASES_REQUIRED", "请先填写正常和拒绝案例");
			resource.set("review", object().put("token", token(resource, catalog)).put("subject", actor.subject()).put("at", Instant.now().toString()).put("comment", body.path("comment").asText("已审阅业务语义与案例")));
			resource.put("revision", resource.path("revision").asLong() + 1); audit(state, actor, "REVIEW", key); return decorate(resource, catalog);
		});
	}
	public ObjectNode publish(String key, String etag, String operationKey, EventIdentity.Actor actor) {
		var catalog = catalog(); String fingerprint = hash(object().put("action", "PUBLISH").put("resourceKey", key).put("expectedRevision", etag));
		return referenceWrite(state -> {
			var prior = operation(state, operationKey, actor.subject(), fingerprint); if (prior != null) return (ObjectNode) prior;
			var resource = find(state, key); revision(etag, resource.path("revision").asLong());
			var issues = validate(resource, catalog, state);
			if (!resource.path("review").path("token").asText("").equals(token(resource, catalog))) issue(issues, "cases", "REVIEW_REQUIRED", "当前定义、案例与依赖尚未签认");
			var report = object().put("reportId", UUID.randomUUID().toString()).put("at", Instant.now().toString()); report.set("issues", issues); resource.withArray("reports").add(report);
			var result = object().put("resourceKey", key).put("state", issues.isEmpty() ? "PUBLISHED" : "REJECTED"); result.set("report", report);
			if (issues.isEmpty()) {
				var publication = object().put("revision", resource.path("publications").size() + 1).put("at", Instant.now().toString()).put("subject", actor.subject()).put("digest", token(resource, catalog));
				for (String field : new String[] { "payload", "cases", "review" }) publication.set(field, resource.path(field).deepCopy());
				publication.set("dependencies", dependencies(resource, catalog));
				resource.withArray("publications").add(publication); result.set("publication", publication);
			}
			resource.put("revision", resource.path("revision").asLong() + 1); remember(state, operationKey, actor, fingerprint, result); audit(state, actor, result.path("state").asText(), key); return result;
		});
	}
	public JsonNode operation(String key, EventIdentity.Actor actor) { return referenceRead(state -> { for (var op : state.path("operations")) if (op.path("key").asText().equals(key) && op.path("subject").asText().equals(actor.subject())) return op.path("result"); throw new EventFailure(404, "EVT_OPERATION_NOT_FOUND", "未找到该请求的结果"); }); }
	public ObjectNode remove(String key, String etag, EventIdentity.Actor actor) {
		return referenceWrite(state -> {
			var resource = find(state, key); revision(etag, resource.path("revision").asLong()); expect(resource.path("publications").isEmpty(), 409, "EVT_PUBLICATION_PROTECTED", "已发布定义保留固定历史，不可删除");
			var values = state.withArray("resources"); for (int i = 0; i < values.size(); i++) if (values.get(i).path("resourceKey").asText().equals(key)) { values.remove(i); break; }
			audit(state, actor, "DELETE_DRAFT", key); return object().put("deleted", true);
		});
	}
	private ObjectNode decorate(ObjectNode resource, ObjectNode catalog) { var result = resource.deepCopy(); result.put("reviewToken", token(resource, catalog)).put("reviewCurrent", resource.path("review").path("token").asText("").equals(token(resource, catalog))); return result; }
	private String token(ObjectNode resource, ObjectNode catalog) { var content = object(); for (String field : new String[] { "payload", "cases" }) content.set(field, resource.path(field)); content.set("dependencies", dependencies(resource, catalog)); return hash(content); }
	private ArrayNode dependencies(ObjectNode resource, ObjectNode catalog) { var result = array(); String id = resource.path("payload").path("objectTypeRef").asText(""); for (var entry : catalog.path("objects")) if (entry.path("id").asText().equals(id)) result.add(entry); return result; }
	private static ObjectNode find(ObjectNode state, String key) { for (var entry : state.path("resources")) if (entry.path("resourceKey").asText().equals(key)) return (ObjectNode) entry; throw new EventFailure(404, "EVT_NOT_FOUND", "定义不存在"); }
	private static JsonNode operation(ObjectNode state, String key, String actor, String fingerprint) {
		expect(key != null && key.matches("[A-Za-z0-9_-]{8,100}"), 400, "EVT_OPERATION_KEY_INVALID", "请求键需为8至100位字母、数字、下划线或连字符");
		for (var op : state.path("operations")) if (op.path("key").asText().equals(key) && op.path("subject").asText().equals(actor)) { expect(op.path("fingerprint").asText().equals(fingerprint), 409, "EVT_IDEMPOTENCY_CONFLICT", "相同请求键对应不同内容"); return op.path("result").deepCopy(); } return null;
	}
	private static void remember(ObjectNode state, String key, EventIdentity.Actor actor, String fingerprint, JsonNode result) { var op = object().put("key", key).put("subject", actor.subject()).put("fingerprint", fingerprint); op.set("result", result.deepCopy()); state.withArray("operations").add(op); }
	private static void audit(ObjectNode state, EventIdentity.Actor actor, String action, String key) { state.withArray("audit").add(object().put("subject", actor.subject()).put("action", action).put("resourceKey", key).put("at", Instant.now().toString())); }
	private static void issue(ArrayNode issues, String field, String code, String message) { issues.add(object().put("field", field).put("code", code).put("message", message)); }
	private ArrayNode validate(ObjectNode resource, ObjectNode catalog, ObjectNode state) {
		var issues = array(); var p = resource.path("payload");
		for (String field : new String[] { "name", "code", "description", "owner", "objectTypeRef" }) if (!p.path(field).isString() || p.path(field).asText().isBlank()) issue(issues, field, "REQUIRED", "请填写" + field);
		if (!p.path("code").asText("").matches("[A-Za-z][A-Za-z0-9_.-]{1,127}")) issue(issues, "code", "CODE_INVALID", "代码须为2至128位字母、数字、点、下划线或连字符，并以字母开头");
		for (var other : state.path("resources")) if (!other.path("resourceKey").equals(resource.path("resourceKey")) && other.path("payload").path("code").equals(p.path("code"))) issue(issues, "code", "CODE_DUPLICATE", "定义代码重复");
		JsonNode object = null; for (var candidate : catalog.path("objects")) if (candidate.path("id").asText().equals(p.path("objectTypeRef").asText())) object = candidate;
		if (object == null) issue(issues, "objectTypeRef", "OBJECT_MISSING", "主体对象类型不存在");
		Set<String> caseKinds = new HashSet<>();
		for (var c : resource.path("cases")) { caseKinds.add(c.path("kind").asText()); if (c.path("input").asText("").isBlank() || c.path("expected").asText("").isBlank()) issue(issues, "cases", "CASE_INCOMPLETE", "案例需填写输入条件与预期结果"); }
		if (!caseKinds.containsAll(Set.of("NORMAL", "REJECTED"))) issue(issues, "cases", "CASE_COVERAGE", "至少需要正常、拒绝两类业务案例");
		if (resource.path("kind").asText().equals("EVENT_TYPE")) {
			if (p.path("source").asText("").isBlank()) issue(issues, "source", "SOURCE_REQUIRED", "请说明事件的逻辑来源");
			if (!p.path("fields").isArray()) issue(issues, "fields", "FIELDS_INVALID", "载荷字段必须为数组");
			Set<String> fields = new HashSet<>();
			for (var f : p.path("fields")) {
				if (!f.path("name").asText("").matches("[A-Za-z_][A-Za-z0-9_]{0,63}") || !fields.add(f.path("name").asText())) issue(issues, "fields", "FIELD_NAME_INVALID", "字段名须合法且唯一");
				if (!Set.of("String", "Number", "Boolean", "DateTime").contains(f.path("type").asText(""))) issue(issues, "fields", "FIELD_TYPE_INVALID", "字段类型不支持");
			}
			return issues;
		}
		if (!Set.of("MANAGED", "OBSERVED").contains(p.path("mode").asText(""))) issue(issues, "mode", "MODE_INVALID", "正式状态机仅支持平台管理或来源观测");
		JsonNode attribute = null; if (object != null) for (var a : object.path("attributes")) if (a.path("id").asText().equals(p.path("attributeId").asText())) attribute = a;
		if (attribute == null || !attribute.path("dataType").asText("").equals("Enumeration") || attribute.path("cardinality").path("max").asInt(-1) != 1) issue(issues, "attributeId", "ENUM_REQUIRED", "状态属性须引用对象的单值枚举属性");
		Set<String> allowed = new HashSet<>(); if (attribute != null) for (var value : attribute.path("allowedValues")) allowed.add(value.isString() ? value.asText() : value.path("code").asText());
		Set<String> states = new HashSet<>(); int initial = 0;
		if (!p.path("states").isArray() || p.path("states").isEmpty() || p.path("states").size() > 50) issue(issues, "states", "STATES_INVALID", "请选择1至50个状态");
		Set<String> finals = new HashSet<>();
		for (var value : p.path("states")) { String code = value.path("code").asText(""); if (!states.add(code) || !allowed.contains(code)) issue(issues, "states", "STATE_INVALID", "状态须唯一且来自所选属性的枚举"); if (value.path("initial").asBoolean()) initial++; if (value.path("final").asBoolean()) finals.add(code); }
		if (initial != 1) issue(issues, "states", "INITIAL_REQUIRED", "须且仅须选择一个初始状态");
		if (p.path("dimensionCode").asText("").isBlank()) issue(issues, "dimensionCode", "DIMENSION_REQUIRED", "请填写状态维度代码");
		Set<String> transitionKeys = new HashSet<>();
		Map<String, JsonNode> paths = new HashMap<>();
		Set<String> guards = new HashSet<>();
		if (!p.path("transitions").isArray() || p.path("transitions").size() > 200) issue(issues, "transitions", "TRANSITIONS_INVALID", "转换须为数组，最多200条");
		for (var t : p.path("transitions")) {
			if (t.path("id").asText("").isBlank() || !transitionKeys.add(t.path("id").asText())) issue(issues, "transitions", "TRANSITION_ID_INVALID", "转换标识须唯一且非空");
			if (!states.contains(t.path("from").asText()) || !states.contains(t.path("to").asText()) || finals.contains(t.path("from").asText())) issue(issues, "transitions", "PATH_INVALID", "转换两端须在状态子集中，终态不允许出边");
			String trigger = t.path("triggerKind").asText("");
			if (!Set.of("REQUEST", "EVENT").contains(trigger) || t.path("triggerCode").asText("").isBlank()) issue(issues, "transitions", "TRIGGER_REQUIRED", "请配置显式触发类型与代码");
			if (p.path("mode").asText().equals("OBSERVED") && !trigger.equals("EVENT")) issue(issues, "transitions", "OBSERVED_EVENT_REQUIRED", "观测状态仅接受事件触发");
			String path = t.path("from").asText() + ":" + trigger + ":" + t.path("triggerCode").asText();
			String guard = t.path("guard").asText("");
			boolean progress = Set.of("BELOW_TARGET", "TARGET_REACHED").contains(guard);
			JsonNode prior = paths.putIfAbsent(path, t);
			if (!guards.add(path + ":" + guard) || (prior != null && (!progress || "NONE".equals(prior.path("guard").asText())
					|| !prior.path("eventRevision").equals(t.path("eventRevision"))
					|| !prior.path("eventResourceKey").equals(t.path("eventResourceKey"))
					|| !prior.path("quantityField").equals(t.path("quantityField")))))
				issue(issues, "transitions", "AMBIGUOUS_PATH", "同一触发仅可按同一事件修订和数量字段分为未达目标、达到目标两条路径");
			if (!"NONE".equals(guard) && !(progress && trigger.equals("EVENT")))
				issue(issues, "transitions", "RULE_ADAPTER_PENDING", "仅支持无额外条件或来源事件的累计量判断");
			if (trigger.equals("EVENT")) {
				JsonNode definition = null;
				for (var event : state.path("resources")) {
					if (!"EVENT_TYPE".equals(event.path("kind").asText()) || !event.path("resourceKey").equals(t.path("eventResourceKey"))) continue;
					for (var publication : event.path("publications")) {
						var payload = publication.path("payload");
						if (t.path("eventRevision").isIntegralNumber() && publication.path("revision").asLong() == t.path("eventRevision").asLong()
								&& payload.path("code").equals(t.path("triggerCode")) && payload.path("objectTypeRef").equals(p.path("objectTypeRef")))
							definition = payload;
					}
				}
				if (definition == null) issue(issues, "transitions", "EVENT_PUBLICATION_REQUIRED", "事件触发须固定引用相同主体类型的已发布事件修订");
				else if (progress && definition.path("fields").valueStream().noneMatch(f -> "Number".equals(f.path("type").asText())
						&& f.path("name").equals(t.path("quantityField"))))
					issue(issues, "transitions", "QUANTITY_FIELD_REQUIRED", "累计量判断须选择该事件修订中的数值字段");
			}
		}
		return issues;
	}
}
