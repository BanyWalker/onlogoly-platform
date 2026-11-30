package com.xiyuan.ontology.eventmodel.api;

import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.bind.MissingRequestHeaderException;
import org.springframework.web.bind.annotation.*;
import com.xiyuan.ontology.eventmodel.EventFailure;

@RestControllerAdvice(basePackages = "com.xiyuan.ontology.eventmodel")
public class EventExceptionHandler {
	@ExceptionHandler(EventFailure.class) ResponseEntity<?> failure(EventFailure error) { return error(error.status(), error.code(), error.getMessage()); }
	@ExceptionHandler({HttpMessageNotReadableException.class, MissingRequestHeaderException.class, org.springframework.web.method.annotation.MethodArgumentTypeMismatchException.class}) ResponseEntity<?> invalid(Exception error) { return error(400, "EVT_REQUEST_INVALID", "请求JSON、修订号或请求键格式错误"); }
	@ExceptionHandler(Exception.class) ResponseEntity<?> unexpected(Exception error) { org.slf4j.LoggerFactory.getLogger(getClass()).error("事件与状态接口错误", error); return error(500, "EVT_INTERNAL_ERROR", "服务内部错误，请保留编辑内容后重试"); }
	private ResponseEntity<?> error(int status, String code, String message) { return ResponseEntity.status(status).body(Map.of("requestId", "req_" + UUID.randomUUID(), "code", code, "message", message, "details", List.of(), "retryable", status >= 500)); }
}
