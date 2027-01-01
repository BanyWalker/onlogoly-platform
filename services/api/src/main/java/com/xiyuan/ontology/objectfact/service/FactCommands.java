package com.xiyuan.ontology.objectfact.service;

import java.time.Instant;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import com.xiyuan.ontology.modeling.ModelingReadFacade;
import com.xiyuan.ontology.modeling.ModelPayloads;
import com.xiyuan.ontology.objectfact.api.FactException;
import com.xiyuan.ontology.objectfact.storage.FactStorage;
import com.xiyuan.ontology.objectfact.validate.FactValidator;
import com.xiyuan.ontology.objectfact.validate.FactValidator.Violation;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ArrayNode;
import tools.jackson.databind.node.JsonNodeFactory;
import tools.jackson.databind.node.ObjectNode;

@Service
public class FactCommands {
	private final FactStorage storage;
	private final ModelingReadFacade models;
	private final FactValidator validator = new FactValidator();
	private final int maxImport;

	public FactCommands(FactStorage storage, ModelingReadFacade models,
			@Value("${xiyuan.objectfact.import.max-instances:5000}") int maxImport) {
		this.storage = storage; this.models = models; this.maxImport = maxImport;
	}

	public ObjectNode importTopology(JsonNode body, String actor, Long revision) {
		rejectRetiredFields(body);
		TemporalCatalog.require(!body.has("temporal") && !body.has("temporalEntries"), "含时序版本的整包请使用完整拓扑恢复");
		for (JsonNode input : body.path("instances")) rejectRetiredFields(input);
		FactCatalog inputCatalog = FactCatalog.load(models);
		for (JsonNode input : body.path("relations")) rejectRelationFields(input, inputCatalog);
		List<Violation> structure = structure(body);
		ObjectNode response = write(revision, state -> {
			FactCatalog catalog = FactCatalog.load(models);
			ObjectNode candidate = state.deepCopy();
			List<Violation> errors = new ArrayList<>(structure);
			List<Violation> warnings = new ArrayList<>();
			int linkCount = 0;
			Map<String, String> keys = new HashMap<>();
			List<JsonNode> added = new ArrayList<>(), relations = new ArrayList<>();
			Set<String> affected = new HashSet<>();
			Set<String> instanceIds = new HashSet<>(), relationIds = new HashSet<>();
			state.path("instances").forEach(value -> instanceIds.add(value.path("instanceId").asString()));
			state.path("relationInstances").forEach(value -> relationIds.add(value.path("relationId").asString()));
			String batchId = next(state, "batch", "BATCH-");
			if (errors.isEmpty()) {
				for (JsonNode input : body.path("instances")) {
					ObjectNode instance = instance(candidate, input.path("objectTypeRef").asString(), input.path("displayName"), input.path("propertyValues"), body.path("sourceRef").asString(), catalog);
					if ("2.0".equals(body.path("schemaVersion").asString())) restoreId(candidate, instance, "instanceId", "instance", "INST-", input.path("instanceId"), instanceIds, errors);
					instance.put("instanceKey", input.path("instanceKey").asString());
					instance.put("batchId", batchId);
					keys.put(input.path("instanceKey").asString(), instance.path("instanceId").asString());
					affected.add(instance.path("instanceId").asString());
					added.add(instance);
					errors.addAll(validator.properties(instance, catalog));
				}
				List<JsonNode> all = list(state.path("instances")); all.addAll(added);
				errors.addAll(validator.unique(all, catalog, affected));
				int relationIndex = -1;
				for (JsonNode input : body.path("relations")) {
					relationIndex++;
					String source = keys.get(input.path("sourceKey").asString()), target = keys.get(input.path("targetKey").asString());
					if (source == null || target == null) {
						errors.add(new Violation(input.path("sourceKey").asString(), "relations[" + relationIndex + "]", "REFERENCE_DANGLING", "关系两端必须引用本文件内的 instanceKey"));
						continue;
					}
					ObjectNode relation = relation(candidate, input.path("relationTypeRef").asString(), source, target, catalog);
					if ("2.0".equals(body.path("schemaVersion").asString())) restoreId(candidate, relation, "relationId", "relation", "RELI-", input.path("recordId"), relationIds, errors);
					FactPolicy.describe(relation, input, catalog);
					JsonNode relationType = catalog.relations.get(relation.path("relationTypeRef").asString());
					if (relationType != null || FactPolicy.custom(relation)) RelationRecords.apply(relation, input, relationType, true);
					relation.put("sourceRef", input.path("sourceRef").asString(body.path("sourceRef").asString())); relation.put("batchId", batchId);
					if (input.has("externalRecordId")) relation.set("externalRecordId", input.path("externalRecordId").deepCopy());
					relations.add(relation);
				}
				List<JsonNode> allRelations = list(state.path("relationInstances")); allRelations.addAll(relations);
				errors.addAll(validator.relations(all, allRelations, catalog, affected, true));
				FactPolicy policy = FactPolicy.of(state);
				warnings.addAll(errors.stream().filter(policy::advisory).toList());
				errors.removeIf(policy::advisory);
				if (errors.isEmpty()) {
					for (JsonNode addedInstance : added) {
						ObjectNode value = (ObjectNode) addedInstance;
						value.set("businessIdentity", validator.identity(value, catalog, new ArrayList<>()));
						state.withArray("instances").add(value);
					}
					relations.forEach(value -> state.withArray("relationInstances").add(value));
					linkCount = FactClassifications.restore(state, body.path(FactClassifications.KEY), catalog, keys, false);
					FactReview.refresh(state, catalog, affected);
					state.withObject("meta").withObject("idSequence").put("instance", sequence(candidate, "instance"));
					state.withObject("meta").withObject("idSequence").put("relation", sequence(candidate, "relation"));
				}
			}
			Map<String, String> localKeys = new HashMap<>();
			added.forEach(value -> localKeys.put(value.path("instanceId").asString(), value.path("instanceKey").asString()));
			errors.replaceAll(error -> {
				List<String> conflicts = error.conflicts().stream().map(ref -> localKeys.containsKey(ref) ? "本批:" + localKeys.get(ref) : ref).toList();
				return new Violation(localKeys.getOrDefault(error.instanceKey(), error.instanceKey()), error.fieldPath(), error.rule(),
						"IDENTITY_DUPLICATE".equals(error.rule()) ? "同类型内业务标识重复：" + String.join("、", conflicts) : error.message(), conflicts);
			});
			ObjectNode record = record(state, "IMPORT", actor);
			record.put("batchId", batchId); record.put("sourceRef", body.path("sourceRef").asString("UNKNOWN"));
			record.put("importedBy", actor); record.put("importedAt", Instant.now().toString());
			record.put("instanceCount", body.path("instances").size()); record.put("relationCount", body.path("relations").size());
			record.put("result", errors.isEmpty() ? "ACCEPTED" : "REJECTED"); record.put("errorCount", errors.size());
			record.set("errorDigest", violations(errors.stream().limit(100).toList()));
			classificationReport(body, record, warnings, linkCount);
			record.put("warningCount", warnings.size());
			ObjectNode result = record.deepCopy(); result.set("errors", violations(errors));
			result.set("warnings", violations(warnings.stream().map(error -> new Violation(
					localKeys.getOrDefault(error.instanceKey(), error.instanceKey()), error.fieldPath(), error.rule(), error.message())).toList()));
			return done(state, result);
		});
		if (!structure.isEmpty()) throw new FactException(400, "OF_FILE_INVALID", "拓扑文件结构不合法", response.path("errors"));
		return response;
	}

