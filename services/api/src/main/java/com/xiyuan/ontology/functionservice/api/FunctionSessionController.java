package com.xiyuan.ontology.functionservice.api;

import static com.xiyuan.ontology.functionservice.FunctionJson.*;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.web.bind.annotation.*;
import com.xiyuan.ontology.functionservice.*;

@RestController
@RequestMapping("/api/v1/function-service")
public class FunctionSessionController {
	private final FunctionIdentity identity;
	private final FunctionService functions;
	public FunctionSessionController(FunctionIdentity identity,FunctionService functions){this.identity=identity;this.functions=functions;}
	@GetMapping("/session") public Object session(HttpServletRequest request){var actor=identity.actor(request);var value=object().put("workspaceId",identity.workspace()).put("subject",actor.id()).put("canView",actor.can("VIEWER")).put("canDevelop",actor.can("DEVELOPER")).put("canPublish",actor.can("PUBLISHER")).put("canExecute",false).put("storageAvailable",functions.storageProblem()==null).put("storageMessage",functions.storageProblem());value.set("runtime",functions.runtimeStatus());return FunctionController.envelope(value);}
}
