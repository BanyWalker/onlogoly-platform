package com.xiyuan.ontology.objectfact.service;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.Set;
import org.springframework.stereotype.Service;
import com.xiyuan.ontology.eventmodel.ActivityRuntime;
import com.xiyuan.ontology.eventmodel.EventModelService;
import com.xiyuan.ontology.modeling.ModelingReadFacade;
import com.xiyuan.ontology.objectfact.api.FactException;
import com.xiyuan.ontology.objectfact.storage.FactStorage;
import com.xiyuan.ontology.objectfact.validate.FactValidator;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.JsonNodeFactory;
import tools.jackson.databind.node.ObjectNode;

/** A process, its input receipts, and the subject's state share the same fact commit. */
@Service
public class FactActivities implements ActivityRuntime {
	private final FactStorage storage;
	private final ModelingReadFacade models;
	private final EventModelService definitions;
	private final FactValidator validator = new FactValidator();

	public FactActivities(FactStorage storage, ModelingReadFacade models, EventModelService definitions) {
		this.storage = storage;
		this.models = models;
		this.definitions = definitions;
	}

	@Override public boolean isAvailable() { return storage.isAvailable(); }

	public ObjectNode list(String instanceId) {
		return storage.readBusiness(state -> {
			var result = JsonNodeFactory.instance.objectNode().put("revision", state.path("revision").asLong());
			var items = result.putArray("items");
			for (var value : state.path("activities")) {
				if (!instanceId.isBlank() && !involves(value, instanceId)) continue;
				var summary = (ObjectNode)value;
				summary.put("stepCount", summary.path("steps").size());
				summary.remove("steps");
				items.add(summary);
			}
			return result;
		});
	}

	public ObjectNode detail(String id) {
		return storage.readBusiness(state -> response(state, find(state, id), false, false));
	}

	public ObjectNode start(ObjectNode input, String actor, Long revision) {
		require(revision != null, "请携带当前事实版本 If-Match");
		String id = text(input, "activityId");
		require(id.matches("[A-Za-z0-9_-]{1,128}"), "活动标识须为 1 至 128 位字母、数字、下划线或连字符");
		String subjectId = text(input, "instanceId");
		String key = text(input, "machineKey");
		require(input.path("machineRevision").isIntegralNumber(), "请选择状态机的发布修订");
		long version = input.path("machineRevision").asLong();
		JsonNode machine = publication(definitions.list("STATE_MACHINE", "").path("items"), key, version);
		String started = instant(text(input, "occurredAt")).toString();
		return models.withReferenceRead(() -> storage.write(revision, state -> {
			var subject = FactCommands.find(state, subjectId);
			var catalog = FactCatalog.load(models);
			String name = attribute(machine, subject, catalog);
			for (var existing : state.path("activities")) {
				conflict(!id.equals(existing.path("activityId").asString()), "活动标识已存在");
				conflict(existing.path("archived").asBoolean() || !subjectId.equals(existing.path("instanceId").asString())
						|| !machine.path("attributeId").equals(existing.path("attributeId")), "该实例的状态属性已绑定活动");
			}
			var initial = machine.path("states").valueStream().filter(s -> s.path("initial").asBoolean()).findFirst().orElseThrow();
			String code = initial.path("code").asString();
			require(initial.path("final").asBoolean() || machine.path("transitions").valueStream().anyMatch(t -> code.equals(t.path("from").asString())),
					"该状态机初态没有可用的转换，请先补齐定义并发布新修订");
			var current = subject.path("propertyValues").path(name);
			conflict(current.isMissingNode() || current.isNull() || code.equals(current.asString("")), "实例当前值与状态机初态不一致");
			var activity = state.withArray("activities").addObject()
					.put("activityId", id).put("instanceId", subjectId).put("subjectName", subject.path("displayName").asString())
					.put("goal", text(input, "goal")).put("machineKey", key).put("machineRevision", version)
					.put("machineName", machine.path("name").asString()).put("attributeId", machine.path("attributeId").asString())
					.put("attributeName", name).put("state", code).put("initialState", code).put("completed", 0)
					.put("terminal", initial.path("final").asBoolean()).put("startedAt", started).put("lastOccurredAt", started)
					.put("startedBy", actor);
			boolean measures = machine.path("transitions").valueStream().anyMatch(t -> !"NONE".equals(t.path("guard").asString()));
			require(measures || !input.hasNonNull("target"), "此修订未配置累计条件，不能指定目标量");
			if (measures) activity.put("target", positive(input.path("target")));
			var participants = activity.putArray("participantIds");
			require(!input.has("participantIds") || input.path("participantIds").isArray(), "参与方应为实例标识数组");
			Set<String> seen = new HashSet<>();
			for (var ref : input.path("participantIds")) {
				require(ref.isString() && seen.add(ref.asString()), "参与方标识无效或重复");
				FactCommands.find(state, ref.asString());
				participants.add(ref.asString());
			}
			activity.putArray("steps");
			var record = FactCommands.record(state, "ACTIVITY_START", actor);
			record.put("activityId", id).put("instanceRef", subjectId).put("to", code).put("occurredAt", started);
			activity.put("startedOperationId", record.path("operationId").asString());
			update(state, activity, subject, catalog);
			return response(state, activity, true, false);
		}));
	}

