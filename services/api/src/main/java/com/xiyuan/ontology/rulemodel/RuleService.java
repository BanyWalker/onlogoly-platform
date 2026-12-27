package com.xiyuan.ontology.rulemodel;

import static com.xiyuan.ontology.rulemodel.RuleJson.*;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import jakarta.annotation.PreDestroy;
import org.springframework.stereotype.Service;
import com.xiyuan.ontology.modeling.ModelingReadFacade;
import com.xiyuan.ontology.rulemodel.storage.RuleStorage;
import com.xiyuan.ontology.terminology.TerminologyReadFacade;
import com.xiyuan.ontology.terminology.TerminologyFailure;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ArrayNode;
import tools.jackson.databind.node.ObjectNode;

@Service
public class RuleService {
	private final RuleStorage storage;
	private final ModelingReadFacade models;
	private final TerminologyReadFacade terminology;
	private final ExecutorService publications = Executors.newSingleThreadExecutor(r -> { Thread t = new Thread(r, "rule-publication"); t.setDaemon(true); return t; });
	private <T> T referenceRead(java.util.function.Function<ObjectNode, T> action) { return models.withReferenceRead(() -> storage.read(action)); }
	private <T> T referenceWrite(java.util.function.Function<ObjectNode, T> action) { return models.withReferenceRead(() -> storage.write(action)); }

	public RuleService(RuleStorage storage, ModelingReadFacade models, TerminologyReadFacade terminology) { this.storage = storage; this.models = models; this.terminology = terminology; }
	public String storageProblem() { return storage.unavailableReason(); }
	/** Read-only release contracts for independent flow decisions. No drafts, audit or editable state. */
	public ArrayNode publishedDecisions() {
		if (storage.unavailableReason()!=null) return array();
		return storage.read(root -> {
			var snapshot=array();
			for (var resource:root.path("resources")) {
				if(resource.path("deleted").asBoolean()) continue;
				for (var release:resource.path("publications")) {
					var payload=release.path("sourcePayload");
					if(!"Decision".equals(payload.path("category").asText(""))) continue;
					var row=snapshot.addObject().put("resourceKey",resource.path("resourceKey").asText(""))
							.put("releaseRevision",release.path("releaseRevision").asInt());
					row.set("sourcePayload",payload.deepCopy());
				}
			}
			return snapshot;
		});
	}

