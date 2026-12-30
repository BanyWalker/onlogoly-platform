import { h, type Component } from "vue";
import { graphIcons } from "../object-model/graph-icons";
import type { FactSummary } from "./types";
import { relationMarks } from "./relation-marks";

export interface CardStyle {
	color: string;
	icon: Component;
	mark?: Component;
}

function outline(d: string): Component {
	return () =>
		h(
			"svg",
			{
				viewBox: "0 0 24 24",
				width: "1em",
				height: "1em",
				fill: "none",
				stroke: "currentColor",
				"stroke-width": 1.8,
				"stroke-linecap": "round",
				"stroke-linejoin": "round",
				"aria-hidden": true
			},
			[h("path", { d })]
		);
}

// Assign marks against the complete snapshot, never the filtered list or a page of cards.
const marks = [
	"M3 11 21 3 14 21l-3-7-8-3Zm8 3L21 3",
	"M3.7 18a9 9 0 1 1 16.6 0H3.7ZM12 14l4-5",
	"M13 2 4 14h7l-1 8 10-13h-8Z",
	"m2 6 10 4 10-4-3 6-5 2-2 5-2-5-5-2Z",
	"m12 2 9 5v10l-9 5-9-5V7ZM3 7l9 5 9-5m-9 5v10",
	"M4 20v-7m7 7V8m7 12V3",
	"m5 5 7 7-7 7m8-14 7 7-7 7",
	"M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0Zm-6 0a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z",
	"M5 5h14v14H5ZM9 2v3m6-3v3M9 19v3m6-3v3M2 9h3m-3 6h3m14-6h3m-3 6h3",
	"M6 18C1 7 12 7 20 3c0 9-1 18-14 15Zm-3 3 11-11",
	"M12 3 21 12 12 21 3 12ZM12 9v6",
	"M3 7h5m4 0h9M3 17h9m4 0h5M8 4v6m8 4v6",
	"M2 17h20M5 17a7 7 0 0 1 14 0M12 3v3M4 7l2 2m14-2-2 2",
	"M12 3 21 21l-9-5-9 5Z",
	"M12 2c0 6-7 8-7 13a7 7 0 0 0 14 0c0-4-3-9-7-13Z",
	"M3 21V4h5v8l6-4v5l7-4v12ZM8 17h2m4 0h2"
].map(outline);

export function relationMark(mark: Component) {
	return relationMarks[marks.indexOf(mark)];
}

export function instanceMarks(nodes: FactSummary[]) {
	const counts = new Map<string, number>();
	const result = new Map<string, Component>();
	for (const { objectTypeRef, instanceId } of nodes) {
		const i = counts.get(objectTypeRef) ?? 0;
		result.set(instanceId, marks[i % marks.length]!);
		counts.set(objectTypeRef, i + 1);
	}
	return result;
}

// Give types sharing a default symbol distinct small accents. Explicit overrides stay authoritative.
const variants = new Map<string, CardStyle[]>([
	[
		"building",
		[
			{ color: "#e77a20", icon: outline("M3 7h18v14H3zM8 7V4h8v3M3 12q9 5 18 0M12 12v3") },
			{ color: "#129a70", icon: graphIcons.get("package")! },
			{ color: "#12906d", icon: marks[15]! },
			{
				color: "#028776",
				icon: outline(
					"M4 14a3 3 0 1 0 0-6 3 3 0 1 0 0 6Zm9-6a3 3 0 1 0 0-6 3 3 0 1 0 0 6Zm7 9a3 3 0 1 0 0-6 3 3 0 1 0 0 6ZM7 10l4-3m4 0 3 5m-1 4-6 4"
				)
			}
		]
	],
	[
		"gauge",
		[
			{ color: "#557ba7", icon: graphIcons.get("gauge")! },
			{ color: "#7954d7", icon: graphIcons.get("clipboard-check")! },
			{ color: "#4877ab", icon: graphIcons.get("file-text")! },
			{ color: "#9254cb", icon: outline("M9 17C9 14 5 13 5 9a7 7 0 1 1 14 0c0 4-4 5-4 8M9 19h6m-5 3h4") }
		]
	],
	[
		"globe",
		[
			{ color: "#0a86b3", icon: outline("M2 9h20L12 3 2 9Zm3 3v6m5-6v6m4-6v6m5-6v6M2 21h20") },
			{ color: "#1482bc", icon: graphIcons.get("database")! }
		]
	],
	["users", [{ color: "#198697", icon: graphIcons.get("users")! }]],
	["clipboard-check", [{ color: "#675ac8", icon: graphIcons.get("clipboard-check")! }]],
	["package", [{ color: "#008e85", icon: outline("M2 5h20v5a2 2 0 0 0 0 4v5H2v-5a2 2 0 0 0 0-4ZM14 5v3m0 3v2m0 3v3") }]]
]);

export function cardVariant(key: string, ordinal: number) {
	return variants.get(key)?.[ordinal];
}
