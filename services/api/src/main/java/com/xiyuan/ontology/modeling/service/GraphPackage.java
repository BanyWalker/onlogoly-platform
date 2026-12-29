package com.xiyuan.ontology.modeling.service;

import java.time.Instant;
import java.util.*;

import com.xiyuan.ontology.modeling.ModelPayloads;
import com.xiyuan.ontology.modeling.TypeSchema;
import com.xiyuan.ontology.modeling.api.ApiException;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ArrayNode;
import tools.jackson.databind.node.JsonNodeFactory;
import tools.jackson.databind.node.ObjectNode;

/** The portable schema has no storage UUIDs, layout coordinates or independent instance data. */
final class GraphPackage {
	private static final JsonNodeFactory JSON = JsonNodeFactory.instance;
	private static final String KIND = "ontology-graph-package";
	private static final List<String> INTERNAL = List.of("revision", "graph", "elementKey", "parentTypeRef", "parentTypeId",
			"effective", "createdBy", "createdAt", "updatedBy", "updatedAt", "changeReason", "packageId");
	private final ObjectNode body;
	private final JsonNode model;
	final String id;
	private final Map<String, JsonNode> domains, categories, objects, relations;
	private final ObjectNode report = JSON.objectNode();
	private final ArrayNode warnings = report.putArray("warnings");
	private final ArrayNode removals = report.putArray("removals");
	private final ArrayNode added = report.putArray("added"), changed = report.putArray("changed");
	private final Map<String, String> bound = new LinkedHashMap<>();

	GraphPackage(ObjectNode body) {
		this.body = body;
		require(KIND.equals(body.path("kind").asString()) && "2.0-draft".equals(body.path("schemaVersion").asString()),
				"请选择 ontology-graph-package 2.0-draft 模型包");
		model = body.path("model");
		id = text(model, "id");
		ModelingService.validateId(id);
		report.put("id", id).put("name", text(model, "name")).put("version", text(model, "version"));
		domains = index(model, "domains", true, true);
		categories = index(model, "categories", false, true);
		objects = index(model, "objectTypes", true, true);
		relations = index(model, "relationTypes", true, true);
		checkParents(categories);
		checkParents(objects);
		int branches = 0, attributes = 0, legacyDomains = 0;
		for (JsonNode item : objects.values()) {
			ModelPayloads.rejectRetiredFields(item);
			require(Set.of("ACTIVE","RETIRED").contains(item.path("lifecycle").asString("ACTIVE")), "无效的生命周期：" + item.path("id"));
			ref(item, "domainId", domains);
			refs(item, "categoryIds", categories, false);
			require(!item.has("abstract") || item.path("abstract").isBoolean(), item.path("id") + " 的 abstract 必须为布尔值");
			attributes += checkFields(item);
		}
		for (JsonNode item : relations.values()) {
			require(!objects.containsKey(text(item, "id")), "对象与关系标识冲突：" + item.path("id"));
			ref(item, "sourceId", objects);
			if (item.has("domainId")) legacyDomains++;
			branches += refs(item, "targetIds", objects, true).size();
			attributes += checkFields(item);
		}
		if (legacyDomains > 0) warnings.add("已忽略 " + legacyDomains + " 种关系的旧字段 domainId，跨域情况由各分支端点决定");
		report.put("objectCount", objects.size()).put("relationCount", relations.size()).put("branchCount", branches)
			.put("attributeCount", attributes).put("categoryCount", categories.size());
	}

	private static void require(boolean ok, String message) {
		if (!ok) throw ApiException.badRequest("GRAPH_PACKAGE_INVALID", message);
	}

	private static String text(JsonNode node, String field) {
		JsonNode value = node.path(field);
		require(value.isString() && !value.asString().isBlank(), node.path("id").asString("") + " 缺少非空文本 " + field);
		return value.asString();
	}