	public ObjectNode catalog() {
		ObjectNode catalog = models.ruleCatalog();
		try {
			for (JsonNode domain : terminology.domains()) {
				boolean present = catalog.path("domains").valueStream().anyMatch(d -> !d.path("historical").asBoolean(false) && (
					d.path("domainId").asText().equals(domain.path("id").asText()) || d.path("terminologyDomainId").asText().equals(domain.path("id").asText()) ||
					d.path("domainId").asText().equals("DOMAIN-" + domain.path("code").asText()) || d.path("name").asText().equals(domain.path("name").asText())));
				if (!present) catalog.withArray("domains").add(object().put("domainId", domain.path("id").asText()).put("terminologyDomainId", domain.path("id").asText()).put("code", domain.path("code").asText()).put("name", domain.path("name").asText()));
			}
		} catch (TerminologyFailure e) { catalog.put("domainCatalogUnavailable", true); }
		catalog.put("terminologyAvailable", false);
		catalog.set("publications", referenceRead(s -> { ArrayNode values = array(); for (JsonNode r : s.path("resources")) if (!r.path("deleted").asBoolean(false)) for (JsonNode p : r.path("publications")) values.add(object().put("resourceKey", r.path("resourceKey").asText("")).put("resourceKind", r.path("resourceKind").asText("")).put("releaseRevision", p.path("releaseRevision").asInt(0)).set("meta", p.path("definition").path("meta").deepCopy())); return values; }));
		return catalog;
	}
	public ObjectNode list(String kind, String q, String category, String domain, String stateFilter, int offset, int limit) {
		if (offset < 0 || limit < 1 || limit > 200) throw new RuleFailure(400, "RULE_PAGINATION_INVALID", "分页范围无效");
		return referenceRead(s -> {
			ArrayNode matches = array(); String query = q.toLowerCase(Locale.ROOT).trim();
			for (JsonNode r : s.path("resources")) {
				if (r.path("deleted").asBoolean(false)) continue; ObjectNode row = summary((ObjectNode) r);
				if (!kind.isBlank() && !kind.equals(row.path("resourceKind").asText(""))) continue;
				if (!query.isBlank() && !(row.path("name").asText("") + " " + row.path("id").asText("")).toLowerCase(Locale.ROOT).contains(query)) continue;
				if (!category.isBlank() && !category.equals(row.path("category").asText(""))) continue;
				if (!domain.isBlank() && !domain.equals(row.path("domainId").asText(""))) continue;
				if (!stateFilter.isBlank() && !stateFilter.equals(row.path("state").asText(""))) continue;
				matches.add(row);
			}
			ArrayNode page = array(); for (int i = offset; i < Math.min(matches.size(), offset + limit); i++) page.add(matches.get(i));
			return object().put("total", matches.size()).set("items", page);
		});
	}
	public ObjectNode create(String kind, JsonNode payload, String requestKey, RuleIdentity.Actor actor) {
		if (!Set.of("RULE", "RULESET").contains(kind)) throw new RuleFailure(400, "RULE_KIND_INVALID", "资源种类需为RULE或RULESET");
		String digest = hash(object().put("kind", kind).set("payload", payload));
		return referenceWrite(s -> {
			ObjectNode previous = receipt(s, actor.subject(), requestKey, "CREATE", digest); if (previous != null) return resource(s, previous.path("resourceKey").asText("")).deepCopy();
			ObjectNode r = object().put("resourceKey", UUID.randomUUID().toString()).put("resourceKind", kind).put("draftRevision", 1).put("semanticRevision", 1).put("semanticSequence", 1).put("generation", 1).put("createdAt", now()).put("updatedAt", now()).put("createdBy", actor.subject()).put("updatedBy", actor.subject());
			r.set("payload", payload.deepCopy()); for (String key : List.of("draftHistory", "cases", "evidence", "reviews", "publications", "reports")) r.putArray(key);
			r.withArray("draftHistory").add(draftSnapshot(r)); s.withArray("resources").add(r);
			s.withArray("requests").add(object().put("requestKey", requestKey).put("subject", actor.subject()).put("kind", "CREATE").put("digest", digest).put("state", "CREATED").put("resourceKey", r.path("resourceKey").asText("")).put("etag", 1));
			audit(s, actor.subject(), "CREATE", r.path("resourceKey").asText("")); return r.deepCopy();
		});
	}
	public ObjectNode bundle(String key) {
		return referenceRead(s -> {
			ObjectNode r = resource(s, key).deepCopy();
			r.put("candidateToken", candidateToken(r)); r.put("reviewToken", reviewToken(r, null)); r.put("hasUnpublishedChanges", unpublished(r));
			for (JsonNode c : r.path("cases")) ((ObjectNode) c).put("reviewToken", reviewToken(r, c));
			for (JsonNode report : r.path("reports")) ((ObjectNode) report).put("stale", !report.path("candidateToken").asText("").equals(candidateToken(r)));
			return r;
		});
	}
	public ObjectNode save(String key, String etag, JsonNode payload, RuleIdentity.Actor actor) {
		return referenceWrite(s -> {
			ObjectNode r = resource(s, key); match(r.path("generation").asLong(0), etag);
			if (!hash(semantic(payload)).equals(hash(semantic(r.path("payload"))))) {
				int sequence = r.path("semanticSequence").asInt(0) + 1; r.put("semanticSequence", sequence).put("semanticRevision", sequence);
			}
			r.set("payload", payload.deepCopy()); r.put("draftRevision", r.path("draftRevision").asInt(0) + 1); touch(r, actor);
			r.withArray("draftHistory").add(draftSnapshot(r)); audit(s, actor.subject(), "SAVE_DRAFT", key); return r.deepCopy();
		});
	}
	public ObjectNode discard(String key, String etag, RuleIdentity.Actor actor) {
		return referenceWrite(s -> {
			ObjectNode r = resource(s, key); match(r.path("generation").asLong(0), etag);
			if (r.path("publications").isEmpty()) throw new RuleFailure(409, "RULE_NO_BASE_PUBLICATION", "没有已发布基准，请删除未发布资源或继续编辑");
			JsonNode publication = r.path("publications").get(r.path("publications").size() - 1);
			r.set("payload", publication.path("sourcePayload").deepCopy()); r.put("semanticRevision", publication.path("semanticRevision").asInt(0));
			r.put("draftRevision", r.path("draftRevision").asInt(0) + 1); touch(r, actor); r.withArray("draftHistory").add(draftSnapshot(r)); audit(s, actor.subject(), "DISCARD_DRAFT", key); return r.deepCopy();
		});
	}
	public ObjectNode remove(String key, String etag, RuleIdentity.Actor actor) {
		return referenceWrite(s -> {
			ObjectNode r = resource(s, key); match(r.path("generation").asLong(0), etag);
			if (!r.path("publications").isEmpty()) throw new RuleFailure(409, "RULE_DELETE_PUBLISHED", "已发布资源及其历史不可删除");
			if (!references(s, key).isEmpty()) throw new RuleFailure(409, "RULE_DELETE_REFERENCED", "资源正在被其他定义引用");
			r.put("deleted", true); touch(r, actor); audit(s, actor.subject(), "DELETE", key); return summary(r);
		});
	}
	public ObjectNode evidenceOrCase(String key, String collection, String entityKey, String etag, ObjectNode body, RuleIdentity.Actor actor) {
		return referenceWrite(s -> {
			ObjectNode r = resource(s, key); String idField = collection.equals("cases") ? "caseKey" : "evidenceKey"; ObjectNode item;
			if (entityKey == null) {
				item = object().put(idField, UUID.randomUUID().toString()).put("revision", 1).put("selected", body.path("selected").asBoolean(true)); item.putArray("versions"); item.putArray("reviews"); r.withArray(collection).add(item);
			} else { item = entity(r, collection, entityKey); match(item.path("revision").asLong(0), etag); item.put("revision", item.path("revision").asInt(0) + 1); }
			item.set("payload", body.has("payload") ? body.path("payload").deepCopy() : MAPPER.nullNode());
			item.put("updatedBy", actor.subject()).put("updatedAt", now()); ObjectNode version = object().put("revision", item.path("revision").asInt(0)).put("updatedBy", actor.subject()).put("updatedAt", now()); version.set("payload", item.path("payload").deepCopy()); item.withArray("versions").add(version);
			audit(s, actor.subject(), "SAVE_" + collection.toUpperCase(Locale.ROOT), key); return item.deepCopy();
		});
	}
	public ObjectNode selectCase(String key, String caseKey, String etag, ObjectNode body, RuleIdentity.Actor actor) {
		return referenceWrite(s -> {
			ObjectNode item = entity(resource(s, key), "cases", caseKey); match(item.path("selectionRevision").asLong(1), etag);
			item.put("selected", body.path("selected").asBoolean(false)).put("selectionRevision", item.path("selectionRevision").asLong(1) + 1).put("selectionReason", body.path("reason").asText("")); audit(s, actor.subject(), "SELECT_CASE", key); return item.deepCopy();
		});
	}
	public ObjectNode review(String key, String caseKey, ObjectNode body, RuleIdentity.Actor actor) {
		return referenceWrite(s -> {
			ObjectNode r = resource(s, key), target = caseKey == null ? r : entity(r, "cases", caseKey);
			if (!reviewToken(r, caseKey == null ? null : target).equals(body.path("targetVersion").asText(""))) throw new RuleFailure(409, "RULE_REVIEW_TARGET_STALE", "签认目标已改变，请重新核对当前版本");
			if (!Set.of("CONFIRMED", "REJECTED", "NOTE").contains(body.path("verdict").asText(""))) throw new RuleFailure(400, "RULE_REVIEW_VERDICT_INVALID", "签认结论不合法");
			ObjectNode review = object().put("reviewKey", UUID.randomUUID().toString()).put("subject", actor.subject()).put("at", now()).put("targetVersion", body.path("targetVersion").asText("")).put("verdict", body.path("verdict").asText("")).put("comment", body.path("comment").asText("")).put("semanticRevision", r.path("semanticRevision").asInt(0));
			target.withArray("reviews").add(review); audit(s, actor.subject(), "REVIEW", key); return review.deepCopy();
		});
	}
	public ObjectNode publish(String key, String etag, ObjectNode body, String requestKey, RuleIdentity.Actor actor) {
		String digest = hash(object().put("resourceKey", key).set("body", body));
		ObjectNode receipt = referenceWrite(s -> {
			ObjectNode previous = receipt(s, actor.subject(), requestKey, "PUBLISH", digest); if (previous != null) return previous.deepCopy();
			ObjectNode r = resource(s, key); match(r.path("generation").asLong(0), etag);
			String token = candidateToken(r); if (!token.equals(body.path("candidateToken").asText(""))) throw new RuleFailure(409, "RULE_CANDIDATE_CHANGED", "案例、依据或签认已改变，请重新加载发布候选");
			ObjectNode operation = object().put("requestKey", requestKey).put("subject", actor.subject()).put("kind", "PUBLISH").put("digest", digest).put("resourceKey", key).put("candidateToken", token).put("state", "PENDING").put("acceptedAt", now());
			s.withArray("requests").add(operation); return operation.deepCopy();
		});
		if (receipt.path("state").asText("").equals("PENDING")) publications.submit(() -> performPublication(key, requestKey, actor.subject()));
		return receipt;
	}
	private void performPublication(String key, String requestKey, String subject) {
		try {
			ObjectNode frozenState = referenceRead(s -> s), frozen = resource(frozenState, key), operation = request(frozenState, subject, requestKey);
			if (!"PENDING".equals(operation.path("state").asText(""))) return;
			String token = operation.path("candidateToken").asText("");
			if (!token.equals(candidateToken(frozen))) { finishFailure(subject, requestKey, "STALE", "候选内容已改变"); return; }
			ObjectNode report = new RuleValidator(frozen, frozenState, models.ruleCatalog()).validate();
			report.put("reportKey", UUID.randomUUID().toString()).put("candidateToken", token).put("createdAt", now()).put("sourceDraftRevision", frozen.path("draftRevision").asInt(0));
			referenceWrite(s -> {
				ObjectNode current = resource(s, key), currentOperation = request(s, subject, requestKey);
				if (!"PENDING".equals(currentOperation.path("state").asText(""))) return null;
				current.withArray("reports").add(report);
				currentOperation.put("reportKey", report.path("reportKey").asText("")).put("completedAt", now());
				if (!token.equals(candidateToken(current))) { currentOperation.put("state", "STALE"); return null; }
				if (!report.path("passed").asBoolean(false)) { currentOperation.put("state", "REJECTED"); return null; }
				String officialId = current.path("payload").path("meta").path("id").asText("");
				for (JsonNode other : s.path("resources")) if (!key.equals(other.path("resourceKey").asText("")) && officialId.equals(other.path("officialId").asText(""))) { currentOperation.put("state", "STALE").put("message", "正式标识已由其他资源采用，请重新发布"); return null; }
				int revision = current.path("publications").size() + 1;
				ObjectNode publication = object().put("releaseRevision", revision).put("resourceKey", key).put("sourceDraftRevision", current.path("draftRevision").asInt(0)).put("semanticRevision", current.path("semanticRevision").asInt(0)).put("publishedAt", now()).put("publishedBy", subject).put("candidateToken", token).put("checkerVersion", RuleValidator.VERSION).put("semanticsVersion", "RULE-SEMANTICS-1");
				ObjectNode manifest = object().put("requestKey", requestKey).put("candidateToken", token);
				manifest.set("cases", current.path("cases").deepCopy()); manifest.set("evidence", current.path("evidence").deepCopy()); manifest.set("reviews", current.path("reviews").deepCopy()); manifest.set("dependencies", report.path("dependencies").deepCopy());
				publication.set("manifest", manifest); publication.set("definition", definition(current.path("payload"))); publication.set("sourcePayload", current.path("payload").deepCopy());
				publication.put("definitionHash", hash(publication.path("definition"))).put("manifestHash", hash(manifest));
				current.withArray("publications").add(publication); current.put("officialId", officialId);
				currentOperation.put("state", "PUBLISHED").put("releaseRevision", revision); audit(s, subject, "PUBLISH", key); return null;
			});
		} catch (Exception e) { org.slf4j.LoggerFactory.getLogger(getClass()).error("规则发布操作失败 requestKey={}", requestKey, e); try { finishFailure(subject, requestKey, "FAILED", "发布处理失败，未生成新发布版本"); } catch (Exception ignored) { org.slf4j.LoggerFactory.getLogger(getClass()).error("规则发布操作需重启后恢复"); } }
	}
	private void finishFailure(String subject, String requestKey, String state, String message) { referenceWrite(s -> { request(s, subject, requestKey).put("state", state).put("message", message).put("completedAt", now()); return null; }); }
	public ObjectNode request(String subject, String requestKey) { return referenceRead(s -> request(s, subject, requestKey).deepCopy()); }
	public ArrayNode references(String key) { return referenceRead(s -> references(s, key)); }
	private ArrayNode references(ObjectNode s, String key) {
		ArrayNode result = array(); for (JsonNode r : s.path("resources")) if (!r.path("deleted").asBoolean(false) && !r.path("resourceKey").asText("").equals(key)) {
			for (JsonNode member : r.path("payload").path("members")) if (key.equals(member.path("resourceKey").asText(""))) result.add(summary((ObjectNode) r));
		} return result;
	}
	public static String candidateToken(JsonNode r) {
		ObjectNode value = object().put("generation", r.path("generation").asLong(0)); value.set("payload", r.path("payload"));
		ArrayNode cases = value.putArray("cases");
		for (JsonNode c : r.path("cases")) { ObjectNode item = object().put("selected", c.path("selected").asBoolean(true)).put("revision", c.path("revision").asInt(0)).put("caseKey", c.path("caseKey").asText("")); item.set("payload", c.path("payload")); item.set("reviews", c.path("reviews")); item.put("selectionReason", c.path("selectionReason").asText("")); cases.add(item); }
		value.set("evidence", r.path("evidence")); value.set("reviews", r.path("reviews")); return hash(value);
	}
	public static String reviewToken(JsonNode r, JsonNode c) {
		ObjectNode target = object().put("semanticRevision", r.path("semanticRevision").asInt(0)); target.set("semanticPayload", semantic(r.path("payload")));
		if (c != null) { target.put("caseRevision", c.path("revision").asInt(0)); target.set("casePayload", c.path("payload"));
			ArrayNode evidence = target.putArray("evidence");
			for (JsonNode ref : c.path("payload").path("evidenceRefs")) for (JsonNode item : r.path("evidence")) if (item.path("evidenceKey").equals(ref.path("evidenceKey"))) for (JsonNode v : item.path("versions")) if (v.path("revision").asInt(0) == ref.path("evidenceRevision").asInt(0)) evidence.add(v);
		} return hash(target);
	}
	private JsonNode definition(JsonNode payload) {
		JsonNode copy = payload.deepCopy(); if (copy instanceof ObjectNode p) { p.remove(List.of("editorNotes", "conversionStash", "changeReason", "fieldSources")); if (p.path("common") instanceof ObjectNode common) common.remove(List.of("fieldSources", "usage")); for (JsonNode parameter : p.path("common").path("parameters")) if (parameter instanceof ObjectNode parameterObject) parameterObject.remove(List.of("owner", "productionDecisionOwner")); }
		return copy;
	}
	private static ObjectNode draftSnapshot(ObjectNode r) { ObjectNode snapshot = object().put("draftRevision", r.path("draftRevision").asInt(0)).put("semanticRevision", r.path("semanticRevision").asInt(0)).put("updatedAt", r.path("updatedAt").asText("")).put("updatedBy", r.path("updatedBy").asText("")); snapshot.set("payload", r.path("payload").deepCopy()); return snapshot; }
	private static ObjectNode summary(ObjectNode r) { return object().put("resourceKey", r.path("resourceKey").asText("")).put("resourceKind", r.path("resourceKind").asText("")).put("id", r.path("payload").path("meta").path("id").asText("")).put("name", r.path("payload").path("meta").path("name").asText("未命名草稿")).put("category", r.path("payload").path("category").asText("")).put("domainId", r.path("payload").path("meta").path("domainId").asText("")).put("state", r.path("publications").isEmpty() ? "DRAFT" : unpublished(r) ? "CHANGED" : "PUBLISHED").put("draftRevision", r.path("draftRevision").asInt(0)).put("releaseRevision", r.path("publications").size()).put("updatedAt", r.path("updatedAt").asText("")); }
	private static boolean unpublished(JsonNode r) { return r.path("publications").isEmpty() || !r.path("publications").get(r.path("publications").size() - 1).path("candidateToken").asText("").equals(candidateToken(r)); }
	private static ObjectNode resource(ObjectNode s, String key) { for (JsonNode r : s.path("resources")) if (key.equals(r.path("resourceKey").asText("")) && !r.path("deleted").asBoolean(false)) return (ObjectNode) r; throw new RuleFailure(404, "RULE_NOT_FOUND", "规则资源不存在"); }
	private static ObjectNode entity(ObjectNode r, String collection, String key) { String field = collection.equals("cases") ? "caseKey" : "evidenceKey"; for (JsonNode entity : r.path(collection)) if (key.equals(entity.path(field).asText(""))) return (ObjectNode) entity; throw new RuleFailure(404, "RULE_ENTITY_NOT_FOUND", "案例或依据不存在"); }
	private static ObjectNode request(ObjectNode s, String subject, String key) { for (JsonNode request : s.path("requests")) if (key.equals(request.path("requestKey").asText("")) && subject.equals(request.path("subject").asText(""))) return (ObjectNode) request; throw new RuleFailure(404, "RULE_REQUEST_NOT_FOUND", "请求回执不存在"); }
	private static ObjectNode receipt(ObjectNode s, String subject, String key, String kind, String digest) { for (JsonNode request : s.path("requests")) if (key.equals(request.path("requestKey").asText("")) && subject.equals(request.path("subject").asText(""))) { if (!kind.equals(request.path("kind").asText("")) || !digest.equals(request.path("digest").asText(""))) throw new RuleFailure(409, "RULE_IDEMPOTENCY_MISMATCH", "同一请求键不能用于不同内容"); return (ObjectNode) request; } return null; }
	private static void match(long revision, String etag) { if (etag == null || etag.isBlank()) throw new RuleFailure(428, "RULE_IF_MATCH_REQUIRED", "请提供If-Match版本"); if (!Long.toString(revision).equals(etag.replace("\"", ""))) throw new RuleFailure(412, "RULE_REVISION_CONFLICT", "内容已由其他编辑更新，本地内容已保留，请重新加载比较"); }
	private static void touch(ObjectNode r, RuleIdentity.Actor actor) { r.put("generation", r.path("generation").asLong(0) + 1).put("updatedAt", now()).put("updatedBy", actor.subject()); }
	private static void audit(ObjectNode s, String actor, String action, String key) { s.withArray("audit").add(object().put("subject", actor).put("action", action).put("resourceKey", key).put("at", now())); }
	private static String now() { return Instant.now().toString(); }
	@PreDestroy void stop() { publications.shutdownNow(); }
}
