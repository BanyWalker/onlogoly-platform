package com.xiyuan.ontology.configuration;

import java.io.IOException;
import java.util.ArrayList;
import java.util.List;

import org.springdoc.core.customizers.GlobalOpenApiCustomizer;
import org.springdoc.core.customizers.GlobalOperationCustomizer;
import org.springframework.core.annotation.AnnotatedElementUtils;
import org.springframework.core.env.Environment;
import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Component;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.method.HandlerMethod;

import io.swagger.v3.core.util.Json31;
import io.swagger.v3.oas.models.Components;
import io.swagger.v3.oas.models.OpenAPI;
import io.swagger.v3.oas.models.Operation;
import io.swagger.v3.oas.models.info.Info;
import io.swagger.v3.oas.models.media.Content;
import io.swagger.v3.oas.models.media.MediaType;
import io.swagger.v3.oas.models.media.Schema;
import io.swagger.v3.oas.models.parameters.Parameter;
import io.swagger.v3.oas.models.responses.ApiResponse;
import io.swagger.v3.oas.models.responses.ApiResponses;
import io.swagger.v3.oas.models.security.SecurityRequirement;
import io.swagger.v3.oas.models.security.SecurityScheme;
import io.swagger.v3.oas.models.servers.Server;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** Enrich live MVC routes with reviewed business contracts, without coupling business modules. */
@Component
public class ApiDocumentation implements GlobalOpenApiCustomizer, GlobalOperationCustomizer {
	private static final JsonMapper JSON = JsonMapper.builder().build();

	private final JsonNode catalog;
	private final Environment environment;

	public ApiDocumentation(Environment environment) throws IOException {
		this.environment = environment;
		try (var stream = new ClassPathResource("openapi/catalog.json").getInputStream()) {
			this.catalog = JSON.readTree(stream);
		}
	}

	public JsonNode catalog() { return this.catalog; }

	public static String key(HandlerMethod handler) {
		var mapping = AnnotatedElementUtils.findMergedAnnotation(handler.getMethod(), RequestMapping.class);
		return handler.getBeanType().getSimpleName() + "." + handler.getMethod().getName() + "." + mapping.method()[0];
	}

	@Override
	public void customise(OpenAPI api) {
		api.setInfo(decode(this.catalog.path("info"), Info.class));
		if (api.getComponents() == null) api.setComponents(new Components());
		decode(this.catalog.path("components"), Components.class).getSchemas().forEach(api.getComponents()::addSchemas);
		api.setServers(List.of(new Server().url("/").description("当前服务，支持前端同源代理")));
		api.getComponents().addSecuritySchemes("bearerAuth", new SecurityScheme().type(SecurityScheme.Type.HTTP)
				.scheme("bearer").bearerFormat("JWT").description("仅 oidc 模式需要身份平台颁发的访问令牌。"));
		if (this.environment.matchesProfiles("oidc")) api.addSecurityItem(new SecurityRequirement().addList("bearerAuth"));
	}

	@Override
	public Operation customize(Operation operation, HandlerMethod handler) {
		if (!handler.getBeanType().getPackageName().startsWith("com.xiyuan.ontology.")) return operation;
		String key = key(handler);
		JsonNode doc = this.catalog.path("operations").path(key);
		if (doc.isMissingNode()) throw new IllegalStateException("Missing API documentation: " + key);
		operation.setSummary(doc.path("summary").asText());
		operation.setDescription(doc.path("description").asText());
		operation.setTags(List.of(doc.path("tag").asText()));
		operation.addExtension("x-handler", key);
		if (doc.path("deprecated").asBoolean()) operation.setDeprecated(true);
		if (operation.getParameters() == null) operation.setParameters(new ArrayList<>());
		// Map<String,String> query parameters cannot be inferred by reflection.
		if (doc.has("queryParameters")) {
			operation.getParameters().removeIf(p -> "query".equals(p.getIn()));
			for (JsonNode p : doc.path("queryParameters")) operation.addParametersItem(decode(p, Parameter.class));
		}
		for (JsonNode p : doc.path("additionalParameters")) operation.addParametersItem(decode(p, Parameter.class));
		for (Parameter parameter : operation.getParameters()) {
			String name = parameter.getName();
			JsonNode help = doc.path("parameters").path(name);
			if (help.isMissingNode()) help = this.catalog.path("parameters").path(name);
			if (!help.isMissingNode()) {
				parameter.setDescription(help.path("description").asText());
				if (help.has("example")) parameter.setExample(JSON.convertValue(help.path("example"), Object.class));
				if (help.has("required")) parameter.setRequired(help.path("required").asBoolean());
				if (help.has("schema")) parameter.setSchema(decode(help.path("schema"), Schema.class));
			}
			if ("workspaceId".equals(name)) parameter.setExample(this.environment.getProperty("xiyuan.workspace.id", "ENV-OM-001"));
			if ("If-Match".equalsIgnoreCase(name) && doc.has("ifMatch")) {
				parameter.setDescription(doc.path("ifMatch").asText());
				parameter.setRequired(true);
				parameter.setExample("1");
			}
			if ("Idempotency-Key".equalsIgnoreCase(name)) {
				// Do not pre-fill a reusable key: each independent write needs a fresh value.
				parameter.setExample(null);
				parameter.setRequired(true);
			}
		}
		if (doc.has("requestSchema")) {
			var body = operation.getRequestBody();
			if (body == null) body = new io.swagger.v3.oas.models.parameters.RequestBody();
			body.setContent(content(ref(doc.path("requestSchema").asText())));
			body.setDescription(doc.path("requestDescription").asText("展开 Schema 查看字段说明；Example Value 可直接编辑。示例中的资源标识须替换为当前工作空间的实际值。"));
			operation.setRequestBody(body);
		}
		ApiResponses responses = new ApiResponses();
		String status = doc.path("successStatus").asText("200");
		Schema<?> envelope = new Schema<>().type("object");
		envelope.addProperty("requestId", new Schema<>().type("string").description("服务端请求跟踪标识"));
		Schema<?> data = ref(doc.path("responseSchema").asText("JsonObject"));
		if (doc.path("responseArray").asBoolean()) data = new Schema<>().type("array").items(data);
		envelope.addProperty("data", data);
		envelope.setRequired(List.of("requestId", "data"));
		responses.addApiResponse(status, new ApiResponse().description(doc.path("successDescription").asText("请求成功；业务结果见 data。"))
				.content(content(doc.path("unavailable").asBoolean() ? ref("ApiError") : envelope)));
		if (doc.path("binary").asBoolean(false)) responses.addApiResponse(status, new ApiResponse().description("原始文件内容")
				.content(new Content().addMediaType("*/*", new MediaType().schema(new Schema<>().type("string").format("binary")))));
		for (JsonNode code : doc.path("errors")) {
			String value = code.asText();
			responses.addApiResponse(value, new ApiResponse().description(this.catalog.path("statusDescriptions").path(value).asText())
					.content(content(ref("ApiError"))));
		}
		operation.setResponses(responses);
		return operation;
	}

	private static Schema<?> ref(String name) { return new Schema<>().$ref("#/components/schemas/" + name); }
	private static Content content(Schema<?> schema) { return new Content().addMediaType("application/json", new MediaType().schema(schema)); }
	private static <T> T decode(JsonNode node, Class<T> type) {
		try { return Json31.mapper().readValue(node.toString(), type); }
		catch (Exception error) { throw new IllegalStateException("Invalid API documentation: " + type.getSimpleName(), error); }
	}
}
