package com.xiyuan.ontology;

import static org.junit.jupiter.api.Assertions.*;
import java.nio.file.Path;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import com.xiyuan.ontology.scenario.ScenarioStorage;
import tools.jackson.databind.node.JsonNodeFactory;

class ScenarioPlanTests {
	@Test void checkConnectionsAndTrialInputWithoutExecutingActions(@TempDir Path workspace) {
		var service = new ScenarioStorage(workspace.toString());
		var request = JsonNodeFactory.instance.objectNode().put("name","test");
		var plan = request.putObject("definition").put("goal","check").put("completionCriteria","output");
		plan.putArray("inputs").addObject().put("key","input").put("kind","VALUE").put("dataType","Number").put("required",true);
		var nodes = plan.putArray("nodes");
		nodes.addObject().put("id","1").put("type","START");
		nodes.addObject().put("id","2").put("type","OUTPUT");
		var id = service.create(request).path("scenarioId").asString();
		assertFalse(service.validate(id,"1").path("passed").asBoolean());
		plan.putArray("controlEdges").addObject().put("from","1").put("to","2");
		service.save(id,"1",request);
		var report = service.validate(id,"2");
		assertTrue(report.path("passed").asBoolean());
		var release = service.publish(id,"2",report.path("reportId").asString());
		assertEquals(report, release.path("validationReport"));
		var input = JsonNodeFactory.instance.objectNode();
		assertEquals(1,service.trial(id,"3",input,"a").path("inputIssues").size());
		assertEquals(1,service.trial(id,"3",input.put("input","abc"),"b").path("inputIssues").size());
		var result = service.trial(id,"3",input.put("input",15),"c");
		assertTrue(result.path("outputs").path("inputCheckPassed").asBoolean());
		assertFalse(result.path("outputs").path("rulesExecuted").asBoolean(true));
		assertEquals(result,service.trial(id,"3",input,"c"));
		plan.withArray("controlEdges").addObject().put("from","2").put("to","1");
		service.save(id,"3",request);
		assertTrue(service.validate(id,"4").toString().contains("SC_CYCLE"));
	}
}
