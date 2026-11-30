package com.xiyuan.ontology.eventmodel;

import static com.xiyuan.ontology.eventmodel.EventJson.*;
import java.time.Instant;
import java.util.Set;
import java.util.UUID;
import org.springframework.stereotype.Service;
import com.xiyuan.ontology.eventmodel.storage.EventModelStore;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ObjectNode;

/** Explicit synthetic examples. Never reads or writes object facts or calls external services. */
@Service
public class EventSandboxService {
	private final EventModelStore store;
	public EventSandboxService(EventModelStore store) { this.store = store; }
	public ObjectNode create(String scenario, EventIdentity.Actor actor) {
		expect(Set.of("ALERT", "TICKET").contains(scenario), 400, "EVT_SCENARIO_INVALID", "请选择告警或工单沙盘");
		return store.write(root -> {
			var session = object().put("id", "SBX-" + UUID.randomUUID()).put("subject", actor.subject()).put("scenario", scenario).put("revision", 1).put("binding", "ACTIVE").put("sourceEnabled", true).put("state", scenario.equals("ALERT") ? "unacknowledged" : "open").put("observation", "firing").put("accepted", false);
			for (String field : new String[] { "timeline", "events", "receipts" }) session.putArray(field);
			root.withArray("sandboxes").add(session); trace(session, "BASELINE", "已建立独立合成实例，未写入对象事实"); return view(session);
		});
	}
	public ObjectNode read(String id, EventIdentity.Actor actor) { return store.read(root -> view(find(root, id, actor))); }
	public ObjectNode command(String id, String etag, String key, ObjectNode body, EventIdentity.Actor actor) {
		expect(key != null && key.matches("[A-Za-z0-9_-]{8,100}"), 400, "EVT_OPERATION_KEY_INVALID", "请携带有效的请求键");
		if (body.path("preview").asBoolean()) return store.read(root -> {
			var session = find(root, id, actor); revision(etag, session.path("revision").asLong());
			String reason = evaluate(session, body.path("command").asText(""), body);
			return object().put("outcome", reason.isEmpty() ? "ALLOWED" : "REJECTED").put("message", reason.isEmpty() ? "当前条件允许；预演未产生事件、请求或状态变更" : reason).set("session", view(session));
		});
		return store.write(root -> {
			var session = find(root, id, actor); String fingerprint = hash(body);
			for (var receipt : session.path("receipts")) if (receipt.path("key").asText().equals(key)) { expect(receipt.path("fingerprint").asText().equals(fingerprint), 409, "EVT_IDEMPOTENCY_CONFLICT", "相同请求键对应不同内容"); return (ObjectNode) receipt.path("result").deepCopy(); }
			revision(etag, session.path("revision").asLong());
			String command = body.path("command").asText(""); String reason = evaluate(session, command, body);
			String outcome = reason.isEmpty() ? "APPLIED" : "REJECTED";
			if (reason.isEmpty()) {
				switch (command) {
					case "ACK" -> session.put("state", "acknowledged");
					case "CLOSE" -> session.put("state", "closed");
					case "START", "RESUME" -> session.put("state", "working");
					case "REOPEN" -> session.put("state", "working").put("accepted", false);
					case "SUSPEND" -> session.put("state", "ticketPending");
					case "RESOLVE" -> session.put("state", "resolved");
					case "ACCEPT" -> session.put("accepted", true);
					case "PAUSE_BINDING" -> session.put("binding", "PAUSED");
					case "RESUME_BINDING" -> session.put("binding", "ACTIVE");
					case "STOP_BINDING" -> session.put("binding", "STOPPED");
					case "TOGGLE_SOURCE" -> session.put("sourceEnabled", !session.path("sourceEnabled").asBoolean());
					case "REGISTER_RECOVERY" -> { var event = object().put("id", body.path("eventId").asText()).put("source", "urn:xiyuan:sandbox:monitor").put("observedAt", Instant.now().toString()).put("status", "REGISTERED"); session.withArray("events").add(event); outcome = "REGISTERED"; }
					case "APPLY_EVENT" -> { var event = event(session, body.path("eventId").asText()); event.put("status", "APPLIED"); session.put("observation", "resolved").put("confirmedAt", event.path("observedAt").asText()); }
					case "CLOSE_UNAPPLIED" -> event(session, body.path("eventId").asText()).put("status", "CLOSED_UNAPPLIED");
					default -> throw new EventFailure(400, "EVT_COMMAND_INVALID", "沙盘操作不支持");
				}
			}
			String message = reason.isEmpty() ? message(command) : reason;
			trace(session, command, message); session.put("revision", session.path("revision").asLong() + 1);
			var result = object().put("outcome", outcome).put("message", message).put("operationKey", key); result.set("session", view(session));
			var receipt = object().put("key", key).put("fingerprint", fingerprint); receipt.set("result", result.deepCopy()); session.withArray("receipts").add(receipt); return result;
		});
	}
	private String evaluate(ObjectNode session, String command, ObjectNode body) {
		if (Set.of("PAUSE_BINDING", "RESUME_BINDING", "STOP_BINDING").contains(command)) {
			if (session.path("binding").asText().equals("STOPPED")) return "绑定已停止，不可恢复；请新建沙盘建立新基线";
			if (command.equals("PAUSE_BINDING") && !session.path("binding").asText().equals("ACTIVE")) return "仅活动绑定可暂停";
			if (command.equals("RESUME_BINDING") && !session.path("binding").asText().equals("PAUSED")) return "仅暂停绑定可恢复";
			return "";
		}
		if (command.equals("TOGGLE_SOURCE")) return "";
		if (Set.of("REGISTER_RECOVERY", "APPLY_EVENT", "CLOSE_UNAPPLIED").contains(command)) {
			if (!session.path("scenario").asText().equals("ALERT")) return "当前工单沙盘不接收告警事件";
			String eventId = body.path("eventId").asText("");
			if (eventId.isBlank() || eventId.length() > 100) return "事件标识需为1至100个字符";
			ObjectNode event = null; for (var entry : session.path("events")) if (entry.path("id").asText().equals(eventId)) event = (ObjectNode) entry;
			if (command.equals("REGISTER_RECOVERY")) { if (!session.path("sourceEnabled").asBoolean()) return "来源已暂停，无法接收新事件"; return event == null ? "" : "该来源的事件标识已经登记，请查看原事件"; }
			if (event == null) return "请先登记恢复事件";
			if (!event.path("status").asText().equals("REGISTERED")) return "该事件已处理，不能重复应用或关闭";
			if (command.equals("CLOSE_UNAPPLIED")) return "";
			if (!session.path("sourceEnabled").asBoolean()) return "来源已暂停，事件保持待处理";
			if (!session.path("binding").asText().equals("ACTIVE")) return "绑定未活动，事件保持待处理";
			if (Instant.parse(event.path("observedAt").asText()).plusSeconds(300).isBefore(Instant.now())) return "恢复观测已超过本案例300秒时效，请补充新的来源事实";
			return "";
		}
		if (!session.path("binding").asText().equals("ACTIVE")) return "绑定未活动，未提交业务转换";
		String current = session.path("state").asText();
		if (session.path("scenario").asText().equals("ALERT")) {
			if (command.equals("ACK")) return current.equals("unacknowledged") ? "" : "仅未确认告警允许确认";
			if (!command.equals("CLOSE")) return "告警沙盘不支持该业务操作";
			if (!current.equals("acknowledged")) return "请先确认告警，再提交关闭请求";
			if (!session.path("observation").asText().equals("resolved")) return "业务规则拒绝：异常仍持续，告警不能关闭";
			if (!session.path("sourceEnabled").asBoolean()) return "业务条件满足，但观测来源已暂停，证据不可用";
			if (!session.has("confirmedAt") || Instant.parse(session.path("confirmedAt").asText()).plusSeconds(300).isBefore(Instant.now())) return "业务条件满足，但恢复证据已超过本案例300秒时效";
			for (var entry : session.path("events")) if (entry.path("status").asText().equals("REGISTERED")) return "存在尚未应用的来源事实，请先处理待办";
			return "";
		}
		return switch (command) {
			case "START" -> current.equals("open") ? "" : "仅待处理工单可开始";
			case "SUSPEND" -> !current.equals("working") ? "仅处理中工单可挂起" : body.path("reason").asText("").isBlank() ? "挂起必须填写原因" : "";
			case "RESUME" -> current.equals("ticketPending") ? "" : "仅挂起工单可恢复";
			case "RESOLVE" -> current.equals("working") ? "" : "仅处理中工单可解决";
			case "REOPEN" -> current.equals("resolved") ? "" : "仅已解决工单可重开";
			case "ACCEPT" -> current.equals("resolved") ? "" : "仅已解决工单可登记验收";
			case "CLOSE" -> !current.equals("resolved") ? "工单需先解决" : session.path("accepted").asBoolean() ? "" : "缺少验收事实，未提交关闭";
			default -> "工单沙盘不支持该业务操作";
		};
	}
	private ObjectNode view(ObjectNode session) { var result = session.deepCopy(); result.remove("receipts"); result.put("synthetic", true); return result; }
	private ObjectNode find(ObjectNode root, String id, EventIdentity.Actor actor) { for (var value : root.path("sandboxes")) if (value.path("id").asText().equals(id) && value.path("subject").asText().equals(actor.subject())) return (ObjectNode) value; throw new EventFailure(404, "EVT_SANDBOX_NOT_FOUND", "沙盘不存在或无权访问"); }
	private ObjectNode event(ObjectNode session, String id) { for (var entry : session.path("events")) if (entry.path("id").asText().equals(id)) return (ObjectNode) entry; throw new EventFailure(404, "EVT_EVENT_NOT_FOUND", "事件不存在"); }
	private void trace(ObjectNode session, String command, String message) { session.withArray("timeline").add(object().put("id", UUID.randomUUID().toString()).put("command", command).put("message", message).put("at", Instant.now().toString()).put("state", session.path("state").asText()).put("observation", session.path("observation").asText())); }
	private String message(String command) { return switch (command) { case "REGISTER_RECOVERY" -> "恢复事件已登记，状态未变化；请显式申请应用"; case "APPLY_EVENT" -> "恢复事件已应用，异常已恢复；协作状态保持原值"; case "CLOSE_UNAPPLIED" -> "事件已未应用关闭，未推进状态或确认依据"; case "TOGGLE_SOURCE" -> "已更新沙盘来源状态，既有事实保留"; default -> "操作已提交，状态与过程记录同时保存"; }; }
}