	private static Map<String, JsonNode> index(JsonNode owner, String field, boolean required, boolean named) {
		Map<String, JsonNode> result = new LinkedHashMap<>();
		JsonNode values = owner.path(field);
		if (!required && values.isMissingNode()) return result;
		require(values.isArray(), field + " 必须为数组");
		for (JsonNode value : values) {
			String key = text(value, "id");
			ModelingService.validateId(key);
			if (named) text(value, "name");
			require(result.put(key, value) == null, field + " 标识重复：" + key);
		}
		return result;
	}

	private static String ref(JsonNode item, String field, Map<String, JsonNode> targets) {
		String key = text(item, field);
		require(targets.containsKey(key), item.path("id").asString("") + " 的 " + field + " 引用不存在：" + key);
		return key;
	}

	private static Set<String> refs(JsonNode item, String field, Map<String, JsonNode> targets, boolean required) {
		Set<String> keys = new LinkedHashSet<>();
		JsonNode values = item.path(field);
		if (!required && values.isMissingNode()) return keys;
		require(values.isArray() && (!required || !values.isEmpty()), item.path("id") + " 的 " + field + " 必须为有效数组");
		for (JsonNode value : values) {
			require(value.isString() && targets.containsKey(value.asString()) && keys.add(value.asString()),
					item.path("id").asString("") + " 的 " + field + " 引用重复或不存在：" + value);
		}
		return keys;
	}

	private static void checkParents(Map<String, JsonNode> nodes) {
		Set<String> checked = new HashSet<>();
		for (String start : nodes.keySet()) {
			Set<String> visited = new HashSet<>();
			String key = start;
			while (!checked.contains(key) && nodes.get(key).hasNonNull("parentId")) {
				require(visited.add(key), "父级引用形成循环：" + key);
				key = ref(nodes.get(key), "parentId", nodes);
			}
			checked.addAll(visited);
		}
	}

	private static void checkCardinality(JsonNode node, String field) {
		if (!node.has(field)) return;
		JsonNode value = node.path(field), min = value.path("min"), max = value.path("max");
		require(min.isIntegralNumber() && min.canConvertToInt() && min.asInt() >= 0
				&& ("N".equals(max.asString()) || (max.isIntegralNumber() && max.canConvertToInt() && max.asInt() >= min.asInt())),
				node.path("id") + " 的 " + field + " 基数无效");
	}

	private int checkFields(JsonNode owner) {
		require(Set.of("active","deprecated").contains(owner.path("status").asString("active")), "无效的状态：" + owner.path("id"));
		for (String field : List.of("sourceCardinality","targetCardinality")) checkCardinality(owner,field);
		Map<String, JsonNode> fields = index(owner, "attributes", false, true);
		for (JsonNode field : fields.values()) {
			text(field, "dataType");
			checkCardinality(field,"cardinality");
			for (String flag : List.of("required", "nullable"))
				require(!field.has(flag) || field.path(flag).isBoolean(), field.path("id") + " 的 " + flag + " 必须为布尔值");
			if (field.hasNonNull("relationRef")) ref(field, "relationRef", relations);
			refs(field, "referenceTarget", objects, false);
			if (field.path("required").asBoolean(false) && !field.has("cardinality"))
				((ObjectNode)field).putObject("cardinality").put("min", 1).put("max", 1);
		}
		if (owner.has("identitySpec")) {
			JsonNode identity = owner.path("identitySpec");
			require(identity.path("attributes").isArray(), "identitySpec.attributes 必须为数组");
			refs(identity, "attributes", fields, false);
		}
		return fields.size();
	}

	private void checkStyles(JsonNode styles, String field, Map<String, JsonNode> targets) {
		for (JsonNode style : index(styles, field, false, false).values()) {
			ref(style, "id", targets);
			for (String key : List.of("colorKey", "iconKey")) if (style.has(key)) {
				String token = text(style, key);
				Set<String> allowed = key.equals("colorKey") ? Set.of("blue","teal","violet","amber","rose","green","slate","cyan")
					: Set.of("package","users","file-text","file-check","clipboard-check","gauge","quote","building","database","link","tag","globe");
				if (!allowed.contains(token)) warnings.add(style.path("id").asString() + " 的 " + token + " 将使用默认样式");
			}
		}
	}

