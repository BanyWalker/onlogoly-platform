package com.xiyuan.ontology.modeling;

import tools.jackson.databind.node.ArrayNode;

/** Modules publish usages without exposing their repositories to modeling. */
public interface ModelReferenceGuard {
	ArrayNode references(String kind, String id);
	default ArrayNode references(String kind, String id, String elementKey) { return references(kind, id); }
}
