package com.xiyuan.ontology.terminology;

import java.util.Set;
import java.util.stream.Collectors;
import org.springframework.core.env.Environment;
import org.springframework.security.authentication.AnonymousAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationToken;
import org.springframework.stereotype.Component;

/** Reuses platform MODELER/VIEWER authorities and its explicit open MVP profile. */
@Component
public class TerminologyIdentity {
	private final Environment env;
	public TerminologyIdentity(Environment env) { this.env = env; }
	public String workspace() { return env.getProperty("xiyuan.workspace.id", "ENV-OM-001"); }
	public record Actor(String subject, boolean canView, boolean canEdit) { }
	public Actor actor() {
		var auth = SecurityContextHolder.getContext().getAuthentication();
		if (auth != null && auth.isAuthenticated() && !(auth instanceof AnonymousAuthenticationToken)) {
			if (auth instanceof JwtAuthenticationToken jwt) {
				var workspaces = jwt.getToken().getClaimAsStringList("workspaces");
				if (workspaces == null || !workspaces.contains(workspace())) return new Actor(auth.getName(), false, false);
			}
			Set<String> roles = auth.getAuthorities().stream().map(a -> a.getAuthority().replaceFirst("^(ROLE_|SCOPE_)", "")).collect(Collectors.toSet());
			boolean edit = roles.contains("MODELER");
			return new Actor(auth.getName(), edit || roles.contains("VIEWER") || roles.contains("DOMAIN_EXPERT"), edit);
		}
		return env.matchesProfiles("oidc") ? new Actor("", false, false) : new Actor("modeler-local", true, true);
	}
	public Actor require(String workspace, boolean write) {
		Actor actor = actor();
		if (actor.subject().isEmpty()) throw new TerminologyFailure(401, "TM_AUTH_REQUIRED", "请先登录");
		if (!workspace().equals(workspace) || !actor.canView()) throw new TerminologyFailure(404, "TM_WORKSPACE_NOT_FOUND", "工作空间不可见");
		if (write && !actor.canEdit()) throw new TerminologyFailure(403, "TM_FORBIDDEN", "需要建模人员权限");
		return actor;
	}
}
