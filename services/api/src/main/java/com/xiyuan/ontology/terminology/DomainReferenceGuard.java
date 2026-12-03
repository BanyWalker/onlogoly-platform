package com.xiyuan.ontology.terminology;

/** Consumers protect directory entries without making terminology depend on their modules. */
public interface DomainReferenceGuard {
	boolean usesDomain(String domainId);
}
