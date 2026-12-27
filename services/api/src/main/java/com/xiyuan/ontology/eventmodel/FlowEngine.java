package com.xiyuan.ontology.eventmodel;

import static com.xiyuan.ontology.eventmodel.EventJson.*;
import java.math.BigDecimal;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.format.DateTimeParseException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ObjectNode;

/** Executes one independent lifecycle. Rehearsal and persisted activities use the same decision logic. */
final class FlowEngine {
	private FlowEngine() {}

	static String text(JsonNode n, String key) {
		return n.path(key).isString() ? n.path(key).asString().strip() : "";
	}

	static Instant time(String value) {
		try { return OffsetDateTime.parse(value).toInstant(); }
		catch (DateTimeParseException e) { return null; }
	}

	static boolean amount(JsonNode value) {
		if (!value.isNumber() || !Double.isFinite(value.asDouble())) return false;
		var n = value.decimalValue().stripTrailingZeros();
		return n.signum() > 0 && n.scale() <= 8 && n.precision() - n.scale() <= 15 && n.precision() <= 15;
	}

	static ObjectNode start(JsonNode model, JsonNode input) {
		var initial = model.path("states").valueStream().filter(s -> s.path("initial").asBoolean()).findFirst().orElseThrow();
		var run = object().put("state", text(initial, "code")).put("completed", 0).put("terminal", false);
		run.putArray("entries");
		if (FlowDecision.modern(model)) {
			run.set("values",FlowDecision.initial(model,input));
			return run;
		}
		boolean measured = model.path("triggers").valueStream().anyMatch(t -> !text(t, "quantityField").isEmpty());
		if (measured) {
			expect(amount(input.path("target")), 422, "FLOW_TARGET", "请填写正数目标量，最多 15 位有效数字和 8 位小数");
			run.set("target", input.path("target"));
		} else expect(!input.hasNonNull("target"), 422, "FLOW_UNMEASURED", "未配置增量字段，无需指定目标量");
		return run;
	}

	static JsonNode trigger(JsonNode model, String code) {
		return model.path("triggers").valueStream().filter(t -> code.equals(text(t, "code"))).findFirst().orElse(JSON.nullNode());
	}

	static String fieldProblem(JsonNode trigger, JsonNode payload) {
		if (!payload.isObject()) return "载荷须为一组字段";
		for (var name : payload.propertyNames())
			if (trigger.path("fields").valueStream().noneMatch(f -> name.equals(text(f, "name")))) return "未声明字段 " + name;
		for (var field : trigger.path("fields")) {
			String name = text(field, "name");
			var value = payload.path(name);
			String requiredValue = text(field, "equals");
			if (value.isMissingNode() && !field.path("required").asBoolean() && requiredValue.isEmpty()) continue;
			boolean valid = switch (text(field, "type")) {
				case "String" -> value.isString() && !value.asString().isBlank();
				case "Number" -> value.isNumber() && Double.isFinite(value.asDouble());
				case "DateTime" -> value.isString() && time(value.asString()) != null;
				case "Boolean" -> value.isBoolean();
				default -> false;
			};
			if (!valid) return "字段缺失或类型错误 · " + name;
			if (!requiredValue.isEmpty() && !requiredValue.equals(value.asString())) return "字段不符合准入条件 · " + name + " 应为 " + requiredValue;
		}
		return "";
	}

	// No writes on repeat. A rejected report is retained for review and never affects the progress cursor.
	static ObjectNode apply(JsonNode model, ObjectNode run, ObjectNode input, JsonNode runs, String actor) {
		return apply(model, run, input, runs, actor, false, 0);
	}

