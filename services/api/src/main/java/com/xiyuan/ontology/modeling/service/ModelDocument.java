package com.xiyuan.ontology.modeling.service;

import java.time.Instant;
import java.util.ArrayList;
import java.util.EnumMap;
import java.util.IdentityHashMap;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

import com.xiyuan.ontology.modeling.codec.ModelJsonCodec;
import com.xiyuan.ontology.modeling.ModelDomainDirectory;
import com.xiyuan.ontology.modeling.model.LayoutState;
import com.xiyuan.ontology.modeling.model.LayoutState.Position;
import com.xiyuan.ontology.modeling.model.ModelDefinition;
import com.xiyuan.ontology.modeling.model.ModelDefinition.Kind;
import com.xiyuan.ontology.modeling.model.RevisionRecord;
import com.xiyuan.ontology.modeling.storage.DefinitionRepository;
import com.xiyuan.ontology.modeling.storage.ModelReadSession;
import com.xiyuan.ontology.modeling.storage.ModelWriteSession;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ArrayNode;
import tools.jackson.databind.node.ObjectNode;

final class ModelDocument {

	private record Entry(UUID key, Kind kind, ModelDefinition original, ObjectNode node) {
	}

	private final ModelReadSession session;

	private final ModelJsonCodec codec;
	private final ArrayNode directory;

	private final Map<Kind, LinkedHashMap<UUID, Entry>> cache = new EnumMap<>(Kind.class);

	private final Map<ObjectNode, Entry> entries = new IdentityHashMap<>();

	private final Set<UUID> removed = new LinkedHashSet<>();

	private final List<RevisionRecord> revisions = new ArrayList<>();

	ModelDocument(ModelReadSession session, ModelJsonCodec codec) {
		this(session, codec, null);
	}

	ModelDocument(ModelReadSession session, ModelJsonCodec codec, ArrayNode directory) {
		this.session = session;
		this.codec = codec;
		this.directory = directory;
		for (Kind kind : Kind.values()) {
			this.cache.put(kind, new LinkedHashMap<>());
		}
	}

	int layoutRevision() {
		return this.session.layout().get().revision();
	}

	long modelVersion() {
		return this.session.metadata().commitVersion();
	}

	List<JsonNode> objects() {
		return all(Kind.OBJECT);
	}

	List<JsonNode> relations() {
		return all(Kind.RELATION);
	}

	List<JsonNode> domains() {
		return all(Kind.DOMAIN);
	}

	List<JsonNode> domainViews() {
		if (this.directory == null) return domains();
		List<JsonNode> result = new ArrayList<>();
		ModelDomainDirectory.project(this.directory).forEach(result::add);
		return result;
	}

	ObjectNode findObject(String id) {
		return find(Kind.OBJECT, id);
	}

	ObjectNode findRelation(String id) {
		return find(Kind.RELATION, id);
	}

	ObjectNode findDomain(String id) {
		return find(Kind.DOMAIN, id);
	}

	void addObject(ObjectNode object) {
		add(Kind.OBJECT, object);
	}

	void addRelation(ObjectNode relation) {
		add(Kind.RELATION, relation);
	}

	void addDomain(ObjectNode domain) {
		add(Kind.DOMAIN, domain);
	}

	void replaceDefinitions(JsonNode objects, JsonNode relations, String actor) {
		replaceKind(Kind.OBJECT, objects, actor);
		replaceKind(Kind.RELATION, relations, actor);
	}

