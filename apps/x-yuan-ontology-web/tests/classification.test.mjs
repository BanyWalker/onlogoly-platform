import { test } from "node:test";
import assert from "node:assert/strict";
import {
	tree,
	activeBusinessTerm,
	businessChoices,
	choices,
	effectiveRoots,
	missing,
	predicate,
	fromLines,
	applies,
	directTypes,
	groupDimensionsByScope,
	linkedCandidates,
	detachedTypes,
	bindingPath,
	dependentTypes,
	applicableTypes,
	dimensionLabel,
	filterScope,
	restoreFacets,
	typePath
} from "../src/modules/classification/model.ts";
import { indexFacts, neighborhood, pathSteps } from "../src/modules/object-fact/network.ts";

test("only explicit business types in scope project, while leaf membership rolls up", async () => {
	const { readFile } = await import("node:fs/promises");
	const { types, classificationDimensions } = JSON.parse(
		await readFile(new URL("../../../services/api/src/test/resources/fix-classification.json", import.meta.url), "utf8")
	);
	const [root, child, other] = types;
	const dim = classificationDimensions[0];
	const [term, left, right] = dim.terms;
	term.linkedTypeRef = root.id;
	term.name = root.name;
	dim.inheritedTypeRefs = [child.id];
	dim.branchRootsByType = { [child.id]: [right.id] };
	dim.links = { a: [right.id] };
	const dir = tree(dim);
	assert.ok(activeBusinessTerm(dir, types, root.id, term.id));
	assert.ok(!activeBusinessTerm(dir, types, root.id, left.id));
	assert.ok(!activeBusinessTerm(dir, types, child.id, term.id));
	assert.ok(dir.matches("a", [term.id]));
	assert.deepEqual(
		businessChoices(dir, types, child.id, root.id, term.id).map(t => t.id),
		[right.id]
	);
	assert.deepEqual(businessChoices(dir, types, other.id, root.id, term.id), []);
	dim.linked = false;
	assert.ok(!activeBusinessTerm(dir, types, root.id, term.id));
});

test("scope headings combine equivalent direct sets in first appearance order without changing saved bindings", async () => {
	const { readFile } = await import("node:fs/promises");
	const { types, classificationDimensions } = JSON.parse(
		await readFile(new URL("../../../services/api/src/test/resources/fix-classification.json", import.meta.url), "utf8")
	);
	const [a, b, c] = types.map(t => t.id);
	const [legacy, second, third] = classificationDimensions;
	const shared = { ...second, objectTypeRefs: [b, a] };
	const unbound = { ...third, linked: false };
	const sameScope = { ...third, objectTypeRefs: [a, b], inheritedTypeRefs: [c] };
	const single = { ...second, objectTypeRefs: [a], inheritedTypeRefs: [b] };
	const groups = groupDimensionsByScope([legacy, shared, unbound, sameScope, single]);
	assert.deepEqual(
		groups.map(group => group.ids),
		[[a], [b, a], []]
	);
	assert.deepEqual(
		groups.map(group => group.items),
		[[legacy, single], [shared, sameScope], [unbound]]
	);
	assert.deepEqual(shared.objectTypeRefs, [b, a]);
	assert.deepEqual(groupDimensionsByScope([]), []);
});

test("shared dimensions keep direct bindings, their inherited scopes and retained assignments separate", () => {
	const types = [{ id: "p" }, { id: "a", parentTypeId: "p" }, { id: "b", parentTypeId: "a" }];
	const terms = fromLines("X\nY");
	const dim = {
		id: "d",
		linked: true,
		objectTypeRef: "p",
		terms,
		links: { one: [terms[0].id] },
		branchRootsByType: { p: [terms[0].id] }
	};
	assert.deepEqual(directTypes(dim), ["p"]);
	dim.objectTypeRefs = ["p", "a"];
	dim.inheritedTypeRefs = ["b"];
	assert.deepEqual(applicableTypes(dim, types, "p"), ["p", "a", "b"]);
	assert.deepEqual(dependentTypes(dim, types, "p"), ["p"]);
	assert.deepEqual(dependentTypes(dim, types, "a"), ["a", "b"]);
	assert.deepEqual(applicableTypes(dim, types, "a"), ["a", "b"]);
	assert.deepEqual(bindingPath(dim, types, "b"), ["a", "b"]);
	assert.equal(choices(tree(dim), types, "b").length, 2);
	dim.objectTypeRefs = ["a"];
	dim.detachedTypeRefs = ["p"];
	assert.deepEqual(detachedTypes(dim), ["p"]);
	assert.equal(applies(dim, "p"), false);
	assert.equal(applies(dim, "b"), true);
	assert.equal(predicate([tree(dim)], { d: [terms[0].id] })({ instanceId: "one", objectTypeRef: "p" }), false);
});

