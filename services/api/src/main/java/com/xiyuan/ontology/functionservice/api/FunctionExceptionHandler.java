package com.xiyuan.ontology.functionservice.api;

import java.util.LinkedHashMap;
import java.util.Map;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.bind.annotation.*;
import com.xiyuan.ontology.functionservice.*;

@RestControllerAdvice(basePackageClasses=FunctionController.class)
public class FunctionExceptionHandler {
	@ExceptionHandler(FunctionFailure.class) ResponseEntity<Map<String,Object>> failure(FunctionFailure e){Map<String,Object> body=new LinkedHashMap<>();body.put("requestId",FunctionJson.id("req_"));body.put("code",e.code);body.put("message",e.getMessage());body.put("details",e.details);body.put("retryable",false);return ResponseEntity.status(e.status).body(body);}
	@ExceptionHandler(HttpMessageNotReadableException.class) ResponseEntity<Map<String,Object>> malformed(){return failure(new FunctionFailure(400,"FS_BODY_INVALID","请求需为合法JSON对象"));}
}
