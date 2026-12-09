import { relationshipLayout, type LayoutDirection, type Positions } from "./canvas-layout";
import type { GraphObject, GraphRelation } from "./types";

const scope = self as unknown as {
	onmessage: ((event: MessageEvent<{ id: number; objects: GraphObject[]; relations: GraphRelation[]; direction: LayoutDirection }>) => void) | null;
	postMessage: (value: { id: number; positions?: Positions; error?: string }) => void;
};
scope.onmessage = event => {
	const { id, objects, relations, direction } = event.data;
	try { scope.postMessage({ id, positions: relationshipLayout(objects, relations, direction) }); }
	catch (error) { scope.postMessage({ id, error: String(error) }); }
};