	private void replaceKind(Kind kind, JsonNode replacements, String actor) {
		String idField = kind == Kind.DOMAIN ? "domainId" : "id";
		Map<String, ObjectNode> current = new LinkedHashMap<>();
		for (JsonNode value : all(kind)) current.put(value.path(idField).asString(), (ObjectNode) value);
		Set<String> retained = new LinkedHashSet<>();
		for (JsonNode value : replacements) {
			ObjectNode imported = ((ObjectNode) value).deepCopy();
			String id = imported.path(idField).asString();
			ObjectNode existing = current.get(id);
			if (existing == null) {
				if (kind == Kind.OBJECT) addObject(imported); else addRelation(imported);
				existing = imported;
			} else {
				int nextRevision = Math.max(existing.path("revision").asInt(1), imported.path("revision").asInt(1)) + 1;
				existing.remove(existing.propertyNames());
				existing.setAll(imported);
				existing.put("revision", nextRevision);
				existing.put("updatedAt", Instant.now().toString());
			}
			retained.add(id);
			appendRevision(id, "IMPORT_REPLACE", "批量覆盖导入", actor, existing);
		}
		for (var entry : current.entrySet()) if (!retained.contains(entry.getKey())) this.removed.add(this.entries.get(entry.getValue()).key());
	}

	void removeRelation(String id) {
		this.removed.add(this.entries.get(findRelation(id)).key());
	}

	void removeObject(String id) {
		this.removed.add(this.entries.get(findObject(id)).key());
	}

	boolean persisted(ObjectNode node) { return this.entries.get(node).original() != null; }
	String elementKey(ObjectNode node) { return this.entries.get(node).key().toString(); }
	boolean deletedId(String id) { return session.identities().stream().anyMatch(identity -> identity.kind() == Kind.OBJECT && identity.deleted() && identity.id().equals(id)); }

	ObjectNode schemaSnapshot() {
		ObjectNode snapshot = export();
		for (String field : List.of("objects", "relations")) for (JsonNode node : snapshot.path(field)) {
			ObjectNode original = "objects".equals(field) ? findObject(node.path("id").asString()) : findRelation(node.path("id").asString());
			((ObjectNode) node).put("elementKey", elementKey(original));
		}
		return snapshot;
	}
	ObjectNode fieldReferenceHistory() {
		ObjectNode result = this.codec.json(Map.of());
		for (Kind kind : List.of(Kind.OBJECT, Kind.RELATION)) {
			ArrayNode values = result.putArray(kind == Kind.OBJECT ? "objects" : "relations");
			all(kind);
			for (Entry entry : this.cache.get(kind).values()) {
				for (RevisionRecord revision : this.session.revisions().findByElementKey(entry.key()))
					values.add(this.codec.json(revision.snapshot()).put("id", revision.elementId()).put("revision", revision.revision()).put("elementKey", entry.key().toString()));
				if (entry.original() != null) values.add(this.codec.json(entry.original()).put("elementKey", entry.key().toString()));
			}
		}
		return result;
	}

	void removeDomain(String id) {
		this.removed.add(this.entries.get(findDomain(id)).key());
	}

	ObjectNode properties() { return this.codec.json(this.session.metadata().properties()); }

	ObjectNode export() {
		ObjectNode result = this.codec.json(this.session.metadata().properties());
		for (Kind kind : Kind.values()) {
			ArrayNode array = result.putArray(switch (kind) {
				case OBJECT -> "objects";
				case RELATION -> "relations";
				case DOMAIN -> "domains";
			});
			(kind == Kind.DOMAIN ? domainViews() : all(kind)).forEach(node -> array.add(node.deepCopy()));
		}
		return result;
	}

	void appendRevision(String id, String changeType, String reason, String actor, ObjectNode snapshot) {
		Entry entry = this.entries.get(snapshot);
		if (entry == null) {
			throw new IllegalStateException("Revision snapshot does not belong to this session");
		}
		ObjectNode definition = snapshot.deepCopy();
		if (entry.kind() == Kind.OBJECT) {
			definition.remove("graph");
		}
		this.revisions.add(new RevisionRecord(entry.key(), id, snapshot.path("revision").asInt(1), changeType,
				reason == null ? "" : reason, actor, Instant.now(), this.codec.properties(definition), Map.of()));
	}

