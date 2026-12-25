package com.xiyuan.ontology.terminology;

import org.springframework.stereotype.Service;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ArrayNode;
import tools.jackson.databind.node.ObjectNode;
import java.util.function.Function;

/** Published current domain directory; consumers never access the terminology store directly. */
@Service
public class TerminologyReadFacade {
	private final TerminologyStore store;
	public TerminologyReadFacade(TerminologyStore store) { this.store = store; }
	public <T> T withModelDomains(String id, JsonNode declarations, boolean publish,
			java.util.function.BiFunction<ArrayNode, ArrayNode, T> action) {
		return store.withModelDomains(id, declarations, publish, action);
	}
	public ArrayNode domains() { return (ArrayNode)store.read().path("domains").deepCopy(); }
	public <T> T withDomains(Function<ArrayNode, T> action) {
		return store.withCatalog(catalog -> action.apply((ArrayNode)catalog.path("domains").deepCopy()));
	}
	/** One-time adoption of pre-directory model domains; existing definitions win. */
	public ObjectNode adoptLegacyDomain(String name, String code, String description) {
		return store.withCatalog(catalog -> {
			for (JsonNode entry : catalog.path("domains")) {
				if (entry.path("code").asText().equals(code) || TerminologyRules.normalize(entry.path("name").asText()).equals(TerminologyRules.normalize(name)))
					return (ObjectNode)entry.deepCopy();
			}
			ObjectNode next = store.write("domains", null, catalog.path("revision").asText(),
				TerminologyRules.object().put("name", name).put("code", code).put("description", description), false);
			return (ObjectNode)next.path("domains").get(next.path("domains").size() - 1).deepCopy();
		});
	}
	public ObjectNode domain(String id) {
		for (JsonNode domain : domains()) if (domain.path("id").asText().equals(id)) return (ObjectNode)domain;
		return null;
	}
}