	// Mirror the inspector's projection onto one child. An explicit reference
	// to that child takes precedence, and a parent self-loop stays a self-loop.
	private static boolean projected(String source, String target, JsonNode relation,
			Map<String, JsonNode> objects, java.util.function.Function<JsonNode, String> parent) {
		String origin = text(relation, "sourceId");
		JsonNode targets = relation.path("targetIds");
		for (String child : List.of(source, target)) {
			if (child.equals(origin) || targets.valueStream().anyMatch(t -> child.equals(t.asString()))) continue;
			Set<String> ancestors = new HashSet<>();
			String id = parent.apply(objects.get(child));
			while (objects.containsKey(id) && ancestors.add(id)) id = parent.apply(objects.get(id));
			if (!source.equals(ancestors.contains(origin) ? child : origin)) continue;
			for (JsonNode end : targets) {
				if (!ancestors.contains(origin) && !ancestors.contains(end.asString())) continue;
				if (target.equals(ancestors.contains(end.asString()) ? child : end.asString())) return true;
			}
		}
		return false;
	}

	private static void checkViews(JsonNode data, Map<String, JsonNode> objects, Map<String, JsonNode> relations,
			java.util.function.Function<JsonNode, String> parent) {
		for (JsonNode view : index(data, "views", false, true).values()) {
			JsonNode emphasis = view.path("emphasis");
			require(!view.has("emphasis") || emphasis.isObject(), "emphasis 必须为对象");
			Set<String> marked = refs(emphasis, "objectIds", objects, false);
			refs(emphasis, "relationIds", relations, false);
			Set<String> seen = new HashSet<>();
			for (String field : List.of("branches", "inheritedBranches")) {
				if (!emphasis.has(field)) continue;
				JsonNode branches = emphasis.path(field);
				require(branches.isArray(), "主线关系 " + field + " 必须为数组");
				for (JsonNode branch : branches) {
					String source = ref(branch, "sourceId", objects), target = ref(branch, "targetId", objects);
					JsonNode relation = relations.get(ref(branch, "relationId", relations));
					String key = branchId(branch);
					require(marked.contains(source) && marked.contains(target), "请先选择主线关系的两端节点：" + key);
					if ("inheritedBranches".equals(field))
						require(projected(source, target, relation, objects, parent), "主线关系与实际继承路径不符：" + key);
					else require(source.equals(relation.path("sourceId").asString())
								&& relation.path("targetIds").valueStream().anyMatch(t -> target.equals(t.asString())),
								"主线关系与实际方向或目标不符：" + key);
					require(seen.add(key), "主线关系重复：" + key);
				}
			}
			for (JsonNode group : index(view, "groups", false, true).values()) refs(group, "objectIds", objects, true);
			for (JsonNode path : index(view, "paths", false, true).values()) {
				JsonNode steps = path.path("steps");
				require(steps.isArray() && !steps.isEmpty(), "路径缺少步骤：" + path.path("id"));
				String previous = null;
				int i = 0;
				for (JsonNode step : steps) {
					JsonNode relation = relations.get(ref(step, "relationId", relations));
					String target = ref(step, "targetId", objects);
					boolean connected = previous == null || previous.equals(relation.path("sourceId").asString());
					require(connected && relation.path("targetIds").valueStream().anyMatch(t -> t.asString().equals(target)),
						path.path("name").asString() + " 第 " + (++i) + " 步不连续或目标不属于该关系");
					previous = target;
				}
			}
		}
	}

