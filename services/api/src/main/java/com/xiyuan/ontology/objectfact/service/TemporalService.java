package com.xiyuan.ontology.objectfact.service;

import org.springframework.stereotype.Service;
import com.xiyuan.ontology.modeling.ModelingReadFacade;
import com.xiyuan.ontology.objectfact.api.FactException;
import com.xiyuan.ontology.objectfact.storage.FactStorage;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ObjectNode;

@Service
public class TemporalService {
	private final FactStorage storage;
	private final ModelingReadFacade models;

	public TemporalService(FactStorage storage, ModelingReadFacade models) {
		this.storage = storage;
		this.models = models;
	}

	public ObjectNode series() { return storage.snapshot().series(); }

	public ObjectNode read(String ownerId, boolean audit) {
		var snapshot = storage.snapshot();
		var result = TemporalCatalog.config(snapshot.temporalConfig()).put("revision", snapshot.revision());
		for (var plan : result.path("plans"))
			((ObjectNode) plan).put("supportsRelation", TemporalCatalog.supportsRelation(result, plan));
		if (!ownerId.isBlank()) {
			ObjectNode owner = snapshot.instance(ownerId);
			if (owner == null) owner = snapshot.relation(ownerId);
			if (owner == null) {
				var entry = snapshot.seriesVersion(ownerId);
				if (entry != null) result.put("ownerId",entry.path("ownerId").asString()).putArray("entries").add(entry);
				else {
					var archived = snapshot.archivedSeries(ownerId);
					if (archived == null) throw new FactException(404, "TEMPORAL_OWNER", "记录所属实例或关系明细不存在");
					result.setAll(archived);
				}
			} else {
				result.set("values", owner.path("propertyValues").deepCopy());
				result.set("entries", snapshot.temporalEntries(ownerId));
				if (owner.has("recordRefs")) result.set("recordRefs", owner.path("recordRefs").deepCopy());
			}
		}
		if (audit) {
			var events = result.putArray("events");
			for (int i = snapshot.recordCount() - 1; i >= 0; i--) {
				JsonNode row = snapshot.record(i);
				if (row.path("recordKind").asString("").startsWith("TEMPORAL_")) events.add(row);
			}
		}
		return result;
	}

	public ObjectNode change(ObjectNode request, String actor, Long revision) {
		if (revision == null) throw new FactException(400, "OF_REVISION_REQUIRED", "保存时序配置须携带实例修订号");
		return models.withReferenceRead(() -> storage.write(revision, state -> {
			ObjectNode saved = "series".equals(request.path("kind").asString(""))
				? SeriesRecords.change(state, request, actor)
				: TemporalCatalog.change(state, FactCatalog.load(models), request, actor);
			return TemporalCatalog.JSON.objectNode().put("id", saved.path("id").asString(""))
				.put("revision", state.path("revision").asLong() + 1);
		}));
	}
}
