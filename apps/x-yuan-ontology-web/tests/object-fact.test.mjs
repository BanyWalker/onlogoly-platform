import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createRenderer, h, markRaw, nextTick, reactive, ref, ssrContextKey } from "vue";
import { createPinia, setActivePinia } from "pinia";
import { createServer } from "vite";
import { renderToString } from "vue/server-renderer";

let server, Drawer, TypeList, Canvas, form, api, useStore, fullscreen, graphs, presentation, typeHierarchy, enumValues, AttributesEditor;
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
const attributes = [
	{
		id: "CODE",
		name: "code",
		dataType: "String",
		required: true,
		nullable: false,
		readOnlyNature: "创建后不可变",
		cardinality: { min: 1, max: 1 }
	},
	{ id: "NAME", name: "name", dataType: "String", required: true, nullable: false, cardinality: { min: 1, max: 1 } },
	{
		id: "FLAG",
		name: "flag",
		dataType: "Boolean",
		required: false,
		nullable: true,
		nullMeaning: "UNKNOWN",
		cardinality: { min: 0, max: 1 }
	},
	{ id: "LABELS", name: "labels", dataType: "String", required: false, cardinality: { min: 0, max: "N" } }
];
const objectType = {
	id: "OBJ-SVC",
	name: "服务",
	domainId: "OPS",
	identitySpec: { attributes: ["CODE"] },
	attributes,
	status: "active"
};
const catalog = {
	types: [objectType],
	relations: [],
	domains: [{ domainId: "OPS", name: "运维" }],
	revision: 1,
	instanceCount: 2,
	relationCount: 1
};
const detail = {
	instanceId: "INST-000001",
	objectTypeRef: "OBJ-SVC",
	displayName: "服务一",
	businessIdentity: { code: "S1" },
	businessIdentityText: "S1",
	sourceRef: "MANUAL",
	domainId: "OPS",
	propertyValues: { code: "S1", name: "服务一", flag: { value: null, nullReason: "UNKNOWN" } },
	referenceValues: {},
	marks: [],
	outbound: [
		{
			groupId: "RGRP-000001",
			relationId: "RELI-000001",
			relationTypeRef: "REL-SUB",
			relationName: "订阅",
			sourceInstanceId: "INST-000001",
			targetInstanceId: "INST-000002",
			recordCount: 1,
			recordIds: ["RELI-000001"],
			recordPreview: [],
			other: { instanceId: "INST-000002", displayName: "服务二" }
		}
	],
	inbound: [],
	revision: 7
};
before(async () => {
	server = await createServer({
		server: { middlewareMode: true, hmr: false },
		appType: "custom",
		ssr: { noExternal: ["@antv/x6"] },
		plugins: [
			{
				name: "test-x6-sizing",
				enforce: "pre",
				resolveId: id => (id === "@antv/x6" ? "\0test-x6" : undefined),
				load: id =>
					id === "\0test-x6"
						? `
				export const graphs = [];
				export class Graph {
					static registerNode() {}
					static registerFilter() {}
					constructor({ container }) { this.container = container; this.sizes = []; this.events = {}; graphs.push(this); }
					on(name, callback) { this.events[name] = callback; }
					fromJSON(json) { this.json = json; this.resets = (this.resets ?? 0) + 1; }
					getCells() { return this.json.cells; }
					getCellsBBox() { return null; }
					getCellById() { return null; }
					getNodes() { return this.testNodes ?? []; }
					getEdges() { return []; }
					resize(width, height) {
						this.container.style.width = width + 'px';
						this.container.style.height = height + 'px';
						this.sizes.push([width, height]);
					}
					dispose() { this.disposed = true; }
				}
			`
						: undefined
			}
		]
	});
	Drawer = (await server.ssrLoadModule("/src/modules/object-fact/components/FactEditorDrawer.vue")).default;
	AttributesEditor = (await server.ssrLoadModule("/src/modules/object-model/components/tabs/AttributesEditor.vue")).default;
	TypeList = (await server.ssrLoadModule("/src/modules/object-fact/components/FactTypeList.vue")).default;
	form = await server.ssrLoadModule("/src/modules/object-fact/form.ts");
	enumValues = await server.ssrLoadModule("/src/modules/object-model/enum-values.ts");
	api = (await server.ssrLoadModule("/src/modules/object-fact/api.ts")).factApi;
	useStore = (await server.ssrLoadModule("/src/modules/object-fact/store.ts")).useObjectFactStore;
	Canvas = (await server.ssrLoadModule("/src/modules/object-model/components/ObjectCanvas.vue")).default;
	graphs = (await server.ssrLoadModule("@antv/x6")).graphs;
	fullscreen = await server.ssrLoadModule("/src/modules/object-fact/fullscreen.ts");
	presentation = await server.ssrLoadModule("/src/modules/object-fact/presentation.ts");
	typeHierarchy = await server.ssrLoadModule("/src/modules/object-fact/type-hierarchy.ts");
});
after(async () => {
	await server?.close();
});

function mountDrawer(t, overrides = {}) {
	const props = reactive({
		modelValue: false,
		creating: false,
		detail: structuredClone(detail),
		catalog: structuredClone(catalog),
		writable: true,
		saving: false,
		loading: false,
		error: null,
		...overrides
	});
	const events = [];
	let state;
	const app = renderer.createApp({
		setup() {
			state = Drawer.setup(props, { emit: (name, value) => events.push({ name, value }), expose() {} });
			return () => h("div");
		}
	});
	app.provide(ssrContextKey, { modules: new Set() });
	app.mount({});
	t.after(() => app.unmount());
	return {
		props,
		events,
		get state() {
			return state;
		}
	};
}
async function open(drawer) {
	drawer.props.modelValue = true;
	await nextTick();
	await nextTick();
}

function mountAttributes(t, attributes) {
	const props = reactive({ object: { ...structuredClone(objectType), attributes: structuredClone(attributes) }, objects: [], relations: [] });
	let state;
	const app = renderer.createApp({
		setup() {
			state = AttributesEditor.setup(props, { expose() {} });
			return () => h("div");
		}
	});
	app.provide(ssrContextKey, { modules: new Set() });
	app.mount({});
	t.after(() => app.unmount());
	return { props, state };
}

