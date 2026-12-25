package com.xiyuan.ontology;

import java.util.Map;
import java.util.Set;
import org.junit.jupiter.api.Test;
import com.xiyuan.ontology.modeling.TemporalValues;
import com.xiyuan.ontology.objectfact.service.FactCatalog;
import com.xiyuan.ontology.objectfact.validate.FactValidator;
import com.xiyuan.ontology.objectfact.graph.GraphQuery;
import com.xiyuan.ontology.objectfact.graph.GraphSnapshot;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ObjectNode;
import static org.junit.jupiter.api.Assertions.*;

class AttributeTypesTests {
	private final JsonMapper json = JsonMapper.builder().build();

	@Test void datesAndDateTimesRetainTheirOwnSemantics() {
		assertTrue(TemporalValues.valid("Date", "2024-02-29", true));
		assertFalse(TemporalValues.valid("Date", "2025-02-29", true));
		assertFalse(TemporalValues.valid("Date", "2024-02-29T00:00:00Z", true));
		assertFalse(TemporalValues.valid("Time", "09:30:00", true));
		assertFalse(TemporalValues.valid("LocalDateTime", "2024-02-29T09:30:00", true));
		assertTrue(TemporalValues.valid("DateTime", "2024-02-29T09:30:00+08:00", true));
		assertFalse(TemporalValues.valid("DateTime", "2024-02-29T09:30:00", true));
		assertTrue(TemporalValues.valid("DateTime", "2024-02-29T09:30:00", false));
	}

	@Test void enumerationAcceptsStringAndObjectChoicesWithTheSameInstanceCode() throws Exception {
		ObjectNode schema = (ObjectNode) json.readTree("""
			{"attributes":[{"id":"status","name":"status","dataType":"Enumeration","required":true,
			 "cardinality":{"min":1,"max":1},"allowedValues":["OPEN",{"code":"CLOSED","label":"关闭"}]}]}
			""");
		ObjectNode open = (ObjectNode) json.readTree("{\"status\":\"OPEN\"}");
		ObjectNode closed = (ObjectNode) json.readTree("{\"status\":\"CLOSED\"}");
		ObjectNode invalid = (ObjectNode) json.readTree("{\"status\":\"PENDING\"}");
		FactValidator validator = new FactValidator();
		assertTrue(validator.values(open, schema, "record", true).isEmpty());
		assertTrue(validator.values(closed, schema, "record", true).isEmpty());
		assertTrue(validator.values(invalid, schema, "record", true).stream().anyMatch(v -> v.rule().equals("ENUM_OUT_OF_RANGE")));
	}

	@Test void fixedFieldReferencesValidateDefinitionVersionTypeAndEndpoint() throws Exception {
		ObjectNode snapshot = (ObjectNode) json.readTree("""
			{"version":1,"objects":[
			 {"id":"SENSOR","elementKey":"sensor-key","revision":2,"attributes":[{"id":"measurement","dataType":"Decimal"}],"ancestorIds":[]},
			 {"id":"OTHER","elementKey":"other-key","revision":1,"attributes":[{"id":"measurement","dataType":"Decimal"}],"ancestorIds":[]}
			],"relations":[],"domains":[]}
			""");
		ObjectNode history = snapshot.deepCopy();
		history.withArray("objects").add(json.readTree("""
			{"id":"SENSOR","elementKey":"sensor-key","revision":1,"historical":true,"attributes":[{"id":"measurement","dataType":"Decimal"}]}
			"""));
		FactCatalog catalog = new FactCatalog(snapshot, history);
		ObjectNode schema = (ObjectNode) json.readTree("""
			{"attributes":[{"id":"selected","name":"selected","dataType":"Reference","required":true,
			 "cardinality":{"min":1,"max":1},"fieldReference":{"scope":"TARGET","dataTypes":["Decimal"]}}]}
			""");
		ObjectNode values = (ObjectNode) json.readTree("""
			{"selected":{"ownerKey":"sensor-key","ownerRevision":1,"memberId":"measurement"}}
			""");
		FactValidator validator = new FactValidator();
		assertTrue(validator.values(values, schema, "record", true, catalog, "OTHER", "SENSOR").isEmpty());
		assertFalse(validator.values(values, schema, "record", true, catalog, "SENSOR", "OTHER").isEmpty());
		values.withObject("selected").put("ownerRevision", 99);
		assertFalse(validator.values(values, schema, "record", true, catalog, "OTHER", "SENSOR").isEmpty());
		values.withObject("selected").put("ownerRevision", 1).put("memberId", "missing");
		assertFalse(validator.values(values, schema, "record", true, catalog, "OTHER", "SENSOR").isEmpty());
		values.put("selected", "measurement");
		assertFalse(validator.values(values, schema, "record", true, catalog, "OTHER", "SENSOR").isEmpty());
		values.set("selected", json.readTree("{\"ownerKey\":\"sensor-key\",\"ownerRevision\":1,\"memberId\":\"measurement\"}"));
		((ObjectNode) schema.path("attributes").get(0)).withObject("fieldReference").putArray("dataTypes").add("String");
		assertFalse(validator.values(values, schema, "record", true, catalog, "OTHER", "SENSOR").isEmpty());
	}
	@Test void graphFiltersCompareDatesAndTimePointsByValue() {
		var node = new GraphSnapshot.Node("a", "sample", Map.of("when", "2026-12-16T09:30:00+08:00", "date", "2026-12-16"), Map.of("when", "DateTime", "date", "Date"));
		assertTrue(new GraphQuery.PropertyFilter(Set.of(), "when", GraphQuery.Operator.EQ, "2026-12-16T01:30:00Z").matches(node));
		assertTrue(new GraphQuery.PropertyFilter(Set.of(), "date", GraphQuery.Operator.EQ, "2026-12-16").matches(node));
		assertFalse(new GraphQuery.PropertyFilter(Set.of(), "when", GraphQuery.Operator.EQ, "2026-12-16T09:30:00").matches(node));
	}

	@Test void fieldReferencesCanTargetRelationRecordAttributes() throws Exception {
		ObjectNode snapshot = (ObjectNode) json.readTree("""
			{"version":1,
			 "objects":[{"id":"ENTITY","elementKey":"entity-key","revision":1,"attributes":[],"ancestorIds":[]}],
			 "relations":[{"id":"LINK","elementKey":"relation-key","revision":3,"sourceType":"ENTITY","targetType":"ENTITY",
			   "recordSchema":{"attributes":[{"id":"amount","name":"金额","dataType":"Decimal"}]}}],"domains":[]}
			""");
		FactCatalog catalog = new FactCatalog(snapshot, snapshot);
		ObjectNode schema = (ObjectNode) json.readTree("""
			{"attributes":[{"id":"selected","name":"selected","dataType":"Reference","required":true,
			 "cardinality":{"min":1,"max":1},"fieldReference":{"scope":"ANY","dataTypes":["Decimal"]}}]}
			""");
		ObjectNode values = (ObjectNode) json.readTree("""
			{"selected":{"ownerKey":"relation-key","ownerRevision":3,"memberId":"amount"}}
			""");
		assertTrue(new FactValidator().values(values, schema, "entity-field", true, catalog, null, null).isEmpty());
		((ObjectNode) schema.path("attributes").get(0)).withObject("fieldReference").put("scope", "SOURCE");
		assertFalse(new FactValidator().values(values, schema, "entity-field", true, catalog, "ENTITY", "ENTITY").isEmpty());
	}
}