	public ObjectNode register(String id, ObjectNode input, String actor, Long revision) {
		require(revision != null, "请携带当前事实版本 If-Match");
		String eventId = text(input, "eventId"), source = text(input, "source");
		String kind = input.path("triggerKind").asString("EVENT");
		require(Set.of("EVENT", "REQUEST").contains(kind), "触发类型无效");
		String code = text(input, "triggerCode");
		Instant occurred = instant(text(input, "occurredAt"));
		var resources = definitions.list("", "").path("items");
		String fingerprint = FactCatalog.digest(input);
		return models.withReferenceRead(() -> storage.writeOnce(revision, state -> {
			for (var activity : state.path("activities")) for (var step : activity.path("steps")) {
				if (!source.equals(step.path("source").asString()) || !eventId.equals(step.path("eventId").asString())) continue;
				conflict(id.equals(activity.path("activityId").asString()) && fingerprint.equals(step.path("fingerprint").asString()),
						"相同来源和事件标识已用于不同的活动或内容");
				return response(state, (ObjectNode)activity, false, true);
			}
			return null;
		}, state -> {
			var activity = find(state, id);
			conflict(!activity.path("terminal").asBoolean() && !activity.path("archived").asBoolean(), "活动已结束");
			require(!occurred.isBefore(Instant.parse(activity.path("lastOccurredAt").asString())), "发生时间不能早于上一步");
			var machine = publication(resources, activity.path("machineKey").asString(), activity.path("machineRevision").asLong());
			var subject = FactCommands.find(state, activity.path("instanceId").asString());
			var catalog = FactCatalog.load(models);
			String name = attribute(machine, subject, catalog);
			conflict(name.equals(activity.path("attributeName").asString())
					&& subject.path("propertyValues").path(name).equals(activity.path("state")), "实例状态或字段已变化，请核对模型和活动记录");
			var paths = machine.path("transitions").valueStream().filter(t -> activity.path("state").equals(t.path("from"))
					&& code.equals(t.path("triggerCode").asString()) && kind.equals(t.path("triggerKind").asString())).toList();
			require(!paths.isEmpty(), "当前状态没有此触发的合法转换");
			var first = paths.getFirst();
			var payload = input.has("payload") ? input.path("payload") : JsonNodeFactory.instance.objectNode();
			require(payload.isObject(), "载荷须为对象");
			if (kind.equals("EVENT")) {
				var event = publication(resources, first.path("eventResourceKey").asString(), first.path("eventRevision").asLong());
				require(source.equals(event.path("source").asString().strip()), "事件来源与固定发布修订不符");
				validatePayload(event, payload, input, id);
			} else {
				require("MANAGED".equals(machine.path("mode").asString()) && "REQUEST".equals(source) && payload.isEmpty(),
						"操作请求仅适用于平台管理的转换，来源为 REQUEST 且载荷为空");
			}
			BigDecimal total = activity.path("completed").decimalValue();
			String guard = "NONE";
			BigDecimal quantity = null;
			if (!"NONE".equals(first.path("guard").asString())) {
				quantity = positive(payload.path(first.path("quantityField").asString()));
				total = total.add(quantity);
				int comparison = total.compareTo(activity.path("target").decimalValue());
				require(comparison <= 0, "累计量不能超过活动目标");
				guard = comparison == 0 ? "TARGET_REACHED" : "BELOW_TARGET";
			}
			JsonNode chosen = null;
			for (var path : paths) if (guard.equals(path.path("guard").asString())) {
				require(chosen == null, "转换路径不唯一");
				chosen = path;
			}
			require(chosen != null, "累计进度没有对应的合法转换");
			String next = chosen.path("to").asString();
			var record = FactCommands.record(state, "ACTIVITY_STEP", actor);
			record.put("activityId", id).put("instanceRef", activity.path("instanceId").asString());
			var step = activity.withArray("steps").addObject().put("eventId", eventId).put("source", source)
					.put("occurredAt", occurred.toString()).put("triggerCode", code).put("triggerKind", kind)
					.put("transitionId", chosen.path("id").asString()).put("guard", guard)
					.put("from", activity.path("state").asString()).put("to", next).put("completed", total)
					.put("operationId", record.path("operationId").asString()).put("recordedAt", record.path("operatedAt").asString())
					.put("actor", actor).put("fingerprint", fingerprint);
			if (kind.equals("EVENT")) step.put("eventResourceKey", first.path("eventResourceKey").asString())
					.put("eventRevision", first.path("eventRevision").asLong());
			if (quantity != null) step.put("quantity", quantity);
			step.set("payload", payload.deepCopy());
			record.set("step", step.deepCopy());
			activity.put("completed", total).put("state", next).put("lastOccurredAt", occurred.toString())
					.put("terminal", machine.path("states").valueStream().anyMatch(s -> next.equals(s.path("code").asString()) && s.path("final").asBoolean()));
			update(state, activity, subject, catalog);
			return response(state, activity, true, false);
		}));
	}