test("all numeric attributes can opt into a custom unit and explicitly clear a saved unit", t => {
	for (const dataType of ["Integer", "Decimal"]) {
		const { props, state } = mountAttributes(t, [{ id: "VALUE", name: "value", dataType, cardinality: { min: 0, max: 1 } }]);
		state.openEditor("VALUE");
		assert.equal(state.isNumeric.value, true);
		assert.equal(state.unitEnabled.value, false);
		assert.equal(state.validate(), null);
		state.unitEnabled.value = true;
		assert.equal(props.object.attributes[0].unit, "");
		assert.match(state.validate(), /勾选单位后须填写单位内容/);
		props.object.attributes[0].unit = "   ";
		assert.match(state.validate(), /勾选单位后须填写单位内容/);
		props.object.attributes[0].unit = "自定义单位/次";
		assert.equal(state.validate(), null);
		assert.equal(props.object.attributes[0].dataType, dataType);
		state.unitEnabled.value = false;
		assert.equal(state.validate(), null);
		assert.equal(JSON.parse(JSON.stringify(props.object)).attributes[0].unit, null);
		state.unitEnabled.value = true;
		assert.equal(props.object.attributes[0].unit, "");
	}
});

test("unit toggles follow the selected attribute and preserve date-time metadata", t => {
	const { props, state } = mountAttributes(t, [
		{ id: "COUNT", name: "count", dataType: "Integer", unit: "个", cardinality: { min: 0, max: 1 } },
		{ id: "VALUE", name: "value", dataType: "Decimal", unit: null, cardinality: { min: 0, max: 1 } },
		{ id: "DATE", name: "date", dataType: "DateTime", unit: "UTC / 秒精度", cardinality: { min: 0, max: 1 } }
	]);
	state.openEditor("COUNT");
	assert.equal(state.unitEnabled.value, true);
	state.openEditor("VALUE");
	assert.equal(state.unitEnabled.value, false);
	state.openEditor("DATE");
	assert.equal(state.isNumeric.value, false);
	assert.equal(state.unitEnabled.value, false);
	assert.equal(props.object.attributes[2].unit, "UTC / 秒精度");
	state.changeType("Decimal");
	assert.equal(props.object.attributes[2].unit, null);
	assert.equal(state.unitEnabled.value, false);
	state.openEditor("COUNT");
	state.changeType("String");
	assert.equal(state.unitEnabled.value, false);
	assert.equal(props.object.attributes[0].unit, null);
	state.changeType("Decimal");
	assert.equal(state.unitEnabled.value, false);
});

test("date precision and reference target are settings within the two unified types", t => {
	const { props, state } = mountAttributes(t, [{ id: "VALUE", name: "value", dataType: "String", cardinality: { min: 0, max: 1 } }]);
	state.openEditor("VALUE");
	state.changeType("DateTime");
	assert.equal(props.object.attributes[0].timeZonePolicy, "OFFSET_REQUIRED");
	const row = props.object.attributes[0];
	row.timeZonePolicy = "DATE_ONLY";
	assert.equal(row.dataType, "DateTime");
	assert.match(state.defaultPlaceholder.value, /2026-10-11$/);
	state.changeType("Reference");
	assert.equal(row.timeZonePolicy, null);
	assert.match(state.validate(), /必须声明目标对象类型/);
	row.referenceTarget = ["OBJ"];
	row.relationRef = "REL";
	state.changeReferenceMode("field");
	assert.equal(row.dataType, "Reference");
	assert.equal(row.referenceTarget, undefined);
	assert.equal(row.relationRef, undefined);
	assert.deepEqual(JSON.parse(JSON.stringify(props.object.attributes[0].fieldReference)), { scope: "ANY", dataTypes: ["Integer", "Decimal"] });
	assert.equal(state.validate(), null);
	props.object.attributes[0].fieldReference.dataTypes = [];
	assert.match(state.validate(), /字段引用须选择允许的字段类型/);
	state.changeReferenceMode("instance");
	assert.equal(row.fieldReference, undefined);
	assert.deepEqual([...row.referenceTarget], []);
	state.changeReferenceMode("field");
	state.changeType("DateTime");
	assert.equal(row.fieldReference, undefined);
});

test("field references stay structured when serializing single and multi-value properties", () => {
	const ref = { ownerKey: "model-key", ownerRevision: 2, memberId: "field" };
	const attribute = { id: "FIELD", name: "field", dataType: "Reference", fieldReference: { scope: "ANY", dataTypes: ["String"] }, cardinality: { min: 0, max: 1 } };
	const instanceLink = { ...attribute, name: "link", fieldReference: undefined, referenceTarget: ["TARGET"] };
	const input = { attributes: [attribute, instanceLink] };
	assert.deepEqual(form.propertyValues(input, { field: ref, link: "instance-id" }), { field: ref });
	assert.deepEqual(form.initialFields(input, { field: ref }), { field: ref });
	assert.deepEqual(form.propertyValues({ attributes: [{ ...attribute, cardinality: { min: 0, max: "N" } }] }, { field: [ref] }), { field: [ref] });
});

test("numeric units appear on values including zero and arrays without entering saved facts", () => {
	const attribute = { id: "VALUE", name: "value", dataType: "Decimal", unit: " ms ", cardinality: { min: 0, max: "N" } };
	assert.equal(form.displayValue(0, attribute), "0 ms");
	assert.equal(form.displayValue([0, -1.25], attribute), "0 ms、-1.25 ms");
	assert.equal(form.displayValue(undefined, attribute), "未填写");
	assert.equal(form.displayValue({ value: null, nullReason: "UNKNOWN" }, attribute), "未知");
	assert.equal(form.displayValue(2, { ...attribute, unit: null }), "2");
	assert.equal(form.displayValue(2, { ...attribute, unit: " " }), "2");
	assert.equal(form.displayValue("text", { ...attribute, dataType: "String" }), "text");
	assert.equal(form.displayValue("2026-12-08T00:00:00Z", { ...attribute, dataType: "DateTime" }), "2026-12-08T00:00:00Z");
	assert.deepEqual(form.propertyValues({ attributes: [attribute] }, { value: [0, -1.25] }), { value: [0, -1.25] });
});

