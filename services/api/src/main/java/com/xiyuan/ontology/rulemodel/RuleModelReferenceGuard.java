package com.xiyuan.ontology.rulemodel;

import org.springframework.stereotype.Component;
import com.xiyuan.ontology.modeling.ModelReferenceGuard;
import com.xiyuan.ontology.modeling.ModelReferenceUsages;
import com.xiyuan.ontology.rulemodel.storage.RuleStorage;
import tools.jackson.databind.node.ArrayNode;

@Component
public class RuleModelReferenceGuard implements ModelReferenceGuard {
	private final RuleStorage storage;
	public RuleModelReferenceGuard(RuleStorage storage) { this.storage = storage; }
	public ArrayNode references(String kind, String id) { return references(kind, id, ""); }
	public ArrayNode references(String kind, String id, String key) { return storage.read(state -> ModelReferenceUsages.scan(state.path("resources"), id, key, "rule")); }
}
