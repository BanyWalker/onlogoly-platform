package com.xiyuan.ontology.rulemodel.api;

import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.bind.MissingRequestHeaderException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import com.xiyuan.ontology.rulemodel.RuleFailure;

@RestControllerAdvice(basePackages = "com.xiyuan.ontology.rulemodel")
public class RuleExceptionHandler {
	@ExceptionHandler(RuleFailure.class) ResponseEntity<?> failure(RuleFailure e) { return error(e.status(), e.code(), e.getMessage()); }
	@ExceptionHandler({HttpMessageNotReadableException.class, MissingRequestHeaderException.class, org.springframework.web.method.annotation.MethodArgumentTypeMismatchException.class}) ResponseEntity<?> invalid(Exception e) { return error(400, "RULE_REQUEST_INVALID", "请求JSON、版本、请求键或参数格式无效"); }
	@ExceptionHandler(Exception.class) ResponseEntity<?> unexpected(Exception e) { org.slf4j.LoggerFactory.getLogger(getClass()).error("规则接口内部错误", e); return error(500, "RULE_INTERNAL_ERROR", "规则服务内部错误，请保留当前编辑内容后重试"); }
	private ResponseEntity<?> error(int status, String code, String message) { return ResponseEntity.status(status).body(Map.of("requestId", "req_" + UUID.randomUUID(), "code", code, "message", message, "details", List.of(), "retryable", status >= 500)); }
}
