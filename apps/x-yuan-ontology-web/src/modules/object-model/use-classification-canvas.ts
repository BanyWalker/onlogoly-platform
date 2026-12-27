import { ref, nextTick, type Ref } from "vue";
import { classNodeHeight, type ClassBlock, type ClassLeaf, type Expansion } from "./classification-layout";
import type { Point } from "./topology";
interface Canvas {
	stage: Ref<HTMLElement | undefined>;
	pan: Ref<Point>;
	openTrees: Ref<Expansion>;
	zoom: Ref<number>;
	diagram: () => { forest?: ClassBlock[]; deck: number; width: number; height: number };
	moved: () => void;
	fit: () => void;
}

export function useClassificationCanvas(scene: Canvas) {
	const markedTerm = ref(""),
		openTrees = scene.openTrees;
	function clearTerm() {
		markedTerm.value = "";
	}
	function chooseTerm(node: ClassLeaf) {
		markedTerm.value = markedTerm.value === node.key ? "" : node.key;
	}
	function move(x: number, y: number, z = scene.zoom.value) {
		scene.moved();
		scene.zoom.value = z;
		scene.pan.value = { x, y };
	}
	function expandedOwners(band: ClassBlock) {
		return band.full ? openTrees.value.full : openTrees.value.dynamic;
	}
	function expandTree(band: ClassBlock) {
		const opened = expandedOwners(band);
		if (opened.has(band.id)) opened.delete(band.id);
		else opened.add(band.id);
		clearTerm();
		nextTick(() => {
			const z = scene.zoom.value,
				p = scene.pan.value;
			const updated = scene.diagram().forest?.find(g => g.id === band.id);
			if (updated && updated.h < band.h && p.y + (updated.y + updated.h) * z < 60) {
				move(p.x, 32 - updated.y * z);
			}
		});
	}
	function jumpTo(band: ClassBlock) {
		const s = scene.stage.value,
			z = scene.zoom.value,
			p = scene.pan.value;
		if (!s) return;
		const left = band.x * z + p.x;
		const x = left < 8 || left + band.w * z > s.clientWidth - 8 ? s.clientWidth / 2 - (band.x + band.w / 2) * z : p.x;
		const y = Math.max(38, (s.clientHeight - band.h * z) / 2);
		move(x, Math.min(y, 115) - band.y * z);
	}
	function locateOwner(band: ClassBlock) {
		clearTerm();
		const stage = scene.stage.value,
			z = scene.zoom.value;
		if (!stage) return;
		const px = scene.pan.value.x + band.anchor.x * z;
		move(
			px < 80 || px > stage.clientWidth - 80 ? stage.clientWidth / 2 - band.anchor.x * z : scene.pan.value.x,
			stage.clientHeight * 0.44 - band.anchor.y * z
		);
	}
	function toggleDeck() {
		const d = scene.diagram();
		if (!d.forest || !scene.stage.value) return scene.fit();
		const z = scene.zoom.value;
		if (scene.pan.value.y + d.deck * z < scene.stage.value.clientHeight * 0.4) return scene.fit();
		const top = Math.min(22 + 225 * z, scene.stage.value.clientHeight * 0.35);
		move(scene.pan.value.x, top - d.deck * z);
	}
	function locateTerm(owner: string, dim: string, term: string) {
		const group = scene.diagram().forest?.find(g => g.id === owner);
		if (!group) return;
		if (!group.nodes.some(n => n.item.dimensionId === dim && n.item.termId === term)) {
			expandedOwners(group).add(owner);
		}
		nextTick(() => {
			const diagram = scene.diagram();
			const band = diagram.forest?.find(g => g.id === owner);
			if (!band) return;
			const n = band.nodes.find(n => n.item.dimensionId === dim && n.item.termId === term);
			const s = scene.stage.value;
			if (!s) return;
			const w = s.clientWidth,
				h = s.clientHeight;
			const z = Math.min(1.5, Math.max(scene.zoom.value, Math.min(1.03, (w - 60) / band.w)), Math.max(0.58, (w - 20) / band.w));
			const x = Math.min(20, Math.max(w - 20 - diagram.width * z, w / 2 - (band.x + band.w / 2) * z));
			move(
				x,
				Math.max(h - 24 - diagram.height * z, Math.min(20, h * 0.48 - (band.y + (n ? n.y + classNodeHeight / 2 : 0)) * z)),
				z
			);
			markedTerm.value = n?.key || "";
		});
	}
	return { locateTerm, chooseTerm, clearTerm, markedTerm, expandTree, locateOwner, jumpTo, toggleDeck };
}
