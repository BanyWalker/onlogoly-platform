package com.xiyuan.ontology.modeling;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import com.xiyuan.ontology.modeling.storage.ModelStorage;
import com.xiyuan.ontology.terminology.DomainReferenceGuard;

@Component
public class ModelDomainReferenceGuard implements DomainReferenceGuard {
	private final ModelStorage storage;
	private final String workspaceId;
	public ModelDomainReferenceGuard(ModelStorage storage, @Value("${xiyuan.workspace.id:ENV-OM-001}") String workspaceId) {
		this.storage = storage;
		this.workspaceId = workspaceId;
	}
	@Override public boolean usesDomain(String domainId) {
		return storage.read(workspaceId, session -> {
			var ids = new java.util.HashSet<String>();
			ids.add(domainId);
			for (var binding : session.domains().findAll()) {
				if (domainId.equals(binding.properties().get("terminologyDomainId"))) ids.add(binding.id());
			}
			return session.objects().findAll().stream().anyMatch(o -> ids.contains(o.domainId()))
				|| session.relations().findAll().stream().anyMatch(r -> ids.contains(r.domainId()));
		});
	}
}
