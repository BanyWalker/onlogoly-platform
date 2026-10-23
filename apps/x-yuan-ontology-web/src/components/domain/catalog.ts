import { onMounted, readonly, ref } from "vue";
import { terminologyApi } from "@/modules/terminology/api";
import type { Domain } from "@/modules/terminology/types";
import { resolveDomain } from "./domain-options";

const domains = ref<Domain[]>([]),
	loading = ref(false),
	error = ref("");
let pending: Promise<void> | undefined,
	loaded = false;
async function refresh(force = false): Promise<void> {
	if (pending) return pending;
	if (loaded && !force) return;
	loading.value = true;
	pending = (async () => {
		try {
			domains.value = (await terminologyApi.domains()).items;
			loaded = true;
			error.value = "";
		} catch (cause) {
			loaded = false;
			error.value = (cause as { message?: string }).message || "领域目录加载失败";
		} finally {
			loading.value = false;
			pending = undefined;
		}
	})();
	return pending;
}
export function useDomainCatalog() {
	onMounted(() => void refresh(true));
	return {
		domains: readonly(domains),
		loading: readonly(loading),
		error: readonly(error),
		refresh,
		label: (value: string) => resolveDomain(value, domains.value)?.name || value || ""
	};
}
