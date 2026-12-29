import type { TreeLevel } from "./exploration";

// Older services add the source domain to relations. Only strip the two legacy
// fields on definitions, leaving object domains, record schemas and history intact.
export function serializeModel(document: Record<string, unknown>) {
	const model = document.model as Record<string, unknown> | undefined;
	const relations = model ? model.relationTypes : document.relations;
	if (!Array.isArray(relations)) return JSON.stringify(document, null, 2);
	const definitions = relations.map(relation => {
		const definition = { ...relation };
		delete definition.domainId;
		delete definition.crossDomainDeclared;
		return definition;
	});
	const output = model
		? { ...document, model: { ...model, relationTypes: definitions } }
		: { ...document, relations: definitions };
	return JSON.stringify(output, null, 2);
}

/** Export the visible diagram in model coordinates, independent of viewport clipping or zoom. */
export function exportView(scene: HTMLElement, title: string, zoom: number, levels?: TreeLevel[]) {
	const ns = "http://www.w3.org/2000/svg";
	const svg = document.createElementNS(ns, "svg");
	const origin = scene.getBoundingClientRect();
	const width = Math.ceil(origin.width / zoom) + 48,
		height = Math.ceil(origin.height / zoom) + 88;
	svg.setAttribute("width", String(width));
	svg.setAttribute("height", String(height));
	svg.setAttribute("viewBox", "0 0 " + width + " " + height);
	svg.setAttribute("font-family", "Microsoft YaHei, sans-serif");
	function add(name: string, attrs: Record<string, string | number>) {
		const el = document.createElementNS(ns, name);
		for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, String(value));
		svg.appendChild(el);
		return el;
	}
	function box(element: Element) {
		const p = element.getBoundingClientRect();
		return {
			x: (p.left - origin.left) / zoom + 24,
			y: (p.top - origin.top) / zoom + 64,
			width: p.width / zoom,
			height: p.height / zoom
		};
	}
	function rectangle(el: Element, r: number) {
		const css = getComputedStyle(el);
		const rect = add("rect", {
			...box(el),
			rx: r,
			fill: el.closest(".hero,.branch-root") ? "#2463ea" : css.backgroundColor,
			stroke: css.borderTopColor,
			opacity: css.opacity
		});
		if (css.borderTopStyle === "dashed") rect.setAttribute("stroke-dasharray", "5 4");
	}
	function label(el: Element) {
		const p = box(el),
			css = getComputedStyle(el);
		const text = add("text", {
			x: p.x,
			y: p.y + p.height / 2,
			fill: css.color,
			"font-size": css.fontSize,
			"font-weight": css.fontWeight,
			"dominant-baseline": "central"
		});
		text.textContent = el.textContent;
		if (el.scrollWidth > el.clientWidth || (el.matches(".vertex.classified span") && p.height > 18)) {
			text.setAttribute("textLength", String(p.width));
			text.setAttribute("lengthAdjust", "spacingAndGlyphs");
		}
	}
	add("rect", { width, height, fill: "#f8faff" });
	add("text", { x: 24, y: 33, "font-size": 18, "font-weight": 600, fill: "#152f51" }).textContent = title;
	// The level guide is pinned to the viewport, so export it in diagram coordinates.
	levels?.forEach((level, index) => {
		if (index)
			add("line", {
				x1: 24,
				x2: width - 24,
				y1: level.top + 64,
				y2: level.top + 64,
				stroke: "#ccdcef",
				"stroke-dasharray": "4 5"
			});
		add("text", {
			x: 58,
			y: level.y + 69,
			"text-anchor": "middle",
			"font-size": 14,
			"font-weight": 600,
			fill: "#577196"
		}).textContent = "第 " + level.number + " 层";
	});
	for (const el of scene.querySelectorAll(".region")) rectangle(el, 16);
	const original = scene.querySelector<SVGSVGElement>("svg.edges,svg.rays");
	if (original) {
		const copy = original.cloneNode(true) as SVGSVGElement;
		copy.setAttribute("x", "24");
		copy.setAttribute("y", "64");
		copy.setAttribute("overflow", "visible");
		const cloned = copy.querySelectorAll("*");
		original.querySelectorAll("*").forEach((el, i) => {
			const css = getComputedStyle(el);
			for (const key of [
				"fill",
				"stroke",
				"stroke-width",
				"stroke-dasharray",
				"opacity",
				"font-size",
				"font-weight",
				"stroke-linejoin",
				"stroke-linecap",
				"marker-start",
				"marker-end"
			]) {
				const value = css.getPropertyValue(key).replace(/url\(["']?[^#)]*#([\w-]+)["']?\)/g, "url(#$1)");
				cloned[i].setAttribute(key, value);
			}
			cloned[i].removeAttribute("style");
		});
		copy.querySelectorAll(".branch-hit,.hit,.inherited-preview").forEach(el => el.remove());
		svg.appendChild(copy);
	}
	for (const el of scene.querySelectorAll(".leaf-group")) rectangle(el, 15);
	for (const connectors of scene.querySelectorAll(".class-stack>svg")) {
		const copy = connectors.cloneNode(true) as SVGSVGElement;
		for (const [k, v] of Object.entries(box(connectors))) copy.setAttribute(k, String(v));
		const css = getComputedStyle(connectors);
		for (const prop of ["stroke", "stroke-width", "stroke-dasharray", "fill"])
			copy.setAttribute(prop, css.getPropertyValue(prop));
		svg.appendChild(copy);
	}
	for (const el of scene.querySelectorAll(
		".classification-node,.vertex,.paper,.region-header b,.cross-badge,.tile,.dot,.more,.loops"
	))
		rectangle(el, 9);
	for (const el of scene.querySelectorAll(
		".class-label,.classification-node>span span,.classification-node small,.vertex span,.region-header span,.region-header b,.cross-badge,.node-text strong,.node-text small,.more,.loops"
	))
		label(el);
	for (const icon of scene.querySelectorAll(".el-icon svg")) {
		const clone = icon.cloneNode(true) as SVGSVGElement;
		for (const [k, v] of Object.entries(box(icon))) clone.setAttribute(k, String(v));
		clone.setAttribute("color", getComputedStyle(icon).color);
		svg.appendChild(clone);
	}
	const file = new Blob([new XMLSerializer().serializeToString(svg)], { type: "image/svg+xml;charset=utf-8" });
	const a = document.createElement("a");
	a.href = URL.createObjectURL(file);
	a.download = title + ".svg";
	a.click();
	setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
