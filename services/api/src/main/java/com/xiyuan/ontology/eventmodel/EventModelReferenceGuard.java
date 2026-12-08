package com.xiyuan.ontology.eventmodel;

import org.springframework.stereotype.Component;
import com.xiyuan.ontology.modeling.ModelReferenceGuard;
import com.xiyuan.ontology.modeling.ModelReferenceUsages;
import com.xiyuan.ontology.eventmodel.storage.EventModelStore;
import tools.jackson.databind.node.ArrayNode;

@Component
public class EventModelReferenceGuard implements ModelReferenceGuard {
	private final EventModelStore storage;
	public EventModelReferenceGuard(EventModelStore storage) { this.storage = storage; }
	public ArrayNode references(String kind, String id) { return references(kind, id, ""); }
	public ArrayNode references(String kind, String id, String key) { return storage.read(state -> ModelReferenceUsages.scan(state.path("resources"), id, key, "event")); }
}
