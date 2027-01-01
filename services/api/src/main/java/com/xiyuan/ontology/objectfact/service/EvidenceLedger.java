package com.xiyuan.ontology.objectfact.service;

import static com.xiyuan.ontology.objectfact.service.ProvenanceService.*;
import java.net.URI;
import java.util.*;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ObjectNode;

/** Record-scoped evidence, committed atomically with its target. Never a graph endpoint. */
public final class EvidenceLedger {
	private EvidenceLedger() {}

	static void initializeIfIndependent(ObjectNode state) {
		if (!state.has("evidence") && !state.path("temporal").path("seriesRules").path("types").has("sourceIds"))
			initialize(state);
	}

	static void initialize(ObjectNode state) {
		var ledger = state.withObject("evidence");
		ledger.withObject("documents");
		ledger.withObject("links");
		ledger.withObject("requirements");
		ledger.withArray("corrections");
	}

	static ObjectNode documents(ObjectNode state) {
		return state.withObject("evidence").withObject("documents");
	}

	static ObjectNode document(String name, String url) {
		require(!name.isBlank() && name.length() <= 1024 && url.length() <= 8192, "请填写资料名称和外部链接");
		URI uri;
		try { uri = URI.create(url); }
		catch (IllegalArgumentException ex) { throw new com.xiyuan.ontology.objectfact.api.FactException(422, "PROVENANCE_INVALID", "外部链接格式无效"); }
		require(("https".equalsIgnoreCase(uri.getScheme()) || "http".equalsIgnoreCase(uri.getScheme()))
				&& uri.getHost()!=null && uri.getUserInfo()==null, "请使用有效的 HTTP 或 HTTPS 外部链接");
		return JSON.objectNode().put("name",name).put("url",url);
	}

	static void add(ObjectNode state, String target, ObjectNode link) {
		var links = state.withObject("evidence").withObject("links");
		if (!links.has(target)) links.putArray(target);
		((tools.jackson.databind.node.ArrayNode)links.get(target)).add(link);
	}

	static ObjectNode primary(ObjectNode state, String target, JsonNode sources, String loc) {
		var link = JSON.objectNode().put("role","primary").put("loc",loc);
		link.set("sources",sources.deepCopy());
		add(state,target,link);
		return link;
	}

	static JsonNode primaryIds(JsonNode state, String target) {
		for (var link : state.path("evidence").path("links").path(target))
			if ("primary".equals(link.path("role").asString(""))) return link.path("sources");
		return JSON.arrayNode();
	}

	/** Only the requested record and its referenced names/links leave storage. */
	public static ObjectNode trace(JsonNode state, String target) {
		var result = JSON.objectNode().put("target",target);
		var docs = result.putObject("documents");
		var links = result.putArray("links");
		var evidence = state.path("evidence");
		for (var link : evidence.path("links").path(target)) {
			links.add(link.deepCopy());
			for (var id : link.path("sources"))
				docs.set(id.asString(),evidence.path("documents").path(id.asString()).deepCopy());
		}
		return result;
	}

	/** Only invoked during startup, preview or writes. Older workspaces still use model references. */
	static void validate(JsonNode state) {
		if (!state.has("evidence")) return;
		var evidence = state.path("evidence");
		var docs = evidence.path("documents");
		var links = evidence.path("links");
		require(docs.isObject() && links.isObject(),"资料或依据索引损坏");
		for (String id : docs.propertyNames()) {
			var doc = docs.path(id);
			require(!id.isBlank() && doc.size()==2 && document(text(doc,"name"),text(doc,"url")).equals(doc),"来源资料格式无效");
		}
		for (var rows : links) for (var row : rows)
			for (var id : ids(row.path("sources"))) require(docs.has(id),"事实依据缺少来源资料");
		for (var lead : state.path("provenance").path("tasks")) for (var id : lead.path("sources"))
			require(docs.has(id.asString()),"线索来源资料已失效");
		for (var edge : state.path("relationInstances")) {
			var rule = evidence.path("requirements").path(edge.path("relationTypeRef").asString());
			if (rule.isMissingNode()) continue;
			int count = primaryIds(state, "edge:"+edge.path("relationId").asString()).size();
			require(count>=rule.path("min").asInt(0) && count<=rule.path("max").asInt(Integer.MAX_VALUE),
					"该关系须按要求提供来源资料，请通过线索核实或关联资料后提交");
		}
	}
}