	/** Whole-workspace replacement. This intentionally skips model and business-rule validation. */
	public ObjectNode replaceTopology(JsonNode body, String actor, Long revision) {
		requireRevision(revision);
		if (body == null || !body.isObject() || !body.path("instances").isArray() || !body.path("relations").isArray())
			throw new FactException(400, "OF_FILE_INVALID", "拓扑文件须包含 instances[] 和 relations[]");
		if (body.path("instances").size() > maxImport || body.path("relations").size() > 10000)
			throw new FactException(400, "OF_FILE_INVALID", "单文件最多 " + maxImport + " 个实例和 10000 条关系，请拆分拓扑");
		Set<String> keysInFile = new HashSet<>();
		for (JsonNode input : body.path("instances")) {
			String key = input.path("instanceKey").asString(input.path("instanceId").asString(""));
			if (!input.isObject() || key.isBlank() || !keysInFile.add(key)
					|| !input.path("objectTypeRef").isString() || !input.path("propertyValues").isObject())
				throw new FactException(400, "OF_FILE_INVALID", "instances[] 须包含唯一 instanceKey、objectTypeRef 和 propertyValues 对象");
		}
		for (JsonNode input : body.path("relations")) {
			if (!input.isObject() || (!input.path("relationTypeRef").isString() && !input.path("customName").isString())
					|| !input.path("sourceKey").isString() || !input.path("targetKey").isString()
					|| !keysInFile.contains(input.path("sourceKey").asString()) || !keysInFile.contains(input.path("targetKey").asString()))
				throw new FactException(400, "OF_FILE_INVALID", "relations[] 须引用文件内存在的 sourceKey 和 targetKey");
		}
		return write(revision, state -> {
			FactActivities.detach(state, null);
			if (!state.path("metricValues").isEmpty())
				throw new FactException(422, "METRIC_OWNER_IN_USE", "当前工作区已有实例指标记录，不能直接替换全部实例");
			if (state.path("temporal").has("seriesBindings") || body.has("temporal"))
				SeriesRecords.restore(state, body, FactCatalog.load(models));
			else TemporalEntries.detach(state, null, actor);
			state.putArray("instances");
			state.putArray("relationInstances");
			state.remove("lastCheck");
			String sourceRef = body.path("sourceRef").asString("BULK_REPLACE");
			String batchId = next(state, "batch", "BATCH-");
			Map<String, String> keys = new HashMap<>();
			Set<String> instanceIds = new HashSet<>(), relationIds = new HashSet<>();
			for (JsonNode input : body.path("instances")) reserveId(state, "instance", input.path("instanceId"), "INST-", instanceIds);
			for (JsonNode input : body.path("relations")) reserveId(state, "relation", input.path("recordId"), "RELI-", relationIds);
			List<ObjectNode> imported = new ArrayList<>();
			FactCatalog catalog = FactCatalog.load(models);
			for (JsonNode input : body.path("instances")) {
				String key = input.path("instanceKey").asString("");
				String originalId = input.path("instanceId").asString("");
				String id = instanceIds.remove(originalId) ? originalId : next(state, "instance", "INST-");
				if (key.isBlank()) key = id;
				ObjectNode instance = input.isObject() ? (ObjectNode) input.deepCopy() : JsonNodeFactory.instance.objectNode();
				instance.put("instanceId", id);
				instance.remove("classifications");
				instance.put("objectTypeRef", input.path("objectTypeRef").asString("UNKNOWN"));
				if (!input.has("displayName")) instance.put("displayName", "");
				if (!input.path("propertyValues").isObject()) instance.set("propertyValues", JsonNodeFactory.instance.objectNode());
				instance.put("sourceRef", input.path("sourceRef").asString(sourceRef));
				List<Violation> ignored = new ArrayList<>();
				instance.set("businessIdentity", input.path("businessIdentity").isObject()
						? input.path("businessIdentity").deepCopy() : validator.identity(instance, catalog, ignored));
				instance.set("marks", input.path("marks").isArray()
						? input.path("marks").deepCopy() : JsonNodeFactory.instance.arrayNode());
				instance.set("binding", input.path("binding").isObject()
						? input.path("binding").deepCopy() : catalog.binding(instance));
				String now = Instant.now().toString();
				if (input.has("createdAt")) instance.set("createdAt", input.path("createdAt").deepCopy()); else instance.put("createdAt", now);
				if (input.has("updatedAt")) instance.set("updatedAt", input.path("updatedAt").deepCopy()); else instance.put("updatedAt", now);
				instance.put("batchId", batchId);
				keys.put(key, id);
				imported.add(instance);
			}
			for (ObjectNode instance : imported) state.withArray("instances").add(instance);
			for (JsonNode input : body.path("relations")) {
				String source = keys.get(input.path("sourceKey").asString());
				String target = keys.get(input.path("targetKey").asString());
				ObjectNode relation = input.isObject() ? (ObjectNode) input.deepCopy() : JsonNodeFactory.instance.objectNode();
				String originalId = input.path("recordId").asString("");
				String id = relationIds.remove(originalId) ? originalId : next(state, "relation", "RELI-");
				relation.put("relationId", id);
				relation.put("relationTypeRef", input.path("relationTypeRef").asString("UNKNOWN"));
				relation.put("sourceInstanceId", source == null ? input.path("sourceKey").asString("") : source);
				relation.put("targetInstanceId", target == null ? input.path("targetKey").asString("") : target);
				relation.remove(List.of("recordId", "sourceKey", "targetKey", "domainId", "crossDomainDeclared"));
				FactPolicy.describe(relation, input, catalog);
				relation.put("sourceRef", input.path("sourceRef").asString(sourceRef));
				if (input.has("externalRecordId")) relation.set("externalRecordId", input.path("externalRecordId").deepCopy());
				if (input.has("propertyValues")) relation.set("propertyValues", input.path("propertyValues").deepCopy());
				if (input.has("referenceLinks")) relation.set("referenceLinks", input.path("referenceLinks").deepCopy());
				if (input.has("recordSchemaVersion")) relation.set("recordSchemaVersion", input.path("recordSchemaVersion").deepCopy());
				if (input.has("recordRevision")) relation.set("recordRevision", input.path("recordRevision").deepCopy());
				String now = Instant.now().toString();
				if (input.has("createdAt")) relation.set("createdAt", input.path("createdAt").deepCopy()); else relation.put("createdAt", now);
				if (input.has("updatedAt")) relation.set("updatedAt", input.path("updatedAt").deepCopy()); else relation.put("updatedAt", now);
				relation.put("batchId", batchId);
				if (input.has("binding")) relation.set("binding", input.path("binding").deepCopy());
				state.withArray("relationInstances").add(relation);
			}
			int linkCount = FactClassifications.restore(state, body.path(FactClassifications.KEY), catalog, keys, true);
			ObjectNode record = record(state, "IMPORT_REPLACE", actor);
			record.put("batchId", batchId);
			record.put("sourceRef", sourceRef);
			record.put("importedAt", Instant.now().toString());
			record.put("instanceCount", imported.size());
			record.put("relationCount", body.path("relations").size());
			record.put("result", "REPLACED");
			List<Violation> warnings = new ArrayList<>();
			classificationReport(body, record, warnings, linkCount);
			record.put("warningCount", warnings.size());
			ObjectNode result = record.deepCopy();
			result.set("warnings", violations(warnings));
			result.put("revision", state.path("revision").asLong() + 1);
			result.put("instanceCount", imported.size());
			result.put("relationCount", body.path("relations").size());
			result.put("result", "ACCEPTED");
			result.putArray("errors");
			return result;
		});
	}

