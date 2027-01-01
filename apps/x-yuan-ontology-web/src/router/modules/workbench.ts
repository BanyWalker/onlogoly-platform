import type { RouteRecordRaw } from "vue-router";

export const workbenchRoutes: RouteRecordRaw[] = [
	{
		path: "ontology-modeling",
		name: "ontology-modeling",
		redirect: { name: "object-model" },
		meta: { title: "本体建模", icon: "policy", menu: true, order: 1 },
		children: [
			{ path: "/metrics", name: "metrics", component: () => import("@/modules/metrics/MetricPage.vue"), meta: { title: "指标管理", icon: "objectModel", menu: false } },
			{ path: "/object-model", name: "object-model", component: () => import("@/modules/object-model/ObjectModelPage.vue"), meta: { title: "对象建模", icon: "objectModel", menu: true, order: 1 } },
			{ path: "/classifications", name: "classifications", component: () => import("@/modules/classification/ClassificationPage.vue"), meta: { title: "多维分类", icon: "terminology", menu: true, order: 1.5 } },
			{ path: "/rule-modeling", name: "rule-modeling", component: () => import("@/modules/rule-modeling/RuleModelingPage.vue"), meta: { title: "规则建模", icon: "ruleModel", menu: true, order: 2, badge: "设计中" } },
			{ path: "/state-transitions", name: "state-transitions", component: () => import("@/modules/state-flow/StateFlowPage.vue"), meta: { title: "状态流转", icon: "scenario", menu: true, order: 2.4, badge: "设计中" } },
			{ path: "/event-modeling", name: "event-modeling", component: () => import("@/modules/event-modeling/EventModelingPage.vue"), meta: { title: "事件与状态建模", icon: "ticket", menu: true, order: 2.5, badge: "设计中" } },
			{ path: "/terminology", name: "terminology", component: () => import("@/modules/terminology/TerminologyPage.vue"), meta: { title: "术语管理", icon: "terminology", menu: true, order: 3 } },
			{ path: "/inspection-report", name: "inspection-report", component: () => import("@/modules/state-flow/InspectionPage.vue"), meta: { title: "检查报告", icon: "inspectionReport", menu: true, order: 4, badge: "设计中" } }
		]
	},
	{
		path: "service-access",
		name: "service-access",
		redirect: { name: "api-service" },
		meta: { title: "动作编排", icon: "serviceAccess", menu: true, order: 2 },
		children: [
			{ path: "/api-service", name: "api-service", component: () => import("@/modules/service-integration/ApiServicePage.vue"), meta: { title: "API服务", icon: "apiService", menu: true, order: 1 } },
			{ path: "/mcp-service", name: "mcp-service", component: () => import("@/modules/service-integration/McpServicePage.vue"), meta: { title: "MCP服务", icon: "mcpService", menu: true, order: 2 } },
			{ path: "/function-service", name: "function-service", component: () => import("@/modules/function-service/FunctionServicePage.vue"), meta: { title: "函数服务", icon: "functionService", menu: true, order: 3 } }
		]
	},
	{
		path: "fact-access",
		name: "fact-access",
		redirect: { name: "object-instance-modeling" },
		meta: { title: "事实孪生", icon: "factAccess", menu: true, order: 3 },
		children: [
			{
				path: "/object-instance-modeling",
				name: "object-instance-modeling",
				component: () => import("@/modules/object-fact/ObjectFactPage.vue"),
				meta: { title: "实例建模", icon: "objectInstance", menu: true, order: 1 }
			},
			{ path: "/fact-provenance", name: "fact-provenance", component: () => import("@/modules/fact-management/FactCenter.vue"), meta: { title: "事实管理", icon: "detail", menu: true, order: 2 } },
			{ path: "/fact-events", name: "fact-events", component: () => import("@/modules/fact-events/FactEventsPage.vue"), meta: { title: "状态与事件", icon: "ticket", menu: true, order: 3, badge: "设计中" } },
			{ path: "/fact-history", name: "fact-history", component: () => import("@/pages/placeholder/ComingSoonPage.vue"), meta: { title: "版本与回溯", icon: "audit", menu: true, order: 4, disabled: true, badge: "设计中" } }
		]
	},
	{
		path: "scenario-orchestration",
		name: "scenario-orchestration",
		redirect: { name: "scenario-management" },
		meta: { title: "场景编排", icon: "scenario", menu: true, order: 4 },
		children: [
			{
				path: "/scenarios",
				name: "scenario-management",
				component: () => import("@/modules/scenario/ScenarioPage.vue"),
				meta: { title: "场景管理", icon: "scenario", menu: true, order: 1, badge: "设计中" }
			},
			{
				path: "/scenario-editor",
				name: "scenario-editor",
				component: () => import("@/modules/scenario/ScenarioEditorPage.vue"),
				meta: { title: "场景编辑器", icon: "form", menu: false, activeMenu: "scenario-management" }
			},
			{
				path: "/scenario-runs",
				name: "scenario-runs",
				component: () => import("@/modules/scenario/ScenarioRunsPage.vue"),
				meta: { title: "运行记录", icon: "audit", menu: false, activeMenu: "scenario-management" }
			}
		]
	},
	{
		path: "open-sdk",
		name: "open-sdk",
		redirect: { name: "api-docs" },
		meta: { title: "开放 SDK", icon: "apiService", menu: true, order: 5 },
		children: [
			{
				path: "/api-docs",
				name: "api-docs",
				component: () => import("@/pages/api-docs/ApiDocsPage.vue"),
				meta: { title: "API 文档", icon: "apiService", menu: true, order: 1 }
			}
		]
	}
];
