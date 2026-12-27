<script setup lang="ts">
import { computed } from "vue";
import type { EventResource } from "./types";
const props = defineProps<{ resources: EventResource[]; available?: boolean }>();
defineEmits<{ open: [target: string] }>();
const events = computed(() => props.resources.filter(r => r.kind === "EVENT_TYPE"));
const machines = computed(() => props.resources.filter(r => r.kind === "STATE_MACHINE"));
const released = (items: EventResource[]) => items.filter(r => r.publications.length).length;
</script>
<template>
	<div class="ev-flow">
		<section class="ev-card ev-chain" style="margin-top: 20px">
			<div class="ev-section-head"><h2>选择业务记录方式</h2></div>
			<div class="ev-notice">
				<div class="ev-section-head">
					<div>
						<h2>独立状态流转</h2>
						<p>按业务编号跟踪进度。可从示例开始，定义状态、事件与动作，先运行案例，再按发布修订发起活动。独立台账不写入实例。</p>
					</div>
					<RouterLink to="/state-transitions"><ElButton type="primary">进入状态流转</ElButton></RouterLink>
				</div>
				<RouterLink to="/state-transitions?view=ledger">打开活动台账，核对来源、发生时间、可知时间和待复核记录 →</RouterLink>
			</div>
		</section>
		<section class="ev-card ev-chain">
			<div class="ev-section-head">
				<h2>已绑定对象的事件与状态机</h2>
				<ElTag :type="available ? 'success' : 'info'">{{ available ? "正式活动服务可用" : "正式活动服务不可用" }}</ElTag>
			</div>
			<div class="ev-steps" style="grid-template-columns: repeat(auto-fit, minmax(min(210px, 100%), 1fr))">
				<button @click="$emit('open', 'events')">
					<span class="ev-step-number">01</span><strong>定义事件 · {{ released(events) }} / {{ events.length }} 已发布</strong
					><small>指定主体类型、固定来源和载荷，核对正常与拒绝案例。</small>
				</button>
				<button @click="$emit('open', 'machines')">
					<span class="ev-step-number">02</span
					><strong>配置状态机 · {{ released(machines) }} / {{ machines.length }} 已发布</strong
					><small>选择单值枚举，固定事件修订，检查初态、终态、自环和累计条件。</small>
				</button>
				<button @click="$router.push('/fact-events')">
					<span class="ev-step-number">03</span><strong>登记正式活动</strong
					><small>选择主体实例、参与方与进度目标。按来源和标识去重，查看每次状态变化。</small>
				</button>
			</div>
			<div class="ev-notice">
				一项正式活动独占一个实例状态属性，结束后仍保留绑定。发布定义不会启动活动。登记步骤通过后，平台同时更新活动和实例状态，外部执行结果需另行核对。
			</div>
		</section>
		<section class="ev-card ev-chain">
			<h2>规则与场景</h2>
			<p>
				复杂判断可在<RouterLink to="/rule-modeling">规则建模</RouterLink>中描述依据、适用范围与处置方法。多步任务可在<RouterLink
					to="/scenarios"
					>场景管理</RouterLink
				>中配置输入、分支与人工处理。规则发布和场景只读试运行都不会自动改变业务状态。
			</p>
		</section>
	</div>
</template>
