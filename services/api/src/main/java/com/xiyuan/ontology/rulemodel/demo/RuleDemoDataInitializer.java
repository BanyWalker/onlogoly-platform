package com.xiyuan.ontology.rulemodel.demo;

import static com.xiyuan.ontology.rulemodel.RuleJson.*;
import java.time.Instant;
import java.util.HashSet;
import java.util.Set;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;
import com.xiyuan.ontology.modeling.ModelingReadFacade;
import com.xiyuan.ontology.rulemodel.storage.RuleStorage;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ObjectNode;

/** Opt-in, local startup import. All examples are committed together without replacing user data. */
@Component
@ConditionalOnProperty(name = "xiyuan.rules.seed-demo", havingValue = "true")
public class RuleDemoDataInitializer implements ApplicationRunner {
	private static final String AUTHOR = "system:rule-demo-loader";
	private final RuleStorage storage;
	private final ModelingReadFacade models;
	public RuleDemoDataInitializer(RuleStorage storage, ModelingReadFacade models) { this.storage = storage; this.models = models; }
	@Override public void run(ApplicationArguments args) { int count = seed(); org.slf4j.LoggerFactory.getLogger(getClass()).info("规则示例导入完成：新增 {} 项，保留已有数据和待复核状态", count); }
	public int seed() {
		ObjectNode existing = storage.read(s -> s); Set<String> markers = markers(existing);
		if (Set.of("constraint", "decision", "classification", "eligibility", "triage-set").stream().allMatch(name -> markers.contains(RuleDemoFixtures.SEED + "/" + name))) return 0;
		var examples = RuleDemoFixtures.build(models.ruleCatalog());
		return storage.write(s -> {
			Set<String> seen = markers(s); int added = 0; String at = Instant.now().toString();
			for (JsonNode e : examples) {
				String marker = e.path("seedKey").asText(""); String id = e.path("payload").path("meta").path("id").asText("");
				if (seen.contains(marker) || seen.contains(id)) continue;
				ObjectNode resource = object().put("resourceKey", e.path("resourceKey").asText("")).put("resourceKind", e.path("resourceKind").asText("")).put("demoSeedKey", marker).put("draftRevision", 1).put("semanticRevision", 1).put("semanticSequence", 1).put("generation", 1).put("createdBy", AUTHOR).put("updatedBy", AUTHOR).put("createdAt", at).put("updatedAt", at);
				resource.set("payload", e.path("payload").deepCopy()); for (String field : new String[] { "draftHistory", "cases", "evidence", "reviews", "publications", "reports" }) resource.putArray(field);
				ObjectNode revision = object().put("draftRevision", 1).put("semanticRevision", 1).put("updatedBy", AUTHOR).put("updatedAt", at); revision.set("payload", e.path("payload").deepCopy()); resource.withArray("draftHistory").add(revision);
				for (String collection : new String[] { "cases", "evidence" }) for (JsonNode entry : e.path(collection)) {
					ObjectNode item = (ObjectNode) entry.deepCopy(); item.put("revision", 1).put("selected", true).put("updatedBy", AUTHOR).put("updatedAt", at); item.putArray("reviews");
					ObjectNode version = object().put("revision", 1).put("updatedBy", AUTHOR).put("updatedAt", at); version.set("payload", entry.path("payload").deepCopy()); item.putArray("versions").add(version); resource.withArray(collection).add(item);
				}
				s.withArray("resources").add(resource); s.withArray("audit").add(object().put("action", "IMPORT_DEMO_DRAFT").put("subject", AUTHOR).put("resourceKey", resource.path("resourceKey").asText("")).put("at", at)); added++;
			} return added;
		});
	}
	private Set<String> markers(ObjectNode s) { Set<String> result = new HashSet<>(); for (JsonNode r : s.path("resources")) { result.add(r.path("demoSeedKey").asText("")); result.add(r.path("payload").path("meta").path("id").asText("")); } return result; }
}