	private static void classificationReport(JsonNode body, ObjectNode record, List<Violation> warnings, int count) {
		long ignored = body.path("instances").valueStream().filter(row -> row.has("classifications")).count();
		record.put("classificationLinkCount", count).put("ignoredClassificationCount", ignored);
		if (ignored > 0) warnings.add(new Violation("", "instances[].classifications", "CLASSIFICATIONS_IGNORED",
				ignored + " 个实例的 classifications 字段未采纳。请在 classificationDimensions[].links 中按 instanceKey 填写分类项标识数组。"));
	}

	private List<Violation> structure(JsonNode body) {
		List<Violation> errors = new ArrayList<>();
		if (!body.isObject() || !Set.of("1.0", "2.0").contains(body.path("schemaVersion").asString()) || !"instance-topology".equals(body.path("kind").asString())
				|| !body.path("sourceRef").isString() || body.path("sourceRef").asString().isBlank()
				|| !body.path("instances").isArray() || !body.path("relations").isArray()) {
			errors.add(new Violation("", "$", "STRUCT_INVALID", "文件必须含 schemaVersion=1.0/2.0、kind=instance-topology、sourceRef、instances[]、relations[]")); return errors;
		}
		if (body.path("instances").size() > maxImport || body.path("relations").size() > 10000)
			errors.add(new Violation("", "$", "STRUCT_INVALID", "单文件最多 " + maxImport + " 个实例和 10000 条关系，请拆分拓扑"));
		Set<String> keys = new HashSet<>();
		for (JsonNode input : body.path("instances")) {
			String key = input.path("instanceKey").asString("");
			if (key.isBlank() || !keys.add(key) || !input.path("objectTypeRef").isString() || !input.path("propertyValues").isObject())
				errors.add(new Violation(key, "instances", "STRUCT_INVALID", "实例须有唯一 instanceKey、objectTypeRef 和 propertyValues 对象"));
		}
		for (JsonNode input : body.path("relations")) if ((!input.path("relationTypeRef").isString() && !input.path("customName").isString()) || !input.path("sourceKey").isString() || !input.path("targetKey").isString())
			errors.add(new Violation("", "relations", "STRUCT_INVALID", "关系须含 sourceKey、targetKey 以及 relationTypeRef 或 customName"));
		return errors;
	}