test("branch restrictions follow enabled edges, keep the directory shared and respect leaf mode", () => {
	const types = [
		{ id: "parent" },
		{ id: "a", parentTypeId: "parent" },
		{ id: "b", parentTypeId: "a" },
		{ id: "other", parentTypeId: "parent" }
	];
	const terms = fromLines("A / X\nA / Y\nB / Z");
	const [a, x, y, b, z] = terms.map(row => row.id);
	const dim = {
		objectTypeRef: "parent",
		inheritedTypeRefs: ["a", "b", "other"],
		leaf: true,
		linked: true,
		terms,
		links: {},
		branchRootsByType: { a: [a], other: [b] }
	};
	const dir = tree(dim);
	const ids = type => choices(dir, types, type).map(row => row.id);
	assert.deepEqual(ids("parent"), [x, y, z]);
	assert.deepEqual(ids("a"), [x, y]);
	assert.deepEqual(ids("b"), [x, y]);
	assert.deepEqual(ids("other"), [z]);
	assert.deepEqual(ids("unlinked"), []);
	dim.branchRootsByType.b = [x];
	assert.deepEqual(ids("b"), [x]);
	delete dim.branchRootsByType.b;
	assert.deepEqual(effectiveRoots(dim, types, "b"), [a]);
	assert.equal(dir.rows.length, 5);
});

test("tree totals deduplicate siblings, preserve context and include descendants", () => {
	const terms = fromLines("A / X\nA / Y\nA / X\nB / X");
	assert.equal(terms.length, 5);
	const [a, x, y, b, z] = terms.map(t => t.id);
	const dir = tree({ terms, links: { one: [x, y], two: [z] } });
	const counts = dir.counts(["one", "two", "three"].map(instanceId => ({ instanceId })));
	assert.equal(counts.get(a), 1);
	assert.equal(counts.get(b), 1);
	assert.equal(counts.get(missing), 1);
	assert.deepEqual(
		dir.visible("Y", new Set([a])).map(t => t.id),
		[a, y]
	);
	assert.deepEqual(
		dir.visible("", new Set([a])).map(t => t.id),
		[a, b, z]
	);
	assert.equal(dir.matches("one", [a]), true);
	assert.equal(dir.matches("one", [z]), false);
	assert.equal(dir.matches("three", [missing]), true);
	assert.throws(() => fromLines("a//b"));
});
test("union inside a dimension, intersection across dimensions, counts exclude current facet", () => {
	const terms = fromLines("a\nb"),
		[a, b] = terms.map(t => t.id);
	const dirs = [
		tree({ id: "d", objectTypeRef: "t", terms, links: { one: [a], two: [b] } }),
		tree({ id: "e", objectTypeRef: "t", terms, links: { one: [a] } })
	];
	const nodes = ["one", "two", "three"].map(instanceId => ({ instanceId, objectTypeRef: "t" }));
	const selected = { d: [a, b], e: [missing] };
	assert.deepEqual(nodes.filter(predicate(dirs, selected)), [nodes[1]]);
	assert.deepEqual(nodes.filter(predicate(dirs, selected, "e")), nodes.slice(0, 2));
	assert.ok(!predicate(dirs, { d: [missing] })({ objectTypeRef: "other", instanceId: "four" }));
});
test("instance paths preserve direction and use shortest connections", () => {
	const nodes = ["a", "b", "c", "d", "e"].map(instanceId => ({ instanceId }));
	const edges = ["ab", "bc", "ca", "dc"].map(([sourceInstanceId, targetInstanceId]) => ({
		sourceInstanceId,
		targetInstanceId,
		recordCount: 1
	}));
	const net = neighborhood(indexFacts({ nodes, edges }), "a", "connected");
	assert.deepEqual(
		pathSteps(net, "d").map(x => x.id),
		["c", "d"]
	);
	assert.equal(pathSteps(net, "d")[0].edge.sourceInstanceId, "c");
	assert.deepEqual(pathSteps(net, "e"), []);
});

