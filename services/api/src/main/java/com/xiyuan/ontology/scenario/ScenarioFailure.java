package com.xiyuan.ontology.scenario;

public final class ScenarioFailure extends RuntimeException {
	private final int status;
	private final String code;

	public ScenarioFailure(int status, String code, String message) {
		super(message);
		this.status = status;
		this.code = code;
	}

	public int status() { return status; }
	public String code() { return code; }
}