	public ObjectNode classify(ObjectNode body, String actor, Long revision) {
		requireRevision(revision);
		return write(revision, state -> {
			ObjectNode event = record(state, "CLASSIFICATION", actor);
			FactCatalog catalog = FactCatalog.load(models);
			FactClassifications.change(state, body, catalog, event);
			ObjectNode result = JsonNodeFactory.instance.objectNode();
			result.set("classificationDimensions", state.path(FactClassifications.KEY).deepCopy());
			var instances = new java.util.HashMap<String, JsonNode>();
			for (JsonNode item : state.path("instances")) instances.put(item.path("instanceId").asString(), item);
			result.set("classificationNodeStats", FactClassifications.nodeStats(state.path(FactClassifications.KEY), catalog,
					id -> instances.containsKey(id) ? instances.get(id).path("objectTypeRef").asString() : null,
					instances::get, () -> state.path("relationInstances")));
			return done(state, result);
		});
	}

	public ObjectNode create(JsonNode body, String actor, Long revision) {
		rejectRetiredFields(body);
		return write(revision, state -> createIn(state, FactCatalog.load(models), body, actor));
	}

	ObjectNode createIn(ObjectNode state, FactCatalog catalog, JsonNode body, String actor) {
		rejectRetiredFields(body);
		ObjectNode created = instance(state, body.path("objectTypeRef").asString(), body.path("displayName"), body.path("propertyValues"), "MANUAL", catalog);
		TemporalEntries.apply(state, catalog, created, null, body, actor);
		List<Violation> errors = validator.properties(created, catalog);
		List<JsonNode> all = list(state.path("instances")); all.add(created);
		String id = created.path("instanceId").asString();
		errors.addAll(validator.unique(all, catalog, Set.of(id)));
		FactPolicy.of(state).enforce(errors);
		created.set("businessIdentity", validator.identity(created, catalog, new ArrayList<>()));
		state.withArray("instances").add(created);
		// Single-point creation validates identity/values. Required relations can be
		// established in the next whole-card edit; /check reports any missing links.
		ObjectNode record = record(state, "INSTANCE_CREATE", actor);
		FactClassifications.patch(state, created, body.path("classifications"), record, catalog);
		record.put("instanceRef", id); record.put("objectTypeRef", created.path("objectTypeRef").asString());
		record.set("businessIdentity", created.path("businessIdentity").deepCopy());
		JsonNode warnings = FactReview.refresh(state, catalog, Set.of(id)).path("warnings");
		ObjectNode response = created.deepCopy();
		response.set("warnings", warnings);
		return done(state, response);
	}

