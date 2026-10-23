package com.xiyuan.ontology.rulemodel;

import java.util.Set;
import java.util.stream.Collectors;
import org.springframework.core.env.Environment;
import org.springframework.security.authentication.AnonymousAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Component;

@Component
public class RuleIdentity {
	private static final Actor LOCAL_ACTOR = new Actor("modeler-local", Set.of("MODELER", "DOMAIN_EXPERT", "VIEWER"));
	private final boolean openAccess;
	public RuleIdentity(Environment environment) { openAccess = !environment.matchesProfiles("oidc"); }
	public record Actor(String subject, Set<String> roles) {
		public boolean modeler() { return roles.contains("MODELER"); }
		public boolean expert() { return roles.contains("DOMAIN_EXPERT"); }
	}
	public Actor actor() {
		// 当前 MVP 与平台默认模式一致：免登录开放权限，使用固定主体记录操作。
		if (openAccess) return LOCAL_ACTOR;
		Authentication auth = SecurityContextHolder.getContext().getAuthentication();
		if (auth == null || !auth.isAuthenticated() || auth instanceof AnonymousAuthenticationToken) return new Actor("", Set.of());
		return new Actor(auth.getName(), auth.getAuthorities().stream().map(a -> a.getAuthority().replaceFirst("^(ROLE_|SCOPE_)", "")).collect(Collectors.toUnmodifiableSet()));
	}
	public Actor require(boolean expert) {
		Actor actor = actor();
		if (actor.subject().isEmpty()) throw new RuleFailure(401, "RULE_AUTH_REQUIRED", "请先使用已验证的账户登录");
		if (expert ? !actor.expert() : !actor.modeler()) throw new RuleFailure(403, "RULE_FORBIDDEN", expert ? "需要领域专家权限" : "需要规则建模权限");
		return actor;
	}
}
