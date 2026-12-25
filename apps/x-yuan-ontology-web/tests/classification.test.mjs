import { test } from "node:test";
import assert from "node:assert/strict";
import {
	tree,
	missing,
	predicate,
	fromLines,
	applies,
	applicableTypes,
	dimensionLabel,
	filterScope,
	typePath
} from "../src/modules/classification/model.ts";
import { indexFacts, neighborhood, pathSteps } from "../src/modules/object-fact/network.ts";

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
