package com.xiyuan.ontology.scenario.api;

import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;

import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;

import com.xiyuan.ontology.scenario.ScenarioFailure;

@RestControllerAdvice(basePackageClasses = ScenarioController.class)
public class ScenarioExceptionHandler {
	@ExceptionHandler(ScenarioFailure.class)
	ResponseEntity<Map<String, Object>> failure(ScenarioFailure exception) { return ResponseEntity.status(exception.status()).body(error(exception.code(), exception.getMessage())); }
	@ExceptionHandler(HttpMessageNotReadableException.class)
	ResponseEntity<Map<String, Object>> malformed() { return ResponseEntity.badRequest().body(error("SC_BODY_INVALID", "请求必须是合法 JSON 对象")); }
	@ExceptionHandler(Exception.class)
	ResponseEntity<Map<String, Object>> unexpected(Exception exception) { org.slf4j.LoggerFactory.getLogger(getClass()).error("场景接口内部错误", exception); return ResponseEntity.internalServerError().body(error("SC_INTERNAL_ERROR", "场景服务内部错误，请保留当前编辑内容后重试")); }
	private static Map<String, Object> error(String code, String message) { Map<String, Object> body = new LinkedHashMap<>(); body.put("requestId", "req_" + UUID.randomUUID().toString().replace("-", "").substring(0, 12)); body.put("code", code); body.put("message", message); body.put("retryable", false); return body; }
}