test("opening a reactive instance preserves null reasons and does not dirty or mutate it", async t => {
	const drawer = mountDrawer(t);
	await open(drawer);
	assert.equal(drawer.state.dirty.value, false);
	assert.equal(drawer.state.editing.value, false);
	assert.deepEqual(drawer.state.fields.value.flag, { value: null, nullReason: "UNKNOWN" });
	drawer.state.fields.value.name = "changed";
	assert.equal(drawer.props.detail.propertyValues.name, "服务一");
});
test("whole-card save emits property differences and relation removals/additions together", async t => {
	const drawer = mountDrawer(t);
	await open(drawer);
	const state = drawer.state;
	state.editing.value = true;
	state.fields.value.name = "新名称";
	state.toggleRemove("RGRP-000001");
	state.additions.value.push({ op: "add", relationTypeRef: "REL-SUB", targetInstanceId: "INST-000003" });
	state.save();
	const saved = drawer.events.find(event => event.name === "save").value;
	assert.deepEqual(saved.propertyValues, { name: "新名称" });
	assert.equal(saved.relationOps.length, 2);
	assert.deepEqual(saved.relationOps[0], { op: "remove", relationId: "RELI-000001" });
	assert.equal(saved.relationOps[1].op, "add");
	assert.equal(drawer.props.detail.outbound.length, 1);
});
test("removing a grouped relation expands to every record the group holds", async t => {
	const grouped = {
		...structuredClone(detail),
		outbound: [
			{
				groupId: "RGRP-000002",
				relationTypeRef: "REL-SUB",
				relationName: "订阅",
				sourceInstanceId: "INST-000001",
				targetInstanceId: "INST-000002",
				recordCount: 2,
				recordIds: ["RELI-000010", "RELI-000011"],
				recordPreview: [{ recordId: "RELI-000010" }, { recordId: "RELI-000011" }],
				other: { instanceId: "INST-000002", displayName: "服务二" }
			}
		]
	};
	const drawer = mountDrawer(t, { detail: grouped });
	await open(drawer);
	drawer.state.editing.value = true;
	drawer.state.toggleRemove("RGRP-000002");
	drawer.state.save();
	const saved = drawer.events.find(event => event.name === "save").value;
	assert.deepEqual(saved.relationOps, [
		{ op: "remove", relationId: "RELI-000010" },
		{ op: "remove", relationId: "RELI-000011" }
	]);
	assert.equal(drawer.props.detail.outbound.length, 1);
});
test("a record-enabled relation opens the record drawer instead of staging a duplicate edge", async t => {
	const drawer = mountDrawer(t);
	await open(drawer);
	const state = drawer.state;
	drawer.props.catalog.relations = [
		{ id: "REL-HOLD", sourceType: "OBJ-SVC", targetType: "OBJ-SVC", status: "active", recordSchema: { attributes: [] } }
	];
	state.editing.value = true;
	state.newRelationType.value = "REL-HOLD";
	state.newTarget.value = "INST-000002";
	state.addRelation();
	assert.equal(state.additions.value.length, 0);
	const opened = drawer.events.find(event => event.name === "open-relation");
	assert.ok(opened);
	assert.equal(opened.value.relationTypeRef, "REL-HOLD");
	assert.equal(opened.value.sourceInstanceId, "INST-000001");
	assert.equal(opened.value.targetInstanceId, "INST-000002");
	assert.equal(opened.value.createRecord, true);
	assert.equal(opened.value.groupId, undefined);
	state.newTarget.value = "INST-000002";
	drawer.props.detail.outbound = [
		{
			groupId: "RGRP-000003",
			relationTypeRef: "REL-HOLD",
			relationName: "持股",
			sourceInstanceId: "INST-000001",
			targetInstanceId: "INST-000002",
			recordCount: 2,
			recordIds: ["RELI-000020", "RELI-000021"],
			recordPreview: [],
			other: { instanceId: "INST-000002", displayName: "服务二" }
		}
	];
	state.addRelation();
	const existing = drawer.events.filter(event => event.name === "open-relation").at(-1);
	assert.equal(existing.value.groupId, "RGRP-000003");
	assert.equal(state.additions.value.length, 0);
});

test("adding an ordinary link sends only its endpoints even if a legacy catalog contains properties", async t => {
	const drawer = mountDrawer(t);
	await open(drawer);
	const state = drawer.state;
	drawer.props.catalog.relations = [
		{
			id: "REL-PARTICIPATES",
			sourceType: "OBJ-SVC",
			targetType: "OBJ-SVC",
			status: "active",
			properties: [
				{ id: "AMOUNT", name: "amount", dataType: "Decimal", required: true, nullable: false, cardinality: { min: 1, max: 1 } }
			]
		}
	];
	state.editing.value = true;
	state.newRelationType.value = "REL-PARTICIPATES";
	await nextTick();
	state.newTarget.value = "INST-000003";
	assert.equal(state.relationFields, undefined);
	state.addRelation();
	state.save();
	const operations = drawer.events.find(event => event.name === "save").value.relationOps;
	assert.equal(operations.length, 1);
	assert.deepEqual(operations[0], {
		op: "add",
		relationTypeRef: "REL-PARTICIPATES",
		sourceInstanceId: detail.instanceId,
		targetInstanceId: "INST-000003"
	});
	assert.equal(Object.hasOwn(operations[0], "roleId"), false);
});
test("restoring a staged relation removes it from the outgoing change set", async t => {
	const drawer = mountDrawer(t);
	await open(drawer);
	drawer.state.toggleRemove("RGRP-000001");
	assert.equal(drawer.state.dirty.value, true);
	drawer.state.toggleRemove("RGRP-000001");
	assert.equal(drawer.state.dirty.value, false);
});
test("creation permits initial read-only values and emits only facts for the selected type", async t => {
	const drawer = mountDrawer(t, { creating: true, detail: null });
	await open(drawer);
	drawer.state.fields.value.code = "S2";
	drawer.state.fields.value.name = "第二个服务";
	drawer.state.displayName.value = "服务二";
	drawer.state.save();
	assert.deepEqual(drawer.events.find(event => event.name === "save").value, {
		objectTypeRef: "OBJ-SVC",
		displayName: "服务二",
		propertyValues: { code: "S2", name: "第二个服务" }
	});
});
test("viewer mode and in-flight saves cannot emit a mutation", async t => {
	const drawer = mountDrawer(t, { writable: false });
	await open(drawer);
	drawer.state.fields.value.name = "changed";
	drawer.state.save();
	assert.equal(drawer.events.length, 0);
	drawer.props.writable = true;
	drawer.props.saving = true;
	drawer.state.save();
	assert.equal(drawer.events.length, 0);
});

