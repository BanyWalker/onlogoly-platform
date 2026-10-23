package com.xiyuan.ontology;

import static com.xiyuan.ontology.rulemodel.RuleJson.*;
import static org.junit.jupiter.api.Assertions.*;
import java.nio.file.Files;
import java.nio.file.Path;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import com.xiyuan.ontology.rulemodel.RuleFailure;
import com.xiyuan.ontology.rulemodel.storage.JsonRuleStorage;

class RuleStorageTests {
	@TempDir Path workspace;
	@Test void committedDataSurvivesRestartAndReturnedValuesCannotMutateAuthority() throws Exception {
		var storage = new JsonRuleStorage(workspace.toString()); assertNull(storage.unavailableReason());
		storage.write(s -> { s.put("test", "committed"); return s; }).put("test", "escaped");
		assertEquals("committed", storage.read(s -> s.path("test").asText()));
		storage.close(); Files.writeString(workspace.resolve("rule-catalog.json"), "broken mirror");
		var restarted = new JsonRuleStorage(workspace.toString()); assertNull(restarted.unavailableReason());
		assertEquals("committed", restarted.read(s -> s.path("test").asText()));
		assertTrue(MAPPER.readTree(Files.readString(workspace.resolve("rule-catalog.json"))).isArray()); restarted.close();
	}
	@Test void failedMutationDoesNotLeakPartialChanges() {
		var storage = new JsonRuleStorage(workspace.toString());
		assertThrows(IllegalStateException.class, () -> storage.write(s -> { s.put("partial", true); throw new IllegalStateException("abort"); }));
		assertEquals(Boolean.FALSE, storage.read(s -> s.has("partial"))); storage.close();
	}
	@Test void secondWriterAndCorruptAuthorityFailClosed() throws Exception {
		var first = new JsonRuleStorage(workspace.toString()); var second = new JsonRuleStorage(workspace.toString());
		assertNotNull(second.unavailableReason()); assertThrows(RuleFailure.class, () -> second.read(s -> s)); second.close(); first.close();
		Files.writeString(workspace.resolve(".rules-store/current.json"), "broken authority");
		var corrupted = new JsonRuleStorage(workspace.toString()); assertNotNull(corrupted.unavailableReason()); corrupted.close();
	}
	@Test void pendingPublicationIsRecoveredAsInterruptedAndNotAutomaticallyRetried() {
		var storage = new JsonRuleStorage(workspace.toString()); storage.write(s -> { s.withArray("requests").addObject().put("kind", "PUBLISH").put("state", "PENDING"); return null; }); storage.close();
		var restarted = new JsonRuleStorage(workspace.toString()); assertEquals("INTERRUPTED", restarted.read(s -> s.path("requests").get(0).path("state").asText())); restarted.close();
	}
}
