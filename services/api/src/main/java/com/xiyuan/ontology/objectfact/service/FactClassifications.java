package com.xiyuan.ontology.objectfact.service;

import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import com.xiyuan.ontology.objectfact.api.FactException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ArrayNode;
import tools.jackson.databind.node.JsonNodeFactory;
import tools.jackson.databind.node.ObjectNode;

/** Stable term IDs are independent of names and paths. All operations run on the candidate fact revision. */
final class FactClassifications {
	private FactClassifications() {}
	static final String KEY = "classificationDimensions";

	static void change(ObjectNode state, ObjectNode command, FactCatalog catalog, ObjectNode record) {
		ArrayNode dimensions = state.withArray(KEY);
		String op = command.path("op").asString("");
		String id = command.path("id").asString("");
		ObjectNode current = find(dimensions, id);
		record.put("action", op);
		if ("link".equals(op) || "inherit".equals(op)) {
			JsonNode ids = command.path("ids");
			check(ids.isArray() && !ids.isEmpty() && command.path("linked").isBoolean(), "请选择要关联或移除的维度");
			boolean linked = command.path("linked").asBoolean();
			String requested = optionalType(command);
			ArrayNode names = record.putArray("names");
			for (JsonNode key : ids) {
				ObjectNode existing = find(dimensions, key.asString(""));
				check(existing != null, "维度已不存在");
				String previous = existing.path("objectTypeRef").asString("");
				names.add(existing.path("name").asString());
				if ("inherit".equals(op)) {
					requireLinked(existing);
					JsonNode type = catalog.objects.get(requested);
					check(type != null && !previous.equals(requested), "请选择有效的子类型");
					String parent = type.path("parentTypeId").asString("");
					check(!parent.isBlank() && applies(existing, parent), "仅可继承直接父类型已启用的维度");
					ArrayNode selected = existing.withArray("inheritedTypeRefs");
					if (linked) {
						if (!applies(existing, requested)) selected.add(requested);
					} else {
						for (int i = 0; i < selected.size(); i++) {
							if (requested.equals(selected.get(i).asString())) { selected.remove(i); break; }
						}
						if (selected.isEmpty()) existing.remove("inheritedTypeRefs");
					}
					continue;
				}
				if (!linked) {
					check(requested.isBlank() || requested.equals(previous), "请从原始定义类型撤下维度");
					requireNoChildren(existing);
				}
				if (linked) {
					String target = requested.isEmpty() ? previous : requested;
					check(!target.isEmpty() && catalog.objects.containsKey(target), "请选择有效的关联对象");
					check(previous.isEmpty() || previous.equals(target)
						|| (!existing.path("linked").asBoolean() && existing.path("links").isEmpty()),
						"维度已关联其他对象或仍有归属，请先移除原关联并清空归属");
					existing.put("objectTypeRef", target);
				} else if (existing.path("links").isEmpty()) {
					existing.put("objectTypeRef", "");
				}
				existing.put("linked", linked);
			}
			validate(state, catalog);
			record.put("linked", linked);
			if (!requested.isEmpty()) record.put("targetType", requested);
			record.set("ids", ids.deepCopy());
			return;
		}
		check(current != null || op.equals("create"), "维度已不存在");
		if (op.equals("create") || op.equals("configure")) {
			ObjectNode next = definition(command.path("dimension"), catalog);
			JsonNode inherited = command.path("dimension").path("inheritedTypeRefs");
			check(inherited.isMissingNode() || (inherited.isArray() &&
					(inherited.isEmpty() || (current != null && inherited.equals(current.path("inheritedTypeRefs"))))),
					"请使用继承操作修改适用类型");
			check(id.equals(next.path("id").asString()), "维度标识不一致");
			if (op.equals("create")) {
				check(current == null, "维度标识重复");
				dimensions.add(next);
			} else {
				check(current.path("objectTypeRef").equals(next.path("objectTypeRef")), "不能变更适用对象");
				if (current.has("inheritedTypeRefs")) next.set("inheritedTypeRefs", current.path("inheritedTypeRefs"));
				next.set("links", current.path("links"));
				next.set("linked", current.path("linked"));
				dimensions.set(indexOf(dimensions, id), next);
			}
			current = next;
		} else if (op.equals("assign")) {
			requireLinked(current);
			JsonNode changes = command.path("changes");
			check(changes.isObject() && !changes.isEmpty(), "请选择实例");
			Map<String, String> types = instanceTypes(state);
			for (String key : changes.propertyNames()) {
				check(applies(current, types.get(key)), "实例不存在或该维度不适用于此对象");
				put(current, key, changes.path(key));
			}
			record.put("count", changes.size());
			record.set("changes", changes.deepCopy());
		} else if (op.equals("delete")) {
			requireNoChildren(current);
			check(current.path("links").isEmpty(), "请先清空此维度下的实例归属");
			dimensions.remove(indexOf(dimensions, id));
		} else throw invalid("不支持的分类操作");
		record.put("dimensionId", id).put("name", current.path("name").asString());
		validate(state, catalog);
	}

