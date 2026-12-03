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
		<iframe class="api-docs-frame" src="/swagger-ui/index.html" title="平台 Swagger API 文档" />
	</section>
</template>

<script setup lang="ts">
import { ElButton } from "element-plus";
</script>

<style scoped>
.api-docs-page {
	display: flex;
	flex-direction: column;
	gap: 16px;
	min-height: calc(100vh - 150px);
}

.api-docs-heading,
.api-docs-actions {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 12px;
	flex-wrap: wrap;
}

.api-docs-frame {
	width: 100%;
	min-height: 680px;
	flex: 1;
	border: 1px solid var(--el-border-color);
	border-radius: 8px;
	background: white;
}
</style>
