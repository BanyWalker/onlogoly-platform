package com.xiyuan.ontology.objectfact.service;

import com.xiyuan.ontology.objectfact.api.FactException;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ObjectNode;

import static org.junit.jupiter.api.Assertions.*;

class SeriesRecordsTests {
	private ObjectNode state;
	private ObjectNode input;
	private ObjectNode initial;

	@BeforeEach void initialize() throws Exception {
		try (var in = getClass().getResourceAsStream("/series-fixture.json")) {
			state = (ObjectNode) JsonMapper.builder().build().readTree(in);
		}
		input = (ObjectNode)state.remove("input");
		var cfg = TemporalCatalog.config(TemporalCatalog.JSON.objectNode());
		cfg.setAll((ObjectNode)state.path("temporal"));
		state.set("temporal", cfg);
		state.putObject("meta").putObject("idSequence").put("operation",0);
		initial = SeriesRecords.change(state,input,"test");
		SeriesIntegrity.validate(state);
	}

	@Test void exactReferenceSurvivesCorrection() {
		var ref = TemporalCatalog.JSON.objectNode().put("action","reference").put("field","used");
		ref.set("ownerId",input.path("ownerId"));
		ref.putArray("ids").add(initial.path("id"));
		SeriesRecords.change(state,ref,"test");
		input.put("action","revise").put("entryId",initial.path("id").asString()).put("value","100.001");
		var correction = SeriesRecords.change(state,input,"test");
		SeriesIntegrity.validate(state);
		assertEquals(initial.path("id"),correction.path("previousId"));
		assertEquals("100.005",initial.path("value").asString());
		assertEquals(initial.path("id"),state.at("/instances/0/recordRefs/used/0"));
		assertThrows(FactException.class,()->TemporalEntries.detach(state,input.path("ownerId").asString(),"test"));
	}

	@Test void rejectsMissingEvidence() {
		state.withArray("instances").remove(2);
		assertThrows(FactException.class,()->SeriesIntegrity.validate(state));
	}
	@Test void rejectsDuplicateRevision() {
		SeriesRecords.change(state,input,"test");
		assertThrows(FactException.class,()->SeriesIntegrity.validate(state));
	}
	@Test void rejectsMissingInputVersion() {
		state.withArray("instances").get(0).withObject("recordRefs").putArray("used").add("missing");
		assertThrows(FactException.class,()->SeriesIntegrity.validate(state));
	}
	@Test void rejectsChangingObservationTime() {
		input.put("action","revise").put("entryId",initial.path("id").asString());
		input.withObject("times").put("observed","2025-01-02");
		assertThrows(FactException.class,()->SeriesRecords.change(state,input,"test"));
	}
}
