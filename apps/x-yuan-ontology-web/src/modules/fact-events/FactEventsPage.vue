<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import { useRouter } from "vue-router";
import { EventApiError, eventApi, newOperationKey } from "../event-modeling/api";
import type { SandboxResult, SandboxSession } from "../event-modeling/types";
import "../event-modeling/event-modeling.css";
import ActivityWorkspace from "./ActivityWorkspace.vue";

const mode = ref("live");

const session = ref<SandboxSession>();
const router = useRouter();
const scenario = ref("ALERT");
const tab = ref("instance");
const busy = ref(false);
const error = ref("");
const result = ref<SandboxResult>();
const eventId = ref(`recovery-${Date.now()}`);
const reason = ref("");
const pending = ref<{ body: Record<string, unknown>; key: string; session: SandboxSession }>();
const now = ref(Date.now());
const timer = setInterval(() => {
	now.value = Date.now();
}, 1000);
onBeforeUnmount(() => clearInterval(timer));
const evidence = computed(() =>
	!session.value?.sourceEnabled
		? "来源暂停 · 证据不可用"
		: !session.value.confirmedAt
			? "尚无恢复确认"
			: now.value - Date.parse(session.value.confirmedAt) > 300000
				? "恢复证据已过期"
				: "恢复证据在有效期内"
);
const labels: Record<string, string> = {
	unacknowledged: "未确认",
	acknowledged: "已确认",
	closed: "已关闭",
	firing: "异常持续",
	resolved: "已解决",
	open: "待处理",
	working: "处理中",
	ticketPending: "已挂起",
	ACTIVE: "运行中",
	PAUSED: "已暂停",
	STOPPED: "已停止",
	REGISTERED: "已登记 · 待应用",
	APPLIED: "已应用",
	CLOSED_UNAPPLIED: "未应用关闭"
};
const waiting = computed(() => session.value?.events.filter(event => event.status === "REGISTERED") ?? []);
const controls = computed(() =>
	scenario.value === "ALERT"
		? [
				{ code: "ACK", label: "确认告警" },
				{ code: "CLOSE", label: "关闭告警" }
			]
		: [
				{ code: "START", label: "开始处理" },
				{ code: "SUSPEND", label: "挂起" },
				{ code: "RESUME", label: "恢复处理" },
				{ code: "RESOLVE", label: "解决" },
				{ code: "REOPEN", label: "重开" },
				{ code: "ACCEPT", label: "登记验收" },
				{ code: "CLOSE", label: "验收关闭" }
			]
);
async function run(action: () => Promise<void>) {
	busy.value = true;
	error.value = "";
	try {
		await action();
	} catch (failure) {
		error.value = failure instanceof Error ? failure.message : String(failure);
	} finally {
		busy.value = false;
	}
}
async function create() {
	await run(async () => {
		const value = await eventApi.createSandbox(scenario.value);
		session.value = value;
		result.value = undefined;
		pending.value = undefined;
		try {
			localStorage.setItem("xiyuan-event-sandbox", value.id);
		} catch {
			/* Session remains usable without browser storage. */
		}
	});
}
async function send(command: string, extra: Record<string, unknown> = {}) {
	if (!session.value || pending.value) return;
	const operation = {
		body: { command, reason: reason.value, ...extra },
		key: newOperationKey(),
		session: JSON.parse(JSON.stringify(session.value)) as SandboxSession
	};
	pending.value = operation;
	try {
		localStorage.setItem("xiyuan-event-pending", JSON.stringify(operation));
	} catch {
		/* Retry remains available in this page. */
	}
	await submitPending();
}
async function submitPending() {
	const operation = pending.value;
	if (!operation) return;
	await run(async () => {
		try {
			result.value = await eventApi.command(operation.session, operation.body, operation.key);
		} catch (failure) {
			if (failure instanceof EventApiError && failure.status && failure.status < 500) {
				pending.value = undefined;
				try {
					localStorage.removeItem("xiyuan-event-pending");
				} catch {
					/* optional recovery bookmark */
				}
			}
			throw failure;
		}
		session.value = result.value.session;
		pending.value = undefined;
		try {
			localStorage.removeItem("xiyuan-event-pending");
		} catch {
			/* optional recovery bookmark */
		}
		if (operation.body.command === "REGISTER_RECOVERY" && result.value.outcome === "REGISTERED")
			eventId.value = `recovery-${crypto.randomUUID().slice(0, 8)}`;
	});
}
async function reload() {
	if (session.value)
		await run(async () => {
			session.value = await eventApi.sandbox(session.value!.id);
		});
}
onMounted(() =>
	run(async () => {
		let id: string | null = null;
		try {
			id = localStorage.getItem("xiyuan-event-sandbox");
			const stored = localStorage.getItem("xiyuan-event-pending");
			if (stored) {
				pending.value = JSON.parse(stored);
				id = pending.value?.session.id ?? id;
			}
		} catch {
			/* optional session bookmark */
		}
		if (id) {
			try {
				session.value = await eventApi.sandbox(id);
				scenario.value = session.value.scenario;
				return;
			} catch {
				/* A removed workspace can start a fresh synthetic session. */
			}
		}
	})
);
</script>

