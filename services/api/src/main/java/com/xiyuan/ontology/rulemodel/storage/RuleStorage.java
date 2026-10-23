package com.xiyuan.ontology.rulemodel.storage;

import java.util.function.Function;
import tools.jackson.databind.node.ObjectNode;

/** Detached JSON values. Business validation belongs exclusively to publication. */
public interface RuleStorage {
	<T> T read(Function<ObjectNode, T> action);
	<T> T write(Function<ObjectNode, T> action);
	String unavailableReason();
}
