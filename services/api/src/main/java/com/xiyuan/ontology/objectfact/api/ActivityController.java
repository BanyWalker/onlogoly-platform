package com.xiyuan.ontology.objectfact.api;

import java.util.Map;
import org.springframework.web.bind.annotation.*;
import com.xiyuan.ontology.eventmodel.EventIdentity;
import com.xiyuan.ontology.objectfact.service.FactActivities;
import tools.jackson.databind.node.ObjectNode;

@RestController
@RequestMapping("/api/v1/facts/activities")
public class ActivityController {
	private final FactActivities activities;
	private final EventIdentity identity;

	public ActivityController(FactActivities activities, EventIdentity identity) {
		this.activities = activities;
		this.identity = identity;
	}

	@GetMapping
	public Map<String, Object> list(@RequestParam(defaultValue = "") String instanceId) {
		return FactResponses.ok(activities.list(instanceId));
	}

	@GetMapping("/{activityId}")
	public Map<String, Object> detail(@PathVariable String activityId) {
		return FactResponses.ok(activities.detail(activityId));
	}

	@PostMapping
	public Map<String, Object> start(@RequestBody ObjectNode body, @RequestHeader(value="If-Match", required=false) Long revision) {
		return FactResponses.ok(activities.start(body, identity.require(false).subject(), revision));
	}

	@PostMapping("/{activityId}/events")
	public Map<String, Object> register(@PathVariable String activityId, @RequestBody ObjectNode body,
			@RequestHeader(value="If-Match", required=false) Long revision) {
		return FactResponses.ok(activities.register(activityId, body, identity.require(false).subject(), revision));
	}
}
