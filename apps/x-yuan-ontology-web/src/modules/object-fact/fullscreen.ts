import { computed, inject, onBeforeUnmount, onMounted, provide, ref, type InjectionKey, type Ref } from "vue";

const overlayKey: InjectionKey<Ref<HTMLElement | undefined>> = Symbol("fact-overlay-target");

export function useFactOverlay() {
	return inject(overlayKey, ref<HTMLElement>());
}

export function useCanvasFullscreen(host: Ref<HTMLElement | undefined>) {
	const isFullscreen = ref(false);
	const overlayTarget = computed(() => (isFullscreen.value ? host.value : undefined));
	provide(overlayKey, overlayTarget);
	function sync() {
		isFullscreen.value = document.fullscreenElement === host.value;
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
		if (document.fullscreenElement === host.value) void document.exitFullscreen().catch(() => {});
	});

	return { isFullscreen, overlayTarget, toggleFullscreen };
}
