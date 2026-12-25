package com.xiyuan.ontology.modeling;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Function;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import com.xiyuan.ontology.modeling.model.ModelDefinition;
import com.xiyuan.ontology.modeling.model.RevisionRecord;
import com.xiyuan.ontology.modeling.codec.ModelJsonCodec;
import com.xiyuan.ontology.modeling.storage.ModelStorage;
import com.xiyuan.ontology.terminology.TerminologyReadFacade;
import jakarta.annotation.PostConstruct;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ArrayNode;
import tools.jackson.databind.node.ObjectNode;
import tools.jackson.databind.node.JsonNodeFactory;

/** Names, codes and descriptions are always read from terminology; only ID bindings are stored locally. */
@Service
public class ModelDomainDirectory {
	private final TerminologyReadFacade terminology;
	private final ModelStorage storage;
	private final String workspaceId;
	private final ModelJsonCodec codec = new ModelJsonCodec();
	public ModelDomainDirectory(TerminologyReadFacade terminology, ModelStorage storage,
			@Value("${xiyuan.workspace.id:ENV-OM-001}") String workspaceId) {
		this.terminology = terminology;
		this.storage = storage;
		this.workspaceId = workspaceId;
	}
	public <T> T withDomains(Function<ArrayNode, T> action) { return terminology.withDomains(action); }

	public <T> T withModelDomains(String id, JsonNode declarations, boolean publish,
			java.util.function.BiFunction<ArrayNode, ArrayNode, T> action) {
		return terminology.withModelDomains(id, declarations, publish, action);
	}

	@PostConstruct public void migrateLegacyDefinitions() {
		List<ModelDefinition> legacy = storage.read(workspaceId, s -> s.domains().findAll().stream()
			.filter(d -> d.properties().containsKey("name") || !d.id().equals(d.properties().get("terminologyDomainId"))).toList());
		if (legacy.isEmpty()) return;
		// Every adoption is idempotent; failed startup never removes an unbound definition.
		Map<String, String> links = new LinkedHashMap<>();
		withDomains(directory -> {
			for (ModelDefinition old : legacy) {
				String linkedId = (String)old.properties().get("terminologyDomainId");
				JsonNode match = null;
				for (JsonNode entry : directory) {
					if (entry.path("id").asString().equals(linkedId == null ? old.id() : linkedId)) { match = entry; break; }
				}
				if (match == null && linkedId != null) throw new IllegalStateException("Linked terminology domain is missing: " + linkedId);
				if (match == null) {
					String code = (String)old.properties().getOrDefault("code", old.id().replaceFirst("^DOMAIN-", ""));
					if (!code.matches("[A-Z][A-Z0-9_-]{1,31}")) code = "LEGACY_" + old.elementKey().toString().substring(0, 8).toUpperCase();
					match = terminology.adoptLegacyDomain((String)old.properties().get("name"), code,
						java.util.Objects.toString(old.properties().get("description"), ""));
				}
				links.put(old.id(), match.path("id").asString());
			}
			storage.write(workspaceId, session -> {
				for (ModelDefinition value : session.objects().findAll()) {
					String target = links.get(value.domainId());
					if (target == null || target.equals(value.domainId())) continue;
					Map<String, Object> fields = new LinkedHashMap<>(value.properties());
					fields.put("domainId", target);
					fields.put("changeReason", "领域统一引用术语管理稳定ID");
					fields.put("updatedAt", java.time.Instant.now().toString());
					ModelDefinition changed = new ModelDefinition(value.elementKey(), value.kind(), value.id(), value.revision() + 1, fields);
					session.objects().save(changed);
					session.revisions().append(new RevisionRecord(value.elementKey(), value.id(), changed.revision(), "DOMAIN_REFERENCE_MIGRATED",
						"领域统一引用术语管理稳定ID", "modeler-local", java.time.Instant.now(), codec.properties(codec.json(changed)), Map.of()));
				}
				for (ModelDefinition old : legacy) {
					String target = links.get(old.id());
					var existing = session.domains().findById(target);
					if (existing.isEmpty() || existing.get().elementKey().equals(old.elementKey())) {
						session.domains().save(new ModelDefinition(old.elementKey(), old.kind(), target, old.revision(), Map.of("terminologyDomainId", target)));
					} else session.domains().delete(old.elementKey());
				}
				session.audit().append(new com.xiyuan.ontology.modeling.model.AuditEvent(
					"EVT-" + java.util.UUID.randomUUID(), "DOMAIN_DIRECTORY_UNIFIED", workspaceId,
					java.time.Instant.now(), Map.of("bindings", links)));
				return null;
			});
			return null;
		});
	}

	public static ArrayNode project(ArrayNode directory) {
		ArrayNode result = JsonNodeFactory.instance.arrayNode();
		for (JsonNode entry : directory) {
			String id = entry.path("id").asString();
			result.add(view(entry, id));
		}
		return result;
	}

	private static ObjectNode view(JsonNode entry, String modelId) {
		return JsonNodeFactory.instance.objectNode().put("domainId", modelId)
			.put("terminologyDomainId", entry.path("id").asString())
			.put("name", entry.path("name").asString()).put("code", entry.path("code").asString())
			.put("description", entry.path("description").asString());
	}
}
