package com.xiyuan.ontology.terminology.api;

import java.util.Map;
import java.util.UUID;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.bind.annotation.*;
import com.xiyuan.ontology.terminology.TerminologyFailure;

@RestControllerAdvice(basePackageClasses=TerminologyController.class)
public class TerminologyExceptionHandler {
	@ExceptionHandler(TerminologyFailure.class) public ResponseEntity<?> failure(TerminologyFailure e) {
		return ResponseEntity.status(e.status).body(Map.of("requestId", UUID.randomUUID().toString(), "code", e.code, "message", e.getMessage(), "field", e.field));
	}
	@ExceptionHandler(HttpMessageNotReadableException.class) public ResponseEntity<?> malformed() { return failure(new TerminologyFailure(400, "TM_BODY_INVALID", "请求需为合法JSON对象")); }
}
