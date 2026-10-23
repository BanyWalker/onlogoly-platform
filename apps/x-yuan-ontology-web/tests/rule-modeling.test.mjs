import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { createServer } from "vite";
import { createRenderer, createSSRApp, h, reactive, ref, ssrContextKey } from "vue";
import { matchedRouteKey } from "vue-router";
import { renderToString } from "@vue/server-renderer";
import ElementPlus, { ElMessage, ID_INJECTION_KEY, ZINDEX_INJECTION_KEY } from "element-plus";

let server, model, Conditions, Definition, Page, api, originalWindow;
const catalog = { objects: [], domains: [], publications: [], terminologyAvailable: false };
const renderer = createRenderer({
	insert() {},
	remove() {},
	patchProp() {},
	setText() {},
	setElementText() {},
	createElement: () => ({}),
	createText: () => ({}),
	createComment: () => ({}),
	parentNode: () => null,
	nextSibling: () => null
});
before(async () => {
	server = await createServer({
		server: { middlewareMode: true, hmr: false, ws: false },
		optimizeDeps: { noDiscovery: true, include: [] },
		appType: "custom"
	});
	model = await server.ssrLoadModule("/src/modules/rule-modeling/model.ts");
	api = await server.ssrLoadModule("/src/modules/rule-modeling/api.ts");
	Conditions = (await server.ssrLoadModule("/src/modules/rule-modeling/components/ConditionEditor.vue")).default;
	Definition = (await server.ssrLoadModule("/src/modules/rule-modeling/components/RuleDefinitionEditor.vue")).default;
	Page = (await server.ssrLoadModule("/src/modules/rule-modeling/RuleModelingPage.vue")).default;
	originalWindow = globalThis.window;
	globalThis.window = new EventTarget();
});
after(async () => {
	await server?.close();
	if (originalWindow === undefined) delete globalThis.window;
	else globalThis.window = originalWindow;
});
function setup(t, component, value) {
	const props = reactive(value);
	let state;
	const app = renderer.createApp(
		{
			...component,
			setup(ownProps, context) {
				state = component.setup(ownProps, {
					...context,
					emit(name, value) {
						if (name === "update:modelValue") props.modelValue = value;
						context.emit(name, value);
					}
				});
				return () => h("div");
			}
		},
		props
	);
	app.provide(ssrContextKey, { modules: new Set() });
	app.provide(matchedRouteKey, ref({ leaveGuards: new Set() }));
	app.mount({});
	t.after(() => app.unmount());
	return { props, state };
}
async function until(predicate) {
	for (let attempt = 0; attempt < 100; attempt++) {
		if (predicate()) return;
		await delay(10);
	}
	assert.fail("Timed out waiting for directory state");
}
async function setupDirectory(t, list = async () => ({ total: 120, items: [] })) {
	t.mock.method(api.ruleApi, "capabilities", async () => ({
		canModel: true,
		canReview: true,
		subject: "expert",
		storageAvailable: true
	}));
	t.mock.method(api.ruleApi, "catalog", async () => catalog);
	const calls = [];
	t.mock.method(api.ruleApi, "list", params => {
		if (params.limit === 1) return Promise.resolve({ total: params.kind === "RULE" ? 4 : 1, items: [] });
		calls.push(params);
		return list(params);
	});
	const { state } = setup(t, Page, {});
	await until(() => calls.length === 1 && !state.loading.value);
	return { state, calls };
}
test("arbitrary and incomplete JSON is kept outside form mode without crashing the editor", () => {
	for (const raw of [
		null,
		"{ unfinished",
		[],
		{},
		{ meta: null, common: null, categoryConfig: {} },
		{ meta: {}, common: { inputs: [null], parameters: [] }, categoryConfig: {} }
	])
		assert.equal(model.isRulePayload(raw), false);
	assert.equal(model.isRulePayload(model.blankRule("RULE")), true);
});
test("case templates preserve stable roles and distinguish unknown collections from complete empty collections", () => {
	const rule = model.blankRule("RULE");
	rule.common.inputs = [
		{
			inputKey: "source",
			name: "源告警",
			alias: "source",
			kind: "OBJECT",
			mode: "MANY",
			min: 0,
			max: "N",
			typeRef: { ownerKey: "alert", ownerRevision: 3 }
		},
		{
			inputKey: "target",
			name: "目标告警",
			alias: "target",
			kind: "OBJECT",
			mode: "ONE",
			min: 1,
			max: 1,
			typeRef: { ownerKey: "alert", ownerRevision: 3 }
		}
	];
	const value = model.blankCase(rule, "reviewer");
	assert.equal(value.observations.inputKnowledge.source, "NOT_PROVIDED");
	assert.equal(value.observations.inputCompleteness.source, "UNKNOWN");
	assert.deepEqual(value.observations.inputBindings.source, []);
	assert.equal(value.observations.inputBindings.target.objectTypeRef.ownerRevision, 3);
});
test("changing a multi-condition AND to NOT preserves the full previous expression and node identities", t => {
	const value = model.group();
	value.args = [model.predicate(), model.predicate()];
	const original = structuredClone(value);
	const editor = setup(t, Conditions, { modelValue: value, rule: model.blankRule("RULE"), catalog });
	editor.state.changeOp("NOT");
	assert.equal(editor.props.modelValue.op, "NOT");
	assert.equal(editor.props.modelValue.args.length, 1);
	assert.equal(editor.props.modelValue.args[0].op, "AND");
	assert.deepEqual(
		editor.props.modelValue.args[0].args.map(n => n.nodeId),
		original.args.map(n => n.nodeId)
	);
	assert.equal(editor.props.modelValue.nodeId, original.nodeId);
	assert.notEqual(editor.props.modelValue.args[0].nodeId, original.nodeId);
});
test("cancelling an input dialog leaves the current definition untouched", t => {
	const rule = model.blankRule("RULE");
	const editor = setup(t, Definition, { modelValue: rule, tab: "inputs", kind: "RULE", writable: true, catalog, evidence: [] });
	editor.state.openInput();
	editor.state.inputDraft.value.name = "unsaved input";
	editor.state.inputVisible.value = false;
	assert.deepEqual(editor.props.modelValue.common.inputs, []);
});
test("all four category editors render their own business contract", async () => {
	for (const [category, text] of [
		["Constraint", "业务断言"],
		["Decision", "业务结论"],
		["Classification", "自定义类别"],
		["Eligibility", "准入条件"]
	]) {
		const app = createSSRApp(Definition, {
			modelValue: model.blankRule("RULE", category),
			tab: "logic",
			kind: "RULE",
			writable: true,
			catalog,
			evidence: []
		});
		app.use(ElementPlus);
		app.provide(ID_INJECTION_KEY, { prefix: 20, current: 0 });
		app.provide(ZINDEX_INJECTION_KEY, { current: 0 });
		assert.match(await renderToString(app), new RegExp(text));
	}
});
test("missing backend entry points identify an outdated server while missing resources retain their own error", () => {
	for (const url of ["/capabilities", "/catalog", "/resources"]) {
		const error = api.toRuleApiError({
			config: { url },
			response: { status: 404, data: { error: "Not Found" } },
			message: "Request failed with status code 404"
		});
		assert.equal(error.code, "RULE_BACKEND_NOT_LOADED");
		assert.match(error.message, /重启后端/);
	}
	const missing = api.toRuleApiError({
		config: { url: "/resources/missing/edit-bundle" },
		response: { status: 404, data: { code: "RULE_NOT_FOUND", message: "规则资源不存在" } }
	});
	assert.equal(missing.code, "RULE_NOT_FOUND");
	assert.equal(missing.message, "规则资源不存在");
});
test("directory search debounces rapid input and resets pagination with one trimmed request", async t => {
	const { state, calls } = await setupDirectory(t);
	state.offset.value = 50;
	await until(() => calls.length === 2 && !state.listLoading.value);
	state.filters.q = " 告";
	state.filters.q = " 告警 ";
	assert.equal(state.offset.value, 0);
	await delay(100);
	assert.equal(calls.length, 2);
	await until(() => calls.length === 3 && !state.listLoading.value);
	assert.equal(calls[2].q, "告警");
	assert.equal(calls[2].offset, 0);
	await delay(280);
	assert.equal(calls.length, 3);
	state.filters.q = "告警   ";
	await delay(280);
	assert.equal(calls.length, 3);
});
test("switching to rulesets clears the hidden rule category and sends one directory request", async t => {
	const { state, calls } = await setupDirectory(t);
	state.filters.category = "Decision";
	await until(() => calls.length === 2 && !state.listLoading.value);
	state.offset.value = 50;
	await until(() => calls.length === 3 && !state.listLoading.value);
	await state.switchKind("RULESET");
	await until(() => calls.length === 4 && !state.listLoading.value);
	assert.equal(calls[3].kind, "RULESET");
	assert.equal(calls[3].category, "");
	assert.equal(calls[3].offset, 0);
	await delay(280);
	assert.equal(calls.length, 4);
});
test("superseded directory failures cannot replace a newer successful result", async t => {
	let rejectOld;
	const { state, calls } = await setupDirectory(t, params =>
		params.q === "old"
			? new Promise((_resolve, reject) => {
					rejectOld = reject;
				})
			: Promise.resolve({ total: 1, items: [] })
	);
	state.filters.q = "old";
	await until(() => calls.length === 2);
	state.filters.q = "new";
	await until(() => calls.length === 3 && !state.listLoading.value);
	rejectOld(new Error("stale request failed"));
	await delay(10);
	assert.equal(state.listError.value, "");
	assert.equal(state.total.value, 1);
});

