package com.xiyuan.ontology.modeling;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ArrayNode;
import tools.jackson.databind.node.JsonNodeFactory;

/** Conservative exact reference scan, including retained drafts and publications. */
public final class ModelReferenceUsages {
	private ModelReferenceUsages() { }
	public static ArrayNode scan(JsonNode resources, String id, String key, String module) {
		ArrayNode result = JsonNodeFactory.instance.arrayNode();
		for (JsonNode resource : resources) if (contains(resource, id, key)) result.addObject().put("kind", module)
			.put("id", resource.path("resourceKey").asString(resource.path("scenarioId").asString(resource.path("id").asString("引用定义"))))
			.put("name", resource.path("payload").path("name").asString(resource.path("name").asString("定义、历史或映射引用")));
		return result;
	}
	private static boolean contains(JsonNode node, String id, String key) {
		if (node.isString()) return id.equals(node.asString()) || (!key.isBlank() && key.equals(node.asString()));
		if (node.isContainer()) for (JsonNode child : node) if (contains(child, id, key)) return true;
		return false;
	}
}