<template>
	<div class="ev-page ctff-content-page" :aria-busy="busy">
		<header class="ev-heading ctff-page-heading">
			<div>
				<h1>状态与事件</h1>
				<p>{{ mode === "live" ? "按已发布的状态机登记活动，追溯每次触发与实例状态。" : "在独立沙盘中验证触发、条件、状态及处理记录。" }}</p>
			</div>
			<div class="ev-actions">
				<ElButton class="ev-button" @click="router.push('/state-transitions?view=ledger')">独立活动台账</ElButton>
				<ElButton class="ev-button" @click="router.push('/event-modeling')">事件与状态建模</ElButton>
			</div>
		</header>
		<ElTabs v-model="mode" class="ev-tabs">
			<ElTabPane label="正式活动" name="live" />
			<ElTabPane label="联调沙盘" name="sandbox" />
		</ElTabs>
		<ActivityWorkspace v-if="mode === 'live'" />
		<template v-else>
		<ElAlert
			title="联调沙盘"
			description="使用内置告警和工单制度验证操作流程。合成数据独立保存，不改变正式活动及实例。"
			type="info"
			:closable="false"
			show-icon
		/>
		<ElAlert v-if="error" :title="error" type="error" :closable="false" show-icon />
		<ElAlert v-if="pending" class="ev-pending" type="warning" :closable="false" show-icon>
			上次操作结果尚未取得。关联号：{{ pending.key }}
			<div class="ev-actions">
				<ElButton class="ev-button" :disabled="busy" @click="submitPending">按原请求查询 / 重试</ElButton>
			</div>
		</ElAlert>
		<div class="ev-runtime-toolbar">
			<ElSelect v-model="scenario" class="ev-input" aria-label="沙盘业务场景" :disabled="busy || !!pending || !!session"
				><ElOption value="ALERT" :label="'告警 · 确认与恢复关闭'" /><ElOption
					value="TICKET"
					:label="'工单 · 处理与验收'" /></ElSelect
			><ElButton v-if="!session" class="ev-button" :disabled="busy" type="primary" @click="create">创建独立沙盘</ElButton
			><template v-else
				><ElButton
					class="ev-button"
					:disabled="busy || !!pending"
					@click="
						session = undefined;
						result = undefined;
					"
				>
					选择其他场景 / 新建沙盘</ElButton
				><ElButton class="ev-button" :disabled="busy" @click="reload">刷新运行记录</ElButton
				><ElTag class="ev-badge" size="small" effect="plain" type="info">{{ labels[session.binding] }}</ElTag></template
			>
		</div>
		<div v-if="!session" class="ev-card ev-empty">
			<h2>从一条可操作的业务链路开始</h2>
			<p>选择告警或工单，建立独立基线。新沙盘不会清除已有记录。</p>
		</div>
		<template v-else>
			<ElTabs v-model="tab" class="ev-tabs" aria-label="运行工作区">
				<ElTabPane label="实例状态" name="instance" />
				<ElTabPane :label="`待处理 ${waiting.length}`" name="waiting" />
				<ElTabPane label="来源与绑定设置" name="settings" />
			</ElTabs>
			<ElAlert
				v-if="result"
				class="ev-result"
				:type="result.outcome === 'REJECTED' ? 'warning' : 'success'"
				:closable="false"
				show-icon
				role="status"
			>
				<strong>{{
					result.outcome === "ALLOWED"
						? "只读预演：当前允许"
						: result.outcome === "REJECTED"
							? "本次未提交状态变更"
							: result.outcome === "REGISTERED"
								? "事件已登记"
								: "操作已提交"
				}}</strong
				><br />{{ result.message }}
			</ElAlert>
			<div v-if="tab === 'instance'" class="ev-runtime-grid">
				<section class="ev-card">
					<div class="ev-section-head">
						<div>
							<span class="ev-overline">{{ scenario === "ALERT" ? "告警实例" : "工单实例" }}</span>
							<h2>{{ scenario === "ALERT" ? "支付服务延迟异常" : "支付服务异常处置工单" }}</h2>
						</div>
						<ElTag class="ev-badge" size="small" effect="plain" type="info">合成实例 · 独立基线</ElTag>
					</div>
					<div class="ev-state-cards">
						<article>
							<span>{{ scenario === "ALERT" ? "协作状态" : "处理进度" }}</span
							><strong>{{ labels[session.state] }}</strong
							><small>业务当前值</small>
						</article>
						<article>
							<span>{{ scenario === "ALERT" ? "异常状态" : "验收事实" }}</span
							><strong>{{
								scenario === "ALERT"
									? session.observation === "resolved"
										? "已恢复"
										: "异常持续"
									: session.accepted
										? "已验收"
										: "尚未验收"
							}}</strong
							><small>{{
								scenario === "ALERT"
									? session.confirmedAt
										? `最后确认 ${new Date(session.confirmedAt).toLocaleString()}`
										: "尚无恢复确认依据"
									: "验收与工单状态分开维护"
							}}</small>
						</article>
					</div>
					<h3>业务操作</h3>
					<p>
						{{
							scenario === "ALERT"
								? "先确认告警，再登记并应用恢复事件，最后提交关闭。规则允许后仍需明确请求。"
								: "开始处理 → 解决 → 登记验收 → 验收关闭。挂起需要说明原因。"
						}}
					</p>
					<ElInput
						v-if="scenario === 'TICKET'"
						v-model="reason"
						class="ev-input"
						placeholder="挂起原因"
						aria-label="挂起原因"
						style="margin-top: 15px"
						:disabled="busy || !!pending"
					/>
					<div class="ev-action-grid">
						<ElButton
							v-for="control in controls"
							:key="control.code"
							class="ev-button"
							:disabled="busy || !!pending"
							@click="send(control.code)"
						>
							{{ control.label }}</ElButton
						><ElButton class="ev-button" :disabled="busy || !!pending" type="primary" @click="send('CLOSE', { preview: true })">
							只读预演关闭
						</ElButton>
					</div>
					<div class="ev-notice">
						<template v-if="scenario === 'ALERT'">{{ evidence }}<br /></template>
						来源：{{ session.sourceEnabled ? "已启用" : "已暂停" }} · 绑定：{{ labels[session.binding] }}<br />{{
							scenario === "ALERT"
								? "本合成案例要求恢复观测在300秒内；过期不改变已确认的业务状态。"
								: "缺少验收事实时，关闭请求会被拒绝。"
						}}
					</div>
				</section>
				<aside class="ev-runtime-aside">
					<section v-if="scenario === 'ALERT'" class="ev-card">
						<h3>来源事件</h3>
						<p>登记一次恢复事实，再显式申请应用。</p>
						<label class="ev-field" style="margin-top: 15px"
							>来源事件标识<ElInput v-model="eventId" class="ev-input" :disabled="busy || !!pending" /></label
						><ElButton
							class="ev-button"
							:disabled="busy || !!pending"
							type="primary"
							@click="send('REGISTER_RECOVERY', { eventId })"
						>
							登记恢复事件
						</ElButton>
						<div v-for="event in session.events" :key="event.id" class="ev-event-item">
							<code>{{ event.id }}</code>
							<p>{{ labels[event.status] }}</p>
							<div v-if="event.status === 'REGISTERED'" class="ev-actions">
								<ElButton class="ev-button" :disabled="busy || !!pending" @click="send('APPLY_EVENT', { eventId: event.id })">
									申请应用
								</ElButton>
							</div>
						</div>
					</section>
					<section class="ev-card">
						<h3>执行时间线</h3>
						<div class="ev-timeline">
							<article v-for="entry in [...session.timeline].reverse()" :key="entry.id">
								<time>{{ new Date(entry.at).toLocaleTimeString() }} · {{ entry.command }}</time>
								<p>{{ entry.message }}</p>
							</article>
						</div>
					</section>
				</aside>
			</div>
			<section v-if="tab === 'waiting'" class="ev-card">
				<h2>已登记、尚未应用的事件</h2>
				<p>未应用关闭仅结束处理项，不推进状态或确认依据。</p>
				<div v-if="!waiting.length" class="ev-empty">当前没有待处理事件</div>
				<div v-for="event in waiting" :key="event.id" class="ev-event-item">
					<strong>{{ event.id }}</strong>
					<p>来源 {{ event.source }} · 首次登记 {{ new Date(event.observedAt).toLocaleString() }}</p>
					<div class="ev-actions">
						<ElButton
							class="ev-button"
							:disabled="busy || !!pending"
							type="primary"
							@click="send('APPLY_EVENT', { eventId: event.id })"
						>
							重试申请应用</ElButton
						><ElButton class="ev-button" :disabled="busy || !!pending" @click="send('CLOSE_UNAPPLIED', { eventId: event.id })">
							未应用关闭
						</ElButton>
					</div>
				</div>
			</section>
			<section v-if="tab === 'settings'" class="ev-card">
				<h2>来源与采用管理</h2>
				<p>暂停保留当前事实；停止绑定后不可恢复，需要建立新的基线。</p>
				<div class="ev-action-grid">
					<ElButton class="ev-button" :disabled="busy || !!pending" @click="send('TOGGLE_SOURCE')">
						{{ session.sourceEnabled ? "暂停来源" : "启用来源" }}</ElButton
					><ElButton
						class="ev-button"
						:disabled="busy || !!pending || session.binding !== 'ACTIVE'"
						@click="send('PAUSE_BINDING')"
					>
						暂停绑定</ElButton
					><ElButton
						class="ev-button"
						:disabled="busy || !!pending || session.binding !== 'PAUSED'"
						@click="send('RESUME_BINDING')"
					>
						恢复绑定</ElButton
					><ElButton
						class="ev-button"
						:disabled="busy || !!pending || session.binding === 'STOPPED'"
						type="danger"
						plain
						@click="send('STOP_BINDING')"
					>
						停止绑定
					</ElButton>
				</div>
				<p>{{ session.id }} · 修订 {{ session.revision }}</p>
			</section>
		</template>
		</template>
	</div>
</template>
