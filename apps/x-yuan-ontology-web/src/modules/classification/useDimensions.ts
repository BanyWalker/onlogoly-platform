import { h, ref, shallowRef, onMounted } from "vue";
import { ElMessage, ElMessageBox } from "element-plus";
import { factApi } from "../object-fact/api";
import { useObjectFactStore } from "../object-fact/store";
import type { FactCatalog, FactError } from "../object-fact/types";
import {
	applicableTypes,
	dependentTypes,
	detachedTypes,
	directTypes,
	effectiveRoots,
	tree,
	within,
	type Change,
	type Dimension
} from "./model";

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
	async function preview(
		title: string,
		dims: Dimension[],
		root: string,
		reason: string,
		options: { blocked?: boolean; removingInheritance?: boolean; proposed?: string[]; removing?: string[] } = {}
	) {
		const { removingInheritance, proposed, removing } = options;
		let blocked = options.blocked;
		const snapshot = catalog.value;
		if (!snapshot || !dims.length) return true;
		const sections = [];
		for (const dim of dims) {
			const scope = removing
				? removing.flatMap(id => dependentTypes(dim, snapshot.types, id))
				: root
					? dependentTypes(dim, snapshot.types, root)
					: [...applicableTypes(dim, snapshot.types), ...detachedTypes(dim)];
			const inheritors = removing ? scope.filter(id => !removing.includes(id)) : [];
			if (inheritors.length) blocked = true;
			const types = snapshot.types.filter(t => scope.includes(t.id));
			const assignments: string[] = [];
			const dependencies: string[] = [];
			const dir = tree(dim);
			const parent = snapshot.types.find(t => t.id === root)?.parentTypeId;
			const limit = proposed?.length
				? proposed
				: parent && !directTypes(dim).includes(root)
					? effectiveRoots(dim, snapshot.types, parent)
					: undefined;
			const outside = (id: string) => !!limit && !within(dir.byId.get(id)!, limit);
			if (proposed)
				for (const type of types) {
					if (type.id === root) continue;
					for (const id of dim.branchRootsByType?.[type.id] ?? []) {
						if (outside(id)) dependencies.push(type.name + " · 分支 " + dir.byId.get(id)?.path);
					}
				}
			if (scope.length && Object.keys(dim.links).length) {
				for (let page = 1; ; page++) {
					const result = await factApi.list({ type: scope.join(","), page, pageSize: 1000 });
					if (result.revision !== snapshot.revision) throw new Error("实例已更新，请刷新后重试");
					for (const n of result.items) {
						const values = proposed ? dim.links[n.instanceId]?.filter(outside) : dim.links[n.instanceId];
						if (values?.length)
							assignments.push(
								(proposed ? n.objectTypeRef + " · " : "") +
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
			if (proposed && (assignments.length || dependencies.length)) blocked = true;
			sections.push(
				h("section", [
					h("strong", dim.name + " · " + assignments.length + (proposed ? " 个实例的归属将越界" : " 个已归类实例")),
					h(
						"p",
						(removing ? "解绑类型 " : "") +
							types
								.filter(t => !inheritors.includes(t.id))
								.map(t => t.name)
								.join("、")
					),
					inheritors.length
						? h(
								"p",
								"依赖继承 " +
									types
										.filter(t => inheritors.includes(t.id))
										.map(t => t.name)
										.join("、")
							)
						: null,
					...dependencies.map(label => h("div", label)),
					...assignments.map(label => h("div", label))
				])
			);
		}
		const content = h("div", { style: "max-height:55vh; overflow:auto; overflow-wrap:anywhere" }, [
			...sections,
			h(
				"p",
				{ style: "margin-top:12px" },
				blocked ? (removing ? "请先取消上述子类型对该维度的继承。" : "请先处理相关归属和下游继承，再进行此操作。") : reason
			)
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
			const { classificationDimensions = [] } = catalog.value;
			const affected = classificationDimensions.filter(d => d.inheritedTypeRefs?.includes(id));
			return await preview("调整父类型", affected, id, "", { blocked: true });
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
			if (change.op === "restrict") {
				const old = dimensions.find(d => d.id === change.id);
				if (
					!old ||
					!(await preview("调整可选分支", [old], change.objectTypeRef, "保存后，未单独设置范围的下游类型将沿用新范围。", {
						proposed: change.roots
					}))
				)
					return false;
			}
			const unlinkHint = "只解绑所选对象类型，其他类型不受影响。分类目录和已有实例归属会保留，重新关联后恢复。";
			if (change.op === "bindings" || change.op === "bind-and-restrict" || change.op === "configure-and-bind") {
				const old = dimensions.find(d => d.id === change.id);
				if (!old) return false;
				const removed = directTypes(old).filter(id => !change.objectTypeRefs.includes(id));
				const added = change.objectTypeRefs.filter(id => !directTypes(old).includes(id));
				const label = added.map(id => catalog.value?.types.find(t => t.id === id)?.name ?? id).join("、");
				const reason = added.length ? "同时关联 " + label + "。" + unlinkHint : unlinkHint;
				if (removed.length && !(await preview(added.length ? "保存变更" : "解绑对象", [old], "", reason, { removing: removed })))
					return false;
			}
			if ((change.op === "link" || change.op === "inherit") && !change.linked) {
				const inherited = change.op === "inherit";
				const affected = dimensions.filter(d => change.ids.includes(d.id));
				if (
					!(await preview(
						inherited ? "取消继承" : "解绑对象",
						affected,
						change.objectTypeRef,
						inherited ? "取消后本类型将无法填写该维度。" : unlinkHint,
						inherited ? { removingInheritance: true } : { removing: [change.objectTypeRef] }
					))
				)
					return false;
			}
			if (change.op === "configure" || change.op === "configure-and-bind") {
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
					!(await preview("删除维度", [old], "", "将永久删除该维度和全部分类项。", {
						blocked: !!old.inheritedTypeRefs?.length || !!Object.keys(old.links).length
					}))
				)
					return false;
			}
			if (
				(change.op === "configure" || change.op === "create") &&
				change.dimension.terms.some(t => t.linkedTypeRef) &&
				!catalog.value.classificationNodeStats
			) {
				ElMessage.error("请先更新服务以支持分类项关联对象类型");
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
			} else if (change.op === "bind-and-restrict" && failure.message === "不支持的分类操作") {
				ElMessage.error("请更新后端后再保存对象关联和可选分支。");
			} else if (
				(change.op === "bindings" && failure.message === "不支持的分类操作") ||
				(change.op === "create" &&
					(change.dimension.objectTypeRefs?.length ?? 0) > 1 &&
					failure.message === "关联维度时请选择适用对象") ||
				(change.op === "link" && change.linked && failure.message?.startsWith("维度已关联其他对象"))
			) {
				ElMessage.error("当前后端尚未支持多类型关联，本次修改未保存。请更新后端后重试。");
			} else ElMessage.error(failure.message);
			return false;
		} finally {
			saving.value = false;
		}
	}
	return { catalog, loading, saving, error, load, commit, facts, reloadKey, confirmParentChange };
}