test("fixed display name is required and can be edited without touching business properties", async t => {
	const drawer = mountDrawer(t);
	await open(drawer);
	drawer.state.displayName.value = "简称";
	assert.equal(drawer.state.dirty.value, true);
	drawer.state.save();
	const saved = drawer.events.find(event => event.name === "save").value;
	assert.equal(saved.displayName, "简称");
	assert.deepEqual(saved.propertyValues, {});
	assert.equal(drawer.props.detail.displayName, "服务一");
	assert.equal(Object.hasOwn(saved.propertyValues, "displayName"), false);
	const create = mountDrawer(t, { creating: true, detail: null });
	await open(create);
	create.state.displayName.value = "  ";
	create.state.save();
	assert.equal(
		create.events.some(event => event.name === "save"),
		false
	);
	assert.ok(create.state.displayNameError.value);
});
test("multi-value properties parse arrays, retain false/zero and reject invalid JSON", () => {
	const type = {
		...objectType,
		attributes: [...attributes, { id: "COUNT", name: "count", dataType: "Decimal", cardinality: { min: 0, max: 1 } }]
	};
	assert.deepEqual(form.propertyValues(type, { code: "S1", name: "one", flag: false, labels: '["A","B"]', count: 0 }), {
		code: "S1",
		name: "one",
		flag: false,
		labels: ["A", "B"],
		count: 0
	});
	assert.throws(() => form.propertyValues(type, { labels: "not-json" }), /JSON/);
	assert.throws(() => form.propertyValues(type, { labels: '{"a":1}' }), /数组/);
});
test("relation selection honors direction, multi-target types, and deprecation", () => {
	const relations = [
		{ id: "A", sourceType: "ALERT", targetType: ["SERVICE", "ASSET"], status: "active" },
		{ id: "B", sourceType: "SERVICE", targetType: "ALERT", status: "active" },
		{ id: "C", sourceType: "ALERT", targetType: "SERVICE", status: "deprecated" }
	];
	assert.deepEqual(
		form.matchingRelations(relations, { objectTypeRef: "ALERT" }, { objectTypeRef: "SERVICE" }).map(value => value.id),
		["A"]
	);
});
test("missing optional values clear according to the model's null reason", () => {
	assert.deepEqual(form.changedValues({ flag: true }, {}, objectType), { flag: { value: null, nullReason: "UNKNOWN" } });
	assert.equal(form.displayValue({ value: null, nullReason: "NOT_PROVIDED" }), "未提供");
});

test("enum displays use model labels and legacy meanings while preserving stored codes", () => {
	const attribute = {
		id: "STATE",
		name: "state",
		dataType: "Enumeration",
		cardinality: { min: 0, max: "N" },
		allowedValues: [
			{ code: "READY", label: "就绪" },
			{ code: "PAUSED", meaning: "暂停", deprecated: true },
			{ code: "UNLABELED" },
			{ code: "SAME", label: "SAME" },
			"RAW"
		]
	};
	const codes = ["READY", "PAUSED", "UNKNOWN_CODE", "UNLABELED", "SAME", "RAW"];
	assert.equal(form.displayValue(codes, attribute), "就绪（READY）、暂停（PAUSED）（已废弃）、UNKNOWN_CODE、UNLABELED、SAME、RAW");
	assert.equal(form.displayValue(undefined, attribute), "未填写");
	assert.equal(form.displayValue({ value: null, nullReason: "UNKNOWN" }, attribute), "未知");
	assert.equal(form.displayValue("READY", { ...attribute, dataType: "String" }), "READY");
	assert.equal(form.displayValue([0, false]), "0、否");
	assert.deepEqual(form.propertyValues({ attributes: [attribute] }, { state: codes }), { state: codes });
	assert.deepEqual(codes, ["READY", "PAUSED", "UNKNOWN_CODE", "UNLABELED", "SAME", "RAW"]);
});

test("editing an enum meaning preserves the imported metadata field and clears it consistently", () => {
	for (const choice of [{ code: "READY", label: "就绪" }, { code: "READY", meaning: "就绪" }, { code: "READY", label: "就绪", meaning: "旧名" }]) {
		enumValues.setEnumValueMeaning(choice, "可用");
		assert.equal(enumValues.enumValueText(choice), "可用（READY）");
		assert.equal(choice.code, "READY");
		enumValues.setEnumValueMeaning(choice, "");
		assert.equal(enumValues.enumValueText(choice), "READY");
	}
});

test("obsolete properties are kept until explicitly removed and never become accidental null writes", async t => {
	const drawer = mountDrawer(t, {
		detail: { ...structuredClone(detail), propertyValues: { ...detail.propertyValues, oldField: "old value" } }
	});
	await open(drawer);
	drawer.state.fields.value.name = "updated";
	drawer.state.save();
	assert.deepEqual(drawer.events[0].value.propertyValues, { name: "updated" });
	assert.deepEqual(drawer.events[0].value.unsetProperties, []);
	drawer.state.togglePropertyRemoval("oldField");
	drawer.state.save();
	assert.deepEqual(drawer.events[1].value.unsetProperties, ["oldField"]);
});