	public ObjectNode edit(String id, JsonNode body, String actor, Long revision) {
		rejectRetiredFields(body);
		requireRevision(revision);
		return write(revision, state -> editIn(state, FactCatalog.load(models), id, body, actor));
	}

	ObjectNode editIn(ObjectNode state, FactCatalog catalog, String id, JsonNode body, String actor) {
		rejectRetiredFields(body);
		ObjectNode current = find(state, id);
		ObjectNode before = current.deepCopy();
		if (body.has("displayName")) {
			if (body.path("displayName").isString()) current.put("displayName", body.path("displayName").asString().strip());
			else current.set("displayName", body.path("displayName").deepCopy());
		}
		List<Violation> errors = new ArrayList<>();
		JsonNode type = catalog.objects.get(current.path("objectTypeRef").asString());
		if (body.has("propertyValues") && !body.path("propertyValues").isObject()) throw new FactException(400, "OF_FILE_INVALID", "propertyValues 必须是对象");
		for (String name : body.path("propertyValues").propertyNames()) {
			JsonNode value = body.path("propertyValues").path(name);
			JsonNode attribute = type == null ? null : FactCatalog.attribute(type, name);
			if (attribute != null && !attribute.path("readOnlyNature").asString("").isBlank() && !value.equals(current.path("propertyValues").path(name)))
				errors.add(new Violation(id, "propertyValues." + name, "EDIT_READ_ONLY", "只读属性不可修改：" + attribute.path("readOnlyNature").asString()));
			current.withObject("propertyValues").set(name, value.deepCopy());
		}
		if (body.has("unsetProperties") && !body.path("unsetProperties").isArray()) throw new FactException(400, "OF_FILE_INVALID", "unsetProperties 必须是属性名数组");
		for (JsonNode field : body.path("unsetProperties")) {
			if (!field.isString()) throw new FactException(400, "OF_FILE_INVALID", "移除属性时必须提供属性名");
			String name = field.asString(); JsonNode attribute = type == null ? null : FactCatalog.attribute(type, name);
			if (attribute != null && !attribute.path("readOnlyNature").asString("").isBlank()) errors.add(new Violation(id, "propertyValues." + name, "EDIT_READ_ONLY", "只读属性不可移除"));
			current.withObject("propertyValues").remove(name);
		}
		Set<String> affected = new HashSet<>(Set.of(id));
		ArrayNode changes = JsonNodeFactory.instance.arrayNode();
		JsonNode operations = body.path("relationOps");
		if (!operations.isMissingNode() && !operations.isArray()) throw new FactException(400, "OF_FILE_INVALID", "relationOps 必须是数组");
		for (JsonNode operation : operations) {
			rejectRelationFields(operation, catalog);
			String op = operation.path("op").asString();
			if ("remove".equals(op)) {
				String relationId = operation.path("relationId").asString();
				ArrayNode edges = state.withArray("relationInstances");
				int index = -1;
				for (int i = 0; i < edges.size(); i++) if (relationId.equals(edges.get(i).path("relationId").asString())) index = i;
				if (index < 0) throw new FactException(404, "OF_RELATION_NOT_FOUND", "待移除关系不存在：" + relationId);
				JsonNode edge = edges.get(index);
				if (!id.equals(edge.path("sourceInstanceId").asString()) && !id.equals(edge.path("targetInstanceId").asString()))
					throw new FactException(400, "OF_RELATION_SCOPE_INVALID", "仅可编辑当前实例关联的关系");
				affected.add(edge.path("sourceInstanceId").asString()); affected.add(edge.path("targetInstanceId").asString());
				TemporalEntries.detach(state, relationId, actor);
				changes.add(edge.deepCopy()); edges.remove(index);
			} else if ("add".equals(op)) {
				String source = operation.path("sourceInstanceId").asString(id), target = operation.path("targetInstanceId").asString();
				if (!id.equals(source) && !id.equals(target)) throw new FactException(400, "OF_RELATION_SCOPE_INVALID", "新增关系必须关联当前实例");
				ObjectNode edge = relation(state, operation.path("relationTypeRef").asString(), source, target, catalog);
				FactPolicy.describe(edge, operation, catalog);
				RelationRecords.apply(edge, operation, catalog.relations.get(edge.path("relationTypeRef").asString()), true);
				TemporalEntries.apply(state, catalog, edge, null, operation, actor);
				state.withArray("relationInstances").add(edge); changes.add(edge.deepCopy());
				affected.add(source); affected.add(target);
			} else throw new FactException(400, "OF_FILE_INVALID", "关系操作仅支持 add/remove");
		}
		boolean deleting = body.path("deleteInstance").asBoolean(false);
		if (deleting) {
			protect(state, id);
			TemporalEntries.detach(state, id, actor); removeInstance(state, id);
			affected.remove(id);
		} else {
			TemporalEntries.apply(state, catalog, current, before, body, actor);
			FactActivities.protectState(state, current);
			errors.addAll(validator.properties(current, catalog));
			errors.addAll(validator.unique(list(state.path("instances")), catalog, Set.of(id)));
		}
		if (!operations.isMissingNode() || deleting) {
			// Check changed relation definitions on both ends. An unrelated missing
			// required relationship from manual creation must not block this edit.
			List<Violation> relationErrors = validator.relations(list(state.path("instances")), list(state.path("relationInstances")), catalog, affected, true);
			errors.addAll(FactPolicy.relevant(relationErrors, changes));
		}
		JsonNode warnings = FactPolicy.of(state).enforce(errors);
		if (!deleting) { current.set("businessIdentity", validator.identity(current, catalog, new ArrayList<>())); current.set("binding", catalog.binding(current)); current.put("updatedAt", Instant.now().toString()); }
		ObjectNode record = record(state, deleting ? "INSTANCE_DELETE" : "EDIT", actor);
		record.put("instanceRef", id);
		ObjectNode summary = record.putObject("changeSummary");
		if (body.has("displayName")) summary.set("displayName", current.path("displayName").deepCopy());
		summary.set("propertyValues", body.path("propertyValues").isMissingNode() ? JsonNodeFactory.instance.objectNode() : body.path("propertyValues").deepCopy());
		summary.set("unsetProperties", body.path("unsetProperties").isMissingNode() ? JsonNodeFactory.instance.arrayNode() : body.path("unsetProperties").deepCopy());
		summary.set("relationOps", operations.isMissingNode() ? JsonNodeFactory.instance.arrayNode() : operations.deepCopy());
		summary.put("deleted", deleting);
		if (!deleting) FactClassifications.patch(state, current, body.path("classifications"), record, catalog);
		if (deleting) record.set("removedRelationRefs", changes);
		FactReview.refresh(state, catalog, affected);
		ObjectNode response = deleting ? JsonNodeFactory.instance.objectNode().put("deleted", true).put("instanceId", id) : current.deepCopy();
		response.set("warnings", warnings);
		response.put("operationId", record.path("operationId").asString());
		return done(state, response);
	}

