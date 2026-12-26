<script setup lang="ts">
import { ref } from "vue";
import { useRouter } from "vue-router";
const router = useRouter();
const selected = ref(0);
const steps = [
	{
		title: "收到触发",
		tag: "请求 / 事件",
		description: "操作者提交关闭告警请求，或来源系统登记一次已发生的恢复事实。",
		example: "关闭请求 CLOSE_ALERT"
	},
	{
		title: "匹配转换",
		tag: "当前状态 → 目标状态",
		description: "状态机根据当前状态和本次触发，找到唯一的合法转换路径。",
		example: "已确认 → 已关闭"
	},
	{
		title: "检查条件",
		tag: "规则 + 可信依据",
		description: "检查异常是否已恢复、来源是否有效、观测是否仍在时效内，以及操作者权限。",
		example: "异常已恢复，观测依据有效"
	},
	{
		title: "提交状态",
		tag: "原子提交",
		description: "状态、转换记录和结果事件在同一次受控提交中保存；拒绝时保留原状态。",
		example: "协作状态更新为已关闭"
	},
	{
		title: "记录结果",
		tag: "结果事件 / 处理记录",
		description: "记录本次操作结果和判断依据，供查询与追踪。后续外部动作需要独立的执行契约。",
		example: "转换完成及业务结果"
	}
];
</script>

<template>
	<div class="ev-flow">
		<div class="ev-concepts">
			<article
				v-for="concept in [
					{ title: '事件', subtitle: '发生了什么', text: '一次已发生事实的记录，例如告警异常恢复。' },
					{ title: '状态', subtitle: '现在是什么', text: '对象某个维度的当前值，例如协作已确认。' },
					{ title: '条件', subtitle: '这次能不能做', text: '规则、证据和权限共同决定本次能否转换。' },
					{ title: '结果', subtitle: '成功后留下什么', text: '状态变更及其记录，形成可以追踪的结果。' }
				]"
				:key="concept.title"
				class="ev-card"
			>
				<span class="ev-overline">{{ concept.subtitle }}</span>
				<h2>{{ concept.title }}</h2>
				<p>{{ concept.text }}</p>
			</article>
		</div>
		<section class="ev-card ev-chain">
			<div class="ev-section-head">
				<div>
					<span class="ev-overline">从意图到结果</span>
					<h2>一条完整的业务链路</h2>
				</div>
				<ElTag class="ev-badge" size="small" effect="plain" type="info">关闭告警</ElTag>
			</div>
			<div class="ev-steps">
				<button
					v-for="(step, index) in steps"
					:key="step.title"
					:class="{ active: selected === index }"
					@click="selected = index"
				>
					<span class="ev-step-number">0{{ index + 1 }}</span
					><strong>{{ step.title }}</strong
					><small>{{ step.tag }}</small>
				</button>
			</div>
			<div class="ev-chain-detail">
				<span class="ev-step-number">{{ selected + 1 }}</span>
				<div>
					<strong>{{ steps[selected]?.example }}</strong>
					<p>{{ steps[selected]?.description }}</p>
				</div>
			</div>
		</section>
		<div class="ev-notice">条件满足后，仍需收到明确触发。登记事件与申请应用是两个步骤；异常恢复与协作确认分别维护。</div>
		<div class="ev-next-actions">
			<ElButton class="ev-button" type="primary" @click="router.push('/fact-events')">进入状态与事件</ElButton
			><span>使用已发布的定义发起正式活动，或切换到联调沙盘演练。</span>
		</div>
	</div>
</template>