	private void update(ObjectNode state, ObjectNode activity, ObjectNode subject, FactCatalog catalog) {
		String id = subject.path("instanceId").asString();
		subject.withObject("propertyValues").put(activity.path("attributeName").asString(), activity.path("state").asString());
		var issues = validator.properties(subject, catalog);
		issues.addAll(validator.unique(FactCommands.list(state.path("instances")), catalog, Set.of(id)));
		FactPolicy.of(state).enforce(issues);
		subject.set("businessIdentity", validator.identity(subject, catalog, new ArrayList<>()));
		subject.set("binding", catalog.binding(subject));
		subject.put("updatedAt", Instant.now().toString());
		FactReview.refresh(state, catalog, Set.of(id));
	}

	private static void validatePayload(JsonNode event, JsonNode payload, JsonNode input, String activityId) {
		Set<String> names = new HashSet<>();
		for (var field : event.path("fields")) {
			String name = field.path("name").asString();
			names.add(name);
			var value = payload.path(name);
			// Envelope fields may also be explicitly declared in an event's payload.
			if (Set.of("activityId", "eventId", "occurredAt").contains(name)) {
				String expected = "activityId".equals(name) ? activityId : input.path(name).asString();
				if (value.isMissingNode()) value = JsonNodeFactory.instance.textNode(expected);
				require(expected.equals(value.asString("")), "载荷与事件信息不一致：" + name);
			}
			if (value.isMissingNode() && !field.path("required").asBoolean()) continue;
			boolean valid = switch (field.path("type").asString()) {
				case "String" -> value.isString() && (!field.path("required").asBoolean() || !value.asString().isBlank());
				case "Number" -> value.isNumber();
				case "Boolean" -> value.isBoolean();
				case "DateTime" -> {
					if (!value.isString()) yield false;
					instant(value.asString());
					yield true;
				}
				default -> false;
			};
			require(valid, "事件字段缺失或类型不正确：" + name);
		}
		for (String name : payload.propertyNames()) require(names.contains(name), "事件修订未声明字段：" + name);
	}

