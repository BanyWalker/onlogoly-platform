package com.xiyuan.ontology.objectfact.service;

import java.nio.file.Path;
import java.time.Instant;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

import com.xiyuan.ontology.modeling.ModelingReadFacade;
import com.xiyuan.ontology.objectfact.storage.FactStorage;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ObjectNode;

import static com.xiyuan.ontology.objectfact.service.TemporalCatalog.*;

/**
 * Operator-only, opt-in conversion of an unmodified legacy series catalog.
 * No HTTP write endpoint. A dry run executes the same checks on a detached snapshot.
 */
@Component
@ConditionalOnProperty(name = "xiyuan.series-migration.file")
final class SeriesMigration implements ApplicationRunner {
	private static final Logger LOG = LoggerFactory.getLogger(SeriesMigration.class);
	private final FactStorage store;
	private final ModelingReadFacade models;
	private final String workspace;

	SeriesMigration(FactStorage store, ModelingReadFacade models, @Value("${xiyuan.workspace.id}") String workspace) {
		this.store = store;
		this.models = models;
		this.workspace = workspace;
	}

	@Override
	public void run(ApplicationArguments args) throws Exception {
		var files = args.getOptionValues("xiyuan.series-migration.file");
		require(files != null && files.size() == 1, "请通过命令行指定唯一的迁移文件");
		boolean commit = List.of("true").equals(args.getOptionValues("xiyuan.series-migration.apply"));
		var request = JsonMapper.builder().build().readTree(Path.of(files.get(0)).toFile());
		require(workspace.equals(request.path("workspace").asString("")), "目标工作空间不匹配");
		var receipt = models.withReferenceRead(() -> {
			var schema = FactCatalog.load(models);
			if (!commit) return store.read(state -> convert(state, request, schema));
			return store.write(request.path("revision").asLong(-1), state -> convert(state, request, schema));
		});
		LOG.info("Series catalog {} {}", commit ? "committed" : "preview", receipt);
	}

	static ObjectNode convert(ObjectNode state, JsonNode request, FactCatalog schema) {
		require(request.path("revision").isIntegralNumber() && request.path("modelVersion").isIntegralNumber()
			&& state.path("revision").asLong() == request.path("revision").asLong()
			&& schema.version == request.path("modelVersion").asLong(), "版本已变更，请重新核对迁移包");
		require(state.path("metricCatalog").isEmpty() && state.path("metricValues").isEmpty()
			&& !state.path("temporal").has("seriesDefinitions"), "已存在指标目录、取值或历史定义，不能再次迁移");
		require(request.path("catalog") instanceof ObjectNode, "缺少迁移目录");
		var catalog = (ObjectNode) request.path("catalog");
		String actor = text(request, "actor", 128, true);
		var temporal = state.withObject("temporal");
		var rules = temporal.withObject("seriesRules");
		String type = text(rules, "metricType", 128, true);
		var ids = new HashSet<String>();
		for (var slot : temporal.path("seriesBindings")) ids.add(text(slot, "metricId", 128, true));
		require(!ids.isEmpty(), "没有可迁移的指标挂接");
		var archive = temporal.putArray("seriesDefinitions");
		var active = JSON.arrayNode();
		var remaining = new HashSet<String>();
		for (var node : state.path("instances")) {
			String id = node.path("instanceId").asString();
			if (ids.contains(id)) {
				require(type.equals(node.path("objectTypeRef").asString()) && node.path("referenceLinks").isEmpty()
					&& node.path("recordRefs").isEmpty() && node.path("marks").isEmpty(), "原定义仍有业务引用或待核事项：" + id);
				archive.add(node);
			} else {
				require(!type.equals(node.path("objectTypeRef").asString()), "存在尚未挂接的指标实例：" + id);
				rejectReferences(node, ids);
				active.add(node);
				remaining.add(id);
			}
		}
		require(archive.size() == ids.size(), "未找到完整的指标实例");
		rejectReferences(state.path("relationInstances"), ids);
		rejectReferences(state.path("provenance"), ids);
		for (var row : state.path("temporalEntries")) {
			for (String key : List.of("ownerId","subjectId","scopeIds","disclosedBy","sourceIds","venueIds"))
				rejectReferences(row.path(key), ids);
		}
		int moved = moveCategories(state, ids, catalog);
		if (!contains(rules.path("retiredObjects"), type)) rules.withArray("retiredObjects").add(type);
		state.set("instances", active);
		MetricService.validateMigration(state, catalog, schema);
		state.set("metricCatalog", catalog.deepCopy());
		SeriesIntegrity.validate(state);
		FactClassifications.validate(state, schema);
		var report = FactReview.refresh(state, schema, remaining);
		require(report.path("pendingReview").isEmpty() && report.path("invalidRef").isEmpty()
			&& report.path("warnings").isEmpty(), "迁移后仍有失效引用或需复核项");
		report.remove("warnings");
		state.set("lastCheck", report.put("checkedAt", Instant.now().toString()).put("checkedBy", actor));
		var event = FactCommands.record(state, "TEMPORAL_CATALOG_MIGRATION", actor);
		event.put("action", "archive").put("modelVersion", schema.version)
			.put("fromRevision", state.path("revision").asLong())
			.put("toRevision", state.path("revision").asLong() + 1)
			.put("activeInstances", active.size()).put("archivedDefinitions", archive.size())
			.put("assignments", catalog.path("bindings").size()).put("movedCategories", moved)
			.put("definitionVersions", catalog.path("definitions").size())
			.put("temporalEntries", state.path("temporalEntries").size());
		return event;
	}

	private static int moveCategories(ObjectNode state, Set<String> ids, ObjectNode catalog) {
		int moved = 0;
		for (var dimension : state.path(FactClassifications.KEY)) {
			if (!(dimension.path("links") instanceof ObjectNode links)) continue;
			for (var id : ids) {
				if (!links.has(id)) continue;
				var items = links.get(id);
				require(items.equals(catalog.path("categories").path("series-" + id).path(dimension.path("id").asString())),
					"指标分类归属与原件不一致：" + id);
				moved += items.size();
				links.remove(id);
			}
		}
		return moved;
	}

	private static void rejectReferences(JsonNode value, Set<String> ids) {
		if (value.isString()) require(!ids.contains(value.asString()), "业务记录仍引用原定义：" + value.asString());
		else if (value.isContainer()) for (var child : value) rejectReferences(child, ids);
	}
}