test("explicit child scope excludes siblings and inapplicable missing values", () => {
	const types = [
		{ id: "root" },
		{ id: "a", parentTypeId: "root" },
		{ id: "b", parentTypeId: "a" },
		{ id: "c", parentTypeId: "a" },
		{ id: "d", parentTypeId: "b" }
	];
	const terms = fromLines("Top / First\nTop / Second");
	const dim = {
		id: "one",
		name: "shared",
		linked: true,
		objectTypeRef: "root",
		terms,
		links: { a: [terms[1].id], b: [terms[1].id, terms[2].id] }
	};
	const other = { ...dim, id: "two", objectTypeRef: "a", inheritedTypeRefs: ["c"] };
	assert.equal(applies(dim, "a"), false);
	dim.inheritedTypeRefs = ["a", "b", "c"];
	assert.equal(applies(dim, "d"), false);
	assert.deepEqual(typePath(types, "b"), ["root", "a", "b"]);
	assert.deepEqual(applicableTypes(dim, types, "a"), ["a", "b", "c"]);
	assert.deepEqual(applicableTypes(dim, types, "b"), ["b"]);
	assert.equal(dimensionLabel(dim, [dim, other]), "shared · one");
	const dirs = [tree(dim), tree(other)];
	assert.deepEqual([...filterScope(dirs, types, "a", false)], ["a"]);
	assert.deepEqual([...filterScope(dirs, types, "a", true, "two")], ["a", "c"]);
	const nodes = ["a", "b", "c", "d"].map(instanceId => ({ instanceId, objectTypeRef: instanceId }));
	assert.deepEqual(nodes.filter(predicate(dirs, { two: [missing] })), [nodes[2]]);
	assert.equal(dirs[0].counts([...nodes, nodes[1]]).get(terms[0].id), 2);
	assert.equal(dirs[0].counts(nodes).get(missing), 1);
});

test("term owners can be chosen from any applicable branch without duplicates", async () => {
	const { readFile } = await import("node:fs/promises");
	const { types, classificationDimensions } = JSON.parse(
		await readFile(new URL("../../../services/api/src/test/resources/fix-classification.json", import.meta.url), "utf8")
	);
	const dim = classificationDimensions.at(-1);
	assert.deepEqual(
		linkedCandidates(dim, types).map(t => t.id),
		[types[2].id, types[4].id]
	);
	assert.deepEqual(linkedCandidates({ ...dim, objectTypeRefs: [] }, types), []);
	const shared = { ...dim, objectTypeRefs: [types[2].id, types[3].id] };
	assert.deepEqual(linkedCandidates(shared, types), types.slice(2));
	assert.deepEqual(linkedCandidates({ ...shared, objectTypeRefs: [types[1].id, types[2].id] }, types), types.slice(1));
	assert.deepEqual(linkedCandidates({ ...shared, linked: false }, types), []);
});

test("cross filters retain valid terms, AND dimensions and exclude non-applicable missing values", () => {
	const terms = fromLines("A\nB");
	const [a, b] = terms.map(t => t.id);
	const dirs = [
		tree({ id: "d", objectTypeRefs: ["t", "u"], terms, links: { one: [a], two: [b], three: [a] } }),
		tree({ id: "e", objectTypeRef: "t", terms, links: { one: [a] } })
	];
	const selection = restoreFacets(JSON.stringify({ d: [a, b, a, "unknown"], e: [missing], gone: [a] }), dirs);
	assert.deepEqual(selection, { d: [a, b], e: [missing] });
	assert.deepEqual(restoreFacets("?", dirs), {});
	assert.deepEqual(restoreFacets("null", dirs), {});
	const matches = predicate(dirs, selection);
	assert.equal(matches({ instanceId: "one", objectTypeRef: "t" }), false);
	assert.equal(matches({ instanceId: "two", objectTypeRef: "t" }), true);
	assert.equal(matches({ instanceId: "three", objectTypeRef: "u" }), false);
});
