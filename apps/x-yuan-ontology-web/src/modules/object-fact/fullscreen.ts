import { computed, inject, onBeforeUnmount, onMounted, provide, ref, type InjectionKey, type Ref } from "vue";

const overlayKey: InjectionKey<Ref<HTMLElement | undefined>> = Symbol("fact-overlay-target");

export function useFactOverlay() {
	return inject(overlayKey, ref<HTMLElement>());
}

export function useCanvasFullscreen(host: Ref<HTMLElement | undefined>, refit?: () => void) {
	let pending: number | undefined;
	function cancelRefit() {
		if (pending !== undefined) cancelAnimationFrame(pending);
		pending = undefined;
	}
	const isFullscreen = ref(false);
	const overlayTarget = computed(() => (isFullscreen.value ? host.value : undefined));
	provide(overlayKey, overlayTarget);
	function sync() {
		const active = !!host.value && document.fullscreenElement === host.value;
		if (active === isFullscreen.value) return;
		isFullscreen.value = active;
		cancelRefit();
		if (refit) {
			pending = requestAnimationFrame(() => {
				pending = undefined;
				refit();
			});
		}
	}

	async function toggleFullscreen() {
		if (!host.value) return;
		if (document.fullscreenElement === host.value) await document.exitFullscreen();
		else await host.value.requestFullscreen();
	}

	onMounted(() => {
		document.addEventListener("fullscreenchange", sync);
	});
	onBeforeUnmount(() => {
		document.removeEventListener("fullscreenchange", sync);
		cancelRefit();
		if (document.fullscreenElement === host.value) void document.exitFullscreen().catch(() => {});
	});

	return { isFullscreen, overlayTarget, toggleFullscreen };
}