test("multi-value controls convert number and boolean tags to typed values", () => {
	const type = {
		...objectType,
		attributes: [
			{ id: "NUM", name: "numbers", dataType: "Decimal", cardinality: { min: 0, max: "N" } },
			{ id: "BOOL", name: "flags", dataType: "Boolean", cardinality: { min: 0, max: "N" } }
		]
	};
	assert.deepEqual(form.propertyValues(type, { numbers: ["0", "1.5"], flags: ["true", "false"] }), {
		numbers: [0, 1.5],
		flags: [true, false]
	});
	assert.throws(() => form.propertyValues(type, { numbers: ["bad"] }), /数值/);
});
test("the instance canvas keeps separate relation IDs and uses business identity labels", async () => {
	setActivePinia(createPinia());
	const store = useStore();
	store.catalog = structuredClone(catalog);
	store.graph.nodes = [structuredClone(detail), { ...structuredClone(detail), instanceId: "INST-000002" }];
	store.graph.edges = [
		{
			groupId: "RGRP-1",
			relationId: "RELI-1",
			relationTypeRef: "R1",
			relationName: "service",
			sourceInstanceId: "INST-000001",
			targetInstanceId: "INST-000002",
			recordCount: 1,
			recordIds: ["RELI-1"],
			recordPreview: []
		},
		{
			groupId: "RGRP-2",
			relationId: "RELI-2",
			relationTypeRef: "R2",
			relationName: "pointsTo",
			sourceInstanceId: "INST-000001",
			targetInstanceId: "INST-000002",
			recordCount: 1,
			recordIds: ["RELI-2"],
			recordPreview: []
		}
	];
	assert.equal(store.relations.length, 2);
	assert.notEqual(store.relations[0].id, store.relations[1].id);
	assert.equal(store.relations[0].showCardinality, false);
	assert.match(store.objects[0].displayCode, /S1/);
	store.role = "VIEWER";
	assert.equal(store.writable, false);
});
test("a slower detail response cannot replace the more recently selected instance", async () => {
	setActivePinia(createPinia());
	const store = useStore();
	const original = api.detail;
	store.graph.nodes = [
		{ ...detail, instanceId: "A" },
		{ ...detail, instanceId: "B" }
	];
	let resolveA;
	api.detail = id =>
		id === "A"
			? new Promise(resolve => {
					resolveA = resolve;
				})
			: Promise.resolve({ ...detail, instanceId: "B" });
	try {
		const first = store.select("A");
		await store.select("B");
		resolveA({ ...detail, instanceId: "A" });
		await first;
		assert.equal(store.selected.instanceId, "B");
	} finally {
		api.detail = original;
	}
});

test("X6 follows available viewport size after entering and leaving fullscreen despite its own fixed pixel styles", t => {
	let observer,
		observed,
		disconnected = false;
	const previousObserver = Object.getOwnPropertyDescriptor(globalThis, "ResizeObserver");
	Object.defineProperty(globalThis, "ResizeObserver", {
		configurable: true,
		value: class {
			constructor(callback) {
				observer = callback;
			}
			observe(element) {
				observed = element;
			}
			disconnect() {
				disconnected = true;
			}
		}
	});
	t.after(() => {
		if (previousObserver) Object.defineProperty(globalThis, "ResizeObserver", previousObserver);
		else delete globalThis.ResizeObserver;
	});
	let size = { width: 960, height: 640 };
	const viewport = markRaw({ getBoundingClientRect: () => size });
	const container = markRaw({
		style: {},
		getBoundingClientRect() {
			return { width: Number.parseFloat(this.style.width), height: Number.parseFloat(this.style.height) };
		}
	});
	const app = renderer.createApp({
		setup() {
			const state = Canvas.setup(
				{ objects: [], relations: [], domainColorMap: new Map(), domainNameMap: new Map(), highlightedIds: new Set() },
				{ emit() {}, expose() {} }
			);
			state.viewportRef.value = viewport;
			state.containerRef.value = container;
			return () => h("div");
		}
	});
	app.provide(ssrContextKey, { modules: new Set() });
	app.mount({});
	assert.equal(observed, viewport);
	const graph = graphs.at(-1);
	observer();
	assert.deepEqual(graph.sizes.at(-1), [960, 640]);
	size = { width: 2560, height: 1600 };
	observer();
	assert.deepEqual(graph.sizes.at(-1), [2560, 1600]);
	size = { width: 960, height: 640 };
	observer();
	assert.deepEqual(graph.sizes.at(-1), [960, 640]);
	size = { width: 0, height: 0 };
	observer();
	assert.equal(graph.sizes.length, 3);
	app.unmount();
	assert.equal(disconnected, true);
	assert.equal(graph.disposed, true);
});

function fullscreenEnvironment(t) {
	const previous = new Map();
	const frames = new Map();
	let frameId = 0;
	const document = new EventTarget();
	document.fullscreenElement = null;
	document.exitFullscreen = async () => {
		document.fullscreenElement = null;
		document.dispatchEvent(new Event("fullscreenchange"));
	};
	for (const [key, value] of Object.entries({
		document,
		requestAnimationFrame: callback => {
			frames.set(++frameId, callback);
			return frameId;
		},
		cancelAnimationFrame: id => frames.delete(id)
	})) {
		previous.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
		Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
	}
	t.after(() => {
		for (const [key, descriptor] of previous) {
			if (descriptor) Object.defineProperty(globalThis, key, descriptor);
			else delete globalThis[key];
		}
	});
	const host = markRaw({
		requestFullscreen: async () => {
			document.fullscreenElement = host;
			document.dispatchEvent(new Event("fullscreenchange"));
		}
	});
	return {
		document,
		host,
		frames,
		async flush() {
			await nextTick();
			for (const [id, callback] of frames) {
				frames.delete(id);
				callback();
			}
		}
	};
}

test("fullscreen buttons and Esc synchronize overlay targets and refit after layout settles", async t => {
	const env = fullscreenEnvironment(t);
	let state,
		childTarget,
		fits = 0;
	const app = renderer.createApp({
		setup() {
			state = fullscreen.useCanvasFullscreen(ref(env.host), () => fits++);
			return () =>
				h({
					setup() {
						childTarget = fullscreen.useFactOverlay();
						return () => h("div");
					}
				});
		}
	});
	app.mount({});
	assert.equal(childTarget.value, undefined);
	await state.toggleFullscreen();
	await env.flush();
	assert.equal(state.isFullscreen.value, true);
	assert.equal(childTarget.value, env.host);
	assert.equal(fits, 1);
	await state.toggleFullscreen();
	await env.flush();
	assert.equal(state.isFullscreen.value, false);
	assert.equal(childTarget.value, undefined);
	await state.toggleFullscreen();
	await env.flush();
	await env.document.exitFullscreen(); // Browser Esc exits without invoking the button.
	await env.flush();
	assert.equal(state.isFullscreen.value, false);
	assert.equal(childTarget.value, undefined);
	assert.equal(fits, 4);
	app.unmount();
	assert.equal(env.frames.size, 0);
});