	static void patch(ObjectNode state, JsonNode instance, JsonNode changes, ObjectNode record, FactCatalog catalog) {
		if (changes.isMissingNode()) return;
		check(changes.isObject(), "分类归属必须按维度提交");
		for (String id : changes.propertyNames()) {
			ObjectNode dimension = find(state.withArray(KEY), id);
			check(dimension != null && applies(dimension, instance.path("objectTypeRef").asString()), "该维度不适用于此对象");
			requireLinked(dimension);
			put(dimension, instance.path("instanceId").asString(), changes.path(id));
		}
		validate(state, catalog);
		record.set("classifications", changes.deepCopy());
	}

	static void clear(ObjectNode state, String id) {
		for (JsonNode dimension : state.path(KEY)) {
			if (id == null) ((ObjectNode) dimension).putObject("links");
			else ((ObjectNode) dimension.path("links")).remove(id);
		}
	}

	static void restore(ObjectNode state, JsonNode input, FactCatalog catalog, Map<String, String> keys, boolean replace) {
		if (input.isMissingNode()) {
			if (replace) clear(state, null);
			return;
		}
		check(input.isArray(), "分类维度应为数组");
		ArrayNode dimensions = replace ? state.putArray(KEY) : state.withArray(KEY);
		Set<String> seen = new HashSet<>();
		for (JsonNode value : input) {
			ObjectNode dim = definition(value, catalog);
			if (value.has("inheritedTypeRefs")) {
				JsonNode inherited = value.path("inheritedTypeRefs");
				check(inherited.isArray(), "继承类型必须为数组");
				if (!inherited.isEmpty()) dim.set("inheritedTypeRefs", inherited.deepCopy());
			}
			String id = dim.path("id").asString();
			check(seen.add(id), "重复的分类维度标识");
			ObjectNode existing = find(dimensions, id);
			if (existing != null) {
				ObjectNode expected = existing.deepCopy();
				expected.putObject("links");
				check(scope(expected, catalog).equals(scope(dim, catalog)), "分类适用范围与当前工作空间冲突");
				expected.remove("inheritedTypeRefs");
				dim.remove("inheritedTypeRefs");
				check(expected.equals(dim), "分类目录与当前工作空间冲突，请核对维度后重新导入");
				dim = existing;
			} else dimensions.add(dim);
			JsonNode links = value.path("links");
			check(links.isObject(), "缺少分类归属");
			for (String key : links.propertyNames()) {
				check(keys.containsKey(key), "分类归属引用了文件外的实例");
				put(dim, keys.get(key), links.path(key));
			}
		}
		validate(state, catalog);
	}

	private static String optionalType(JsonNode input) {
		JsonNode type = input.path("objectTypeRef");
		if (type.isMissingNode() || type.isNull()) return "";
		check(type.isString(), "关联对象标识应为字符串");
		return type.asString().strip();
	}

