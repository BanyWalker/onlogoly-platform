package com.xiyuan.ontology.terminology;

public class TerminologyFailure extends RuntimeException {
	public final int status;
	public final String code;
	public final String field;
	public TerminologyFailure(int status, String code, String message) { this(status, code, message, ""); }
	public TerminologyFailure(int status, String code, String message, String field) {
		super(message); this.status = status; this.code = code; this.field = field;
	}
}