test("failed fullscreen requests preserve normal overlays and unmount cancels pending resize work", async t => {
	const env = fullscreenEnvironment(t);
	let state,
		fits = 0;
	const app = renderer.createApp({
		setup() {
			state = fullscreen.useCanvasFullscreen(ref(env.host), () => fits++);
			return () => h("div");
		}
	});
	app.mount({});
	const request = env.host.requestFullscreen;
	env.host.requestFullscreen = async () => {
		throw new Error("fullscreen denied");
	};
	await assert.rejects(state.toggleFullscreen(), /denied/);
	assert.equal(state.isFullscreen.value, false);
	assert.equal(state.overlayTarget.value, undefined);
	env.host.requestFullscreen = request;
	await state.toggleFullscreen();
	app.unmount();
	await env.flush();
	assert.equal(env.document.fullscreenElement, null);
	assert.equal(env.frames.size, 0);
	assert.equal(fits, 0);
});

test("types in one domain retain distinct colours and full counts when the graph is filtered or the catalog reordered", () => {
	setActivePinia(createPinia());
	const store = useStore();
	store.catalog = {
		...structuredClone(catalog),
		instanceCount: 6,
		types: [
			{ ...structuredClone(objectType), id: "OBJ-SERVICE", name: "服务", instanceCount: 3 },
			{ ...structuredClone(objectType), id: "OBJ-ALERT", name: "告警", instanceCount: 3 }
		]
	};
	store.graph.nodes = [
		{ ...structuredClone(detail), objectTypeRef: "OBJ-SERVICE", typeName: "服务" },
		{ ...structuredClone(detail), instanceId: "INST-2", objectTypeRef: "OBJ-ALERT", typeName: "告警" }
	];
	const original = new Map(store.typeItems.map(type => [type.id, type.color]));
	assert.notEqual(original.get("OBJ-SERVICE"), original.get("OBJ-ALERT"));
	for (const node of store.objects) {
		const fact = store.graph.nodes.find(item => item.instanceId === node.id);
		assert.equal(node.color, original.get(fact.objectTypeRef));
		assert.equal(node.badgeLabel, fact.typeName);
	}
	store.filters.types = ["OBJ-ALERT"];
	store.graph.nodes = store.graph.nodes.filter(node => node.objectTypeRef === "OBJ-ALERT");
	store.catalog.types.reverse();
	assert.equal(store.typeItems.length, 2);
	assert.ok(store.typeItems.every(type => type.instanceCount === 3 && type.color === original.get(type.id)));
	const custom = presentation.factTypeColor("custom-type-42");
	assert.equal(presentation.factTypeColor("custom-type-42"), custom);
	store.graph.nodes.push({ ...structuredClone(detail), objectTypeRef: "REMOVED-TYPE", typeName: "已移除类型" });
	assert.ok(store.typeItems.some(type => type.id === "REMOVED-TYPE" && type.instanceCount === 1));
});

test("abstract counts include every descendant exactly once while concrete counts follow the subtype option", () => {
	setActivePinia(createPinia());
	const store = useStore();
	const type = (id, parentTypeId, isAbstract, instanceCount) => ({
		...structuredClone(objectType),
		id,
		name: id,
		parentTypeId,
		isAbstract,
		instanceCount
	});
	store.catalog = {
		...structuredClone(catalog),
		instanceCount: 11,
		types: [
			type("root", "", true, 0),
			type("branch", "root", true, 0),
			type("parent", "branch", false, 5),
			type("leaf", "parent", false, 2),
			type("sibling", "root", false, 4)
		]
	};
	const counts = () => Object.fromEntries(store.typeItems.map(type => [type.id, type.instanceCount]));
	assert.deepEqual(counts(), { root: 11, branch: 7, parent: 5, leaf: 2, sibling: 4 });
	assert.equal(store.typeItems.find(type => type.id === "root").directInstanceCount, 0);
	assert.equal(store.typeItems.find(type => type.id === "leaf").parentTypeId, "parent");
	store.graph.nodes = [];
	store.filters.types = ["sibling"];
	assert.equal(counts().root, 11, "catalog totals are independent of graph filters and truncation");
	store.filters.includeSubtypes = true;
	assert.deepEqual(counts(), { root: 11, branch: 7, parent: 7, leaf: 2, sibling: 4 });
});

test("the hierarchy attaches children even when reordered, retains orphan types and guards cycles", () => {
	const type = (id, parentTypeId = "") => ({ id, name: id, parentTypeId, instanceCount: 0, color: "#38A6F2" });
	const roots = typeHierarchy.factTypeTree([
		type("leaf", "parent"),
		type("orphan", "missing"),
		type("parent"),
		type("cycle-a", "cycle-b"),
		type("cycle-b", "cycle-a")
	]);
	assert.deepEqual(
		roots.map(branch => branch.type.id),
		["orphan", "parent", "cycle-a", "cycle-b"]
	);
	assert.deepEqual(
		roots.find(branch => branch.type.id === "parent").children.map(branch => branch.type.id),
		["leaf"]
	);
	assert.deepEqual(typeHierarchy.factTypeFamily([type("a", "b"), type("b", "a")], "a"), ["a", "b"]);
});

test("the sidebar exposes abstract structure and collapsing a branch preserves selections", async t => {
	const props = reactive({
		types: [
			{ id: "root", name: "参与方", color: "#FF7B72", isAbstract: true, instanceCount: 11 },
			{ id: "child", name: "组织", color: "#3D8BF7", parentTypeId: "root", instanceCount: 7 },
			{ id: "leaf", name: "研究团队", color: "#33C3D6", parentTypeId: "child", instanceCount: 2 }
		],
		selectedTypes: ["leaf"],
		visibleCount: 2,
		totalCount: 11
	});
	const html = await renderToString(h(TypeList, props));
	assert.match(html, /抽象/);
	assert.match(html, /包含所有子类实例/);
	assert.match(html, /data-depth="2"/);
	assert.match(html, /收起参与方的子类型/);
	const events = [];
	let state;
	const app = renderer.createApp({
		setup() {
			state = TypeList.setup(props, { emit: (name, ids) => events.push({ name, ids }), expose() {} });
			return () => h("div");
		}
	});
	app.provide(ssrContextKey, { modules: new Set() });
	app.mount({});
	t.after(() => app.unmount());
	assert.deepEqual(
		state.rows.value.map(row => row.depth),
		[0, 1, 2]
	);
	state.toggleBranch("root");
	assert.deepEqual(
		state.rows.value.map(row => row.type.id),
		["root"]
	);
	assert.deepEqual(props.selectedTypes, ["leaf"]);
	assert.deepEqual(events, []);
	state.toggleBranch("root");
	assert.deepEqual(
		state.rows.value.map(row => row.type.id),
		["root", "child", "leaf"]
	);
});