	private void metadata(ModelDocument doc, ArrayNode bindings, ObjectNode properties) {
		ObjectNode meta = JSON.objectNode().put("id", id).put("name", text(model,"name")).put("version", text(model,"version"));
		ArrayNode packages = properties.withArray("graphPackages");
		JsonNode old = JSON.objectNode();
		for (int i = 0; i < packages.size(); i++) if (id.equals(packages.get(i).path("id").asString())) {
			old = packages.remove(i);
			break;
		}
		ArrayNode links = meta.putArray("domains");
		for (JsonNode link : bindings) {
			String key = text(link,"id"), target = text(link,"domainId");
			bound.put(key, target);
			links.addObject().put("id",key).put("domainId",target);
		}
		meta.set("categories", model.path("categories").isMissingNode() ? JSON.arrayNode() : model.path("categories"));
		for (String key : List.of("appearance","views")) {
			JsonNode value = body.has(key) ? body.path(key) : old.path(key);
			if (!value.isMissingNode()) meta.set(key, value);
			String versionKey = key + "Revision";
			meta.put(versionKey, old.path(versionKey).asInt(0) + (old.path(key).equals(value) ? 0 : 1));
		}
		JsonNode styles = meta.path("appearance");
		require(!meta.has("appearance") || styles.isObject(), "appearance 必须为对象");
		checkStyles(styles, "domainDefaults", domains);
		checkStyles(styles, "objectOverrides", objects);
		checkViews(meta, objects, relations, node -> node.path("parentId").asString(""));
		report.put("viewCount", meta.path("views").size()).put("styleCount", styles.path("domainDefaults").size() + styles.path("objectOverrides").size());
		compareMetadata(old, meta);
		report.put("metadataChanged", !meta.equals(old));
		report.set("bindings", bindings);
		report.put("modelVersion", doc.modelVersion());
		packages.add(meta);
	}

	// Compare direct declarations only. IDs are scoped by owner, including view groups and paths.
	private void removed(String kind, String ownerId, String key, String name) {
		removals.addObject().put("kind", kind).put("ownerId", ownerId).put("id", key).put("name", name);
	}

	private static String branchId(JsonNode node) {
		return text(node, "sourceId") + " → " + text(node, "relationId") + " → " + text(node, "targetId");
	}

	private static String memberId(String kind, JsonNode node) {
		if ("branches".equals(kind) || "inheritedBranches".equals(kind)) return branchId(node);
		return node.isString() ? node.asString() : node.path("id").asString();
	}

	private void compareMembers(String kind, String ownerId, JsonNode before, JsonNode after) {
		Set<String> retained = new HashSet<>();
		for (JsonNode entry : after) retained.add(memberId(kind, entry));
		for (JsonNode entry : before) {
			String key = memberId(kind, entry);
			if (!retained.contains(key)) removed(kind, ownerId, key, entry.path("name").asString(key));
		}
	}

	private void compareMetadata(JsonNode old, JsonNode next) {
		compareMembers("category", id, old.path("categories"), next.path("categories"));
		compareMembers("view", id, old.path("views"), next.path("views"));
		for (String section : List.of("domainDefaults", "objectOverrides"))
			compareMembers(section, id, old.path("appearance").path(section), next.path("appearance").path(section));
		Map<String, JsonNode> views = index(next, "views", false, true);
		for (JsonNode view : old.path("views")) {
			String key = text(view, "id");
			JsonNode updated = views.get(key);
			if (updated == null) continue;
			for (String section : List.of("groups","paths"))
				compareMembers(section, key, view.path(section), updated.path(section));
			for (String section : List.of("objectIds","relationIds","branches","inheritedBranches"))
				compareMembers(section, key, view.path("emphasis").path(section), updated.path("emphasis").path(section));
		}
	}

