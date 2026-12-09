import { relationshipLayout, type LayoutDirection, type Positions } from "./canvas-layout";
import type { GraphObject, GraphRelation } from "./types";

type LayoutRequest = { objects: GraphObject[]; relations: GraphRelation[]; direction: LayoutDirection };
type LayoutResponse = { id: number; positions?: Positions; error?: string };

// The algorithm uses only these fields; copying them also removes Vue proxies before postMessage.
function snapshot(objects: GraphObject[], relations: GraphRelation[], direction: LayoutDirection): LayoutRequest {
	return {
		objects: objects.map(object => ({ id: object.id, domainId: object.domainId, layout: { x: 0, y: 0 } }) as GraphObject),
		relations: relations.map(relation => ({
			id: relation.id, sourceType: relation.sourceType,
			targetType: Array.isArray(relation.targetType) ? [...relation.targetType] : relation.targetType,
			status: relation.status
		}) as GraphRelation),
		direction
	};
}

export function layoutSignature(objects: GraphObject[], relations: GraphRelation[], direction: LayoutDirection) {
	return JSON.stringify([
		direction,
		objects.map(object => [object.id, object.domainId]).sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
		relations.map(relation => [relation.id, relation.sourceType, [relation.targetType].flat().sort(), relation.status])
			.sort((a, b) => String(a[0]).localeCompare(String(b[0])))
	]);
}

export function createLayoutEngine(workerFactory: () => Worker = () => new Worker(new URL("./layout-worker.ts", import.meta.url), { type: "module" })) {
	const cache = new Map<string, Positions>();
	const pending = new Map<string, Promise<Positions>>();
	let worker: Worker | undefined;
	let workerUnavailable = false;
	let nextId = 0;
	const requests = new Map<number, { resolve: (positions: Positions) => void; reject: (error: Error) => void; timer: ReturnType<typeof setTimeout> }>();
	function disableWorker() {
		workerUnavailable = true;
		worker?.terminate();
		worker = undefined;
		for (const request of requests.values()) {
			clearTimeout(request.timer);
			request.reject(new Error("布局后台计算不可用"));
		}
		requests.clear();
	}
	function calculate(input: LayoutRequest): Promise<Positions> {
		if (!workerUnavailable && !worker) {
			try {
				worker = workerFactory();
				worker.onmessage = (event: MessageEvent<LayoutResponse>) => {
					const request = requests.get(event.data.id);
					if (!request) return;
					clearTimeout(request.timer);
					requests.delete(event.data.id);
					if (event.data.positions) request.resolve(event.data.positions);
					else request.reject(new Error(event.data.error || "布局计算失败"));
				};
				worker.onerror = disableWorker;
				worker.onmessageerror = disableWorker;
			} catch { disableWorker(); }
		}
		if (!worker) return new Promise((resolve, reject) => setTimeout(() => {
			try { resolve(relationshipLayout(input.objects, input.relations, input.direction)); } catch (error) { reject(error); }
		}, 0));
		return new Promise<Positions>((resolve, reject) => {
			const id = ++nextId;
			const timer = setTimeout(disableWorker, 15000);
			requests.set(id, { resolve, reject, timer });
			try { worker!.postMessage({ id, ...input }); } catch { disableWorker(); }
		}).catch(() => { disableWorker(); return calculate(input); });
	}
	return {
		async layout(objects: GraphObject[], relations: GraphRelation[], direction: LayoutDirection): Promise<Positions> {
			if (!objects.length) return {};
			const key = layoutSignature(objects, relations, direction);
			const origin = { x: Math.min(...objects.map(object => object.layout.x)), y: Math.min(...objects.map(object => object.layout.y)) };
			let positions = cache.get(key);
			if (!positions) {
				let task = pending.get(key);
				if (!task) {
					task = calculate(snapshot(objects, relations, direction)).then(result => {
						cache.set(key, result);
						if (cache.size > 32) cache.delete(cache.keys().next().value!);
						return result;
					}).finally(() => pending.delete(key));
					pending.set(key, task);
				}
				positions = await task;
			}
			return Object.fromEntries(Object.entries(positions).map(([id, point]) => [id, { x: Math.round(point.x + origin.x), y: Math.round(point.y + origin.y) }]));
		}
	};
}

export const layoutEngine = createLayoutEngine();