	public ObjectNode delete(String id, String actor, Long revision) {
		requireRevision(revision);
		return write(revision, state -> {
			find(state, id); protect(state, id); TemporalEntries.detach(state, id, actor); removeInstance(state, id);
			ObjectNode record = record(state, "INSTANCE_DELETE", actor); record.put("instanceRef", id);
			record.putArray("removedRelationRefs");
			return done(state, JsonNodeFactory.instance.objectNode().put("deleted", true).put("instanceId", id));
		});
	}

	public ObjectNode purge(boolean confirm, String actor, Long revision) {
		if (!confirm) throw new FactException(400, "OF_CONFIRM_REQUIRED", "清除实例数据必须二次确认");
		requireRevision(revision);
		return write(revision, state -> {
			ObjectNode record = record(state, "PURGE", actor);
			FactActivities.detach(state, null);
			TemporalEntries.detach(state, null, actor);
			if (state.path("temporal").has("seriesBindings")) {
				// Only legacy slots backed by active instances disappear with their owners.
				var cfg = state.withObject("temporal");
				var archived = SeriesIntegrity.index(cfg.path("seriesDefinitions"), "instanceId");
				var removed = record.putArray("archivedSeriesBindings");
				cfg.withArray("seriesBindings").removeIf(slot -> {
					if (archived.containsKey(slot.path("metricId").asString())) return false;
					removed.add(slot);
					return true;
				});
			}
			record.put("confirmedAt", Instant.now().toString());
			record.putObject("purgedCounts").put("instances", state.path("instances").size()).put("relations", state.path("relationInstances").size());
			state.putArray("instances"); state.putArray("relationInstances");
			FactClassifications.clear(state, null);
			return done(state, record.deepCopy());
		});
	}

