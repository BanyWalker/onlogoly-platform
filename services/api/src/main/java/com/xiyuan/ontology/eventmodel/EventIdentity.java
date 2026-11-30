package com.xiyuan.ontology.eventmodel;

import java.util.Set;
import java.util.stream.Collectors;
import org.springframework.core.env.Environment;
import org.springframework.security.authentication.AnonymousAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Component;

@Component
public class EventIdentity {
	private final boolean local;
	public EventIdentity(Environment environment) { local = !environment.matchesProfiles("oidc"); }
	public record Actor(String subject, boolean canModel, boolean canReview, boolean localMode) { }
	public Actor actor() {
		if (local) return new Actor("modeler-local", true, true, true);
		var auth = SecurityContextHolder.getContext().getAuthentication();
		if (auth == null || !auth.isAuthenticated() || auth instanceof AnonymousAuthenticationToken) return new Actor("", false, false, false);
		Set<String> roles = auth.getAuthorities().stream().map(a -> a.getAuthority().replaceFirst("^(ROLE_|SCOPE_)", "")).collect(Collectors.toSet());
		return new Actor(auth.getName(), roles.contains("MODELER"), roles.contains("DOMAIN_EXPERT"), false);
	}
	public Actor require(boolean review) {
		var actor = actor();
		EventJson.expect(!actor.subject().isEmpty(), 401, "EVT_AUTH_REQUIRED", "请先登录");
		EventJson.expect(review ? actor.canReview() : actor.canModel(), 403, "EVT_FORBIDDEN", review ? "需要领域专家权限" : "需要建模权限");
		return actor;
	}
}
