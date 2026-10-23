package com.xiyuan.ontology.functionservice;

public class FunctionFailure extends RuntimeException {
	public final int status;
	public final String code;
	public final Object details;
	public FunctionFailure(int status, String code, String message) { this(status, code, message, java.util.List.of()); }
	public FunctionFailure(int status, String code, String message, Object details) { super(message); this.status = status; this.code = code; this.details = details; }
}