test("关闭某类型的新建入口不影响其子类建档和原有实例查看", async t => {
	const types = [
		{ ...objectType, creationDisabled: true },
		{ ...objectType, id: "CHILD", parentTypeId: objectType.id }
	];
	const snapshot = { ...catalog, types };
	const create = mountDrawer(t, { creating: true, detail: null, catalog: snapshot });
	await open(create);
	assert.deepEqual(create.state.availableTypes.value.map(x => x.id), ["CHILD"]);
	assert.equal(create.state.typeId.value, "CHILD");
	const read = mountDrawer(t, { catalog: snapshot });
	await open(read);
	assert.equal(read.state.type.value.id, objectType.id);
});

test("abstract selections query all descendants without broadening concrete selections or duplicating IDs", async () => {
	setActivePinia(createPinia());
	const store = useStore();
	const type = (id, parentTypeId, isAbstract = false) => ({
		...structuredClone(objectType),
		id,
		parentTypeId,
		isAbstract,
		instanceCount: 0
	});
	const familyCatalog = {
		...structuredClone(catalog),
		types: [
			type("root", "", true),
			type("branch", "root", true),
			type("leaf", "branch"),
			type("sibling", "root"),
			type("other", ""),
			type("other-child", "other")
		]
	};
	store.catalog = structuredClone(familyCatalog);
	store.filters.types = ["root", "leaf", "other", "missing"];
	const originals = { catalog: api.catalog, list: api.list, graph: api.graph };
	let graphParams, listParams;
	api.catalog = async () => structuredClone(familyCatalog);
	api.list = async params => {
		listParams = params;
		return { items: [], total: 0, revision: 1 };
	};
	api.graph = async params => {
		graphParams = params;
		return { nodes: [], edges: [], total: 0, revision: 1 };
	};
	try {
		await store.refresh();
		assert.equal(graphParams.types, "root,branch,leaf,sibling,other,missing");
		assert.equal(listParams.type, graphParams.types);
		assert.equal(graphParams.includeSubtypes, false);
		assert.deepEqual(store.filters.types, ["root", "leaf", "other", "missing"]);
		store.filters.types = ["branch"];
		await store.refresh();
		assert.equal(graphParams.types, "branch,leaf");
		store.filters.types = ["other"];
		await store.refresh();
		assert.equal(graphParams.types, "other");
	} finally {
		Object.assign(api, originals);
	}
});

test("the sidebar supports independent type selections and deselection without changing the other selected types", async t => {
	const props = reactive({
		types: [
			{ id: "OBJ-ALERT", name: "告警", color: "#FF7B72", instanceCount: 120 },
			{ id: "OBJ-SERVICE", name: "服务", color: "#3D8BF7", instanceCount: 80 }
		],
		selectedTypes: [],
		visibleCount: 200,
		totalCount: 200
	});
	const html = await renderToString(h(TypeList, props));
	assert.match(html, /告警/);
	assert.match(html, /服务/);
	assert.match(html, /200 \/ 200/);
	assert.equal((html.match(/aria-pressed="false"/g) ?? []).length, 2);
	assert.doesNotMatch(html, /type="checkbox"/);
	assert.match(html, /120/);
	assert.match(html, /80/);
	assert.doesNotMatch(html, /INST-|SVC-|ALT-/);
	const events = [];
	let state;
	const app = renderer.createApp({
		setup() {
			state = TypeList.setup(props, { emit: (name, ids) => events.push({ name, ids }), expose() {} });
			return () => h("div");
		}
	});
	app.provide(ssrContextKey, { modules: new Set() });
	app.mount({});
	t.after(() => app.unmount());
	state.choose("OBJ-ALERT");
	assert.deepEqual(props.selectedTypes, []);
	props.selectedTypes = events.at(-1).ids;
	state.choose("OBJ-SERVICE");
	assert.deepEqual(props.selectedTypes, ["OBJ-ALERT"]);
	props.selectedTypes = events.at(-1).ids;
	const selectedHtml = await renderToString(h(TypeList, props));
	assert.equal((selectedHtml.match(/aria-pressed="true"/g) ?? []).length, 2);
	assert.match(selectedHtml, /清除筛选/);
	state.choose("OBJ-ALERT");
	props.selectedTypes = events.at(-1).ids;
	state.choose("OBJ-SERVICE");
	props.selectedTypes = events.at(-1).ids;
	assert.deepEqual(events, [
		{ name: "select", ids: ["OBJ-ALERT"] },
		{ name: "select", ids: ["OBJ-ALERT", "OBJ-SERVICE"] },
		{ name: "select", ids: ["OBJ-SERVICE"] },
		{ name: "select", ids: [] }
	]);
	const resetHtml = await renderToString(h(TypeList, props));
	assert.doesNotMatch(resetHtml, /aria-pressed="true"/);
	assert.match(resetHtml, /disabled[^>]*>清除筛选/);
});

