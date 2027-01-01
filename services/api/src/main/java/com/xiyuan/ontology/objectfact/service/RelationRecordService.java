package com.xiyuan.ontology.objectfact.service;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import org.springframework.stereotype.Service;
import com.xiyuan.ontology.modeling.ModelingReadFacade;
import com.xiyuan.ontology.modeling.ModelPayloads;
import com.xiyuan.ontology.objectfact.api.FactException;
import com.xiyuan.ontology.objectfact.storage.FactStorage;
import com.xiyuan.ontology.objectfact.validate.FactValidator;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ArrayNode;
import tools.jackson.databind.node.JsonNodeFactory;
import tools.jackson.databind.node.ObjectNode;

/** Relation records are managed resources, but never ordinary object instances. */
@Service
public class RelationRecordService {
	private final FactStorage storage;
	private final ModelingReadFacade models;
	private final FactValidator validator = new FactValidator();
	public RelationRecordService(FactStorage storage, ModelingReadFacade models) { this.storage = storage; this.models = models; }

	public ObjectNode detail(String id) {
		return models.withReferenceRead(() -> storage.readBusiness(state -> detail(state, find(state, id), FactCatalog.load(models))));
	}
	public ObjectNode group(String groupId, int page, int pageSize) {
		if (page < 1 || pageSize < 1 || pageSize > 200) throw new FactException(400, "OF_QUERY_INVALID", "关系记录分页范围为 1..200");
		return models.withReferenceRead(() -> storage.readBusiness(state -> {
			FactCatalog catalog = FactCatalog.load(models);
			List<JsonNode> records = new ArrayList<>();
			for (JsonNode record : state.path("relationInstances")) if (groupId.equals(RelationRecords.groupId(record))) records.add(record);
			if (records.isEmpty()) throw new FactException(404, "OF_RELATION_NOT_FOUND", "关系分组不存在");
			ObjectNode result = JsonNodeFactory.instance.objectNode().put("groupId", groupId).put("total", records.size()).put("page", page).put("pageSize", pageSize).put("revision", state.path("revision").asLong());
			ArrayNode items = result.putArray("items"); long offset = (long) (page - 1) * pageSize;
			for (long i = offset; i < Math.min(offset + pageSize, records.size()); i++) items.add(detail(state, (ObjectNode) records.get((int) i), catalog));
			return result;
		}));
	}
	public ObjectNode history(String id) {
		return storage.read(state -> {
			ObjectNode result = JsonNodeFactory.instance.objectNode().put("recordId", id).put("revision", state.path("revision").asLong()); ArrayNode items = result.putArray("items");
			for (JsonNode event : state.path("records")) if (id.equals(event.path("relationRecordRef").asString())) items.add(event.deepCopy());
			return result;
		});
	}
	public synchronized ObjectNode create(JsonNode body, String actor, Long revision, String idempotencyKey) {
		checkFields(body); requireRevision(revision);
		String digest = FactCatalog.digest(body);
		return models.withReferenceRead(() -> {
			if (idempotencyKey != null && !idempotencyKey.isBlank()) {
				ObjectNode prior = storage.read(state -> {
					for (JsonNode event : state.path("records")) if (idempotencyKey.equals(event.path("idempotencyKey").asString())) {
						if (!digest.equals(event.path("requestDigest").asString())) throw new FactException(409, "OF_IDEMPOTENCY_CONFLICT", "同一幂等标识不能用于不同请求");
						return (ObjectNode) event.path("response").deepCopy();
					}
					return null;
				});
				if (prior != null) return prior;
			}
			return storage.write(revision, state -> createIn(state, FactCatalog.load(models), body, actor, idempotencyKey, digest));
		});
	}
	ObjectNode createIn(ObjectNode state, FactCatalog catalog, JsonNode body, String actor, String idempotencyKey, String digest) {
		checkFields(body);
		String ref = body.path("relationTypeRef").asString();
		JsonNode type = catalog.relations.get(ref);
		if (!body.has("customName") && !FactCatalog.active(type)) throw new FactException(422, "RELATION_NOT_FOUND", "关系类型不存在或已停用");
		ObjectNode record = JsonNodeFactory.instance.objectNode().put("relationId", next(state, "relation", "RELI-")).put("relationTypeRef", ref);
		FactPolicy.describe(record, body, catalog);
		if (type != null) record.put("relationTypeKey", type.path("elementKey").asString(ref));
		record.put("sourceInstanceId", body.path("sourceInstanceId").asString()); record.put("targetInstanceId", body.path("targetInstanceId").asString());
		for (String endpoint : List.of("sourceInstanceId", "targetInstanceId")) {
			JsonNode instance = FactCommands.find(state, record.path(endpoint).asString()); JsonNode objectType = catalog.objects.get(instance.path("objectTypeRef").asString());
			if (objectType != null && "RETIRED".equals(objectType.path("lifecycle").asString())) throw new FactException(422, "TYPE_RETIRED", "已停用类型不能新增关系记录");
		}
		record.put("sourceRef", body.path("sourceRef").asString("MANUAL"));
		if (body.has("externalRecordId")) record.set("externalRecordId", body.path("externalRecordId").deepCopy());
		RelationRecords.apply(record, body, type, true);
		TemporalEntries.apply(state, catalog, record, null, body, actor);
		state.withArray("relationInstances").add(record);
		if (state.has("evidence") && body.has("evidenceIds")) {
			EvidenceLedger.primary(state,"edge:"+record.path("relationId").asString(),body.path("evidenceIds"),body.path("locator").asString(""));
		}
		JsonNode warnings = validate(state, record, catalog);
		ObjectNode response = detail(state, record, catalog); response.set("warnings", warnings); response.put("revision", state.path("revision").asLong() + 1);
		ObjectNode event = event(state, "RELATION_RECORD_CREATE", record.path("relationId").asString(), actor); event.set("after", record.deepCopy());
		if (idempotencyKey != null && !idempotencyKey.isBlank()) { event.put("idempotencyKey", idempotencyKey); event.put("requestDigest", digest); event.set("response", response.deepCopy()); }
		return response;
	}
	public ObjectNode update(String id, JsonNode body, String actor, Long revision) {
		checkFields(body); requireRevision(revision);
		for (String field : List.of("relationTypeRef", "sourceInstanceId", "targetInstanceId", "recordId", "relationId")) if (body.has(field)) throw new FactException(400, "OF_RELATION_SCOPE_INVALID", "记录类型和端点不可原地修改");
		return models.withReferenceRead(() -> storage.write(revision, state -> updateIn(state, FactCatalog.load(models), id, body, actor)));
	}
	ObjectNode updateIn(ObjectNode state, FactCatalog catalog, String id, JsonNode body, String actor) {
		checkFields(body);
		ObjectNode record = find(state, id), before = record.deepCopy(); JsonNode type = catalog.relations.get(record.path("relationTypeRef").asString());
		if (RelationRecords.enabled(type)) RelationRecords.apply(record, body, type, false);
		else if (type == null || body.size() != 1 || body.path("temporalChanges").isEmpty())
			throw new FactException(422, "OF_RELATION_SCHEMA_REQUIRED", "请先配置关系记录结构");
		TemporalEntries.apply(state, catalog, record, before, body, actor);
		JsonNode warnings = validate(state, record, catalog);
		ObjectNode event = event(state, "RELATION_RECORD_UPDATE", id, actor); event.set("before", before); event.set("after", record.deepCopy());
		ObjectNode result = detail(state, record, catalog).put("revision", state.path("revision").asLong() + 1);
		result.set("warnings", warnings);
		return result;
	}
	public ObjectNode delete(String id, String actor, Long revision) {
		requireRevision(revision);
		return models.withReferenceRead(() -> storage.write(revision, state -> {
			ObjectNode record = find(state, id).deepCopy(); ArrayNode records = state.withArray("relationInstances");
			for (int i = 0; i < records.size(); i++) if (id.equals(records.get(i).path("relationId").asString())) { records.remove(i); break; }
			TemporalEntries.detach(state, id, actor);
			JsonNode warnings = validate(state, record, FactCatalog.load(models));
			event(state, "RELATION_RECORD_DELETE", id, actor).set("before", record);
			ObjectNode result = JsonNodeFactory.instance.objectNode().put("recordId", id).put("deleted", true).put("revision", state.path("revision").asLong() + 1);
			result.set("warnings", warnings);
			return result;
		}));
	}
	/** Bind one explicitly selected observation, preserving its identity, evidence and history. */
	public ObjectNode promote(String id, JsonNode body, String actor, Long revision) {
		requireRevision(revision);
		return models.withReferenceRead(() -> storage.write(revision, state -> {
			FactCatalog catalog = FactCatalog.load(models);
			ObjectNode record = find(state, id), before = record.deepCopy();
			if (!FactPolicy.custom(record)) throw new FactException(409, "OF_ALREADY_MODELED", "仅可提升模型外关系");
			String ref = body.path("relationTypeRef").asString("");
			JsonNode type = catalog.relations.get(ref);
			if (!FactCatalog.active(type)) throw new FactException(422, "RELATION_NOT_FOUND", "请选择已定义的有效关系");
			String source = FactCommands.find(state, record.path("sourceInstanceId").asString()).path("objectTypeRef").asString();
			String target = FactCommands.find(state, record.path("targetInstanceId").asString()).path("objectTypeRef").asString();
			if (!catalog.assignable(source, type.path("sourceType").asString()) || FactCatalog.targets(type).stream().noneMatch(t -> catalog.assignable(target, t)))
				throw new FactException(422, "RELATION_TYPE_MISMATCH", "请选择与当前两端对象类型匹配的关系");
			record.remove("customName");
			record.put("relationTypeRef", ref).put("relationTypeKey", type.path("elementKey").asString(ref));
			RelationRecords.apply(record, body, type, false);
			TemporalEntries.apply(state, catalog, record, before, body, actor);
			JsonNode warnings = validate(state, record, catalog);
			ObjectNode event = event(state, "RELATION_PROMOTE", id, actor);
			event.set("before", before); event.set("after", record.deepCopy());
			ObjectNode result = detail(state, record, catalog).put("revision", state.path("revision").asLong() + 1);
			result.set("warnings", warnings);
			return result;
		}));
	}
	private JsonNode validate(ObjectNode state, JsonNode changed, FactCatalog catalog) {
		List<FactValidator.Violation> errors = validator.relations(FactCommands.list(state.path("instances")), FactCommands.list(state.path("relationInstances")), catalog,
			Set.copyOf(List.of(changed.path("sourceInstanceId").asString(), changed.path("targetInstanceId").asString())), true);
		FactPolicy policy = FactPolicy.of(state);
		JsonNode warnings = policy.enforce(FactPolicy.relevant(errors, List.of(changed)));
		FactReview.refresh(state, catalog, Set.copyOf(List.of(changed.path("sourceInstanceId").asString(), changed.path("targetInstanceId").asString())));
		return warnings;
	}
	private ObjectNode detail(ObjectNode state, ObjectNode record, FactCatalog catalog) {
		JsonNode type = catalog.relations.get(record.path("relationTypeRef").asString()); ObjectNode result = RelationRecords.view(record, type);
		result.put("relationName", record.path("customName").asString(type == null ? record.path("relationTypeRef").asString() : type.path("name").asString())); result.put("revision", state.path("revision").asLong());
		ObjectNode references = result.putObject("referenceValues");
		if (RelationRecords.enabled(type)) for (String attribute : record.path("referenceLinks").propertyNames()) {
			ArrayNode values = references.putArray(attribute);
			for (JsonNode ref : record.path("referenceLinks").path(attribute)) for (JsonNode instance : state.path("instances")) if (ref.asString().equals(instance.path("instanceId").asString())) values.add(FactQueries.summary(instance, catalog));
		}
		return result;
	}
	private static ObjectNode find(ObjectNode state, String id) {
		for (JsonNode record : state.path("relationInstances")) if (id.equals(record.path("relationId").asString())) return (ObjectNode) record;
		throw new FactException(404, "OF_RELATION_NOT_FOUND", "关系记录不存在：" + id);
	}
	private static ObjectNode event(ObjectNode state, String kind, String id, String actor) {
		ObjectNode event = state.withArray("records").addObject().put("operationId", next(state, "operation", "OP-")).put("recordKind", kind).put("relationRecordRef", id).put("operatedBy", actor).put("operatedAt", Instant.now().toString());
		return event;
	}
	private static String next(ObjectNode state, String key, String prefix) { ObjectNode sequence = state.withObject("meta").withObject("idSequence"); long id = sequence.path(key).asLong() + 1; sequence.put(key, id); return prefix + String.format("%06d", id); }
	private static void requireRevision(Long revision) { if (revision == null) throw new FactException(400, "OF_REVISION_REQUIRED", "请携带 If-Match 事实修订号"); }
	private static void checkFields(JsonNode body) { if (!body.isObject()) throw new FactException(400, "OF_FILE_INVALID", "请求须为 JSON 对象"); if (ModelPayloads.retiredField(body) != null) throw new FactException(400, "OF_FIELD_REMOVED", "专用关系角色字段已移除"); }
}
