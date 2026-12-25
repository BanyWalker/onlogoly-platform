import { h, type Component } from "vue";

// Use the same outline and key for the catalog, cards, icon picker and SVG export.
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
				"stroke-width": 1.75,
				"stroke-linecap": "round",
				"stroke-linejoin": "round",
				"aria-hidden": "true"
			},
			[h("path", { d })]
		);
}
export const graphIcons = new Map<string, Component>(
	Object.entries({
		package: "M12 2 3 7v10l9 5 9-5V7l-9-5ZM3 7l9 5 9-5m-9 5v10M8 5l9 5",
		users: "M2 20v-2a4 4 0 0 1 4-4h6a4 4 0 0 1 4 4v2M9 3a4 4 0 1 0 0 8 4 4 0 1 0 0-8Zm7 0a4 4 0 0 1 0 8m2 3a4 4 0 0 1 4 4v2",
		"file-text": "M13 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9l-7-7Zm0 0v7h7M8 13h8m-8 4h6",
		"file-check": "M13 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9l-7-7Zm0 0v7h7M8 15l3 3 5-6",
		"clipboard-check": "M8 4H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2h-2M9 2h6v4H9zM8 14l3 3 5-6",
		gauge: "M3 19a10 10 0 1 1 18 0H3Zm9-5 5-6M6 12h1m5-5v1m5 5h1",
		quote: "M3 6h7v8l-4 5H3l3-6H3V6Zm11 0h7v8l-4 5h-3l3-6h-3V6Z",
		building: "M2 21h20M4 21V3h10v18m0-13h6v13M7 7h4m-4 4h4m-4 4h4m6-3h.1m-.1 4h.1",
		database: "M3 6a9 3.5 0 1 0 18 0A9 3.5 0 1 0 3 6Zm0 0v12a9 3.5 0 1 0 18 0V6M3 12a9 3.5 0 1 0 18 0",
		link: "M9 15l6-6m-5-1 4-4a4.25 4.25 0 0 1 6 6l-4 4M8 10l-4 4a4.25 4.25 0 0 0 6 6l4-4",
		tag: "M3 3h9l10 10-9 9L3 12V3Zm5 4a1 1 0 1 0 0 2 1 1 0 1 0 0-2Z",
		globe: "M2 12a10 10 0 1 0 20 0 10 10 0 1 0-20 0Zm0 0h20M12 2C6 7 6 17 12 22 18 17 18 7 12 2Z"
	}).map(([id, d]) => [id, outline(d)])
);
export const TopologyIcon = outline(
	"M5 10a2.5 2.5 0 1 0 0 5 2.5 2.5 0 1 0 0-5Zm6-8a2.5 2.5 0 1 0 0 5 2.5 2.5 0 1 0 0-5Zm2 15a2.5 2.5 0 1 0 0 5 2.5 2.5 0 1 0 0-5Zm6-8a2.5 2.5 0 1 0 0 5 2.5 2.5 0 1 0 0-5ZM6.5 10.5l3-4M7.5 12.5l9-1M14.5 17.5l3-4"
);
export const RouteIcon = outline(
	"M7 5h10a3.5 3.5 0 0 1 0 7H7a3.5 3.5 0 0 0 0 7h10M3 5a2 2 0 1 0 4 0 2 2 0 1 0-4 0M17 19a2 2 0 1 0 4 0 2 2 0 1 0-4 0"
);
export const FocusIcon = outline(
	"M3 8V5a2 2 0 0 1 2-2h3m8 0h3a2 2 0 0 1 2 2v3m0 8v3a2 2 0 0 1-2 2h-3m-8 0H5a2 2 0 0 1-2-2v-3M9 12a3 3 0 1 0 6 0 3 3 0 1 0-6 0"
);
export const TreeIcon = outline("M9 3h6v5H9zM2 16h5v5H2zM9.5 16h5v5h-5zM17 16h5v5h-5zM12 8v8M4.5 16v-4h15v4");
export const MatrixIcon = outline("M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z");
export const ListIcon = outline("m2 6 2 2 3-4m-5 9 2 2 3-4M3 20h3m5-14h10m-10 7h10m-10 7h10");
export const SettingsIcon = outline("M2 6h5m4 0h11M2 12h12m4 0h4M2 18h5m4 0h11M7 4h4v4H7zm7 6h4v4h-4zm-7 6h4v4H7z");
export const FolderIcon = outline("M2 8V6a2 2 0 0 1 2-2h5l3 3h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8Zm0 2h20");
export const HelpIcon = outline("M2 12a10 10 0 1 0 20 0 10 10 0 1 0-20 0Zm7-3a3 3 0 1 1 4 3 2 2 0 0 0-1 2m0 3h.01");