	private static ObjectNode definition(JsonNode input, FactCatalog catalog) {
		ObjectNode next = JsonNodeFactory.instance.objectNode();
		String type = optionalType(input);
		check(type.isEmpty() || catalog.objects.containsKey(type), "适用对象不存在");
		check(!type.isEmpty() || !input.path("linked").asBoolean(false), "关联维度时请选择适用对象");
		next.put("id", identifier(input)).put("objectTypeRef", type).put("name", text(input, "name"));
		check(!input.has("linked") || input.path("linked").isBoolean(), "关联状态无效");
		next.put("linked", input.path("linked").asBoolean(false));
		for (String field : List.of("multi", "leaf", "filter", "summary")) {
			check(input.path(field).isBoolean(), "维度配置不完整");
			next.put(field, input.path(field).asBoolean());
		}
		check(input.path("terms").isArray(), "分类目录应为数组");
		ArrayNode terms = next.putArray("terms");
		for (JsonNode item : input.path("terms")) {
			terms.addObject().put("id", identifier(item)).put("name", text(item, "name"))
				.put("parentId", item.path("parentId").asString("")).put("code", item.path("code").asString("").strip());
		}
		next.putObject("links");
		return next;
	}

	private static Map<String, String> instanceTypes(ObjectNode state) {
		Map<String, String> instances = new HashMap<>();
		for (JsonNode instance : state.path("instances"))
			instances.put(instance.path("instanceId").asString(), instance.path("objectTypeRef").asString());
		return instances;
	}

	private static void requireNoChildren(JsonNode dim) {
		check(dim.path("inheritedTypeRefs").isEmpty(), "下游类型仍在继承，请先逐级取消继承：" + dim.path("inheritedTypeRefs"));
	}

	static boolean applies(JsonNode dim, String type) {
		return type != null && dim.path("linked").asBoolean()
				&& (type.equals(dim.path("objectTypeRef").asString())
				|| dim.path("inheritedTypeRefs").valueStream().anyMatch(ref -> type.equals(ref.asString())));
	}

	/** A choice is local to one parent edge. Never infer eligibility from mere ancestry. */
	private static Set<String> scope(JsonNode dim, FactCatalog catalog) {
		Set<String> types = new HashSet<>();
		String source = dim.path("objectTypeRef").asString("");
		if (!source.isBlank()) {
			check(catalog.objects.containsKey(source), "分类来源对象不存在：" + source);
			types.add(source);
		}
		for (JsonNode ref : dim.path("inheritedTypeRefs")) {
			String id = ref.asString("");
			check(dim.path("linked").asBoolean() && ref.isString() && catalog.objects.containsKey(id) && types.add(id),
					"继承类型不存在、重复或来源未启用：" + id);
		}
		for (String id : types) {
			Set<String> path = new HashSet<>();
			for (String node = id; !source.equals(node); ) {
				String parent = catalog.objects.get(node).path("parentTypeId").asString("");
				check(path.add(node) && types.contains(parent), "下游类型 " + node + " 依赖父类型 " + parent + " 的分类，请先逐级处理继承");
				node = parent;
			}
		}
		return types;
	}

	/** Resolve a directory once for the entire page query. The type test precedes the missing bucket. */
	static java.util.function.BiPredicate<String, String> filter(JsonNode dimensions, String dimensionId, String termId) {
		JsonNode dim = dimensions.valueStream().filter(d -> dimensionId.equals(d.path("id").asString()))
				.findFirst().orElseThrow(() -> invalid("维度已不存在"));
		check(dim.path("linked").asBoolean() && dim.path("filter").asBoolean(), "此维度未启用筛选");
		if (termId.isBlank()) return (id, type) -> applies(dim, type);
		if (":missing".equals(termId)) return (id, type) -> applies(dim, type) && dim.path("links").path(id).isEmpty();
		Map<String, String> parents = new HashMap<>();
		for (JsonNode term : dim.path("terms")) parents.put(term.path("id").asString(), term.path("parentId").asString(""));
		check(parents.containsKey(termId), "分类项不存在");
		Set<String> terms = new HashSet<>();
		for (String key : parents.keySet()) {
			for (String node = key; node != null && !node.isBlank(); node = parents.get(node)) {
				if (node.equals(termId)) { terms.add(key); break; }
			}
		}
		return (id, type) -> applies(dim, type) && dim.path("links").path(id).valueStream().anyMatch(value -> terms.contains(value.asString()));
	}