	void flush() {
		ModelWriteSession writer = (ModelWriteSession) this.session;
		LayoutState layout = this.session.layout().get();
		Map<UUID, Position> positions = new LinkedHashMap<>(layout.positions());
		boolean renamedObject = false;
		for (Map<UUID, Entry> elements : this.cache.values()) {
			for (Entry entry : elements.values()) {
				if (this.removed.contains(entry.key())) {
					writable(entry.kind()).delete(entry.key());
					positions.remove(entry.key());
					continue;
				}
				ModelDefinition updated = this.codec.definition(entry.key(), entry.kind(), entry.node());
				if (!updated.equals(entry.original())) {
					ModelDefinition previous = entry.original();
					if (previous != null && previous.revision() != updated.revision()
							&& writer.revisions().findByElementKey(entry.key()).stream().noneMatch(item -> item.revision() == previous.revision())) {
						this.revisions.add(0, new RevisionRecord(entry.key(), previous.id(), previous.revision(), "SNAPSHOT_BEFORE_CHANGE",
								"保存变更前的模型版本", "modeler-local", Instant.now(), this.codec.properties(this.codec.json(previous)), Map.of()));
					}
					writable(entry.kind()).save(updated);
				}
				if (entry.kind() == Kind.OBJECT) {
					renamedObject |= entry.original() != null && !updated.id().equals(entry.original().id());
					JsonNode graph = entry.node().path("graph");
					if (graph.isObject()) {
						Map<String, Object> properties = this.codec.properties(graph);
						properties.remove("x");
						properties.remove("y");
						positions.put(entry.key(), new Position(graph.path("x").asDouble(), graph.path("y").asDouble(), properties));
					}
				}
			}
		}
		if (renamedObject || !positions.equals(layout.positions())) {
			writer.layout().save(new LayoutState(layout.revision() + 1, positions, layout.properties()), layout.revision());
		}
		this.revisions.forEach(writer.revisions()::append);
	}

	private ObjectNode find(Kind kind, String id) {
		for (Entry entry : this.cache.get(kind).values()) {
			if (!this.removed.contains(entry.key()) && id.equals(id(entry))) {
				return entry.node();
			}
		}
		return repository(kind).findById(id).map(definition -> {
			Entry entry = load(definition);
			return !this.removed.contains(entry.key()) && id.equals(id(entry)) ? entry.node() : null;
		}).orElse(null);
	}

	private List<JsonNode> all(Kind kind) {
		repository(kind).findAll().forEach(this::load);
		return this.cache.get(kind).values().stream().filter(entry -> !this.removed.contains(entry.key()))
			.<JsonNode>map(Entry::node).toList();
	}

	private Entry load(ModelDefinition definition) {
		Entry cached = this.cache.get(definition.kind()).get(definition.elementKey());
		if (cached != null) {
			return cached;
		}
		ObjectNode node = this.codec.json(definition);
		if (definition.kind() == Kind.OBJECT) {
			Position position = this.session.layout().get().positions().get(definition.elementKey());
			if (position != null) {
				ObjectNode graph = this.codec.json(position.properties());
				graph.put("x", position.x());
				graph.put("y", position.y());
				node.set("graph", graph);
			}
		}
		Entry entry = new Entry(definition.elementKey(), definition.kind(), definition, node);
		this.cache.get(definition.kind()).put(entry.key(), entry);
		this.entries.put(node, entry);
		return entry;
	}

	private void add(Kind kind, ObjectNode node) {
		Entry entry = new Entry(UUID.randomUUID(), kind, null, node);
		this.cache.get(kind).put(entry.key(), entry);
		this.entries.put(node, entry);
	}

	private String id(Entry entry) {
		return entry.node().path(entry.kind() == Kind.DOMAIN ? "domainId" : "id").asString();
	}

	private DefinitionRepository repository(Kind kind) {
		return switch (kind) {
			case OBJECT -> this.session.objects();
			case RELATION -> this.session.relations();
			case DOMAIN -> this.session.domains();
		};
	}

	private DefinitionRepository.Writable writable(Kind kind) {
		return (DefinitionRepository.Writable) repository(kind);
	}

}
