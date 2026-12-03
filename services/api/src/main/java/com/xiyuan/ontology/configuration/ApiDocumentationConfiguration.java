package com.xiyuan.ontology.configuration;

import org.springdoc.core.models.GroupedOpenApi;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/** Business modules stay independent of the documentation implementation. */
@Configuration(proxyBeanMethods = false)
class ApiDocumentationConfiguration {

	@Bean GroupedOpenApi allApi() { return group("00-all", "全部模块", ""); }
	@Bean GroupedOpenApi modelingApi() { return group("01-modeling", "本体建模 / 对象与关系", "modeling"); }
	@Bean GroupedOpenApi ruleApi() { return group("02-rules", "本体建模 / 规则", "rulemodel"); }
	@Bean GroupedOpenApi eventApi() { return group("03-events", "本体建模 / 事件与状态", "eventmodel"); }
	@Bean GroupedOpenApi terminologyApi() { return group("04-terminology", "本体建模 / 术语", "terminology"); }
	@Bean GroupedOpenApi integrationApi() { return group("05-integrations", "动作编排 / API 与 MCP 服务", "integration"); }
	@Bean GroupedOpenApi functionApi() { return group("06-functions", "动作编排 / 函数", "functionservice"); }
	@Bean GroupedOpenApi factApi() { return group("07-facts", "事实孪生 / 对象实例", "objectfact"); }
	@Bean GroupedOpenApi scenarioApi() { return group("08-scenarios", "场景编排", "scenario"); }

	private GroupedOpenApi group(String name, String display, String module) {
		return GroupedOpenApi.builder().group(name).displayName(name.substring(0, 2) + " " + display).pathsToMatch("/api/v1/**")
				.packagesToScan("com.xiyuan.ontology" + (module.isEmpty() ? "" : "." + module)).build();
	}
}