function bundleFor(key, kind = "RULE") {
	const payload = model.blankRule(kind);
	payload.meta.name = key;
	return {
		resourceKey: key,
		resourceKind: kind,
		generation: 1,
		draftRevision: 1,
		semanticRevision: 1,
		payload,
		cases: [],
		evidence: [],
		reviews: [],
		publications: [],
		reports: [],
		draftHistory: [],
		reviewToken: `semantic-${key}`,
		hasUnpublishedChanges: true
	};
}

test("the directory uses only prototype filters and keeps kind totals independent of filtered results", async t => {
	const { state, calls } = await setupDirectory(t, async params => ({ total: params.category ? 1 : 4, items: [] }));
	assert.deepEqual(Object.keys(state.filters).sort(), ["category", "q"]);
	assert.equal(state.kindCounts.RULE, 4);
	assert.equal(state.kindCounts.RULESET, 1);
	state.filters.category = "Decision";
	await until(() => calls.length === 2 && !state.listLoading.value);
	assert.equal(state.total.value, 1);
	assert.equal(state.kindCounts.RULE, 4);
	assert.ok(calls.every(params => !("state" in params) && !("domainId" in params)));
});

test("initial and kind selections open the first resource while clicking another rule preserves the active tab", async t => {
	t.mock.method(api.ruleApi, "bundle", async key => bundleFor(key, key === "set" ? "RULESET" : "RULE"));
	const { state, calls } = await setupDirectory(t, async params => ({
		total: 1,
		items: [{ resourceKey: params.kind === "RULE" ? "first" : "set" }]
	}));
	assert.equal(state.bundle.value.resourceKey, "first");
	assert.equal(state.tab.value, "logic");
	state.tab.value = "cases";
	await state.selectResource("second");
	assert.equal(state.bundle.value.resourceKey, "second");
	assert.equal(state.tab.value, "cases");
	await state.switchKind("RULESET");
	assert.equal(state.bundle.value.resourceKey, "set");
	assert.equal(state.tab.value, "members");
	await delay(20);
	assert.equal(calls.length, 2);
});