	private void compareDefinition(String key, JsonNode old, JsonNode next, TypeSchema types) {
		boolean relation = old.has("sourceType");
		JsonNode oldSchema = relation ? old.path("recordSchema") : old;
		JsonNode newSchema = relation ? next.path("recordSchema") : next;
		compareMembers(relation ? "relationAttribute" : "objectAttribute", key,
				oldSchema.path("attributes"), newSchema.path("attributes"));
		compareMembers("identityAttribute", key, oldSchema.path("identitySpec").path("attributes"),
				newSchema.path("identitySpec").path("attributes"));
		if (relation) {
			JsonNode from = old.path("targetType"), to = next.path("targetType");
			compareMembers("relationTarget", key, from.isArray() ? from : JSON.arrayNode().add(from),
					to.isArray() ? to : JSON.arrayNode().add(to));
			if (oldSchema.isObject() && !newSchema.isObject())
				removed("recordSchema", key, key, text(old, "name"));
		} else {
			compareMembers("categoryMembership", key, old.path("categoryIds"), next.path("categoryIds"));
			String parent = types.parent(old);
			if (!parent.isBlank() && !parent.equals(types.parent(next))) removed("parent", key, parent, parent);
		}
	}

	/** Prepare detached definitions for both the preview and the commit with the same validators. */
	ObjectNode stage(ModelDocument doc, ArrayNode bindings, ObjectNode properties, ModelingService service) {
		metadata(doc, bindings, properties);
		Map<String, ObjectNode> before = new LinkedHashMap<>();
		for (List<JsonNode> existing : List.of(doc.objects(), doc.relations())) for (JsonNode current : existing) {
			String key = text(current, "id");
			boolean owned = id.equals(current.path("packageId").asString(""));
			boolean included = (current.has("sourceType") ? relations : objects).containsKey(key);
			require(!owned || included, "包缺少已发布定义 " + key + "，如须删除请先在编辑模式检查引用并删除");
			if (included || objects.containsKey(key) || relations.containsKey(key)) {
				require(owned && included, "标识已被其他模型或不同类型占用：" + key);
				before.put(key, (ObjectNode)current.deepCopy());
			}
		}
		for (String target : bound.values()) service.assertDomainExists(doc, target);
		for (String key : objects.keySet()) if (!before.containsKey(key)) {
			service.assertGloballyUnique(doc, key, null);
			doc.addObject(JSON.objectNode().put("id", key));
		}
		for (var entry : objects.entrySet()) {
			String key = entry.getKey();
			JsonNode input = entry.getValue();
			ObjectNode object = doc.findObject(key);
			object.removeAll();
			object.put("id", key).put("name", text(input, "name")).put("definition", input.path("definition").asString(text(input,"name")))
				.put("packageId", id).put("domainId", bound.get(text(input,"domainId"))).put("isAbstract", input.path("abstract").asBoolean(false))
				.put("lifecycle", input.path("lifecycle").asString("ACTIVE")).put("status", input.path("status").asString("active"))
				.put("completeness", input.path("completeness").asString("draft"));
			if (input.hasNonNull("parentId")) object.put("parentTypeRef", doc.elementKey(doc.findObject(text(input,"parentId"))));
			object.putArray("attributes");
			object.putObject("identitySpec").put("mode", "SINGLE").putArray("attributes");
			for (String field : List.of("staticConstraints", "termRefs", "actions", "source", "categoryIds")) {
				require(!input.has(field) || input.path(field).isArray(), field + " 必须为数组");
				object.putArray(field);
			}
			for (String field : List.of("identitySpec","staticConstraints","termRefs","actions","source","categoryIds","scope","boundary","owner"))
				if (input.has(field)) object.set(field,input.path(field));
		}
		for (var entry : relations.entrySet()) {
			String key = entry.getKey();
			ObjectNode input = (ObjectNode)entry.getValue().deepCopy();
			if (!before.containsKey(key)) service.assertGloballyUnique(doc, key, null);
			String source = text(input,"sourceId");
			input.put("sourceType",source);
			input.set("targetType",input.path("targetIds"));
			require(!input.has("recordSchema"),"请将关系记录的属性和标识写在 attributes 和 identitySpec 中");
			if (input.has("attributes") || input.has("identitySpec")) {
				ObjectNode schema = input.putObject("recordSchema");
				schema.set("attributes",input.has("attributes") ? input.path("attributes") : JSON.arrayNode());
				if (input.has("identitySpec")) schema.set("identitySpec",input.path("identitySpec"));
			}
			ObjectNode relation = service.buildRelation(doc, key, input, null);
			relation.put("packageId", id).put("status",input.path("status").asString("active"));
			for (String field : List.of("source","owner")) if (input.has(field)) relation.set(field,input.path(field));
			if (!before.containsKey(key)) doc.addRelation(relation);
			else {
				ObjectNode current = doc.findRelation(key);
				current.removeAll();
				current.setAll(relation);
			}
		}
		for (var entry : objects.entrySet()) {
			ObjectNode object = doc.findObject(entry.getKey());
			// record() checks consumers of changed definitions after comparing the complete package.
			service.applyAttributes(doc, object, entry.getValue(), false);
			service.validateIdentitySpec(object, object.path("identitySpec"),entry.getKey());
		}
		TypeSchema types = new TypeSchema(doc.schemaSnapshot());
		types.validate();
		for (String key : objects.keySet()) record(doc, service, types, before.get(key), doc.findObject(key), "object");
		for (String key : relations.keySet()) record(doc, service, types, before.get(key), doc.findRelation(key), "relation");
		return report;
	}

