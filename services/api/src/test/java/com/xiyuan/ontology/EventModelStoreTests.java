package com.xiyuan.ontology;

import static com.xiyuan.ontology.eventmodel.EventJson.*;
import static org.junit.jupiter.api.Assertions.*;
import java.nio.file.Files;
import java.nio.file.Path;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import com.xiyuan.ontology.eventmodel.EventFailure;
import com.xiyuan.ontology.eventmodel.storage.EventModelStore;

class EventModelStoreTests {
	@TempDir Path workspace;
	@Test void restartPreservesCommitsAndCallbackFailureRollsBack() {
		var store = new EventModelStore(workspace.toString());
		try {
			store.write(root -> { root.withArray("resources").add(object().put("resourceKey", "keep")); return null; });
			assertThrows(IllegalStateException.class, () -> store.write(root -> { root.withArray("resources").removeAll(); throw new IllegalStateException("abort"); }));
			assertEquals(1, (int) store.read(root -> root.path("resources").size()));
		} finally { store.close(); }
		var restarted = new EventModelStore(workspace.toString());
		try { assertEquals("keep", restarted.read(root -> root.path("resources").get(0).path("resourceKey").asText())); } finally { restarted.close(); }
	}
	@Test void secondWriterAndCorruptPointerFailClosed() throws Exception {
		var first = new EventModelStore(workspace.toString()); var second = new EventModelStore(workspace.toString());
		try { assertNotNull(second.problem()); assertThrows(EventFailure.class, () -> second.read(root -> root)); } finally { second.close(); first.close(); }
		Files.writeString(workspace.resolve(".event-model-store/current.json"), "{\"hash\":\"../escape\"}");
		var broken = new EventModelStore(workspace.toString()); try { assertNotNull(broken.problem()); } finally { broken.close(); }
	}
}
