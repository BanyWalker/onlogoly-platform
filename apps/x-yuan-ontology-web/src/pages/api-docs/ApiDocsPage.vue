<template>
	<section class="ctff-content-page api-docs-page">
		<header class="ctff-page-heading api-docs-heading">
			<div>
				<h1>平台 API 文档</h1>
				<p>在 Swagger 中选择业务模块，查看接口、参数和调用示例，或在线发送请求。</p>
			</div>
			<div class="api-docs-actions">
				<ElButton tag="a" href="/v3/api-docs/00-all" target="_blank" rel="noopener noreferrer">OpenAPI JSON</ElButton>
				<ElButton tag="a" href="/swagger-ui/index.html" target="_blank" rel="noopener noreferrer" type="primary"
					>新窗口打开</ElButton
				>
			</div>
		</header>
		<iframe class="api-docs-frame" src="/swagger-ui/index.html" title="平台 Swagger API 文档" @load="styleEmbeddedDocs" />
	</section>
</template>

<script setup lang="ts">
import { ElButton } from "element-plus";
import frameStyles from "./swagger-frame.css?inline";

// Limit the workbench theme to the embedded same-origin document.
function styleEmbeddedDocs(event: Event) {
	const frame = event.currentTarget as HTMLIFrameElement;
	const doc = frame.contentDocument;
	if (!doc?.getElementById("swagger-ui")) return;
	const style = doc.createElement("style");
	style.textContent = frameStyles;
	doc.head.append(style);
}
</script>

<style scoped>
.api-docs-page {
	display: flex;
	flex-direction: column;
	height: 100%;
}

.api-docs-heading,
.api-docs-actions {
	display: flex;
	flex-wrap: wrap;
	gap: 12px;
	align-items: center;
	justify-content: space-between;
}

.api-docs-frame {
	flex: 1;
	width: 100%;
	min-height: 360px;
	background: var(--ctff-bg-color-container);
	border: 0;
}
</style>