	private static ObjectNode portable(JsonNode input) {
		ObjectNode value = (ObjectNode)input.deepCopy();
		value.remove(INTERNAL);
		return value;
	}

	private static ObjectNode comparable(ObjectNode item) {
		ObjectNode value = portable(item);
		if (item.has("sourceType")) {
			if (!value.path("targetType").isArray()) value.set("targetType", JSON.arrayNode().add(item.path("targetType")));
		} else {
			if (!value.has("categoryIds")) value.putArray("categoryIds");
			if (!value.has("isAbstract")) value.put("isAbstract", false);
			if (!value.has("lifecycle")) value.put("lifecycle", "ACTIVE");
		}
		return value;
	}

	private void record(ModelDocument doc, ModelingService service, TypeSchema types, ObjectNode old, ObjectNode item, String kind) {
		String key = text(item,"id");
		if (old == null) {
			added.add(key);
			item.put("revision",1);
			service.stampCreated(item);
		} else {
			if (comparable(old).equals(comparable(item)) && old.path("parentTypeRef").equals(item.path("parentTypeRef"))) {
				item.removeAll();
				item.setAll(old);
				return;
			}
			compareDefinition(key, old, item, types);
			service.protectExternal(doc, kind, key);
			if ("object".equals(kind)) for (JsonNode child : doc.objects()) {
				String childId = text(child,"id");
				if (!childId.equals(key) && types.assignable(childId,key)) service.protectExternal(doc, kind, childId);
			}
			for (String field : List.of("graph","createdAt","createdBy")) if (old.has(field)) item.set(field,old.path(field));
			item.put("revision", old.path("revision").asInt(1)+1).put("updatedAt",Instant.now().toString());
			changed.add(key);
		}
		doc.appendRevision(key, "PACKAGE_PUBLISHED", "发布模型包 " + id, "modeler-local", item);
	}

	private static ObjectNode presentation(ObjectNode properties, String packageId) {
		if (packageId.isEmpty()) return properties.withObject("workspacePresentation");
		for (JsonNode pack : properties.path("graphPackages"))
			if (packageId.equals(pack.path("id").asString())) return (ObjectNode)pack;
		throw ApiException.badRequest("GRAPH_PACKAGE_INVALID", "未找到模型包：" + packageId);
	}

	static String owner(JsonNode node) { return node.path("packageId").asString(""); }