	static void validate(ObjectNode state, FactCatalog catalog) {
		Set<String> ids = new HashSet<>();
		Map<String, String> instances = instanceTypes(state);
		for (JsonNode dim : state.path(KEY)) {
			String type = dim.path("objectTypeRef").asString();
			check(!type.isBlank() || (!dim.path("linked").asBoolean() && dim.path("links").isEmpty()), "独立维度不能包含实例归属");
			check(ids.add(dim.path("id").asString()), "维度标识重复");
			Set<String> types = scope(dim, catalog);
			Map<String, String> parents = new HashMap<>();
			Set<String> siblings = new HashSet<>(), codes = new HashSet<>(), branches = new HashSet<>();
			for (JsonNode item : dim.path("terms")) {
				String parent = item.path("parentId").asString(), code = item.path("code").asString();
				check(parents.put(item.path("id").asString(), parent) == null, "分类项标识重复");
				check(siblings.add(parent + "\n" + item.path("name").asString()), "同级分类项名称重复");
				check(code.isEmpty() || codes.add(code), "同一维度下分类编码不能重复");
				branches.add(parent);
			}
			for (String id : parents.keySet()) {
				Set<String> seen = new HashSet<>();
				for (String node = id; !node.isEmpty(); node = parents.get(node)) {
					check(parents.containsKey(node), "上级分类不存在，请先移动或删除子项");
					check(seen.add(node), "不能移到自身或下级分类中");
					check(seen.size() <= 64, "分类层级不能超过 64 层");
				}
			}
			JsonNode links = dim.path("links");
			for (String key : links.propertyNames()) {
				check(types.contains(instances.get(key)), "实例 " + key + " 不在维度适用范围，请先迁移或清空归属");
				JsonNode values = links.path(key);
				check(dim.path("multi").asBoolean() || values.size() <= 1, "单选维度只能保留一个分类，请先调整已有归属");
				Set<String> assigned = new HashSet<>();
				for (JsonNode value : values) {
					String term = value.asString("");
					check(value.isString() && parents.containsKey(term) && assigned.add(term), "分类项不存在、重复或仍有实例使用");
					check(!dim.path("leaf").asBoolean() || !branches.contains(term), "只允许归入末级分类，请先调整非末级的实例归属");
				}
			}
		}
	}

	private static void put(ObjectNode dim, String instance, JsonNode terms) {
		check(terms.isArray(), "分类归属应为数组");
		ObjectNode links = dim.withObject("links");
		if (terms.isEmpty()) links.remove(instance);
		else links.set(instance, terms.deepCopy());
	}
	private static String text(JsonNode node, String field) {
		String value = node.path(field).asString("").strip();
		check(node.path(field).isString() && !value.isBlank(), "请填写维度或分类项名称及标识");
		return value;
	}
	private static String identifier(JsonNode node) {
		String id = text(node, "id");
		check(id.matches("[A-Za-z0-9][A-Za-z0-9_-]{0,127}") && !Set.of("constructor","prototype","toString").contains(id), "分类标识格式无效");
		return id;
	}
	private static int indexOf(ArrayNode dims, String id) {
		for (int i = 0; i < dims.size(); i++) if (id.equals(dims.get(i).path("id").asString())) return i;
		return -1;
	}
	private static ObjectNode find(ArrayNode dims, String id) {
		int i = indexOf(dims, id);
		return i < 0 ? null : (ObjectNode) dims.get(i);
	}
	private static void requireLinked(ObjectNode dim) { check(dim.path("linked").asBoolean(), "请先关联此维度"); }
	private static void check(boolean condition, String message) { if (!condition) throw invalid(message); }
	private static FactException invalid(String message) { return new FactException(400, "OF_CLASSIFICATION_INVALID", message); }
}