	static ObjectNode apply(JsonNode model, ObjectNode run, ObjectNode input, JsonNode runs, String actor,
			boolean intakeOnly, int receiptSeq) {
		String source = text(input, "source"), eventId = text(input, "eventId"), code = text(input, "trigger");
		expect(!eventId.isEmpty() && !source.isEmpty() && !code.isEmpty() && input.toString().length() <= 32768,
				422, "FLOW_ENVELOPE", "必须提供触发、来源和唯一标识，整条记录限 32 KB 字符");
		boolean conflict = false;
		String fingerprint = hash(input);
		JsonNode receipt = run.path("entries").path(receiptSeq - 1);
		if (intakeOnly || receiptSeq > 0) {
			var trigger = trigger(model, code);
			expect(FlowDecision.modern(model) && "EVENT".equals(text(trigger, "kind")) && !trigger.path("recordOnly").asBoolean(),
					422, "FLOW_RECEIPT", "只有参与流转的事件支持先收件再应用");
			if (receiptSeq > 0)
				expect(!intakeOnly && "RECEIVED".equals(text(receipt, "outcome")) && fingerprint.equals(text(receipt,"fingerprint")),
						422, "FLOW_RECEIPT", "请选择本活动已收件的原始报文，应用时不能修改内容");
		}
		for (var other : runs) for (var prior : other.path("entries")) {
			if (receiptSeq > 0 && prior == receipt) continue;
			var original = prior.path("input");
			if (!eventId.equals(text(original, "eventId")) || !source.equals(text(original, "source"))) continue;
			if (other == run && fingerprint.equals(text(prior, "fingerprint")))
				return object().put("outcome", "DUPLICATE").put("message", "原报文重发，沿用第 " + prior.path("seq").asInt() + " 条记录")
						.put("to", text(run, "state")).put("completed", run.path("completed").decimalValue());
			conflict = true;
		}
		var entry = run.withArray("entries").addObject();
		entry.put("seq", run.path("entries").size()).put("actor", actor).put("recordedAt", Instant.now().toString())
				.put("fingerprint", fingerprint).put("from", text(run, "state")).put("to", text(run, "state"))
				.put("completed", run.path("completed").asDouble());
		entry.set("input", input.deepCopy());
		if (receiptSeq > 0) entry.put("appliesTo", receiptSeq);
		if (conflict) return reject(entry, "CONFLICT", "同来源、同标识对应不同内容或活动，请核对原始凭证");
		var event = trigger(model, code);
		if (event.isNull() || !source.equals(text(event, "source"))) return reject(entry, "SOURCE", "触发代码或来源与固定修订不符");
		if (text(input, "evidence").isEmpty()) return reject(entry, "EVIDENCE", "缺少依据或原始材料定位");
		var at = time(text(input, "occurredAt"));
		if (at == null || (input.has("knownAt") && time(text(input, "knownAt")) == null))
			return reject(entry, "TIME", "发生时间和可知时间须包含时区");
		if (intakeOnly) {
			String issue = FlowDecision.payloadProblem(event, input);
			if (!issue.isEmpty()) return reject(entry, "FIELD", issue);
			return entry.put("outcome", "RECEIVED").put("message", "已收件，未执行流转判定");
		}
		if (run.has("lastAt") && at.isBefore(Instant.parse(text(run, "lastAt"))))
			return reject(entry, "LATE", "发生时间早于当前进度，保留原时间待复核");
		if (FlowDecision.modern(model) && (!run.path("terminal").asBoolean() || event.path("recordOnly").asBoolean()))
			return FlowDecision.apply(model,run,input,entry,at);
		if (run.path("terminal").asBoolean()) return reject(entry, "TERMINAL", "活动已进入终态");
		var paths = model.path("transitions").valueStream().filter(t -> text(run, "state").equals(text(t, "from"))
				&& code.equals(text(t, "trigger"))).toList();
		if (paths.isEmpty()) return reject(entry, "PATH", "当前状态不允许此触发");
		var payload = input.path("payload");
		String problem = fieldProblem(event, payload);
		if (!problem.isEmpty()) return reject(entry, "FIELD", problem);
		BigDecimal total = run.path("completed").decimalValue();
		String quantity = text(event, "quantityField"), guard = "NONE";
		if (!quantity.isEmpty()) {
			var value = payload.path(quantity);
			if (!amount(value)) return reject(entry, "QUANTITY", "增量必须为正数，最多 15 位有效数字和 8 位小数");
			total = total.add(value.decimalValue());
			int comparison = total.compareTo(run.path("target").decimalValue());
			if (comparison > 0) return reject(entry, "EXCESS", "累计量将超过目标");
			if (BigDecimal.valueOf(total.doubleValue()).compareTo(total) != 0)
				return reject(entry, "QUANTITY", "累计量精度超出支持范围，请按统一单位复核");
			guard = comparison == 0 ? "TARGET_REACHED" : "BELOW_TARGET";
			entry.set("quantity", value);
		}
		for (var path : paths) if (guard.equals(text(path, "guard"))) {
			String next = text(path, "to");
			run.put("state", next).put("completed", total.doubleValue()).put("lastAt", at.toString())
					.put("terminal", model.path("states").valueStream().anyMatch(s -> next.equals(text(s, "code")) && s.path("final").asBoolean()));
			return entry.put("outcome", "APPLIED").put("to", next).put("guard", guard).put("completed", total.doubleValue())
					.put("message", text(path, "effect"));
		}
		return reject(entry, "PATH", "没有符合条件的转换");
	}

	private static ObjectNode reject(ObjectNode entry, String code, String reason) {
		return entry.put("outcome", code).put("message", reason);
	}
}
