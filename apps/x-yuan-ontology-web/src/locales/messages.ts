import { appConfig } from "@/config/appConfig";

export const messages = {
	en: {
		common: {
			title: appConfig.brandNameEn,
			subtitle: "Model objects, relationships and rules.",
			switchLanguage: "Switch language"
		},
		home: {
			title: "Ontology workbench",
			description: "Explore object models and their instances."
		}
	},
	"zh-CN": {
		common: {
			title: appConfig.brandName,
			subtitle: "定义对象、关系与规则。",
			switchLanguage: "切换语言"
		},
		home: {
			title: "本体建模工作台",
			description: "浏览对象模型及其实例。"
		}
	}
} as const;
