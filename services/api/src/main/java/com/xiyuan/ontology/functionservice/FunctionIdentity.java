package com.xiyuan.ontology.functionservice;

import java.util.Set;
import java.util.stream.Collectors;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.core.env.Environment;
import org.springframework.security.authentication.AnonymousAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationToken;
import org.springframework.stereotype.Component;

/** Authoring follows the platform's local mode. Execution is not implemented in this increment. */
@Component
public class FunctionIdentity {
	private final Environment env;
	public FunctionIdentity(Environment env) { this.env = env; }
	public record Actor(String id, Set<String> roles) {
		public boolean can(String role) { return roles.contains("FUNCTION_ADMIN") || roles.contains("FUNCTION_" + role) || (role.equals("VIEWER") && roles.stream().anyMatch(r -> Set.of("FUNCTION_DEVELOPER", "FUNCTION_PUBLISHER", "FUNCTION_CALLER").contains(r))); }
	}
	public String workspace() { return env.getProperty("xiyuan.workspace.id", "ENV-OM-001"); }
	public Actor actor(HttpServletRequest request) {
		var auth = SecurityContextHolder.getContext().getAuthentication();
		if (auth instanceof JwtAuthenticationToken jwt && auth.isAuthenticated()) {
			var spaces = jwt.getToken().getClaimAsStringList("workspaces");
			if (spaces == null || !spaces.contains(workspace())) throw new FunctionFailure(404, "FS_WORKSPACE_NOT_FOUND", "工作空间不可见");
			return new Actor(auth.getName(), auth.getAuthorities().stream().map(a -> a.getAuthority().replaceFirst("^(ROLE_|SCOPE_)", "")).collect(Collectors.toUnmodifiableSet()));
		}
		if (env.matchesProfiles("oidc") || (auth != null && !(auth instanceof AnonymousAuthenticationToken))) return new Actor("", Set.of());
		boolean loopback = Set.of("127.0.0.1", "::1", "0:0:0:0:0:0:0:1").contains(request.getRemoteAddr());
		if (loopback) return new Actor("function-local-modeler", Set.of("FUNCTION_DEVELOPER", "FUNCTION_PUBLISHER", "FUNCTION_VIEWER"));
		return new Actor("", Set.of());
	}
	public Actor require(HttpServletRequest request, String workspace, String role) {
		Actor a = actor(request);
		if (a.id().isEmpty()) throw new FunctionFailure(401, "FS_AUTH_REQUIRED", "函数服务需要有效的访问身份");
		if (!workspace().equals(workspace)) throw new FunctionFailure(404, "FS_WORKSPACE_NOT_FOUND", "工作空间不可见");
		if (!a.can(role)) throw new FunctionFailure(403, "FS_FORBIDDEN", "当前身份缺少函数服务权限：" + role);
		return a;
	}
}
