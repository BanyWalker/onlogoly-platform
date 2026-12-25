package com.xiyuan.ontology.modeling;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import com.xiyuan.ontology.modeling.codec.ModelJsonCodec;
import com.xiyuan.ontology.modeling.storage.ModelStorage;

import tools.jackson.databind.node.JsonNodeFactory;
import tools.jackson.databind.node.ObjectNode;

/** Published read boundary. Every call returns one detached, consistent catalog. */
@Service
public class ModelingReadFacade {
	private final ModelStorage storage;
	private final String workspaceId;
	private final ModelDomainDirectory directory;
	private final ModelJsonCodec codec = new ModelJsonCodec();

	public ModelingReadFacade(ModelStorage storage, @Value("${xiyuan.workspace.id:ENV-OM-001}") String workspaceId, ModelDomainDirectory directory) {
		this.storage = storage;
		this.workspaceId = workspaceId;
		this.directory = directory;
	}

	public <T> T withReferenceRead(java.util.function.Supplier<T> action) { return ModelReferenceCoordinator.read(workspaceId, action); }

	public ObjectNode snapshot() {
		return directory.withDomains(domains -> storage.read(workspaceId, session -> {
			ObjectNode result = JsonNodeFactory.instance.objectNode();
			result.put("version", session.metadata().commitVersion());
			session.objects().findAll().forEach(value -> result.withArray("objects").add(codec.json(value).put("elementKey", value.elementKey().toString())));
			session.relations().findAll().forEach(value -> result.withArray("relations").add(codec.json(value).put("elementKey", value.elementKey().toString())));
			result.set("domains", ModelDomainDirectory.project(domains));
			for (String field : new String[] { "objects", "relations", "domains" }) result.withArray(field);
			return new TypeSchema(result).factSnapshot();
		}));
	}

	/** Stable identities and fixed historical revisions for rule authoring. */
	public ObjectNode ruleCatalog() {
		return directory.withDomains(domains -> storage.read(workspaceId, session -> {
			ObjectNode result = JsonNodeFactory.instance.objectNode();
			result.put("version", session.metadata().commitVersion());
			for (String field : new String[] { "objects", "relations", "domains" }) result.putArray(field);
			for (var repository : java.util.List.of(session.objects(), session.relations())) {
				for (var value : repository.findAll()) {
					String field = switch (value.kind()) { case OBJECT -> "objects"; case RELATION -> "relations"; case DOMAIN -> "domains"; };
					ObjectNode current = (value.kind() == com.xiyuan.ontology.modeling.model.ModelDefinition.Kind.OBJECT ? ModelPayloads.object(codec.json(value)) : ModelPayloads.relation(codec.json(value))).put("elementKey", value.elementKey().toString()).put("revision", value.revision());
					result.withArray(field).add(current);
					for (var revision : session.revisions().findByElementKey(value.elementKey())) {
						if (revision.revision() == value.revision()) continue;
						ObjectNode snapshot = codec.json(revision.snapshot());
						AttributeTypes.normalizeDefinition(snapshot);
						snapshot = value.kind() == com.xiyuan.ontology.modeling.model.ModelDefinition.Kind.OBJECT ? ModelPayloads.object(snapshot) : ModelPayloads.relation(snapshot);
						result.withArray(field).add(snapshot.put("id", revision.elementId()).put("elementKey", value.elementKey().toString()).put("revision", revision.revision()).put("historical", true));
					}
				}
			}
			result.set("domains", ModelDomainDirectory.project(domains));
			return result;
		}));
	}
}