test("refresh applies multiple type filters to both graph and instance queries and clears them together", async () => {
	setActivePinia(createPinia());
	const store = useStore();
	Object.assign(store.filters, { types: ["OBJ-ALERT", "OBJ-SERVICE"], domain: "OPS", q: "ALT-001", mark: "pendingReview" });
	const originals = { catalog: api.catalog, list: api.list, graph: api.graph };
	let graphParams, listParams;
	api.catalog = async () => structuredClone(catalog);
	api.list = async params => {
		listParams = params;
		return { items: [], total: 0, revision: 1 };
	};
	api.graph = async params => {
		graphParams = params;
		return { nodes: [], edges: [], total: 0, revision: 1 };
	};
	try {
		await store.refresh();
		assert.deepEqual(graphParams, {
			types: "OBJ-ALERT,OBJ-SERVICE",
			domains: "OPS",
			q: "ALT-001",
			mark: "pendingReview",
			focus: "",
			hops: 1,
			includeSubtypes: false
		});
		assert.equal(listParams.q, graphParams.q);
		assert.equal(listParams.mark, graphParams.mark);
		assert.equal(listParams.type, graphParams.types);
		assert.equal(listParams.types, undefined);
		store.filters.includeSubtypes = true;
		await store.refresh();
		assert.equal(graphParams.includeSubtypes, true);
		assert.equal(listParams.includeSubtypes, true);
		store.filters.types = [];
		await store.refresh();
		assert.equal(listParams.type, "");
		assert.equal(graphParams.types, "");
		assert.equal(store.error, null);
	} finally {
		Object.assign(api, originals);
	}
});

test("instance borders stay in their type colour through hover and selection, while edges and arrows stay neutral", async t => {
	const previous = Object.getOwnPropertyDescriptor(globalThis, "ResizeObserver");
	Object.defineProperty(globalThis, "ResizeObserver", {
		configurable: true,
		value: class {
			observe() {}
			disconnect() {}
		}
	});
	t.after(() => {
		if (previous) Object.defineProperty(globalThis, "ResizeObserver", previous);
		else delete globalThis.ResizeObserver;
	});
	const object = {
		id: "A",
		name: "告警一",
		displayCode: "ALT-001",
		color: "#FF7B72",
		badgeLabel: "告警",
		domainId: "OPS",
		layout: { x: 0, y: 0 },
		status: "active"
	};
	const props = reactive({
		objects: [object, { ...object, id: "B", name: "服务一", color: "#3D8BF7", badgeLabel: "服务", layout: { x: 400, y: 0 } }],
		relations: [
			{ id: "R1", name: "影响服务", sourceType: "A", targetType: "B", targetCardinality: { min: 0, max: 1 }, status: "active" }
		],
		domainColorMap: new Map([["OPS", "#123456"]]),
		domainNameMap: new Map([["OPS", "运维"]]),
		highlightedIds: new Set(),
		selectedObjectIds: [],
		selectedObjectId: undefined,
		edgeColor: presentation.FACT_EDGE_COLOR
	});
	let state;
	const app = renderer.createApp({
		setup() {
			state = Canvas.setup(props, { emit() {}, expose() {} });
			return () => h("div");
		}
	});
	app.provide(ssrContextKey, { modules: new Set() });
	app.mount({});
	t.after(() => app.unmount());
	const graph = graphs.at(-1);
	const cells = graph.json.cells;
	const first = cells.find(cell => cell.id === "A");
	assert.equal(first.attrs.body.stroke, "#FF7B72");
	assert.equal(first.attrs.domainLabel.text, "告警");
	const edge = cells.find(cell => cell.shape === "edge");
	assert.equal(edge.attrs.line.stroke, presentation.FACT_EDGE_COLOR);
	assert.equal(edge.attrs.line.targetMarker.fill, presentation.FACT_EDGE_COLOR);
	assert.equal(edge.labels[0].attrs.label.fill, "#86909C");
	const drawn = {
		id: "A",
		getZIndex: () => 10,
		setZIndex() {},
		getPorts: () => [],
		attr(path, value) {
			if (typeof path === "string") this.stroke = value;
			else this.stroke = path.body.stroke;
		},
		portProp() {}
	};
	graph.testNodes = [drawn];
	props.selectedObjectId = "A";
	await nextTick();
	props.selectedObjectId = undefined;
	await nextTick();
	assert.equal(drawn.stroke, "#FF7B72");
	assert.equal(state.buildNode({ ...object, color: undefined, badgeLabel: undefined }, []).attrs.body.stroke, "#E5EAF2");
});

test("coordinate changes and rollbacks update the existing node while content changes rebuild the graph", async t => {
	const previous = Object.getOwnPropertyDescriptor(globalThis, "ResizeObserver");
	Object.defineProperty(globalThis, "ResizeObserver", {
		configurable: true,
		value: class {
			observe() {}
			disconnect() {}
		}
	});
	t.after(() => {
		if (previous) Object.defineProperty(globalThis, "ResizeObserver", previous);
		else delete globalThis.ResizeObserver;
	});
	const props = reactive({
		objects: [{ id: "A", name: "服务", domainId: "OPS", status: "active", layout: { x: 0, y: 0 } }],
		relations: [],
		domainColorMap: new Map(),
		domainNameMap: new Map(),
		highlightedIds: new Set()
	});
	const app = renderer.createApp({
		setup() {
			Canvas.setup(props, { emit() {}, expose() {} });
			return () => h("div");
		}
	});
	app.provide(ssrContextKey, { modules: new Set() });
	app.mount({});
	t.after(() => app.unmount());
	const graph = graphs.at(-1);
	let position = { x: 0, y: 0 };
	let ports = [];
	const node = {
		id: "A",
		isNode: () => true,
		getPosition: () => position,
		setPosition: (x, y) => {
			position = { x, y };
		},
		getPorts: () => ports,
		setPropByPath: (_, value) => {
			ports = value;
		},
		getZIndex: () => 10,
		setZIndex() {},
		attr() {}
	};
	graph.getCellById = () => node;
	graph.testNodes = [node];
	const resets = graph.resets;
	props.objects[0].layout = { x: 50, y: 25 };
	await nextTick();
	assert.deepEqual(position, { x: 50, y: 25 });
	assert.equal(graph.resets, resets);
	props.objects[0].layout = { x: 0, y: 0 };
	await nextTick();
	assert.deepEqual(position, { x: 0, y: 0 });
	assert.equal(graph.resets, resets);
	props.objects[0].name = "应用";
	await nextTick();
	assert.equal(graph.resets, resets + 1);
});

test("custom links keep evidence and cannot mix a formal ID with a custom predicate", () => {
	const draft = { customName: "  关联  ", note: " 片段 ", sourceRef: "来源" };
	assert.deepEqual(form.relationFields("__custom__", draft), { customName: "关联", note: "片段", sourceRef: "来源" });
	assert.deepEqual(form.relationFields("REL-SUB", draft), { relationTypeRef: "REL-SUB" });
});