	private static String attribute(JsonNode machine, JsonNode subject, FactCatalog catalog) {
		require(machine.path("objectTypeRef").equals(subject.path("objectTypeRef")), "主体实例与状态机类型不一致");
		var type = catalog.objects.get(subject.path("objectTypeRef").asString());
		require(FactCatalog.active(type) && !"RETIRED".equals(type.path("lifecycle").asString()), "主体类型不可用");
		var attr = FactCatalog.attribute(type, machine.path("attributeId").asString());
		require(attr != null && attr.path("id").equals(machine.path("attributeId")) && "Enumeration".equals(attr.path("dataType").asString())
				&& attr.path("cardinality").path("max").asInt() == 1 && attr.path("readOnlyNature").asString("").isBlank(), "状态属性须为可写的单值枚举");
		return attr.path("name").asString();
	}

	// Only immutable publications are executable, never the current draft.
	private static JsonNode publication(JsonNode resources, String key, long version) {
		for (var resource : resources) if (key.equals(resource.path("resourceKey").asString()))
			for (var publication : resource.path("publications"))
				if (publication.path("revision").asLong() == version) return publication.path("payload");
		throw new FactException(422, "OF_PUBLICATION_REQUIRED", "无法找到指定发布修订：" + key + " r" + version);
	}

	static void protectState(ObjectNode state, JsonNode subject) {
		for (var activity : state.path("activities")) {
			if (activity.path("archived").asBoolean() || !activity.path("instanceId").equals(subject.path("instanceId"))) continue;
			conflict(activity.path("state").equals(subject.path("propertyValues").path(activity.path("attributeName").asString())),
					"该状态由活动管理，请通过已发布的转换更新");
		}
	}

	static void detach(ObjectNode state, String instanceId) {
		for (var value : state.path("activities")) {
			if (value.path("archived").asBoolean() || (instanceId != null && !involves(value, instanceId))) continue;
			conflict(value.path("terminal").asBoolean(), "活动 " + value.path("activityId").asString() + " 尚在运行，不能删除或覆盖关联实例");
			if (instanceId == null || instanceId.equals(value.path("instanceId").asString())) ((ObjectNode)value).put("archived", true);
		}
	}

	private static boolean involves(JsonNode activity, String id) {
		return id.equals(activity.path("instanceId").asString())
				|| activity.path("participantIds").valueStream().anyMatch(ref -> id.equals(ref.asString()));
	}

	private static ObjectNode find(ObjectNode state, String id) {
		for (var item : state.path("activities")) if (id.equals(item.path("activityId").asString())) return (ObjectNode)item;
		throw new FactException(404, "OF_ACTIVITY_NOT_FOUND", "找不到活动：" + id);
	}

	private static ObjectNode response(JsonNode state, ObjectNode activity, boolean commit, boolean duplicate) {
		return activity.deepCopy().put("revision", state.path("revision").asLong() + (commit ? 1 : 0)).put("duplicate", duplicate);
	}

	private static Instant instant(String input) {
		try { return OffsetDateTime.parse(input).toInstant(); }
		catch (DateTimeParseException error) { throw new FactException(422, "OF_ACTIVITY_INVALID", "发生时间须包含日期、时间和时区"); }
	}
	private static BigDecimal positive(JsonNode value) {
		require(value.isNumber() && value.decimalValue().signum() > 0, "活动目标和单次增量必须为正数");
		return value.decimalValue();
	}
	private static String text(JsonNode input, String field) {
		var value = input.path(field);
		require(value.isString() && !value.asString().isBlank() && value.asString().length() <= 512, "请填写有效的 " + field);
		return value.asString().strip();
	}
	private static void require(boolean ok, String message) {
		if (!ok) throw new FactException(422, "OF_ACTIVITY_INVALID", message);
	}
	private static void conflict(boolean ok, String message) {
		if (!ok) throw new FactException(409, "OF_ACTIVITY_CONFLICT", message);
	}
}
