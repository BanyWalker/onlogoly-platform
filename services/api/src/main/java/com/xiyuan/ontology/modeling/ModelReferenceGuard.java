package com.xiyuan.ontology.modeling;

import tools.jackson.databind.node.ArrayNode;

/** Modules publish usages without exposing their repositories to modeling. */
public interface ModelReferenceGuard {
	record ConflictDetail(String path, String message, String id) { }
	static RuntimeException typeChangeConflict(String message) {
		return com.xiyuan.ontology.modeling.api.ApiException.conflict("TYPE_CHANGE_PROTECTED", message);
	}
	static RuntimeException relationChangeConflict(java.util.List<ConflictDetail> details) {
		return com.xiyuan.ontology.modeling.api.ApiException.conflict("RELATION_RECORD_MIGRATION_REQUIRED", "定义变更会使现有关系记录失效，请先迁移受影响记录",
				details.stream().map(detail -> new com.xiyuan.ontology.modeling.api.ErrorDetail(detail.path(), detail.message(), detail.id())).toList());
	}
	ArrayNode references(String kind, String id);
	default ArrayNode references(String kind, String id, String elementKey) { return references(kind, id); }
	/** Field-level consumers only; implementations may avoid broad type-instance usages. */
	default ArrayNode fieldReferences(String kind, String id, String elementKey) { return references(kind, id, elementKey); }
	default void validateSchemaChange(tools.jackson.databind.node.ObjectNode snapshot) { }
	default void validateModelReplacement(tools.jackson.databind.node.ObjectNode snapshot) { }
	default void validateRelationChange(tools.jackson.databind.JsonNode previous, tools.jackson.databind.JsonNode proposed, tools.jackson.databind.JsonNode modelSnapshot) { }
}