	public ObjectNode check(String actor, Long revision) {
		return write(revision, state -> {
			Set<String> ids = new HashSet<>();
			state.path("instances").forEach(value -> ids.add(value.path("instanceId").asString()));
			FactCatalog catalog = FactCatalog.load(models);
			FactClassifications.validate(state, catalog);
			ObjectNode result = FactReview.refresh(state, catalog, ids);
			result.put("checkedAt", Instant.now().toString()); result.put("checkedBy", actor);
			ObjectNode summary = result.deepCopy();
			summary.remove("warnings");
			state.set("lastCheck", summary);
			return done(state, result);
		});
	}

	public ObjectNode constraintMode(JsonNode body, String actor, Long revision) {
		requireRevision(revision);
		FactPolicy mode = FactPolicy.parse(body.path("mode").asString(""));
		return write(revision, state -> {
			record(state, "CONSTRAINT_MODE", actor).put("previous", FactPolicy.of(state).name()).put("mode", mode.name());
			state.withObject("meta").put("constraintMode", mode.name());
			return done(state, JsonNodeFactory.instance.objectNode().put("constraintMode", mode.name()));
		});
	}

	private ObjectNode instance(ObjectNode state, String type, JsonNode displayName, JsonNode values, String source, FactCatalog catalog) {
		SeriesIntegrity.requireCreationAllowed(state, type);
		JsonNode definition = catalog.objects.get(type);
		if (definition != null && "RETIRED".equals(definition.path("lifecycle").asString())) throw new FactException(422, "TYPE_RETIRED", "已停用类型不能创建实例");
		ObjectNode instance = JsonNodeFactory.instance.objectNode();
		instance.put("instanceId", next(state, "instance", "INST-")); instance.put("objectTypeRef", type);
		if (displayName.isString()) instance.put("displayName", displayName.asString().strip());
		else if (!displayName.isMissingNode()) instance.set("displayName", displayName.deepCopy());
		instance.set("propertyValues", values.deepCopy()); instance.put("sourceRef", source);
		instance.put("createdAt", Instant.now().toString()); instance.putArray("marks");
		instance.set("binding", catalog.binding(instance));
		return instance;
	}
	private ObjectNode relation(ObjectNode state, String ref, String source, String target, FactCatalog catalog) {
		for (JsonNode instance : state.path("instances")) if (source.equals(instance.path("instanceId").asString()) || target.equals(instance.path("instanceId").asString())) {
			JsonNode type = catalog.objects.get(instance.path("objectTypeRef").asString());
			if (type != null && "RETIRED".equals(type.path("lifecycle").asString())) throw new FactException(422, "TYPE_RETIRED", "已停用类型的实例不能建立新关系");
		}
		ObjectNode relation = JsonNodeFactory.instance.objectNode();
		relation.put("relationId", next(state, "relation", "RELI-")); relation.put("relationTypeRef", ref);
		relation.put("sourceInstanceId", source); relation.put("targetInstanceId", target); relation.put("sourceRef", "MANUAL");
		if (catalog.relations.containsKey(ref)) relation.put("binding", FactCatalog.relationSignature(catalog.relations.get(ref)));
		return relation;
	}
	private static void rejectRelationFields(JsonNode value, FactCatalog catalog) {
		rejectRetiredFields(value);
		if ((value.has("propertyValues") || value.has("referenceLinks")) && !RelationRecords.enabled(catalog.relations.get(value.path("relationTypeRef").asString()))) throw new FactException(400, "OF_FIELD_REMOVED", "请先在关系定义中启用关系记录属性");
	}
	private static void rejectRetiredFields(JsonNode value) {
		String field = ModelPayloads.retiredField(value);
		if (field != null) throw new FactException(400, "OF_FIELD_REMOVED", "字段已移除，请使用对象属性或普通业务关系：" + field);
	}
	private ObjectNode write(Long revision, java.util.function.Function<ObjectNode, ObjectNode> action) {
		return models.withReferenceRead(() -> storage.write(revision, action));
	}
	static ObjectNode record(ObjectNode state, String kind, String actor) {
		ObjectNode record = JsonNodeFactory.instance.objectNode();
		record.put("recordKind", kind); record.put("operationId", next(state, "operation", "OP-")); record.put("operatedBy", actor); record.put("operatedAt", Instant.now().toString());
		state.withArray("records").add(record); return record;
	}
	private static ObjectNode done(ObjectNode state, ObjectNode response) { response.put("revision", state.path("revision").asLong() + 1); return response; }
	private static long sequence(ObjectNode state, String key) { return state.path("meta").path("idSequence").path(key).asLong(); }
	private static void reserveId(ObjectNode state, String key, JsonNode input, String prefix, Set<String> reserved) {
		String value = input.asString("");
		if (!value.matches(prefix + "\\d{6,}")) return;
		try {
			long number = Long.parseLong(value.substring(prefix.length()));
			if (number > 0 && reserved.add(value)) state.withObject("meta").withObject("idSequence").put(key, Math.max(sequence(state, key), number));
		} catch (NumberFormatException ignored) { }
	}
	private static void restoreId(ObjectNode state, ObjectNode record, String field, String sequenceKey, String prefix, JsonNode input, Set<String> ids, List<Violation> errors) {
		if (input.isMissingNode()) { ids.add(record.path(field).asString()); return; }
		if (!input.isString() || !input.asString().matches(prefix + "\\d{6,}") || !ids.add(input.asString())) { errors.add(new Violation("", field, "STRUCT_INVALID", "恢复标识格式非法或已存在")); return; }
		try {
			long number = Long.parseLong(input.asString().substring(prefix.length()));
			record.put(field, input.asString()); state.withObject("meta").withObject("idSequence").put(sequenceKey, Math.max(sequence(state, sequenceKey), number));
		} catch (NumberFormatException error) { errors.add(new Violation("", field, "STRUCT_INVALID", "标识序号超出支持范围")); }
	}
	private static String next(ObjectNode state, String key, String prefix) { long number = sequence(state, key) + 1; state.withObject("meta").withObject("idSequence").put(key, number); return prefix + String.format("%06d", number); }
	public static List<JsonNode> list(JsonNode values) { List<JsonNode> result = new ArrayList<>(); values.forEach(result::add); return result; }
	public static ObjectNode find(ObjectNode state, String id) {
		for (JsonNode instance : state.path("instances")) if (id.equals(instance.path("instanceId").asString())) return (ObjectNode) instance;
		throw new FactException(404, "OF_INSTANCE_NOT_FOUND", "对象实例不存在：" + id);
	}
	private static void protect(ObjectNode state, String id) {
		FactActivities.detach(state, id);
		List<JsonNode> refs = list(state.path("relationInstances")).stream().filter(edge -> id.equals(edge.path("sourceInstanceId").asString()) || id.equals(edge.path("targetInstanceId").asString())).toList();
		if (!refs.isEmpty()) throw new FactException(409, "OF_DELETE_PROTECTED", "实例仍有关联关系，请先明确解除引用", refs);
		for (JsonNode record : state.path("relationInstances")) for (JsonNode targets : record.path("referenceLinks")) for (JsonNode target : targets)
			if (id.equals(target.asString())) throw new FactException(409, "OF_DELETE_PROTECTED", "实例仍被关系记录引用，请先解除引用");
	}
	private static void removeInstance(ObjectNode state, String id) { FactClassifications.clear(state, id); ArrayNode values = state.withArray("instances"); for (int i = 0; i < values.size(); i++) if (id.equals(values.get(i).path("instanceId").asString())) { values.remove(i); return; } }
	private static void requireRevision(Long revision) { if (revision == null) throw new FactException(400, "OF_REVISION_REQUIRED", "修改操作必须携带 If-Match 实例数据修订号"); }
	static ArrayNode violations(List<Violation> errors) {
		ArrayNode output = JsonNodeFactory.instance.arrayNode();
		for (Violation error : errors) { ObjectNode item = output.addObject(); item.put("instanceKey", error.instanceKey()); item.put("fieldPath", error.fieldPath()); item.put("rule", error.rule()); item.put("message", error.message()); ArrayNode conflicts = item.putArray("conflicts"); error.conflicts().forEach(conflicts::add); }
		return output;
	}
}
