package com.xiyuan.ontology.terminology;

import static com.xiyuan.ontology.terminology.TerminologyRules.*;
import static org.junit.jupiter.api.Assertions.*;
import java.nio.file.*;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import tools.jackson.databind.node.ObjectNode;

class TerminologyStoreTests {
	@TempDir Path workspace;
	private ObjectNode group(String name) { return object().put("name", name).put("description", ""); }
	private TerminologyFailure fails(Runnable action, String code) { var e = assertThrows(TerminologyFailure.class, action::run); assertEquals(code, e.code); return e; }
	@Test void persistenceLockAndCorruptionPreserveOriginalData() throws Exception {
		ObjectNode saved;
		try (var first = new TerminologyStore(workspace.toString())) {
			saved = first.write("vocabularies", null, "0", group("词表"), false);
			try (var second = new TerminologyStore(workspace.toString())) { fails(second::read, "TM_STORAGE_UNAVAILABLE"); }
			assertEquals(saved, first.read());
		}
		try (var restored = new TerminologyStore(workspace.toString())) { assertEquals(saved.toString(), restored.read().toString()); }
		Path file = workspace.resolve("terminology/current.json"); Files.writeString(file, "{broken");
		try (var corrupt = new TerminologyStore(workspace.toString())) {
			fails(corrupt::read, "TM_STORAGE_UNAVAILABLE");
			fails(() -> corrupt.write("vocabularies", null, "0", group("替换"), false), "TM_STORAGE_UNAVAILABLE");
		}
		assertEquals("{broken", Files.readString(file));
	}
	@Test void failedAtomicCommitDoesNotChangeMemoryOrRevision() throws Exception {
		try (var store = new TerminologyStore(workspace.toString())) {
			Path blocker = workspace.resolve("terminology/current.json"); Files.createDirectory(blocker); Files.writeString(blocker.resolve("keep"), "original");
			ObjectNode before = store.read();
			fails(() -> store.write("vocabularies", null, "0", group("待保存"), false), "TM_STORAGE_WRITE_FAILED");
			assertEquals(before, store.read()); assertEquals("original", Files.readString(blocker.resolve("keep")));
			Files.delete(blocker.resolve("keep")); Files.delete(blocker);
			assertEquals(1, store.write("vocabularies", null, "0", group("待保存"), false).path("revision").asLong());
		}
	}
	@Test void unicodeLimitsNormalizationAndReferenceValidation() {
		try (var store = new TerminologyStore(workspace.toString())) {
			ObjectNode state = store.write("domains", null, "0", group("领域").put("code", "OPS"), false);
			String domain = state.path("domains").get(0).path("id").asText();
			ObjectNode term = object().put("name", "😀".repeat(200)).put("definition", "义".repeat(10000));
			term.putArray("domainIds").add(domain); term.putArray("vocabularyIds");
			for (int i=0;i<50;i++) term.withArray("aliases").add("别名" + i);
			state = store.write("terms", null, "1", term, false); String id = state.path("terms").get(0).path("id").asText();
			assertEquals(200, state.path("terms").get(0).path("name").asText().codePointCount(0, 400));
			term.put("name", "😀".repeat(201)); fails(() -> store.write("terms", id, "2", term, false), "TM_VALIDATION"); term.put("name", "正常");
			term.put("definition", "义".repeat(10001)); fails(() -> store.write("terms", id, "2", term, false), "TM_VALIDATION"); term.put("definition", "定义");
			term.withArray("aliases").add("第51项"); fails(() -> store.write("terms", id, "2", term, false), "TM_VALIDATION");
			term.withArray("aliases").remove(50); term.withArray("domainIds").removeAll(); fails(() -> store.write("terms", id, "2", term, false), "TM_VALIDATION");
			store.write("vocabularies", null, "2", group("ＡＢＣ").put("description", "字".repeat(2000)), false);
			fails(() -> store.write("vocabularies", null, "3", group(" abc "), false), "TM_VALIDATION");
			fails(() -> store.write("vocabularies", null, "3", group("其他").put("description", "字".repeat(2001)), false), "TM_VALIDATION");
			fails(() -> store.write("domains", null, "3", group("领域2").put("code", "OPS"), false), "TM_VALIDATION");
			fails(() -> store.write("domains", null, "3", group("领域").put("code", "OTHER"), false), "TM_VALIDATION");
			fails(() -> store.write("domains", null, "3", group("领域2").put("code", "ops"), false), "TM_VALIDATION");
			assertEquals(3, store.read().path("revision").asLong());
		}
	}
	private ObjectNode write(TerminologyStore store, String kind, String id, ObjectNode body) {
		return store.write(kind, id, store.read().path("revision").asText(), body, false);
	}
	@Test void domainAndVocabularyEditsKeepIdentityUntilExplicitMembershipChanges() {
		try (var store = new TerminologyStore(workspace.toString())) {
			String a = write(store, "domains", null, group("领域A").put("code", "DA")).path("domains").get(0).path("id").asText();
			String b = write(store, "domains", null, group("领域B").put("code", "DB")).path("domains").get(1).path("id").asText();
			String v = write(store, "vocabularies", null, group("词表")).path("vocabularies").get(0).path("id").asText();
			ObjectNode term = object().put("name", "术语").put("definition", "定义"); term.putArray("aliases");
			term.putArray("domainIds").add(a); term.putArray("vocabularyIds").add(v);
			String t = write(store, "terms", null, term).path("terms").get(0).path("id").asText();
			write(store, "domains", a, group("领域A改名").put("code", "DA_NEW"));
			ObjectNode state = write(store, "vocabularies", v, group("词表改名"));
			assertEquals(a, state.path("terms").get(0).path("domainIds").get(0).asText());
			assertEquals(v, state.path("terms").get(0).path("vocabularyIds").get(0).asText());
			term.withArray("domainIds").add(b); state = write(store, "terms", t, term);
			assertEquals(1, state.path("terms").size()); assertEquals(t, state.path("terms").get(0).path("id").asText());
			assertEquals(1, find(state, "domains", a).path("termCount").asInt()); assertEquals(1, find(state, "domains", b).path("termCount").asInt());
			term.withArray("domainIds").removeAll().add(b); term.withArray("vocabularyIds").removeAll(); write(store, "terms", t, term);
			state = store.write("domains", a, store.read().path("revision").asText(), null, true);
			assertNull(find(state, "domains", a)); assertEquals(b, state.path("terms").get(0).path("domainIds").get(0).asText());
			assertEquals(0, find(state, "vocabularies", v).path("termCount").asInt());
		}
	}
}
