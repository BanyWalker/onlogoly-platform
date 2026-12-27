import type { GraphPackage } from "./types";

// Accent and background travel together in the catalog and topology.
const swatches = [
	["blue", "#5464c2", "#e7ecff"],
	["teal", "#11857b", "#ddf5ef"],
	["violet", "#8154b7", "#f0e8fb"],
	["amber", "#af7113", "#fff0d8"],
	["rose", "#b04b70", "#fce8ef"],
	["green", "#648330", "#eff6df"],
	["slate", "#55728f", "#eaf0f6"],
	["cyan", "#147fa9", "#e1f3fd"]
];

export const palette = new Map(swatches.map(([key, tone]) => [key, tone]));
export const domainFills = new Map(swatches.map(([, tone, fill]) => [tone, fill]));
const tones = [...palette.values()];

/** Reserve configured colors before assigning unused ones to duplicates.
 * Resolve against the full catalog so filtering and zooming never recolor domains. */
export function domainColors(packages: GraphPackage[], ids: string[]) {
	const preferred = new Map<string, string>();
	for (const pkg of packages) {
		const bindings = new Map(pkg.domains.map(d => [d.id, d.domainId]));
		for (const style of pkg.appearance?.domainDefaults ?? []) {
			const id = bindings.get(style.id);
			const tone = palette.get(style.colorKey ?? "");
			if (id && tone && !preferred.has(id)) preferred.set(id, tone);
		}
	}
	const result = new Map<string, string>();
	const unused = new Set(tones);
	for (const [id, tone] of preferred) {
		if (unused.delete(tone)) result.set(id, tone);
	}
	for (const id of [...preferred.keys(), ...ids]) {
		if (result.has(id)) continue;
		const tone = unused.values().next().value ?? preferred.get(id) ?? tones[result.size % tones.length];
		result.set(id, tone);
		unused.delete(tone);
	}
	return result;
}