	static void applyCategories(ModelDocument doc, ObjectNode item, JsonNode input) {
		if (!input.has("categoryIds")) return;
		ObjectNode metadata = presentation(doc.properties(), owner(item));
		refs(input, "categoryIds", index(metadata, "categories", false, true), false);
		if (!owner(item).isEmpty() || item.has("categoryIds")) item.set("categoryIds",input.path("categoryIds").deepCopy());
	}

	static void assign(ModelDocument doc, ObjectNode item, String packageId) {
		if (packageId.isEmpty()) return;
		presentation(doc.properties(), packageId);
		item.put("packageId", packageId);
	}

	/** Keep editable references portable when IDs change. Never silently drop a saved path. */
	static void reconcile(ModelDocument doc, ObjectNode properties, String oldId, ObjectNode item) {
		String owner = owner(item);
		if (owner.isEmpty() && !properties.has("workspacePresentation")) return;
		ObjectNode meta = presentation(properties, owner);
		String newId = item.path("id").asString("");
		if (oldId != null && !oldId.equals(newId)) {
			for (JsonNode style : meta.path("appearance").path("objectOverrides"))
				if (oldId.equals(style.path("id").asString())) ((ObjectNode)style).put("id", newId);
			for (JsonNode view : meta.path("views")) {
				rename(view.path("emphasis").path("objectIds"), oldId, newId);
				for (String field : List.of("branches","inheritedBranches"))
					for (JsonNode branch : view.path("emphasis").path(field))
						for (String endpoint : List.of("sourceId", "targetId"))
							if (oldId.equals(branch.path(endpoint).asString())) ((ObjectNode)branch).put(endpoint, newId);
				for (JsonNode group : view.path("groups")) rename(group.path("objectIds"), oldId, newId);
				for (JsonNode path : view.path("paths")) for (JsonNode step : path.path("steps"))
					if (oldId.equals(step.path("targetId").asString())) ((ObjectNode)step).put("targetId", newId);
			}
		}
		checkPresentation(doc, owner, meta);
	}

	private static void rename(JsonNode ids, String from, String to) {
		if (ids instanceof ArrayNode array) for (int i = 0; i < array.size(); i++)
			if (from.equals(array.get(i).asString())) array.set(i, JSON.stringNode(to));
	}

	private static void checkPresentation(ModelDocument doc, String owner, ObjectNode meta) {
		Map<String, JsonNode> objects = new LinkedHashMap<>(), relations = new LinkedHashMap<>();
		for (JsonNode node : doc.objects()) if (owner.equals(owner(node))) objects.put(text(node, "id"), node);
		for (JsonNode node : doc.relations()) if (owner.equals(owner(node))) {
			JsonNode targets = node.path("targetType");
			ObjectNode link = JSON.objectNode().put("sourceId", text(node,"sourceType"));
			link.set("targetIds", targets.isArray() ? targets : JSON.arrayNode().add(targets));
			relations.put(text(node,"id"), link);
		}
		for (JsonNode style : index(meta.path("appearance"), "objectOverrides", false, false).values())
			require(objects.containsKey(text(style,"id")), "对象仍有显示配置，请先清除图标和颜色：" + style.path("id"));
		checkViews(meta, objects, relations, new TypeSchema(doc.schemaSnapshot())::parent);
	}

	static ObjectNode updatePresentation(ModelDocument doc, ObjectNode properties, ObjectNode input) {
		String packageId = owner(input);
		ObjectNode meta = presentation(properties, packageId);
		if (input.has("views")) {
			meta.set("views", input.path("views"));
			meta.put("viewsRevision", meta.path("viewsRevision").asInt(0)+1);
		}
		if (input.has("objectOverrides")) {
			for (JsonNode style : index(input,"objectOverrides",true,false).values())
				for (String key : List.of("iconKey","colorKey")) if (style.has(key)) text(style,key);
			meta.withObject("appearance").set("objectOverrides", input.path("objectOverrides"));
			meta.put("appearanceRevision", meta.path("appearanceRevision").asInt(0)+1);
		}
		checkPresentation(doc,packageId,meta);
		return meta;
	}

