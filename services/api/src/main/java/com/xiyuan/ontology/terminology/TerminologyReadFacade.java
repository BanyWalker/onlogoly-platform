package com.xiyuan.ontology.terminology;

import org.springframework.stereotype.Service;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ArrayNode;
import tools.jackson.databind.node.ObjectNode;

/** Published current domain directory; consumers never access the terminology store directly. */
@Service
public class TerminologyReadFacade {
	private final TerminologyStore store;
	public TerminologyReadFacade(TerminologyStore store) { this.store = store; }
	public ArrayNode domains() { return (ArrayNode)store.read().path("domains").deepCopy(); }
	public ObjectNode domain(String id) {
		for (JsonNode domain : domains()) if (domain.path("id").asText().equals(id)) return (ObjectNode)domain;
		return null;
	}
}