test("expected results resolve custom business names, multi categories and incomplete or unknown inputs", () => {
	const rule = model.blankRule("RULE");
	rule.categoryConfig.conclusions = [{ conclusionKey: "priority", name: "优先处置" }];
	rule.categoryConfig.customCategories = [
		{ categoryKey: "ops", name: "运维" },
		{ categoryKey: "urgent", name: "紧急" }
	];
	const item = model.blankCase(rule, "expert");
	for (const [outcome, label] of [
		["priority", "优先处置"],
		[["ops", "urgent"], "运维、紧急"],
		["SATISFIED", "满足约束"],
		["VIOLATED", "违反约束"],
		["ELIGIBLE", "具备资格"],
		["NOT_ELIGIBLE", "不具备资格"],
		[[], "未分类"],
		["removed-result", "removed-result"]
	]) {
		item.expected.outcome = outcome;
		assert.equal(model.expectedResultLabel(rule, item), label);
	}
	item.expected.inputStatus = "INCOMPLETE";
	assert.equal(model.expectedResultLabel(rule, item), "输入不完整");
	item.expected.inputStatus = "INVALID";
	assert.equal(model.expectedResultLabel(rule, item), "输入非法");
	item.expected.inputStatus = "VALID";
	item.expected.applicability = "UNKNOWN";
	assert.equal(model.expectedResultLabel(rule, item), "需复核");
	item.expected.applicability = "NOT_APPLICABLE";
	assert.equal(model.expectedResultLabel(rule, item), "不适用");
	assert.equal(model.expectedResultLabel(undefined, undefined), "待补充");
});

