import { h, ref, shallowRef, onMounted } from "vue";
import { ElMessage, ElMessageBox } from "element-plus";
import { factApi } from "../object-fact/api";
import { useObjectFactStore } from "../object-fact/store";
import type { FactCatalog, FactError } from "../object-fact/types";
import { applicableTypes, typePath, type Change, type Dimension } from "./model";

export function useDimensions() {
	const facts = useObjectFactStore();
	const catalog = shallowRef<FactCatalog>();
	const reloadKey = ref(0);
	const loading = ref(false),
		saving = ref(false),
		error = ref("");
	let generation = 0;
	async function load() {
		const request = ++generation;
		loading.value = true;
		error.value = "";
		try {
			const fresh = await factApi.catalog();
			if (request !== generation) return;
			if (!Array.isArray(fresh.classificationDimensions)) {
				error.value = "当前后端尚未启用多维分类，请更新服务后重试";
				catalog.value = undefined;
				return;
			}
			catalog.value = fresh;
			reloadKey.value++;
		} catch (e) {
			if (request === generation) error.value = (e as FactError).message;
		} finally {
			if (request === generation) loading.value = false;
		}
	}
	onMounted(load);
	async function preview(title: string, dims: Dimension[], root: string, reason: string, blocked = false, removingInheritance = false) {
		const snapshot = catalog.value;
		if (!snapshot || !dims.length) return true;
		const sections = [];
		for (const dim of dims) {
			const ids = dim.linked ? applicableTypes(dim, snapshot.types) : [dim.objectTypeRef];
			const scope = ids.filter(id => !!id && (!root || typePath(snapshot.types, id).includes(root)));
			const types = snapshot.types.filter(t => scope.includes(t.id));
			const assignments: string[] = [];
			if (scope.length && Object.keys(dim.links).length) {
				for (let page = 1; ; page++) {
					const result = await factApi.list({ type: scope.join(","), page, pageSize: 1000 });
					if (result.revision !== snapshot.revision) throw new Error("实例已更新，请刷新后重试");
					for (const n of result.items) {
						const values = dim.links[n.instanceId];
						if (values?.length)
							assignments.push(
								n.displayName +
									" (" +
									n.instanceId +
									") · " +
									values.map(id => dim.terms.find(t => t.id === id)?.name ?? id).join("、")
							);
					}
					if (page * 1000 >= result.total || !result.items.length) break;
				}
			}
			if (removingInheritance && (assignments.length || scope.length > 1)) blocked = true;
			sections.push(
				h("section", [
					h("strong", dim.name + " · " + assignments.length + " 个已归类实例"),
					h("p", types.map(t => t.name + "（" + t.instanceCount + "）").join("、")),
					...assignments.map(label => h("div", label))
				])
			);
		}
		const content = h("div", { style: "max-height:55vh; overflow:auto; overflow-wrap:anywhere" }, [
			...sections,
			h("p", { style: "margin-top:12px" }, blocked ? "请先处理相关归属和下游继承，再进行此操作。" : reason)
		]);
		try {
			if (blocked) {
				await ElMessageBox.alert(content, title + " · 存在依赖", { type: "warning", confirmButtonText: "知道了" });
				return false;
			}
			await ElMessageBox.confirm(content, title + " · 影响预览", {
				type: "warning",
				confirmButtonText: title,
				cancelButtonText: "取消"
			});
			return catalog.value === snapshot;
		} catch {
			return false;
		}
	}
	async function confirmParentChange(id: string) {
		try {
			await load();
			if (!catalog.value || error.value) throw new Error(error.value || "未能读取分类配置");
			const { types, classificationDimensions = [] } = catalog.value;
			const affected = classificationDimensions.filter(d =>
				[d.objectTypeRef, ...(d.inheritedTypeRefs ?? [])].some(type => typePath(types, type).includes(id))
			);
			return await preview("调整父类型", affected, id, "", true);
		} catch (e) {
			ElMessage.error((e as Error).message);
			return false;
		}
	}
	async function commit(change: Change) {
		if (!catalog.value || loading.value || saving.value || !facts.writable) return false;
		saving.value = true;
		try {
			const dimensions = catalog.value.classificationDimensions ?? [];
			if ((change.op === "link" || change.op === "inherit") && !change.linked) {
				const inherited = change.op === "inherit";
				const affected = dimensions.filter(d => change.ids.includes(d.id));
				if (
					!(await preview(
						inherited ? "取消继承" : "移除关联",
						affected,
						change.objectTypeRef ?? "",
						inherited ? "取消后本类型将无法填写该维度。" : "该维度将不再展示。保留原归属，重新关联后恢复。",
						!inherited && affected.some(d => d.inheritedTypeRefs?.length),
						inherited
					))
				)
					return false;
			}
			if (change.op === "configure") {
				const old = dimensions.find(d => d.id === change.id);
				if (old && (old.leaf !== change.dimension.leaf || old.multi !== change.dimension.multi)) {
					if (!(await preview("修改选择规则", [old], "", "所有适用类型将共用新规则。存在不兼容的归属时将拒绝保存。")))
						return false;
				}
			}
			if (change.op === "delete") {
				const old = dimensions.find(d => d.id === change.id);
				if (
					old &&
					!(await preview(
						"删除维度",
						[old],
						"",
						"将永久删除该维度和全部分类项。",
						!!old.inheritedTypeRefs?.length || !!Object.keys(old.links).length
					))
				)
					return false;
			}
			const result = await factApi.classify(change, facts.role, catalog.value.revision);
			catalog.value = { ...catalog.value, ...result };
			return true;
		} catch (e) {
			const failure = e as FactError;
			if (failure.code === "OF_REVISION_CONFLICT") {
				await load();
				ElMessage.warning("数据已更新，本次修改未保存。请核对最新内容后重试。");
			} else ElMessage.error(failure.message);
			return false;
		} finally {
			saving.value = false;
		}
	}
	return { catalog, loading, saving, error, load, commit, facts, reloadKey, confirmParentChange };
}
