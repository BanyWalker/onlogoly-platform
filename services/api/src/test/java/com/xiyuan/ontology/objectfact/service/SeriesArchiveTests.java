package com.xiyuan.ontology.objectfact.service;

import java.nio.file.Path;
import java.util.UUID;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import com.xiyuan.ontology.modeling.ModelingReadFacade;
import com.xiyuan.ontology.objectfact.api.FactException;
import com.xiyuan.ontology.objectfact.storage.FactStorage;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ObjectNode;

import static org.junit.jupiter.api.Assertions.*;

class SeriesArchiveTests {
	@TempDir Path workspace;
	private FactStorage storage;
	private ModelingReadFacade models;
	private ObjectNode input;
	private ObjectNode catalog;
	private ObjectNode migration;
	private FactCatalog schema;
	private String original;
	private String id;

	private ObjectNode fixture(String name) throws Exception {
		try (var in = getClass().getResourceAsStream(name)) {
			return (ObjectNode) JsonMapper.builder().build().readTree(in);
		}
	}

	@BeforeEach void setup() throws Exception {
		var sample = fixture("/series-fixture.json");
		var archive = fixture("/metrics/series-archive.json");
		input = (ObjectNode)sample.remove("input");
		catalog = (ObjectNode)archive.path("catalog");
		models = new ModelingReadFacade(null, UUID.randomUUID().toString(), null) {
			@Override public ObjectNode snapshot() { return (ObjectNode)archive.path("schema").deepCopy(); }
		};
		schema = FactCatalog.load(models);
		migration = TemporalCatalog.JSON.objectNode().put("revision", 1).put("modelVersion", schema.version).put("actor", "test");
		migration.set("catalog", catalog);
		id = sample.at("/instances/1/instanceId").asString();
		storage = new FactStorage(workspace);
		storage.write(0L, state -> {
			var config = TemporalCatalog.config(state);
			config.setAll((ObjectNode)sample.path("temporal"));
			((ObjectNode)config.at("/seriesBindings/0")).set("name", catalog.at("/definitions/0/name"));
			state.set("temporal", config);
			state.set("instances", sample.path("instances"));
			((ObjectNode)state.at("/instances/0")).set("propertyValues", archive.path("ownerProperties"));
			state.set(FactClassifications.KEY, archive.path(FactClassifications.KEY));
			state.withObject("meta").withObject("idSequence").put("instance", 3);
			for (var row : state.path("instances")) {
				var node = (ObjectNode)row;
				node.put("sourceRef", "fixture").put("displayName", row.path("instanceId").asString());
				node.withObject("propertyValues");
				node.putObject("businessIdentity");
				node.set("binding", schema.binding(node));
			}
			original = SeriesRecords.change(state, input, "test").path("id").asString();
			return null;
		});
	}

	private ObjectNode migrate() {
		return storage.write(1L, state -> SeriesMigration.convert(state, migration, schema));
	}

	@AfterEach void close() { storage.close(); }

	@Test void convertOnceRetainsHistoryAndMovesClassification() {
		var old = storage.snapshot().instance(id);
		var entries = storage.snapshot().series().path("entries");
		var preview = storage.read(state -> SeriesMigration.convert(state, migration, schema));
		assertEquals(1, storage.snapshot().revision());
		assertEquals(3, storage.snapshot().instanceCount());
		var committed = migrate();
		assertEquals(1, preview.path("archivedDefinitions").asInt());
		assertEquals(1, committed.path("movedCategories").asInt());
		assertEquals(2, committed.path("activeInstances").asInt());
		assertEquals(old, storage.snapshot().temporalConfig().at("/temporal/seriesDefinitions/0"));
		assertEquals(entries, storage.snapshot().series().path("entries"));
		assertTrue(storage.snapshot().classifications().at("/0/links").isEmpty());
		assertEquals(catalog, new MetricService(storage, models).read().path("catalog"));
		assertThrows(FactException.class, this::migrate);
		migration.put("revision", 2);
		assertThrows(FactException.class, () -> storage.write(2L, state -> SeriesMigration.convert(state, migration, schema)));
		assertEquals(2, storage.snapshot().revision());
	}

	@Test void rollbackReferencedOrMisclassifiedDefinitions() {
		var referenced = assertThrows(FactException.class, () -> storage.write(1L, state -> {
			state.withObject("provenance").putArray("sources").add(id);
			return SeriesMigration.convert(state, migration, schema);
		}));
		assertTrue(referenced.getMessage().contains("仍引用原定义"));
		catalog.putObject("categories");
		assertTrue(assertThrows(FactException.class, this::migrate).getMessage().contains("分类归属"));
		assertEquals(1, storage.snapshot().revision());
		assertEquals(3, storage.snapshot().instanceCount());
		assertTrue(storage.snapshot().classifications().at("/0/links").has(id));
		assertFalse(storage.snapshot().temporalConfig().path("temporal").has("seriesDefinitions"));
	}

