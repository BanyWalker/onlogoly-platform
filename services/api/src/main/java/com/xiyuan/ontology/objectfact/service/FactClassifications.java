package com.xiyuan.ontology.objectfact.service;

import com.xiyuan.ontology.modeling.AttributeTypes;
import java.util.function.Function;
import java.util.function.Supplier;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashSet;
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
	private static final String ROOTS = "branchRootsByType";
	private static final String DIRECT = "objectTypeRefs";
	private static final String DETACHED = "detachedTypeRefs";

	// Old revisions only have a scalar reference. Once a dimension has been
	// edited the arrays are authoritative; the scalar remains a display fallback.
	private static Set<String> references(JsonNode dim, String key) {
		Set<String> result = new LinkedHashSet<>();
		if (dim.has(key)) {
			check(dim.path(key).isArray(), "对象类型须为数组");
			for (JsonNode ref : dim.path(key)) {
				String id = ref.asString("");
				check(ref.isString() && !id.isBlank() && result.add(id), "对象类型为空或重复：" + id);
			}
		} else if (!dim.has(DIRECT) && !dim.has(DETACHED) && DIRECT.equals(key) == dim.path("linked").asBoolean(false)) {
			String legacy = dim.path("objectTypeRef").asString("");
			if (!legacy.isBlank()) result.add(legacy);
		}
		return result;
	}

	private static void storeBindings(ObjectNode dim, Set<String> direct, Set<String> detached) {
		direct.forEach(dim.putArray(DIRECT)::add);
		if (detached.isEmpty()) dim.remove(DETACHED);
		else detached.forEach(dim.putArray(DETACHED)::add);
		dim.put("linked", !direct.isEmpty());
		dim.put("objectTypeRef", direct.stream().findFirst().orElseGet(() -> detached.stream().findFirst().orElse("")));
	}

	private static void bind(ObjectNode dim, Set<String> next, Map<String, String> instances) {
		Set<String> detached = references(dim, DETACHED);
		detached.removeAll(next);
		for (String previous : references(dim, DIRECT)) {
			if (next.contains(previous)) continue;
			if (dim.path("links").propertyNames().stream().anyMatch(key -> previous.equals(instances.get(key)))) detached.add(previous);
			else clearRoots(dim, previous);
		}
		storeBindings(dim, next, detached);
	}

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
			Map<String,String> instances = linked ? Map.of() : instanceTypes(state);
			ArrayNode names = record.putArray("names");
			for (JsonNode key : ids) {
				ObjectNode existing = find(dimensions, key.asString(""));
				check(existing != null, "维度已不存在");
				Set<String> direct = references(existing, DIRECT);
				names.add(existing.path("name").asString());
				if ("inherit".equals(op)) {
					requireLinked(existing);
					JsonNode type = catalog.objects.get(requested);
					check(type != null && !direct.contains(requested), "直接绑定的类型不能同时继承该维度");
					String parent = type.path("parentTypeId").asString("");
					check(!parent.isBlank() && applies(existing, parent), "仅可继承直接父类型已启用的维度");
					ArrayNode selected = existing.withArray("inheritedTypeRefs");
					if (linked) {
						Set<String> detached = references(existing, DETACHED);
						if (detached.remove(requested)) storeBindings(existing, direct, detached);
						if (!applies(existing, requested)) selected.add(requested);
					} else {
						check(applies(existing, requested), "此类型未继承该维度");
						for (int i = 0; i < selected.size(); i++) {
							if (requested.equals(selected.get(i).asString())) { selected.remove(i); break; }
						}
						if (selected.isEmpty()) existing.remove("inheritedTypeRefs");
						clearRoots(existing, requested);
					}
					continue;
				}
				String target = requested;
				if (target.isBlank()) {
					Set<String> candidates = linked && direct.isEmpty() ? references(existing, DETACHED) : direct;
					check(candidates.size() == 1, "请指定要操作的对象类型");
					target = candidates.iterator().next();
				}
				check(catalog.objects.containsKey(target), "请选择有效的关联对象");
				if (linked) direct.add(target);
				else check(direct.remove(target), "该类型没有直接绑定此维度");
				bind(existing, direct, instances);
			}
			validate(state, catalog);
			record.put("linked", linked);
			if (!requested.isEmpty()) record.put("targetType", requested);
			record.set("ids", ids.deepCopy());
			return;
		}
		check(current != null || op.equals("create"), "维度已不存在");
		if (op.equals("bindings") || op.equals("bind-and-restrict")) {
			check(command.path(DIRECT).isArray(), "请提供要绑定的对象类型列表");
			Set<String> next = references(command, DIRECT);
			references(current, DIRECT).forEach(record.putArray("previousTypeRefs")::add);
			bind(current, next, instanceTypes(state));
			record.set(DIRECT, current.path(DIRECT).deepCopy());
			if (op.equals("bind-and-restrict")) {
				JsonNode updates = command.path("ranges");
				check(updates.isObject() && !updates.isEmpty(), "请按对象类型提交可选分支");
				for (String type : updates.propertyNames()) {
					check(next.contains(type), "只能调整直接关联对象的可选分支：" + type);
					setRoots(current, type, updates.path(type));
				}
				record.set("ranges", updates.deepCopy());
			}
		} else if (op.equals("create") || op.equals("configure") || op.equals("configure-and-bind")) {
			ObjectNode next = definition(command.path("dimension"), catalog);
			JsonNode inherited = command.path("dimension").path("inheritedTypeRefs");
			check(inherited.isMissingNode() || (inherited.isArray() &&
					(inherited.isEmpty() || (current != null && inherited.equals(current.path("inheritedTypeRefs"))))),
					"请使用继承操作修改适用类型");
			check(id.equals(next.path("id").asString()), "维度标识不一致");
			if (!op.equals("configure-and-bind")) checkMappings(current, next, catalog, references(current == null ? next : current, DIRECT));
			if (op.equals("create")) {
				check(current == null, "维度标识重复");
				check(references(next, DETACHED).isEmpty() || !next.has(DIRECT), "新维度不能含有历史绑定");
				dimensions.add(next);
			} else {
				check(!command.path("dimension").has("objectTypeRef") || current.path("objectTypeRef").equals(next.path("objectTypeRef")), "请使用绑定操作变更适用对象");
				next.set("objectTypeRef",current.path("objectTypeRef"));
				for (String field : List.of(DIRECT, DETACHED)) {
					check(!next.has(field) || references(next,field).equals(references(current,field)), "请使用绑定操作变更适用对象");
					if (current.has(field)) next.set(field,current.path(field));
					else next.remove(field);
				}
				check(!next.has(ROOTS) || next.path(ROOTS).equals(current.path(ROOTS)), "请从对象类型的分类设置调整可选分支");
				if (current.has(ROOTS)) next.set(ROOTS, current.path(ROOTS));
				if (current.has("inheritedTypeRefs")) next.set("inheritedTypeRefs", current.path("inheritedTypeRefs"));
				next.set("links", current.path("links"));
				next.set("linked", current.path("linked"));
				if (op.equals("configure-and-bind")) {
					check(command.path(DIRECT).isArray(), "请提供要绑定的对象类型列表");
					references(current, DIRECT).forEach(record.putArray("previousTypeRefs")::add);
					bind(next, references(command, DIRECT), instanceTypes(state));
					record.set(DIRECT, next.path(DIRECT).deepCopy());
					checkMappings(current, next, catalog, references(next, DIRECT));
				}
				dimensions.set(indexOf(dimensions, id), next);
			}
			current = next;
		} else if (op.equals("restrict")) {
			String type = optionalType(command);
			check(applies(current, type), "请先关联或继承此维度");
			JsonNode roots = command.path("roots");
			setRoots(current, type, roots);
			record.put("targetType", type).set("roots", roots.deepCopy());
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

	static int restore(ObjectNode state, JsonNode input, FactCatalog catalog, Map<String, String> keys, boolean replace) {
		if (input.isMissingNode()) {
			if (replace) clear(state, null);
			return 0;
		}
		int count = 0;
		check(input.isArray(), "分类维度应为数组");
		ArrayNode previous = state.withArray(KEY);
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
			ObjectNode existing = find(previous, id);
			// Older files do not contain ranges. They cannot clear a workspace's restrictions.
			if (existing != null && existing.has(ROOTS)) {
				check(!value.has(ROOTS) || existing.path(ROOTS).equals(value.path(ROOTS)),
						"维度 " + id + " 的可选分支与当前工作空间冲突，请先在对象类型设置中调整");
				dim.set(ROOTS, existing.path(ROOTS).deepCopy());
			}
			if (existing != null && !replace) {
				ObjectNode expected = existing.deepCopy();
				expected.putObject("links");
				check(scope(expected, catalog).equals(scope(dim, catalog))
						&& references(expected,DIRECT).equals(references(dim,DIRECT))
						&& references(expected,DETACHED).equals(references(dim,DETACHED)), "分类适用范围与当前工作空间冲突");
				for (String field : List.of("inheritedTypeRefs", DIRECT, DETACHED, "objectTypeRef")) {
					expected.remove(field);
					dim.remove(field);
				}
				check(expected.equals(dim), "分类目录与当前工作空间冲突，请核对维度后重新导入");
				dim = existing;
			} else dimensions.add(dim);
			JsonNode links = value.path("links");
			check(links.isObject(), "缺少分类归属");
			for (String key : links.propertyNames()) {
				check(keys.containsKey(key), "分类归属引用了文件外的实例");
				put(dim, keys.get(key), links.path(key));
				count += links.path(key).size();
			}
		}
		validate(state, catalog);
		return count;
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
		next.put("id", identifier(input)).put("objectTypeRef", type).put("name", text(input, "name"));
		check(!input.has("linked") || input.path("linked").isBoolean(), "关联状态无效");
		if (input.has(DIRECT) || input.has(DETACHED)) {
			Set<String> direct = references(input, DIRECT), detached = references(input, DETACHED);
			check(!input.has("linked") || input.path("linked").asBoolean() == !direct.isEmpty(), "关联状态与所选对象类型不一致");
			storeBindings(next, direct, detached);
			check(type.isEmpty() || next.path("objectTypeRef").asString().equals(type), "兼容字段与首个绑定类型不一致");
		} else {
			check(!type.isEmpty() || !input.path("linked").asBoolean(false), "关联维度时请选择适用对象");
			next.put("linked", input.path("linked").asBoolean(false));
		}
		if (input.has(ROOTS)) {
			check(input.path(ROOTS).isObject(), "可选分支应按对象类型配置");
			if (!input.path(ROOTS).isEmpty()) next.set(ROOTS, input.path(ROOTS).deepCopy());
		}
		for (String field : List.of("multi", "leaf", "filter", "summary")) {
			check(input.path(field).isBoolean(), "维度配置不完整");
			next.put(field, input.path(field).asBoolean());
		}
		check(input.path("terms").isArray(), "分类目录应为数组");
		ArrayNode terms = next.putArray("terms");
		for (JsonNode item : input.path("terms")) {
			ObjectNode term = terms.addObject().put("id", identifier(item)).put("name", text(item, "name"))
				.put("parentId", item.path("parentId").asString("")).put("code", item.path("code").asString("").strip());
			if (item.has("linkedTypeRef")) {
				JsonNode ref = item.path("linkedTypeRef");
				check(ref.isString() && catalog.objects.containsKey(ref.asString()), "分类关联的对象类型不存在");
				term.put("linkedTypeRef", ref.asString());
			}
			if (item.has("requirements")) {
				check(item.path("requirements").isArray(), "专属规则须为数组");
				Set<String> seen = new HashSet<>();
				for (JsonNode rule : item.path("requirements")) {
					String kind = text(rule, "kind"), ref = text(rule, "ref");
					check(term.has("linkedTypeRef"), "仅关联已有类型的分类项可设置专属规则");
					check(seen.add(kind + ":" + ref), "专属规则重复");
					check(rule.size() == 2 && ruleField(catalog, term.path("linkedTypeRef").asString(), kind, ref) != null,
						"请选择该类型已有的属性或出向关系");
					term.withArray("requirements").addObject().put("kind", kind).put("ref", ref);
				}
			}
			if (item.has("description")) {
				check(item.path("description").isString(), "分类说明应为字符串");
				String description = item.path("description").asString().strip();
				if (!description.isEmpty()) term.put("description", description);
			}
		}
		next.putObject("links");
		return next;
	}

	// Changing the dimension scope can temporarily suspend a mapping. Preserve it
	// across unrelated edits, but validate new or changed targets against the live scope.
	private static void checkMappings(ObjectNode current, ObjectNode next, FactCatalog catalog, Set<String> direct) {
		Map<String,String> previous = new HashMap<>();
		if (current != null) for (JsonNode term : current.path("terms"))
			previous.put(term.path("id").asString(), term.path("linkedTypeRef").asString(""));
		for (JsonNode term : next.path("terms")) {
			if (!term.has("linkedTypeRef")) continue;
			String target = term.path("linkedTypeRef").asString();
			if (target.equals(previous.get(term.path("id").asString()))) continue;
			check(inScope(catalog, direct, target), "关联类型须为维度适用对象之一或其子类型");
		}
	}

	private static boolean inScope(FactCatalog catalog, Set<String> direct, String type) {
		return direct.stream().anyMatch(root -> catalog.assignable(type, root));
	}

	private static JsonNode ruleField(FactCatalog catalog, String owner, String kind, String ref) {
		if ("relation".equals(kind)) {
			JsonNode relation = catalog.relations.get(ref);
			return relation != null && catalog.assignable(owner, relation.path("sourceType").asString()) ? relation : null;
		}
		if ("attribute".equals(kind) && catalog.objects.containsKey(owner))
			for (JsonNode field : catalog.objects.get(owner).path("attributes"))
				if (ref.equals(field.path("id").asString())) return field;
		return null;
	}

	// Advisory checks apply after membership. Never mutate instance data or promote a type.
	private static boolean present(JsonNode rule, JsonNode field, JsonNode instance, Set<String> outgoing) {
		if (field == null) return false;
		if ("relation".equals(rule.path("kind").asString())) return outgoing.contains(rule.path("ref").asString());
		if (AttributeTypes.instanceReference(field)) return outgoing.contains(field.path("relationRef").asString());
		JsonNode value = instance.path("propertyValues").path(field.path("name").asString());
		return !value.isMissingNode() && !value.isNull() && !(value.isString() && value.asString().isBlank())
			&& !(value.isContainer() && value.isEmpty());
	}

	private record Check(String instance, String kind, String ref) {}

	/** Read-only projection. No derived nodes or counts enter the persisted directory. */
	static ArrayNode nodeStats(JsonNode dimensions, FactCatalog catalog, Function<String,String> typeOf,
			Function<String,JsonNode> instanceOf, Supplier<Iterable<JsonNode>> relations) {
		Map<String,Set<String>> outgoing = null;
		// Share checks within this snapshot only. Each node still uses its own rule indices.
		Map<Check,Boolean> checks = new HashMap<>();
		ArrayNode result = JsonNodeFactory.instance.arrayNode();
		for (JsonNode dim : dimensions) {
			Set<String> direct = references(dim, DIRECT);
			if (direct.isEmpty() || dim.path("terms").valueStream().noneMatch(t -> t.has("linkedTypeRef"))) continue;
			Map<String,JsonNode> terms = new HashMap<>();
			Map<String,ObjectNode> stats = new HashMap<>();
			for (JsonNode term : dim.path("terms")) terms.put(term.path("id").asString(), term);
			for (JsonNode term : dim.path("terms")) {
				JsonNode owner = term;
				while (owner != null && !owner.has("linkedTypeRef")) owner = terms.get(owner.path("parentId").asString(""));
				if (owner == null) continue;
				String type = owner.path("linkedTypeRef").asString();
				if (!inScope(catalog, direct, type)) continue;
				String id = term.path("id").asString();
				ObjectNode row = result.addObject().put("dimensionId", dim.path("id").asString()).put("termId", id)
					.put("owner", type).put("count", 0).put("total", 0);
				row.putArray("examples");
				stats.put(id, row);
			}
			for (String instance : dim.path("links").propertyNames()) {
				String actual = typeOf.apply(instance);
				if (actual == null || !applies(dim, actual)) continue;
				Set<String> seen = new HashSet<>();
				for (JsonNode value : dim.path("links").path(instance)) {
					for (String id = value.asString(); terms.containsKey(id) && seen.add(id); id = terms.get(id).path("parentId").asString("")) {
						ObjectNode row = stats.get(id);
						if (row == null) continue;
						row.put("total", row.path("total").asInt() + 1);
						if (!catalog.assignable(actual, row.path("owner").asString())) continue;
						row.put("count", row.path("count").asInt() + 1);
						if (row.path("examples").size() < 4) row.withArray("examples").add(instance);
						JsonNode rules = terms.get(id).path("requirements");
						if (!rules.isArray() || rules.isEmpty()) continue;
						if (outgoing == null) {
							outgoing = new HashMap<>();
							for (JsonNode edge : relations.get())
								outgoing.computeIfAbsent(edge.path("sourceInstanceId").asString(), key -> new HashSet<>())
									.add(edge.path("relationTypeRef").asString());
						}
						for (int i = 0; i < rules.size(); i++) {
							JsonNode rule = rules.get(i);
							var key = new Check(instance, rule.path("kind").asString(), rule.path("ref").asString());
							Boolean valid = checks.get(key);
							if (valid == null) {
								JsonNode field = ruleField(catalog, row.path("owner").asString(), key.kind(), key.ref());
								valid = present(rule, field, instanceOf.apply(instance), outgoing.getOrDefault(instance, Set.of()));
								checks.put(key, valid);
							}
							if (!valid) row.withObject("missingRules").withArray(instance).add(i);
						}
					}
				}
			}
		}
		return result;
	}

	static Map<String, String> instanceTypes(ObjectNode state) {
		Map<String, String> instances = new HashMap<>();
		for (JsonNode instance : state.path("instances"))
			instances.put(instance.path("instanceId").asString(), instance.path("objectTypeRef").asString());
		return instances;
	}

	private static void requireNoChildren(JsonNode dim) {
		check(dim.path("inheritedTypeRefs").isEmpty(), "下游类型仍在继承，请先逐级取消继承：" + dim.path("inheritedTypeRefs"));
	}

	private static void setRoots(ObjectNode dim, String type, JsonNode roots) {
		check(roots.isArray(), "可选分支须为数组，空数组表示恢复默认范围");
		if (roots.isEmpty()) clearRoots(dim, type);
		else dim.withObject(ROOTS).set(type, roots.deepCopy());
	}

	private static void clearRoots(ObjectNode dim, String type) {
		if (dim.get(ROOTS) instanceof ObjectNode restrictions) {
			restrictions.remove(type);
			if (restrictions.isEmpty()) dim.remove(ROOTS);
		}
	}

	// scope() has already checked every edge up to the source. A narrower override must
	// itself be inside its nearest ancestor's selection, including after a directory move.
	private static Set<String> effective(Map<String, Set<String>> roots, String type, Set<String> sources, FactCatalog catalog) {
		while (!roots.containsKey(type) && !sources.contains(type))
			type = catalog.objects.get(type).path("parentTypeId").asString();
		return roots.get(type);
	}

	private static boolean allowed(Set<String> roots, String term, Map<String, String> parents) {
		if (roots == null) return true;
		for (String id = term; !id.isEmpty(); id = parents.get(id)) if (roots.contains(id)) return true;
		return false;
	}

	private static Map<String, Set<String>> ranges(JsonNode dim, Set<String> types, Map<String, String> parents, FactCatalog catalog) {
		Map<String, Set<String>> roots = new HashMap<>();
		Set<String> sources = references(dim, DIRECT);
		sources.addAll(references(dim, DETACHED));
		for (String type : dim.path(ROOTS).propertyNames()) {
			JsonNode selection = dim.path(ROOTS).path(type);
			check(types.contains(type) && selection.isArray() && !selection.isEmpty(), "无效的分类分支配置：" + type);
			Set<String> ids = new HashSet<>();
			for (JsonNode root : selection) {
				String id = root.asString("");
				check(root.isString() && parents.containsKey(id) && ids.add(id),
					"类型 " + type + " 在维度 " + dim.path("id").asString() + " 的分支不存在或重复：" + id);
			}
			roots.put(type, ids);
		}
		if (roots.isEmpty()) return roots;
		Map<String, Set<String>> result = new HashMap<>();
		for (String type : types) {
			if (!sources.contains(type) && roots.containsKey(type)) {
				String parent = catalog.objects.get(type).path("parentTypeId").asString();
				Set<String> limit = effective(roots, parent, sources, catalog);
				for (String id : roots.get(type)) check(allowed(limit, id, parents),
					"类型 " + type + " 在维度 " + dim.path("id").asString() + " 的分支 " + id + " 超出父级范围，请先调整下游配置");
			}
			result.put(type, effective(roots, type, sources, catalog));
		}
		return result;
	}

	static boolean applies(JsonNode dim, String type) {
		if (type == null || !dim.path("linked").asBoolean()) return false;
		boolean direct = dim.has(DIRECT) ? dim.path(DIRECT).valueStream().anyMatch(ref -> type.equals(ref.asString()))
				: type.equals(dim.path("objectTypeRef").asString());
		return direct || dim.path("inheritedTypeRefs").valueStream().anyMatch(ref -> type.equals(ref.asString()));
	}

	/** A choice is local to one parent edge. Never infer eligibility from mere ancestry. */
	private static Set<String> scope(JsonNode dim, FactCatalog catalog) {
		Set<String> direct = references(dim, DIRECT);
		check(!direct.isEmpty() == dim.path("linked").asBoolean(), "分类关联状态与绑定类型不一致");
		for (String id : direct) check(catalog.objects.containsKey(id), "分类来源对象不存在：" + id);
		Set<String> types = new HashSet<>(direct);
		for (JsonNode ref : dim.path("inheritedTypeRefs")) {
			String id = ref.asString("");
			check(dim.path("linked").asBoolean() && ref.isString() && catalog.objects.containsKey(id) && types.add(id),
					"继承类型不存在、重复或来源未启用：" + id);
		}
		for (String id : types) {
			Set<String> path = new HashSet<>();
			for (String node = id; !direct.contains(node); ) {
				String parent = catalog.objects.get(node).path("parentTypeId").asString("");
				check(path.add(node) && types.contains(parent), "下游类型 " + node + " 依赖父类型 " + parent + " 的分类，请先逐级处理继承");
				node = parent;
			}
		}
		// Detached types retain their assignments, but cannot supply inheritance.
		for (String id : references(dim, DETACHED))
			check(catalog.objects.containsKey(id) && types.add(id), "历史绑定类型不存在或重复：" + id);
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
		MetricService.validateCategories(state, state.path("metricCatalog"));
		Set<String> ids = new HashSet<>();
		Map<String, String> instances = instanceTypes(state);
		for (JsonNode dim : state.path(KEY)) {
			String type = dim.path("objectTypeRef").asString();
			check(!type.isBlank() || (!dim.path("linked").asBoolean() && dim.path("links").isEmpty()), "独立维度不能包含实例归属");
			check(ids.add(dim.path("id").asString()), "维度标识重复");
			Set<String> types = scope(dim, catalog);
			for (JsonNode item : dim.path("terms")) if (item.has("linkedTypeRef")) {
				String owner = item.path("linkedTypeRef").asString();
				check(catalog.objects.containsKey(owner), "分类关联的对象类型已不存在：" + owner);
				for (JsonNode rule : item.path("requirements"))
					check(ruleField(catalog, owner, rule.path("kind").asString(), rule.path("ref").asString()) != null,
						"请先调整分类项「" + item.path("name").asString() + "」的专属规则：" + rule.path("ref").asString());
			}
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
			Map<String, Set<String>> ranges = ranges(dim, types, parents, catalog);
			JsonNode links = dim.path("links");
			for (String key : links.propertyNames()) {
				check(types.contains(instances.get(key)), "实例 " + key + " 不在维度适用范围，请先迁移或清空归属");
				JsonNode values = links.path(key);
				String context = "类型 " + instances.get(key) + "，维度 " + dim.path("name").asString()
					+ " (" + dim.path("id").asString() + ")，实例 " + key + "：";
				check(dim.path("multi").asBoolean() || values.size() <= 1, context + "单选维度只能保留一个分类：" + values);
				Set<String> assigned = new HashSet<>();
				for (JsonNode value : values) {
					String term = value.asString("");
					check(value.isString() && parents.containsKey(term) && assigned.add(term), context + "分类项不存在、重复或仍有实例使用：" + term);
					check(allowed(ranges.get(instances.get(key)), term, parents), context + "分类项 " + term + " 超出可选分支，请先调整归属");
					check(!dim.path("leaf").asBoolean() || !branches.contains(term), context + "只允许归入末级分类：" + term);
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
