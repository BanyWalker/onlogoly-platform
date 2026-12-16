package com.xiyuan.ontology.modeling.storage;

import java.util.Map;

public interface ModelWriteSession extends ModelReadSession {

	@Override
	DefinitionRepository.Writable objects();

	@Override
	DefinitionRepository.Writable relations();

	@Override
	DefinitionRepository.Writable domains();

	@Override
	LayoutRepository.Writable layout();

	@Override
	RevisionRepository.Writable revisions();

	@Override
	AuditLog.Writable audit();

	void saveReviewFlags(Map<String, Object> flags);

	/** Replace model-envelope properties without changing storage or workspace identity. */
	void saveModelProperties(Map<String, Object> properties);

	/** Explicitly permit a whole-model replacement to be stored before semantic references are reconciled. */
	void allowUnvalidatedModelReplacement();

	/** Clear the replacement marker after the modeling command layer validates the complete model. */
	void markModelValidated();

}