	@Test void reopenAndCorrectViaTemporalOnly() {
		migrate();
		storage.close();
		storage = new FactStorage(workspace);
		assertTrue(storage.isAvailable());
		assertEquals(2, storage.snapshot().instanceCount());
		assertNull(storage.snapshot().instance(id));
		var metrics = new MetricService(storage, models);
		assertEquals(catalog, metrics.read().path("catalog"));
		var duplicate = (ObjectNode) catalog.at("/bindings/0").deepCopy();
		duplicate.put("value", 8).put("proof", "test").put("previousRevision", 0).set("ownerId", input.path("ownerId"));
		duplicate.putArray("keys").add("2025-01-01").add("2025-05-05");
		assertEquals("存量时序记录请通过时序接口更正",
			assertThrows(FactException.class, () -> metrics.record(duplicate, 2L, "test")).getMessage());
		assertEquals(2, storage.snapshot().revision());
		var temporal = new TemporalService(storage, models);
		input.put("kind", "series").put("action", "revise").put("entryId", original).put("value", "100.002");
		temporal.change(input, "test", 2L);
		var before = temporal.read(id, false);
		assertEquals(before, temporal.read("series-" + id, false));
		assertEquals(original, before.at("/entries/1/previousId").asString());
		assertEquals("100.005", temporal.read(original, false).at("/entries/0/value").asString());
		assertEquals(0, metrics.read().path("values").size());
	}

	@Test void blockNewInstancesAndImportsWhileKeepingTypeAvailable() {
		migrate();
		var queries = new FactQueries(storage, models);
		var commands = new FactCommands(storage, models, 5000);
		var provenance = new ProvenanceService(storage, models, commands, null, workspace.toString());
		var types = queries.catalog().path("types");
		assertTrue(types.get(2).path("creationDisabled").asBoolean(false));
		assertTrue(provenance.view().at("/types/2/creationDisabled").asBoolean(false));
		assertFalse(types.get(0).path("creationDisabled").asBoolean(false));
		var body = TemporalCatalog.JSON.objectNode().put("instanceKey", "new").put("displayName", "test");
		body.set("objectTypeRef", types.get(2).path("id"));
		body.putObject("propertyValues");
		var file = TemporalCatalog.JSON.objectNode().put("schemaVersion", "1.0").put("kind", "instance-topology").put("sourceRef", "test");
		file.putArray("instances").add(body);
		file.putArray("relations");
		var full = queries.exportTopology();
		full.withArray("instances").add(body);
		String message = "该类型已停用实例建档，请使用指标管理或时序记录";
		assertEquals(message, assertThrows(FactException.class, () -> commands.create(body, "test", 2L)).getMessage());
		assertEquals(message, assertThrows(FactException.class, () -> commands.importTopology(file, "test", 2L)).getMessage());
		assertEquals(message, assertThrows(FactException.class, () -> commands.replaceTopology(full, "test", 2L)).getMessage());
		assertEquals(2, storage.snapshot().revision());
	}

	@Test void protectFirstVersionAndArchive() {
		migrate();
		var service = new MetricService(storage, models);
		var request = TemporalCatalog.JSON.objectNode().put("modelVersion", 1);
		request.set("catalog", catalog);
		service.save(request, 2L);
		((ObjectNode)catalog.at("/definitions/0")).put("unit", "km");
		assertThrows(FactException.class, () -> service.save(request, 3L));
		catalog.putArray("definitions");
		catalog.putArray("bindings");
		assertThrows(FactException.class, () -> service.save(request, 3L));
		assertThrows(FactException.class, () -> storage.write(3L, state -> {
			state.withArray("instances").add(state.at("/temporal/seriesDefinitions/0"));
			return null;
		}));
		assertThrows(FactException.class, () -> storage.write(3L, state -> {
			state.withObject("temporal").putArray("seriesDefinitions");
			return null;
		}));
		assertThrows(FactException.class, () -> storage.write(3L, state -> {
			((ObjectNode)state.at("/metricCatalog/definitions/0")).put("snapshot", true);
			return null;
		}));
		assertEquals(3, storage.snapshot().revision());
	}

	@Test void purgeRemovesValuesButPreservesIndependentDefinitionAndTopologyRoundTrip() {
		migrate();
		var commands = new FactCommands(storage, models, 5000);
		var exported = new FactQueries(storage, models).exportTopology();
		assertEquals(id, exported.at("/temporal/seriesDefinitions/0/instanceId").asString());
		assertEquals(2, exported.path("instances").size());
		var tampered = exported.deepCopy();
		tampered.withObject("temporal").putArray("seriesDefinitions");
		assertThrows(FactException.class, () -> commands.replaceTopology(tampered, "test", 2L));
		commands.purge(true, "test", 2L);
		assertEquals(0, storage.snapshot().instanceCount());
		assertEquals(0, storage.snapshot().series().path("entries").size());
		assertEquals(catalog, new MetricService(storage, models).read().path("catalog"));
		commands.replaceTopology(exported, "test", 3L);
		assertEquals(2, storage.snapshot().instanceCount());
		assertEquals(original, storage.snapshot().archivedSeries(id).at("/entries/0/id").asString());
	}
}