test("rapid kind switches cannot open a resource from a superseded directory request", async t => {
	let resolveSets;
	const opened = [];
	t.mock.method(api.ruleApi, "bundle", async key => {
		opened.push(key);
		return bundleFor(key);
	});
	const { state } = await setupDirectory(t, params =>
		params.kind === "RULESET"
			? new Promise(resolve => {
					resolveSets = resolve;
				})
			: Promise.resolve({ total: 1, items: [{ resourceKey: "rule" }] })
	);
	const switchingToSets = state.switchKind("RULESET");
	await until(() => !!resolveSets);
	await state.switchKind("RULE");
	resolveSets({ total: 1, items: [{ resourceKey: "stale-set" }] });
	await switchingToSets;
	assert.equal(state.bundle.value.resourceKey, "rule");
	assert.equal(state.tab.value, "logic");
	assert.ok(!opened.includes("stale-set"));
});

test("semantic and case sign-offs use their respective current tokens and remain separate", async t => {
	const data = bundleFor("first");
	data.cases = [
		{
			caseKey: "case",
			revision: 1,
			selected: true,
			payload: model.blankCase(data.payload, "expert"),
			reviewToken: "case-token",
			reviews: []
		}
	];
	data.reviews = [{ targetVersion: "old-token", verdict: "CONFIRMED", subject: "expert" }];
	t.mock.method(api.ruleApi, "bundle", async () => structuredClone(data));
	const { state } = await setupDirectory(t, async () => ({ total: 1, items: [{ resourceKey: "first" }] }));
	const reviews = [];
	t.mock.method(api.ruleApi, "review", async (...args) => {
		reviews.push(args);
	});
	assert.equal(state.semanticReviewState.value, "待签认");
	assert.equal(state.confirmedCaseCount.value, 0);
	state.openReview();
	await state.submitReview("CONFIRMED");
	assert.deepEqual(reviews[0], ["first", "semantic-first", "CONFIRMED", "", undefined]);
	state.openReview(state.bundle.value.cases[0]);
	await state.submitReview("CONFIRMED");
	assert.deepEqual(reviews[1], ["first", "case-token", "CONFIRMED", "", "case"]);
	state.bundle.value.cases[0].reviews.push({ targetVersion: "case-token", verdict: "CONFIRMED", subject: "expert" });
	assert.equal(state.confirmedCaseCount.value, 1);
	state.bundle.value.cases[0].reviewToken = "changed-case-token";
	assert.equal(state.confirmedCaseCount.value, 0);
});

test("publication reports open separately and selecting a report issue returns to the matching editor", async t => {
	t.mock.method(ElMessage, "info", () => {});
	const { state } = await setupDirectory(t);
	state.applyBundle(bundleFor("first"));
	state.tab.value = "cases";
	await state.more("reports");
	assert.equal(state.reportsVisible.value, true);
	assert.equal(state.tab.value, "cases");
	state.locateIssue({ jsonPointer: "/common/inputs/0", message: "Check input" });
	assert.equal(state.reportsVisible.value, false);
	assert.equal(state.tab.value, "inputs");
});

test("the rendered directory has the prototype switch, type filter, resource cards and bottom creation entry", async () => {
	for (const kind of ["RULE", "RULESET"]) {
		const app = createSSRApp({
			...Page,
			setup(props, context) {
				const state = Page.setup(props, context);
				state.kind.value = kind;
				state.capabilities.value = { canModel: true, storageAvailable: true };
				state.kindCounts.RULE = 4;
				state.kindCounts.RULESET = 1;
				state.total.value = 1;
				state.resources.value = [
					{ resourceKey: "selected", resourceKind: kind, name: "测试资源", id: "TEST", category: "Decision", state: "DRAFT" }
				];
				state.applyBundle(bundleFor("selected", kind));
				state.tab.value = kind === "RULE" ? "cases" : "history";
				return state;
			}
		});
		app.use(ElementPlus);
		app.provide(ID_INJECTION_KEY, { prefix: 30, current: 0 });
		app.provide(ZINDEX_INJECTION_KEY, { current: 0 });
		app.provide(matchedRouteKey, ref({ leaveGuards: new Set() }));
		const html = await renderToString(app);
		const directory = html.slice(html.indexOf("<aside"), html.indexOf("</aside>"));
		assert.match(directory, /规则资源/);
		assert.match(directory, /业务规则 <span>4/);
		assert.match(directory, /规则集 <span>1/);
		assert.match(directory, /aria-current="true"/);
		assert.match(directory, /directory-footer[^]*directory-create/);
		assert.doesNotMatch(directory, /状态筛选|领域筛选|directory-filter-toggle/);
		assert.equal((directory.match(/role="combobox"/g) || []).length, kind === "RULE" ? 1 : 0);
		if (kind === "RULE") {
			assert.match(html, /规则语义签认/);
			assert.match(html, /验证案例/);
			assert.doesNotMatch(html, /id="tab-reports"/);
		}
	}
});