	static void checkOwnership(ModelDocument doc, ObjectNode item) {
		String packageId = owner(item);
		if (item.has("sourceType")) {
			requireSamePackage(doc, packageId, text(item,"sourceType"));
			JsonNode targets = item.path("targetType");
			if (targets.isArray()) for (JsonNode t : targets) requireSamePackage(doc,packageId,t.asString());
			else requireSamePackage(doc,packageId,targets.asString());
		} else {
			String parent = new TypeSchema(doc.schemaSnapshot()).parent(item);
			if (!parent.isBlank()) requireSamePackage(doc,packageId,parent);
		}
		for (JsonNode field : (item.has("sourceType") ? item.path("recordSchema") : item).path("attributes")) {
			for (JsonNode target : field.path("referenceTarget")) requireSamePackage(doc,packageId,target.asString());
			if (field.hasNonNull("relationRef")) {
				ObjectNode relation = doc.findRelation(text(field,"relationRef"));
				require(relation != null && packageId.equals(owner(relation)), "引用的关系须属于同一模型包");
			}
		}
	}

	private static void requireSamePackage(ModelDocument doc, String packageId, String id) {
		ObjectNode target = doc.findObject(id);
		require(target != null && packageId.equals(owner(target)), "引用的对象须属于同一模型包：" + id);
	}

	static ObjectNode export(ModelDocument doc, String packageId) {
		ObjectNode body = JSON.objectNode().put("kind",KIND).put("schemaVersion","2.0-draft");
		JsonNode metadata = presentation(doc.properties(), packageId);
		ObjectNode model = body.putObject("model").put("id",metadata.path("id").asString("workspace"))
			.put("name",metadata.path("name").asString("工作空间模型")).put("version",metadata.path("version").asString(String.valueOf(doc.modelVersion())));
		Map<String,String> keys = new LinkedHashMap<>();
		for (JsonNode link : metadata.path("domains")) keys.put(text(link,"domainId"),text(link,"id"));
		if (metadata.has("categories")) model.set("categories", metadata.path("categories"));
		for (String field : List.of("appearance","views")) if (metadata.has(field)) body.set(field,metadata.path(field));
		TypeSchema types = new TypeSchema(doc.schemaSnapshot());
		ArrayNode domains = model.putArray("domains"), objects = model.putArray("objectTypes"), relations = model.putArray("relationTypes");
		for (JsonNode node : doc.objects()) {
			if (!packageId.equals(node.path("packageId").asString(""))) continue;
			ObjectNode item = portable(node);
			item.put("domainId", keys.computeIfAbsent(text(node,"domainId"), k -> k));
			item.put("abstract", node.path("isAbstract").asBoolean(false));
			item.remove("isAbstract");
			if (!types.parent(node).isBlank()) item.put("parentId",types.parent(node));
			objects.add(item);
		}
		for (JsonNode node : doc.relations()) {
			if (!packageId.equals(node.path("packageId").asString(""))) continue;
			ObjectNode item = portable(node);
			item.remove(List.of("domainId", "crossDomainDeclared"));
			item.put("sourceId",text(node,"sourceType"));
			JsonNode targets = node.path("targetType");
			item.set("targetIds",targets.isArray() ? targets : JSON.arrayNode().add(targets));
			for (String field : List.of("attributes","identitySpec")) if (node.path("recordSchema").has(field))
				item.set(field,node.path("recordSchema").path(field));
			item.remove(List.of("sourceType","targetType","recordSchema"));
			relations.add(item);
		}
		for (JsonNode domain : doc.domainViews()) {
			String key = keys.get(text(domain,"domainId"));
			if (key != null) domains.addObject().put("id",key).put("name",text(domain,"name"))
					.put("code",domain.path("code").asString("")).put("description",domain.path("description").asString(""));
		}
		return body;
	}
}
