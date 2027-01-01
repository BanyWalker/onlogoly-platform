<template>
	<div class="object-model-page">
		<GraphWorkbench v-show="!manualCanvas" :dimension-state="dimensionState" @manual="manualCanvas = true" @attribute="openNewAttribute" />
		<div v-if="manualCanvas" class="model-body">
			<aside class="type-browser" aria-label="类型树">
				<ElButton type="primary" plain @click="manualCanvas = false">返回图谱</ElButton>
				<strong>类型结构</strong>
				<ElTree
					:data="hierarchyTree"
					node-key="id"
					:current-node-key="store.selectedObjectId"
					default-expand-all
					:expand-on-click-node="false"
					highlight-current
					empty-text="暂无对象类型"
					@node-click="openTreeType($event.id)"
				/>
			</aside>
			<section class="canvas-panel">
				<div class="canvas-toolbar">
					<ElButton
						v-if="modelView !== 'business'"
						size="small"
						plain
						:icon="ArrowLeft"
						class="return-main-button"
						@click="returnToMainGraph"
						>返回主图</ElButton
					>
					<ElButton size="small" type="primary" plain :icon="Plus" @click="createCanvasObject">新建对象</ElButton>
					<div class="search-cluster">
						<ElInput
							v-model="store.searchText"
							clearable
							size="small"
							class="model-search"
							placeholder="搜索对象 / 标识 / 属性名…"
							@keyup.enter="focusSearchResult(searchCursor)"
						>
							<template #prefix
								><ElIcon><Search /></ElIcon
							></template>
						</ElInput>
						<template v-if="store.searchText.trim()">
							<ElPopover placement="bottom-start" trigger="click" width="320">
								<template #reference>
									<button type="button" class="search-results-trigger" :class="{ 'is-empty': !searchResults.length }">
										{{ searchResults.length ? `${searchCursor + 1}/${searchResults.length}` : "无结果" }}
									</button>
								</template>
								<div class="search-results-panel">
									<div class="search-results-header">
										<span>搜索结果</span>
										<span class="search-results-count">{{ searchResults.length }} 项</span>
									</div>
									<button
										v-for="(result, index) in searchResults"
										:key="result.id"
										type="button"
										class="search-result-item"
										:class="{ 'is-current': index === searchCursor }"
										@click="focusSearchResult(index)"
									>
										<SearchHighlight class="search-result-name" :text="result.name" :query="store.searchText" />
										<SearchHighlight class="search-result-code" :text="result.id" :query="store.searchText" />
										<SearchHighlight
											v-if="matchingIdentityNames(result.identityAttrNames).length"
											class="search-result-code"
											:text="matchingIdentityNames(result.identityAttrNames).join(' · ')"
											:query="store.searchText"
										/>
									</button>
									<div v-if="!searchResults.length" class="search-empty">未找到匹配对象，请尝试对象名称、编码或标识属性。</div>
								</div>
							</ElPopover>
							<div class="search-navigation" role="group" aria-label="切换搜索结果">
								<ElButton
									size="small"
									text
									:icon="ArrowUp"
									:disabled="!searchResults.length"
									aria-label="上一个搜索结果"
									@click="focusSearchResult(searchCursor - 1)"
								/>
								<ElButton
									size="small"
									text
									:icon="ArrowDown"
									:disabled="!searchResults.length"
									aria-label="下一个搜索结果"
									@click="focusSearchResult(searchCursor + 1)"
								/>
							</div>
						</template>
					</div>
					<span class="toolbar-spacer" />
					<ElSelect v-model="modelView" size="small" class="relation-display-select" aria-label="模型视图"
						><ElOption label="业务关系" value="business" /><ElOption label="类型继承" value="hierarchy" /><ElOption
							label="具体类型"
							value="concrete"
					/></ElSelect>
					<ElCheckbox v-if="modelView === 'business' && collapsedBusinessTypeIds.size" v-model="expandBusinessTypes" size="small"
						>展开业务子类型</ElCheckbox
					>
					<ElSelect
						v-if="modelView !== 'hierarchy'"
						v-model="relationDisplay"
						size="small"
						class="relation-display-select"
						aria-label="关系显示方式"
						title="同向2条及以上关系聚合为单端口、单线；悬停看明细，点击数量展开"
					>
						<ElOption label="聚合显示" value="auto" />
						<ElOption label="全部展开" value="expanded" />
					</ElSelect>
					<ElDropdown
						v-if="modelView !== 'hierarchy'"
						class="layout-dropdown"
						split-button
						trigger="click"
						size="small"
						:disabled="store.layoutBusy || manualLayoutBusy || layoutCalculating || modelView !== 'business'"
						title="按关系聚类排列"
						@click="handleLayoutCommand(layoutDirection)"
						@command="handleLayoutCommand"
					>
						<ElIcon><Sort /></ElIcon>自动布局
						<template #dropdown>
							<ElDropdownMenu>
								<ElDropdownItem command="horizontal">横向布局</ElDropdownItem>
								<ElDropdownItem command="vertical">纵向布局</ElDropdownItem>
							</ElDropdownMenu>
						</template>
					</ElDropdown>
					<ElButton size="small" text :icon="Refresh" :loading="store.loading" @click="refreshGraph()">刷新</ElButton>
					<div v-if="modelView === 'business'" class="layout-history-actions" role="group" aria-label="布局历史">
						<ElButton
							size="small"
							text
							:disabled="!store.layoutUndoStack.length || store.layoutBusy"
							title="撤销布局（Ctrl/Cmd+Z）"
							@click="undoLayout"
						>
							<template #icon
								><svg
									viewBox="0 0 24 24"
									fill="none"
									stroke="currentColor"
									stroke-width="1.8"
									stroke-linecap="round"
									stroke-linejoin="round"
									aria-hidden="true"
								>
									<path d="m9 4-5 5 5 5M4 9h9a6 6 0 0 1 0 12h-3" /></svg
							></template>
							撤销
						</ElButton>
						<ElButton
							size="small"
							text
							:disabled="!store.layoutRedoStack.length || store.layoutBusy"
							title="重做布局（Ctrl/Cmd+Shift+Z）"
							@click="redoLayout"
						>
							<template #icon
								><svg
									viewBox="0 0 24 24"
									fill="none"
									stroke="currentColor"
									stroke-width="1.8"
									stroke-linecap="round"
									stroke-linejoin="round"
									aria-hidden="true"
								>
									<path d="m15 4 5 5-5 5M20 9h-9a6 6 0 0 0 0 12h3" /></svg
							></template>
							重做
						</ElButton>
					</div>
					<ElButton size="small" plain :icon="Upload" :disabled="modelImportBusy || store.saving || store.layoutBusy || drawerDirty" @click="openModelImport">批量覆盖导入</ElButton>
					<input ref="modelImportInput" type="file" accept=".json,application/json" hidden @change="importModelFile" />
					<ElButton size="small" type="primary" :icon="Download" @click="exportModel">导出 JSON</ElButton>
				</div>
				<div ref="canvasHostRef" v-loading="store.loading || layoutCalculating" class="canvas-host">
					<ObjectCanvas
						v-if="modelView !== 'hierarchy'"
						:key="modelView"
						ref="canvasRef"
						:objects="canvasObjects"
						:relations="canvasRelations"
						:read-only="modelView === 'concrete'"
						:relation-display="relationDisplay"
						:domain-color-map="store.domainColorMap"
						:domain-name-map="store.domainNameMap"
						:highlighted-ids="store.highlightedIds"
						:search-text="store.searchText"
						:selected-object-ids="selectedObjectIds"
						:selected-object-id="store.selectedObjectId || undefined"
						:selected-relation-id="store.drawerVisible ? store.currentRelation?.id : undefined"
						open-selected-object-only
						@select-object="store.openObject"
						@select-relation="store.openRelation"
						@create-relation="store.startCreateRelation"
						@nodes-moved="handleNodesMoved"
						@node-drag-start="preserveBusinessLayout"
						@selection-change="handleSelectionChange"
						@zoom-change="zoomPercent = $event"
						@canvas-click="handleCanvasClick"
					/>
					<TypeHierarchyPanel
						v-else
						ref="hierarchyRef"
						:objects="store.visibleObjects"
						:selected-id="store.selectedObjectId"
						@select="store.openObject"
					/>
					<div v-if="modelView === 'concrete'" class="concrete-hint">具体类型视图包含继承关系的投影；点击关系维护原始定义。</div>
					<div v-if="selectedObjectIds.length > 1 && modelView === 'business'" class="selection-actions">
						<span class="selection-actions-label">已选 {{ selectedObjectIds.length }} 个</span>
						<ElButtonGroup>
							<ElButton size="small" text title="左对齐" @click="alignSelection('left')">左</ElButton>
							<ElButton size="small" text title="水平居中" @click="alignSelection('center')">中</ElButton>
							<ElButton size="small" text title="右对齐" @click="alignSelection('right')">右</ElButton>
							<ElButton size="small" text title="上对齐" @click="alignSelection('top')">上</ElButton>
							<ElButton size="small" text title="垂直居中" @click="alignSelection('middle')">中</ElButton>
							<ElButton size="small" text title="下对齐" @click="alignSelection('bottom')">下</ElButton>
							<ElButton
								size="small"
								text
								title="水平等距"
								:disabled="selectedObjectIds.length < 3"
								@click="alignSelection('distribute-x')"
								>横向等距</ElButton
							>
							<ElButton
								size="small"
								text
								title="垂直等距"
								:disabled="selectedObjectIds.length < 3"
								@click="alignSelection('distribute-y')"
								>纵向等距</ElButton
							>
						</ElButtonGroup>
					</div>
					<div v-if="modelView !== 'hierarchy'" class="canvas-footer">
						<div class="canvas-status-bar">
							<span v-if="layoutCalculating" role="status">正在计算布局…</span>
							<div class="domain-legend" role="list" aria-label="领域图例">
								<span v-for="domain in store.domains" :key="domain.domainId" class="domain-legend-item" role="listitem">
									<i class="domain-dot" :style="{ background: store.domainColorMap.get(domain.domainId) }" aria-hidden="true" />
									{{ domain.name }}
								</span>
							</div>
						</div>
						<div class="canvas-bottom-right">
							<div class="zoom-control" role="group" aria-label="画布缩放">
								<button type="button" class="zoom-button" aria-label="缩小" @click="canvasRef?.zoomOut()">
									<ElIcon><ZoomOut /></ElIcon>
								</button>
								<ElDropdown placement="top" trigger="click" popper-class="zoom-dropdown-popper" @command="selectZoomPreset">
									<div class="zoom-value-editor" role="combobox" tabindex="0" aria-haspopup="menu" aria-label="选择缩放比例">
										<input
											v-model="zoomInput"
											class="zoom-input"
											type="text"
											inputmode="numeric"
											aria-label="缩放比例"
											@mousedown="focusZoomInput"
											@click="focusZoomInput"
											@keydown.enter.prevent="applyZoomInput"
											@blur="applyZoomInput"
										/>
										<span class="zoom-percent-sign">%</span>
									</div>
									<template #dropdown>
										<ElDropdownMenu>
											<ElDropdownItem
												v-for="preset in zoomPresets"
												:key="preset"
												:command="preset"
												:class="{ 'is-active': preset === zoomPercent }"
												>{{ preset }}%</ElDropdownItem
											>
										</ElDropdownMenu>
									</template>
								</ElDropdown>
								<button type="button" class="zoom-button" aria-label="放大" @click="canvasRef?.zoomIn()">
									<ElIcon><ZoomIn /></ElIcon>
								</button>
							</div>
							<ElButton
								size="small"
								text
								class="fit-canvas-button"
								:icon="Aim"
								title="以可读比例定位到选中对象或核心节点"
								@click="canvasRef?.focusReadable()"
								>清晰视图</ElButton
							>
							<ElButton size="small" text title="缩放以查看所有节点" @click="fitCanvas">查看全图</ElButton>
							<ElButton size="small" text :icon="FullScreen" @click="toggleFullscreen">{{
								isFullscreen ? "退出全屏" : "全屏"
							}}</ElButton>
						</div>
					</div>
					<div v-if="store.loadError && !store.loading" class="canvas-error">
						<ElEmpty description="对象模型暂时无法加载">
							<ElButton type="primary" plain @click="refreshGraph()">重新加载</ElButton>
						</ElEmpty>
					</div>
				</div>
			</section>
		</div>

		<ElDrawer
			v-model="store.drawerVisible"
			:title="drawerTitle"
			direction="rtl"
			size="480px"
			destroy-on-close
			class="model-drawer"
			@close="store.closeDrawer"
		>
			<template #header>
				<div class="drawer-header">
					<ElButton v-if="navContext" size="small" text :icon="ArrowLeft" class="back-button" @click="goBack">{{
						navContext
					}}</ElButton>
					<span class="drawer-title-text">{{ drawerTitle }}</span>
				</div>
			</template>
			<div v-if="drawerDirty || store.saveError" class="drawer-status">
				<ElTag v-if="drawerDirty" type="warning" effect="light">有未保存修改</ElTag>
				<ElAlert v-if="store.saveError" type="error" :closable="false" show-icon class="save-error-alert">
					<template #title>保存失败 · {{ store.saveError.code }}</template>
					<div class="save-error-body">
						<span>{{ store.saveError.message }}</span>
						<span v-if="store.saveError.details?.length" class="save-error-details"
							>字段：{{ store.saveError.details.map(item => item.field).join("、") }}</span
						>
						<ElButton v-if="store.saveError.retryable" size="small" text type="primary" @click="saveDrawer">重试</ElButton>
					</div>
				</ElAlert>
			</div>
			<template v-if="store.drawerMode === 'object' || store.drawerMode === 'create-object'">
				<ElTabs v-model="activeTab" class="model-tabs">
					<ElTabPane label="概要" name="overview">
						<OverviewTab
							ref="overviewRef"
							v-model="objectDraft"
							:mode="store.drawerMode === 'create-object' ? 'create' : 'edit'"
							:domains="store.domains"
							:categories="objectCategories"
							:objects="editorObjects"
							:attributes="[...inheritedAttributes, ...(objectDetailDraft?.attributes ?? [])]"
							:ancestor-ids="store.currentObject?.effective?.ancestorIds ?? []"
							:relations="store.relations"
							:revision="store.currentObject?.revision ?? 1"
							:completeness="store.currentObject?.completeness ?? 'draft'"
						/>
					</ElTabPane>
					<ElTabPane label="属性" name="attributes" :disabled="store.drawerMode === 'create-object'">
						<div v-for="attribute in inheritedAttributes" :key="attribute.id" class="inherited-member">
							<strong>{{ attribute.name }}</strong> · {{ attribute.dataType
							}}<ElTag size="small" type="info">继承 · {{ typeName(attribute.originTypeId) }}</ElTag>
							<ElButton text type="primary" size="small" @click="store.openObject(attribute.originTypeId!)"
								>到父类型维护</ElButton
							>
						</div>
						<AttributesEditor
							v-if="objectDetailDraft"
							ref="attributesRef"
							:object="objectDetailDraft"
							:objects="editorObjects"
							:relations="store.relations"
						/>
					</ElTabPane>
					<ElTabPane label="关系" name="object-relations" :disabled="store.drawerMode === 'create-object'">
						<div v-for="relation in inheritedRelations" :key="relation.id" class="inherited-member">
							<strong>{{ relation.name }}</strong
							><ElTag size="small" type="info">继承关系</ElTag
							><ElButton text type="primary" @click="openRelationFromObject(relation.id)">查看定义</ElButton>
						</div>
						<RelationList
							v-if="store.currentObject"
							:object-id="store.currentObject.id"
							:relations="store.relations"
							@open="openRelationFromObject"
						/>
					</ElTabPane>
					<ElTabPane v-if="store.currentObject && store.drawerMode === 'object'" label="指标" name="metrics">
						<MetricSlot v-if="activeTab === 'metrics'" :type-id="store.currentObject.id" />
						<p v-if="activeTab === 'metrics'" class="metric-tab-hint">指标在此单独保存，关闭抽屉后仍然保留。</p>
					</ElTabPane>
					<ElTabPane label="分类" name="classifications" :disabled="store.drawerMode === 'create-object'">
						<p v-if="drawerDirty">请先保存或撤销对象修改，再配置分类维度。</p>
						<ObjectDimensions
							v-else-if="store.currentObject"
							:key="store.currentObject.id + ':' + dimensionState.reloadKey.value"
							:object-type-ref="store.currentObject.id"
							:state="dimensionState"
						/>
					</ElTabPane>
					<ElTabPane label="动作" name="actions" :disabled="store.drawerMode === 'create-object'">
						<ActionsEditor
							v-if="objectDetailDraft"
							v-model="objectActions"
							:services="actionServices"
							:loading="actionServicesLoading"
						/>
					</ElTabPane>
					<ElTabPane label="状态机" name="state-machines" :disabled="store.drawerMode === 'create-object'">
						<p style="margin: 16px 0; line-height: 1.8">从当前对象的单值枚举属性配置状态维度与合法转换。</p>
						<p v-if="drawerDirty">请先保存或撤销当前对象的修改，再配置状态机。</p>
						<RouterLink
							v-else-if="store.currentObject"
							:to="{ path: '/event-modeling', query: { objectType: store.currentObject.id } }"
							>配置当前对象的状态机 →</RouterLink
						>
					</ElTabPane>
				</ElTabs>
			</template>
			<RelationEditor
				v-else
				ref="relationEditorRef"
				:relation="relationDraft"
				:objects="editorObjects"
				:creating="store.drawerMode === 'create-relation'"
			/>
			<template #footer>
				<div class="drawer-footer">
					<ElButton
						v-if="(store.drawerMode === 'object' && activeTab === 'overview') || store.drawerMode === 'relation'"
						type="danger"
						plain
						:loading="deletionLoading"
						:disabled="drawerDirty"
						@click="previewDeletion"
						>{{ store.drawerMode === "relation" ? "删除关系" : "删除 / 废弃" }}</ElButton
					>
					<span class="footer-spacer" />
					<ElButton v-if="drawerDirty" text :disabled="store.saving" @click="resetDrafts">撤销修改</ElButton>
					<ElButton @click="store.closeDrawer">关闭</ElButton>
					<ElButton type="primary" :loading="store.saving" :disabled="!drawerDirty" @click="saveDrawer">保存</ElButton>
				</div>
			</template>
		</ElDrawer>
		<ElDialog v-model="deletionVisible" title="删除影响预览" width="560px" destroy-on-close>
			<template v-if="deletion">
				<ElAlert
					:type="deletion.blockers.length ? 'warning' : 'info'"
					:closable="false"
					:title="
						deletion.blockers.length
							? '存在引用，请先明确处理后再操作。不会级联删除。'
							: '未发现引用。提交时将重新检查；历史修订保留。'
					"
				/>
				<ElTable :data="deletion.blockers" empty-text="没有阻断引用" max-height="320"
					><ElTableColumn prop="kind" label="引用类型" width="110"
						><template #default="{ row }">{{ referenceKind(row.kind) }}</template></ElTableColumn
					><ElTableColumn prop="name" label="名称" show-overflow-tooltip /><ElTableColumn
						prop="id"
						label="标识"
						show-overflow-tooltip
				/></ElTable>
			</template>
			<template #footer
				><ElButton @click="deletionVisible = false">取消</ElButton
				><ElButton
					v-if="deletionKind === 'object'"
					:disabled="!deletion?.canDeprecate"
					:loading="deletionLoading"
					@click="applyDeletion(false)"
					>废弃并隐藏</ElButton
				><ElButton type="danger" :disabled="!deletion?.canDelete" :loading="deletionLoading" @click="applyDeletion(true)">{{
					deletionKind === "object" ? "删除草稿类型" : "确认删除关系"
				}}</ElButton></template
			>
		</ElDialog>
	</div>
</template>

<script setup lang="ts">
import MetricSlot from "@/modules/metrics/MetricSlot.vue";
import { ElMessage, ElMessageBox } from "element-plus";
import {
	Aim,
	ArrowDown,
	ArrowLeft,
	ArrowUp,
	Download,
	FullScreen,
	Plus,
	Refresh,
	Search,
	Sort,
	Upload,
	ZoomIn,
	ZoomOut
} from "@element-plus/icons-vue";
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from "vue";

import { objectModelApi } from "./api";
import { newRelationBounds } from "./types";
import { alignedPositions, NODE_HEIGHT, NODE_WIDTH, type AlignAction, type LayoutDirection, type Positions } from "./canvas-layout";
import { layoutEngine, layoutSignature } from "./layout-engine";
import type { RelationDisplayMode } from "./canvas-relations";
import AttributesEditor from "./components/tabs/AttributesEditor.vue";
import ActionsEditor from "./components/tabs/ActionsEditor.vue";
import ObjectDimensions from "@/modules/classification/ObjectDimensions.vue";
import { useDimensions } from "@/modules/classification/useDimensions";
import GraphWorkbench from "./components/GraphWorkbench.vue";
import { serializeModel } from "./graph-export";
import ObjectCanvas from "./components/ObjectCanvas.vue";
import OverviewTab, { type OverviewDraft } from "./components/tabs/OverviewTab.vue";
import RelationEditor from "./components/tabs/RelationEditor.vue";
import TypeHierarchyPanel from "./components/TypeHierarchyPanel.vue";
import { concreteRelations, isSubtype, typeTree } from "./type-hierarchy";
import RelationList from "./components/tabs/RelationList.vue";
import { useObjectModelStore } from "./store";
import SearchHighlight from "./components/SearchHighlight.vue";
import { apiServiceApi } from "../service-integration/api";
import { mcpApi } from "../service-integration/mcp-api";
import type { ApiService } from "../service-integration/types";
import type { McpServer } from "../service-integration/mcp-types";
import type {
	ActionServiceOption,
	ActionServiceType,
	ObjectAction,
	ObjectTypeDetail,
	RelationDetail,
	DeletionPreview
} from "./types";

const store = useObjectModelStore();
const modelImportInput = ref<HTMLInputElement>();
const modelImportBusy = ref(false);
const canvasRef = ref<InstanceType<typeof ObjectCanvas>>();
const canvasHostRef = ref<HTMLElement>();
const hierarchyRef = ref<InstanceType<typeof TypeHierarchyPanel>>();
const overviewRef = ref<InstanceType<typeof OverviewTab>>();
const attributesRef = ref<InstanceType<typeof AttributesEditor>>();
const relationEditorRef = ref<InstanceType<typeof RelationEditor>>();
const activeTab = ref("overview");
const manualCanvas = ref(false);
function createCanvasObject() {
	const selected = store.visibleObjects.find(object => object.id === store.selectedObjectId);
	store.startCreateObject(selected ? (selected.packageId ?? "") : store.defaultPackageId);
}
const objectCategories = computed(() => {
	const owner = store.drawerMode === "create-object" ? store.newPackageId : store.currentObject?.packageId;
	return store.packages.find(p => p.id === owner)?.categories ?? [];
});
const editorObjects = computed(() => {
	const creating = store.drawerMode.startsWith("create");
	const id = creating ? store.newPackageId : (store.currentObject?.packageId ?? store.currentRelation?.packageId ?? "");
	return store.visibleObjects.filter(o => (o.packageId ?? "") === id);
});
async function openNewAttribute(id: string) {
	await store.openObject(id);
	if (store.currentObject?.id !== id) return;
	activeTab.value = "attributes";
	await nextTick();
	attributesRef.value?.addAttribute();
}
function overviewFor(object?: ObjectTypeDetail | null): OverviewDraft {
	return {
		id: object?.id ?? "",
		name: object?.name ?? "",
		definition: object?.definition ?? "",
		domainId: object?.domainId ?? "",
		categoryIds: [...(object?.categoryIds ?? [])],
		isAbstract: object?.isAbstract ?? false,
		parentTypeId: object?.parentTypeId ?? "",
		lifecycle: object?.lifecycle ?? "ACTIVE"
	};
}
const dimensionState = useDimensions();
watch(() => store.modelVersion, (_, old) => { if (old) void dimensionState.load(); });
const objectDraft = reactive<OverviewDraft>(overviewFor());
const modelView = ref<"business" | "hierarchy" | "concrete">("business");
const expandBusinessTypes = ref(false);
const collapsedBusinessTypeIds = computed(() => {
	const families = new Set(
		store.objects
			.filter(
				type =>
					type.isAbstract &&
					!type.parentTypeId &&
					!store.objects.some(child => child.parentTypeId === type.id && child.isAbstract) &&
					store.visibleRelations.some(relation => isSubtype(store.objects, relation.sourceType, type.id))
			)
			.map(type => type.id)
	);
	return new Set(
		store.visibleObjects
			.filter(type => {
				// A subtype with its own business links must remain in the main
				// graph; collapsing it would hide the company anchor or its peers.
				if (store.visibleRelations.some(relation => relation.sourceType === type.id || [relation.targetType].flat().includes(type.id))) return false;
				const visited = new Set<string>();
				for (
					let parent = type.parentTypeId;
					parent && !visited.has(parent);
					parent = store.objects.find(item => item.id === parent)?.parentTypeId
				) {
					if (families.has(parent)) return true;
					visited.add(parent);
				}
				return false;
			})
			.map(type => type.id)
	);
});
const hierarchyTree = computed(() => typeTree(store.visibleObjects));
const concretePositions = ref<Positions>({});
const canvasObjects = computed(() => {
	if (modelView.value === "business" && !expandBusinessTypes.value)
		return store.visibleObjects.filter(type => !collapsedBusinessTypeIds.value.has(type.id));
	if (modelView.value !== "concrete") return store.visibleObjects;
	const objects = store.visibleObjects.filter(type => !type.isAbstract);
	return objects.map(object => ({ ...object, layout: concretePositions.value[object.id] ?? object.layout }));
});
const canvasRelations = computed(() => {
	if (modelView.value === "concrete") return concreteRelations(store.visibleObjects, store.visibleRelations);
	const visible = new Set(canvasObjects.value.map(type => type.id));
	return store.visibleRelations.filter(
		relation =>
			visible.has(relation.sourceType) &&
			(Array.isArray(relation.targetType) ? relation.targetType : [relation.targetType]).some(target => visible.has(target))
	);
});
function openTreeType(id: string) {
	if (!canvasObjects.value.some(type => type.id === id)) modelView.value = "hierarchy";
	if (modelView.value === "hierarchy") void hierarchyRef.value?.focusType(id);
	else {
		selectedObjectIds.value = [id];
		void nextTick(() => canvasRef.value?.focusReadable([id]));
	}
	void store.openObject(id);
}
async function returnToMainGraph() {
	modelView.value = "business";
	expandBusinessTypes.value = false;
	let id = store.selectedObjectId;
	const visited = new Set<string>();
	while (id && !canvasObjects.value.some(type => type.id === id) && !visited.has(id)) {
		visited.add(id);
		id = store.objects.find(type => type.id === id)?.parentTypeId ?? "";
	}
	if (id) {
		store.selectedObjectId = id;
		selectedObjectIds.value = [id];
	}
	await nextTick();
	canvasRef.value?.focusReadable(id ? [id] : undefined);
}
const inheritedAttributes = computed(() => store.currentObject?.effective?.attributes.filter(item => item.inherited) ?? []);
const inheritedRelations = computed(() => store.currentObject?.effective?.relations.filter(item => item.inherited) ?? []);
function typeName(id?: string) {
	return store.objects.find(type => type.id === id)?.name ?? id;
}
const relationDraft = reactive<Partial<RelationDetail>>({});
const objectDetailDraft = ref<ObjectTypeDetail | null>(null);
const actionServices = ref<Record<ActionServiceType, ActionServiceOption[]>>({ API: [], MCP: [], FUNCTION: [] });
const actionServicesLoading = ref(false);
const selectedObjectIds = ref<string[]>([]);
const layoutDirection = ref<LayoutDirection>("horizontal");
const relationDisplay = ref<RelationDisplayMode>("auto");
const zoomPercent = ref(100);
const zoomInput = ref("100");
const zoomPresets = [50, 75, 100, 125, 150, 200];
const isFullscreen = ref(false);
const searchCursor = ref(0);
const manualLayoutBusy = ref(false);
const layoutCalculating = ref(false);
let layoutGeneration = 0;
let disposed = false;
let initialLayoutHandled = false;
function cancelPendingLayout() {
	layoutGeneration++;
	manualLayoutBusy.value = false;
	layoutCalculating.value = false;
}
function preserveBusinessLayout() {
	cancelPendingLayout();
	if (modelView.value === "business" && canvasObjects.value.length)
		arrangedTopology = layoutSignature(canvasObjects.value, canvasRelations.value, "horizontal");
}
function positionSignature(objects: typeof store.objects) {
	return JSON.stringify(objects.map(object => [object.id, object.layout.x, object.layout.y]));
}

let arrangedTopology = "";
let concreteGeneration = 0;
function needsInitialLayout(objects: typeof store.objects) {
	for (const object of objects) {
		if (!Number.isFinite(object.layout.x) || !Number.isFinite(object.layout.y)) return true;
	}
	for (let index = 0; index < objects.length; index++) {
		for (let otherIndex = index + 1; otherIndex < objects.length; otherIndex++) {
			const a = objects[index]!.layout;
			const b = objects[otherIndex]!.layout;
			if (Math.abs(a.x - b.x) < NODE_WIDTH && Math.abs(a.y - b.y) < NODE_HEIGHT) return true;
		}
	}
	return false;
}
watch(
	() => manualCanvas.value && modelView.value === "business" && canvasObjects.value.length
		? layoutSignature(canvasObjects.value, canvasRelations.value, "horizontal") : "",
	async signature => {
		cancelPendingLayout();
		if (!signature || signature === arrangedTopology) return;
		const isInitialLayout = !initialLayoutHandled;
		initialLayoutHandled = true;
		if (isInitialLayout && !needsInitialLayout(canvasObjects.value)) {
			arrangedTopology = signature;
			return;
		}
		const generation = layoutGeneration;
		const before = positionSignature(canvasObjects.value);
		layoutCalculating.value = true;
		try {
			const positions = await layoutEngine.layout(canvasObjects.value, canvasRelations.value, layoutDirection.value);
			if (disposed || generation !== layoutGeneration || modelView.value !== "business" || before !== positionSignature(canvasObjects.value)) return;
			// Automatic layout and manual dragging share one source of truth:
			// persist the resulting coordinates through the store before showing
			// the finished layout. A user drag can queue behind this write and
			// become the final coordinate set.
			if (!(await store.saveNodePositions(positions, { recordHistory: false }))) return;
			if (disposed || generation !== layoutGeneration || modelView.value !== "business") return;
			arrangedTopology = signature;
			store.layoutUndoStack = [];
			store.layoutRedoStack = [];
			await nextTick();
			if (generation === layoutGeneration) canvasRef.value?.showDefaultView();
		} catch (error) { console.error("自动布局失败", error); }
		finally { if (generation === layoutGeneration) layoutCalculating.value = false; }
	},
	{ immediate: true }
);
watch(
	() => manualCanvas.value && modelView.value === "concrete" ? layoutSignature(store.visibleObjects.filter(object => !object.isAbstract), concreteRelations(store.visibleObjects, store.visibleRelations), "horizontal") : "",
	async signature => {
		const request = ++concreteGeneration;
		concretePositions.value = {};
		if (!signature) return;
		const generation = layoutGeneration;
		layoutCalculating.value = true;
		try {
			const positions = await layoutEngine.layout(store.visibleObjects.filter(object => !object.isAbstract), concreteRelations(store.visibleObjects, store.visibleRelations), "horizontal");
			if (!disposed && request === concreteGeneration && generation === layoutGeneration && modelView.value === "concrete") concretePositions.value = positions;
		} catch (error) { console.error("具体类型布局失败", error); }
		finally { if (request === concreteGeneration && generation === layoutGeneration) layoutCalculating.value = false; }
	},
	{ immediate: true }
);

const objectActions = computed<ObjectAction[]>({
	get: () => objectDetailDraft.value?.actions ?? [],
	set: value => {
		if (objectDetailDraft.value) objectDetailDraft.value.actions = value;
	}
});

const searchResults = computed(() => {
	const keyword = store.searchText.trim().toLowerCase();
	if (!keyword) return [];
	return store.visibleObjects.filter(
		object =>
			object.name.toLowerCase().includes(keyword) ||
			object.id.toLowerCase().includes(keyword) ||
			object.identityAttrNames.some(name => name.toLowerCase().includes(keyword))
	);
});

function matchingIdentityNames(names: string[]) {
	return names.filter(name => name.toLowerCase().includes(store.searchText.trim().toLowerCase()));
}

// 关系浮窗内记录"来自哪个对象"，用于返回
const relationReturnObjectId = ref<string | null>(null);

const navContext = computed(() => {
	if (store.drawerMode === "relation" && relationReturnObjectId.value) {
		const source = store.objects.find(object => object.id === relationReturnObjectId.value);
		return source ? `返回 ${source.name}` : "返回对象";
	}
	return "";
});

const drawerTitle = computed(() => {
	if (store.drawerMode.includes("relation")) {
		return store.drawerMode === "create-relation" ? "新建业务关系" : `关系配置 · ${store.currentRelation?.name ?? ""}`;
	}
	if (store.drawerMode === "create-object") {
		return "新建对象类型";
	}
	return store.currentObject?.name || "对象配置";
});

function clone<T>(value: T): T {
	return JSON.parse(JSON.stringify(value)) as T;
}

function stable(value: unknown): string {
	if (Array.isArray(value)) return `[${value.map(item => stable(item)).join(",")}]`;
	if (value && typeof value === "object") {
		return `{${Object.keys(value as Record<string, unknown>)
			.sort()
			.map(key => `${JSON.stringify(key)}:${stable((value as Record<string, unknown>)[key])}`)
			.join(",")}}`;
	}
	return JSON.stringify(value);
}

const drawerDirty = computed(() => {
	if (store.drawerMode === "create-object" || store.drawerMode === "create-relation") return true;
	if (store.drawerMode === "object" && store.currentObject && objectDetailDraft.value) {
		return (
			stable({
				overview: objectDraft,
				attributes: objectDetailDraft.value.attributes,
				identitySpec: objectDetailDraft.value.identitySpec,
				actions: objectDetailDraft.value.actions ?? []
			}) !==
			stable({
				overview: overviewFor(store.currentObject),
				attributes: store.currentObject.attributes,
				identitySpec: store.currentObject.identitySpec,
				actions: store.currentObject.actions ?? []
			})
		);
	}
	if (store.drawerMode === "relation" && store.currentRelation) {
		return stable(relationDraft) !== stable(store.currentRelation);
	}
	return false;
});

watch(
	() => store.currentObject,
	object => {
		if (object) {
			Object.assign(objectDraft, overviewFor(object));
			objectDetailDraft.value = clone(object);
		} else {
			Object.assign(objectDraft, overviewFor());
			objectDetailDraft.value = null;
		}
	},
	{ immediate: true }
);
watch(
	() => store.currentRelation,
	relation => {
		for (const key of Object.keys(relationDraft)) delete relationDraft[key as keyof typeof relationDraft];
		Object.assign(relationDraft, clone(relation ?? {}));
	}
);
watch(
	() => store.drawerVisible ? store.drawerMode : null,
	mode => {
		if (!mode) return;
		activeTab.value = "overview";
		if (mode === "create-object") Object.assign(objectDraft, overviewFor());
		if (mode !== "relation") {
			relationReturnObjectId.value = null;
		}
		if (mode === "create-relation") {
			const source = store.pendingRelationSource || "";
			Object.assign(relationDraft, {
				id: undefined,
				name: "",
				definition: "",
				sourceType: source,
				targetType: store.pendingRelationTarget || "",
				...newRelationBounds(),
				compositionKind: "Association",
				revision: 1
			});
		}
	}
);

onMounted(() => {
	void refreshGraph().then(async () => {
		const query = new URLSearchParams(location.search);
		const key = query.get("metricType");
		if (!key) return;
		if (query.get("kind") === "relation") {
			await store.openRelation(key);
			await nextTick();
			relationEditorRef.value?.showMetrics();
		} else {
			await store.openObject(key);
			await nextTick();
			activeTab.value = "metrics";
		}
	});
	void loadActionServices();
	window.addEventListener("keydown", handleKeydown);
	window.addEventListener("focus", refreshVisibleGraph);
	document.addEventListener("visibilitychange", refreshVisibleGraph);
	document.addEventListener("fullscreenchange", handleFullscreenChange);
});

let refreshingGraph = false;
async function refreshGraph(background = false) {
	if (refreshingGraph || (background && (store.loading || store.saving || store.layoutBusy || store.drawerVisible))) return;
	refreshingGraph = true;
	const previousPositions = JSON.stringify(store.objects.map(object => [object.id, object.layout]));
	try {
		await store.loadGraph({ background });
		const positionsChanged = previousPositions !== JSON.stringify(store.objects.map(object => [object.id, object.layout]));
		if (positionsChanged && !store.loadError) {
			await nextTick();
			canvasRef.value?.showDefaultView();
		}
	} finally {
		refreshingGraph = false;
	}
}

function refreshVisibleGraph() {
	if (document.visibilityState === "visible") void refreshGraph(true);
}

async function loadActionServices() {
	actionServicesLoading.value = true;
	const [apiResult, mcpResult] = await Promise.allSettled([apiServiceApi.list(), mcpApi.list()]);
	const apiServices = apiResult.status === "fulfilled" ? apiResult.value : [];
	const mcpServices = mcpResult.status === "fulfilled" ? mcpResult.value : [];
	actionServices.value = {
		API: apiServices.map(toApiActionService),
		MCP: mcpServices.map(toMcpActionService),
		FUNCTION: []
	};
	actionServicesLoading.value = false;
}

function toApiActionService(service: ApiService): ActionServiceOption {
	return {
		id: service.id,
		name: service.name,
		type: "API",
		description: service.definition,
		detail: service.baseUrl
	};
}

function toMcpActionService(service: McpServer): ActionServiceOption {
	return {
		id: service.id,
		name: service.name,
		type: "MCP",
		description: service.definition,
		detail: service.endpointUrl
	};
}

onBeforeUnmount(() => {
	disposed = true;
	cancelPendingLayout();
	window.removeEventListener("keydown", handleKeydown);
	window.removeEventListener("focus", refreshVisibleGraph);
	document.removeEventListener("visibilitychange", refreshVisibleGraph);
	document.removeEventListener("fullscreenchange", handleFullscreenChange);
});

watch(
	() => store.searchText,
	() => {
		searchCursor.value = 0;
	}
);
watch(zoomPercent, value => {
	zoomInput.value = String(value);
});
watch(
	() => searchResults.value.length,
	count => {
		if (!count) searchCursor.value = 0;
		else searchCursor.value = Math.min(searchCursor.value, count - 1);
	}
);

function fitCanvas() {
	canvasRef.value?.zoomToFit();
}

function applyZoomInput() {
	const parsed = Number.parseInt(zoomInput.value.replace(/[^0-9]/g, ""), 10);
	if (!Number.isFinite(parsed)) {
		zoomInput.value = String(zoomPercent.value);
		return;
	}
	const value = Math.min(300, Math.max(25, parsed));
	canvasRef.value?.setZoomPercent(value);
}

function focusZoomInput(event: MouseEvent) {
	(event.currentTarget as HTMLInputElement | null)?.focus();
}

function selectZoomPreset(value: number | string) {
	const parsed = Number(value);
	if (Number.isFinite(parsed)) canvasRef.value?.setZoomPercent(parsed);
}

function handleSelectionChange(ids: string[]) {
	selectedObjectIds.value = [...new Set(ids)];
	const selectedId = selectedObjectIds.value.length === 1 ? selectedObjectIds.value[0]! : "";
	if (store.selectedObjectId !== selectedId) {
		store.closeDrawer();
		store.selectedObjectId = selectedId;
	}
}

function handleCanvasClick() {
	selectedObjectIds.value = [];
	store.selectedObjectId = "";
	store.closeDrawer();
}

function handleNodesMoved(positions: Positions) {
	if (modelView.value !== "business") return;
	void store.saveNodePositions(positions);
}

function focusSearchResult(index: number) {
	if (!searchResults.value.length) return;
	const count = searchResults.value.length;
	searchCursor.value = (index + count) % count;
	const result = searchResults.value[searchCursor.value];
	if (!result) return;
	if (modelView.value === "hierarchy" || !canvasObjects.value.some(type => type.id === result.id)) {
		modelView.value = "hierarchy";
		openTreeType(result.id);
		return;
	}
	store.selectedObjectId = result.id;
	selectedObjectIds.value = [result.id];
	canvasRef.value?.centerOn(result.id);
}

async function handleLayoutCommand(direction: LayoutDirection) {
	if (store.layoutBusy || manualLayoutBusy.value || layoutCalculating.value || modelView.value !== "business") return;
	preserveBusinessLayout();
	const generation = layoutGeneration;
	manualLayoutBusy.value = true;
	const selected =
		selectedObjectIds.value.length > 1
			? canvasObjects.value.filter(object => selectedObjectIds.value.includes(object.id))
			: canvasObjects.value;
	const selectedIds = new Set(selected.map(object => object.id));
	const relations = canvasRelations.value.filter(relation => {
		const targets = Array.isArray(relation.targetType) ? relation.targetType : [relation.targetType];
		return selectedIds.has(relation.sourceType) && targets.some(target => selectedIds.has(target));
	});
	const before = positionSignature(selected);
	const selectionBefore = JSON.stringify(selectedObjectIds.value);
	const topologyBefore = layoutSignature(selected, relations, direction);
	let positions: Positions;
	try { positions = await layoutEngine.layout(selected, relations, direction); }
	catch (error) { console.error("布局计算失败", error); manualLayoutBusy.value = false; return; }
	if (generation !== layoutGeneration || disposed) return;
	manualLayoutBusy.value = false;
	if (modelView.value !== "business" || before !== positionSignature(selected) || selectionBefore !== JSON.stringify(selectedObjectIds.value) || topologyBefore !== layoutSignature(selected, relations, direction)) return;
	if (!Object.keys(positions).length) return;
	if (await store.saveNodePositions(positions)) {
		layoutDirection.value = direction;
		await nextTick();
		if (selectedObjectIds.value.length > 1) canvasRef.value?.focusReadable(selectedObjectIds.value);
		else canvasRef.value?.showDefaultView();
	}
}

async function alignSelection(action: AlignAction) {
	if (selectedObjectIds.value.length < 2) return;
	preserveBusinessLayout();
	const selected = store.visibleObjects.filter(object => selectedObjectIds.value.includes(object.id));
	const positions: Positions = Object.fromEntries(selected.map(object => [object.id, { ...object.layout }]));
	const next = alignedPositions(positions, action);
	if (!Object.keys(next).length) return;
	await store.saveNodePositions(next);
}

function undoLayout() {
	if (modelView.value !== "business") return;
	preserveBusinessLayout();
	void store.undoLayout();
}

function redoLayout() {
	if (modelView.value !== "business") return;
	preserveBusinessLayout();
	void store.redoLayout();
}

function handleKeydown(event: KeyboardEvent) {
	if (!manualCanvas.value || store.drawerVisible) return;
	const target = event.target as HTMLElement | null;
	const editing = !!target && ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName);
	if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z" && !editing) {
		event.preventDefault();
		if (event.shiftKey) redoLayout();
		else undoLayout();
	} else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "y" && !editing) {
		event.preventDefault();
		redoLayout();
	} else if (event.key === "Escape") {
		selectedObjectIds.value = [];
	}
}

async function toggleFullscreen() {
	if (!canvasHostRef.value) return;
	if (document.fullscreenElement) await document.exitFullscreen();
	else await canvasHostRef.value.requestFullscreen();
}

function handleFullscreenChange() {
	isFullscreen.value = document.fullscreenElement === canvasHostRef.value;
}

function resetDrafts() {
	if (store.drawerMode === "object" && store.currentObject) {
		Object.assign(objectDraft, overviewFor(store.currentObject));
		objectDetailDraft.value = clone(store.currentObject);
	} else if (store.drawerMode === "relation" && store.currentRelation) {
		for (const key of Object.keys(relationDraft)) delete relationDraft[key as keyof typeof relationDraft];
		Object.assign(relationDraft, clone(store.currentRelation));
	} else if (store.drawerMode === "create-object") {
		Object.assign(objectDraft, overviewFor());
	} else if (store.drawerMode === "create-relation") {
		const source = store.pendingRelationSource || "";
		Object.assign(relationDraft, {
			id: undefined,
			name: "",
			definition: "",
			sourceType: source,
			targetType: store.pendingRelationTarget || "",
			...newRelationBounds(),
			compositionKind: "Association",
			revision: 1
		});
	}
	ElMessage.info("已撤销未保存修改");
}

function openRelationFromObject(relationId: string) {
	relationReturnObjectId.value = store.currentObject?.id ?? null;
	store.openRelation(relationId);
}

function goBack() {
	if (relationReturnObjectId.value) {
		const target = relationReturnObjectId.value;
		relationReturnObjectId.value = null;
		void store.openObject(target);
	}
}

async function saveDrawer() {
	try {
		if (store.drawerMode === "object" || store.drawerMode === "create-object") {
			const error = overviewRef.value?.validate();
			if (error) {
				ElMessage.warning(error);
				activeTab.value = "overview";
				return;
			}
			const attributeError = attributesRef.value?.validate();
			if (attributeError) {
				ElMessage.warning(attributeError);
				activeTab.value = "attributes";
				return;
			}
			if (store.currentObject && store.drawerMode === "object" && (store.currentObject.parentTypeId ?? "") !== (objectDraft.parentTypeId ?? "")) {
				if (!(await dimensionState.confirmParentChange(store.currentObject.id))) return;
			}
			await store.saveObject(
				{
					...objectDraft,
					...(objectDetailDraft.value
						? {
								attributes: objectDetailDraft.value.attributes,
								identitySpec: objectDetailDraft.value.identitySpec,
								actions: objectDetailDraft.value.actions ?? []
							}
						: {})
				},
				activeTab.value === "actions" ? "动作关联成功" : "保存成功"
			);
		} else {
			const error = relationEditorRef.value?.validate();
			if (error) {
				ElMessage.warning(error);
				return;
			}
			await store.saveRelation({ ...relationDraft });
		}
	} catch {
		/* API 已显示可定位错误 */
	}
}

const deletion = ref<DeletionPreview>();
const deletionVisible = ref(false);
const deletionLoading = ref(false);
const deletionKind = ref<"object" | "relation">("object");
function referenceKind(kind: string) {
	return (
		(
			{
				subtype: "子类型",
				attribute: "引用属性",
				relation: "业务关系",
				facts: "事实实例",
				"fact-history": "事实历史",
				rule: "规则定义",
				event: "事件与状态",
				integration: "服务映射",
				scenario: "场景定义"
			} as Record<string, string>
		)[kind] ?? kind
	);
}
async function previewDeletion() {
	deletionKind.value = store.drawerMode === "relation" ? "relation" : "object";
	const id = deletionKind.value === "object" ? store.currentObject?.id : store.currentRelation?.id;
	if (!id) return;
	deletionLoading.value = true;
	try {
		deletion.value = await objectModelApi.deletionPreview(deletionKind.value, id);
		deletionVisible.value = true;
	} catch (error) {
		ElMessage.error((error as { message: string }).message);
	} finally {
		deletionLoading.value = false;
	}
}
async function applyDeletion(remove: boolean) {
	if (!deletion.value) return;
	deletionLoading.value = true;
	try {
		if (deletionKind.value === "relation") await objectModelApi.deleteRelation(deletion.value.id, deletion.value.revision);
		else if (remove) await objectModelApi.deleteDraftObject(deletion.value.id, deletion.value.revision);
		else await objectModelApi.deprecateObjectType(deletion.value.id, deletion.value.revision);
		deletionVisible.value = false;
		store.closeDrawer();
		await store.loadGraph();
		ElMessage.success("操作成功，历史修订已保留");
	} catch (error) {
		ElMessage.error((error as { message: string }).message);
		await previewDeletion();
	} finally {
		deletionLoading.value = false;
	}
}

async function exportModel() {
	try {
		const model = await objectModelApi.fetchExport();
		const blob = new Blob([serializeModel(model)], { type: "application/json;charset=utf-8" });
		const url = URL.createObjectURL(blob);
		const link = document.createElement("a");
		link.href = url;
		link.download = "object-model.json";
		link.click();
		URL.revokeObjectURL(url);
	} catch {
		ElMessage.error("导出失败");
	}
}

function openModelImport() {
	if (drawerDirty.value || store.saving || store.layoutBusy || modelImportBusy.value) {
		ElMessage.warning("请先保存或撤销当前修改，并等待布局保存完成");
		return;
	}
	modelImportInput.value?.click();
}

async function importModelFile(event: Event) {
	const input = event.target as HTMLInputElement;
	const file = input.files?.[0];
	input.value = "";
	if (!file || modelImportBusy.value) return;
	let document: Record<string, unknown>;
	try {
		document = JSON.parse((await file.text()).replace(/^\uFEFF/, "")) as Record<string, unknown>;
	} catch {
		ElMessage.error("文件无法解析，请提供有效 JSON");
		return;
	}
	if (!Array.isArray(document.objects) || !Array.isArray(document.relations)) {
		ElMessage.error("模型文件须包含 objects[] 和 relations[]");
		return;
	}
	try {
		await ElMessageBox.confirm(
			`将用“${file.name}”完整替换当前全部对象类型、属性和关系定义。此操作不执行模型规则校验，已删除定义的历史修订仍保留。继续吗？`,
			"确认覆盖对象模型",
			{ type: "warning", confirmButtonText: "覆盖导入", cancelButtonText: "取消", distinguishCancelAndClose: true }
		);
		modelImportBusy.value = true;
		const current = await objectModelApi.fetchExport();
		const modelVersion = Number((current.meta as Record<string, unknown> | undefined)?.modelVersion);
		if (!Number.isSafeInteger(modelVersion) || modelVersion < 0) throw new Error("无法获取当前模型版本，请刷新后重试");
		const result = await objectModelApi.replaceModel(document, modelVersion);
		store.closeDrawer();
		await refreshGraph();
		ElMessage.success(`覆盖完成：${result.objectCount} 个对象、${result.relationCount} 条关系`);
	} catch (error) {
		if (error === "cancel" || error === "close") return;
		ElMessage.error((error as { message?: string }).message || "模型覆盖导入失败");
	} finally {
		modelImportBusy.value = false;
	}
}
</script>

<style scoped>
.type-browser {
	box-sizing: border-box;
	flex: 0 0 184px;
	width: 184px;
	min-height: 0;
	padding: 12px 8px;
	overflow: auto;
	background: var(--el-bg-color);
	border-right: 1px solid var(--el-border-color-lighter);
}

.type-browser > strong {
	display: block;
	margin: 0 8px 14px;
	font-size: 13px;
}

.type-browser :deep(.el-tree-node__content) {
	height: auto;
	min-height: 26px;
	padding-top: 2px;
	padding-bottom: 2px;
}

.type-browser :deep(.el-tree-node__label) {
	font-size: 12px;
	line-height: 18px;
	overflow-wrap: anywhere;
	white-space: normal;
}

.inherited-member {
	display: flex;
	flex-wrap: wrap;
	gap: 8px;
	align-items: center;
	padding: 10px;
	margin-bottom: 8px;
	font-size: 12px;
	background: var(--el-fill-color-light);
	border: 1px dashed var(--el-border-color);
	border-radius: 6px;
}

.concrete-hint {
	position: absolute;
	top: 12px;
	left: 16px;
	padding: 8px 12px;
	font-size: 12px;
	color: var(--el-text-color-secondary);
	background: var(--el-bg-color);
	border-radius: 6px;
}

:global(.ctff-workspace:has(.object-model-page)) {
	display: flex;
	flex-direction: column;
	overflow: hidden;
}

.object-model-page {
	box-sizing: border-box;

	/* 建模页占据工作区全部可用高度（外壳链路：app-shell → shell-main → workspace） */
	display: flex;
	flex: 1;
	flex-direction: column;
	width: calc(100% + var(--ctff-page-padding-inline, 0px) + var(--ctff-page-padding-inline, 0px));
	height: auto;
	min-height: 0;
	margin: calc(var(--ctff-page-padding-block, 0px) * -1) calc(var(--ctff-page-padding-inline, 0px) * -1);
}

.model-body {
	display: flex;
	flex: 1;
	min-height: 0;
}

.canvas-panel {
	display: flex;
	flex: 1;
	flex-direction: column;
	min-width: 0;
	min-height: 0;
	overflow: hidden;
	background: #f7f9fd;
}

.canvas-toolbar {
	display: flex;
	flex-wrap: wrap;
	gap: 8px;
	align-items: center;
	padding: 8px 12px;
	background: rgb(255 255 255 / 97%);
	border-bottom: 1px solid #e6edf5;
	box-shadow: 0 1px 14px rgb(37 58 92 / 6%);
}

.relation-display-select {
	width: 126px;
}

.layout-history-actions {
	display: inline-flex;
	gap: 2px;
	align-items: center;
	padding-left: 8px;
	border-left: 1px solid #e6edf5;
}

.layout-history-actions :deep(.el-button + .el-button) {
	margin-left: 0;
}

.domain-dot {
	display: inline-block;
	flex-shrink: 0;
	width: 10px;
	height: 10px;
	border-radius: 50%;
}

.model-search {
	width: 220px;
}

.search-cluster {
	display: inline-flex;
	gap: 2px;
	align-items: center;
}

.search-navigation {
	display: inline-flex;
	align-items: center;
	padding: 1px;
	background: #f8fafc;
	border: 1px solid #e6edf5;
	border-radius: 5px;
}

.search-navigation :deep(.el-button) {
	width: 26px;
	padding: 4px;
}

.search-navigation :deep(.el-button + .el-button) {
	margin-left: 0;
}

.search-results-trigger {
	box-sizing: border-box;
	height: 24px;
	padding: 0 7px;
	font-size: 11px;
	color: #64748b;
	cursor: pointer;
	background: #f8fafc;
	border: 1px solid #dbe5ef;
	border-radius: 4px;
}

.search-results-trigger:hover,
.search-results-trigger.is-empty {
	color: #c45656;
	background: #fff5f5;
	border-color: #f0b6b6;
}

.search-results-panel {
	display: flex;
	flex-direction: column;
	gap: 4px;
}

.search-results-header {
	display: flex;
	justify-content: space-between;
	padding: 2px 4px 6px;
	font-size: 12px;
	font-weight: 600;
	color: #334155;
	border-bottom: 1px solid #edf2f7;
}

.search-results-count,
.search-result-code {
	font-size: 11px;
	font-weight: 400;
	color: #94a3b8;
}

.search-result-item {
	display: flex;
	flex-direction: column;
	gap: 2px;
	align-items: flex-start;
	padding: 7px 8px;
	text-align: left;
	cursor: pointer;
	background: transparent;
	border: 0;
	border-radius: 5px;
}

.search-result-item:hover,
.search-result-item.is-current {
	background: #f1efff;
}

.search-result-name {
	font-size: 12px;
	font-weight: 600;
	color: #27364b;
}

.search-empty {
	padding: 12px 4px 4px;
	font-size: 12px;
	color: #94a3b8;
}

.toolbar-spacer {
	flex: 1;
}

.canvas-host {
	position: relative;
	flex: 1;
	min-width: 0;
	min-height: 0;
	container-type: inline-size;
	overflow: hidden;
	background: #f7f9fd;
}

.selection-actions {
	position: absolute;
	display: flex;
	gap: 2px;
	align-items: center;
	padding: 0;
}

.canvas-footer {
	position: absolute;
	right: 14px;
	bottom: 12px;
	left: 14px;
	display: grid;
	grid-template-columns: minmax(0, 1fr) minmax(0, max-content) minmax(320px, 1fr);
	gap: 10px;
	align-items: center;
	pointer-events: none;
}

.canvas-status-bar {
	box-sizing: border-box;
	display: flex;
	flex-wrap: nowrap;
	grid-column: 2;
	gap: 6px 14px;
	align-items: center;
	justify-content: center;
	max-width: 100%;
	padding: 5px 12px;
	pointer-events: auto;
	background: rgb(251 252 254 / 94%);
	border: 1px solid rgb(219 229 239 / 54%);
	border-radius: 10px;
	box-shadow: 0 4px 16px rgb(43 76 107 / 3%);
	backdrop-filter: blur(8px);
}

.domain-legend {
	display: flex;
	flex-wrap: nowrap;
	gap: 4px;
	align-items: center;
	min-width: 0;
	overflow-x: auto;
	scrollbar-width: thin;
}

.domain-legend-item {
	display: inline-flex;
	flex-shrink: 0;
	gap: 7px;
	align-items: center;
	padding: 2px 7px;
	font-size: 12px;
	color: #58718b;
	white-space: nowrap;
}

.canvas-bottom-right {
	display: flex;
	grid-column: 3;
	gap: 2px;
	align-items: center;
	justify-self: end;
	white-space: nowrap;
	pointer-events: auto;
}

@container (max-width: 1000px) {
	.canvas-footer {
		grid-template-columns: minmax(0, 1fr) auto;
	}

	.canvas-status-bar {
		grid-column: 1;
		justify-self: start;
		width: fit-content;
		max-width: 100%;
	}

	.canvas-bottom-right {
		grid-column: 2;
	}
}

.canvas-bottom-right .fit-canvas-button {
	margin-left: 8px;
}

.canvas-bottom-right :deep(.el-button) {
	padding: 4px;
	font-size: 11px;
	font-weight: 500;
	color: #71839a;
}

.canvas-bottom-right :deep(.el-button:hover) {
	color: #28658f;
	background: rgb(255 255 255 / 68%);
}

.zoom-control {
	display: inline-flex;
	align-items: center;
	height: 28px;
	overflow: hidden;
	background: rgb(255 255 255 / 82%);
	border: 1px solid rgb(191 207 223 / 90%);
	border-radius: 8px;
	box-shadow: 0 4px 12px rgb(43 76 107 / 8%);
	backdrop-filter: blur(8px);
}

.zoom-button {
	display: inline-grid;
	place-items: center;
	width: 28px;
	height: 28px;
	padding: 0;
	color: #58718b;
	cursor: pointer;
	background: transparent;
	border: 0;
	transition:
		background 0.16s ease,
		color 0.16s ease;
}

.zoom-button:hover {
	color: #24638e;
	background: #edf5fb;
}

.zoom-dropdown {
	display: inline-flex;
	align-items: center;
	height: 28px;
}

.zoom-value-editor {
	box-sizing: border-box;
	display: inline-flex;
	gap: 1px;
	align-items: center;
	justify-content: center;
	width: 48px;
	height: 20px;
	color: #526b84;
	cursor: text;
	border-right: 1px solid #e3ebf2;
	border-left: 1px solid #e3ebf2;
}

.zoom-input {
	box-sizing: border-box;
	width: 28px;
	padding: 0;
	font: inherit;
	font-size: 10px;
	font-variant-numeric: tabular-nums;
	color: #526b84;
	text-align: center;
	outline: 0;
	background: transparent;
	border: 0;
}

.zoom-percent-sign {
	font-size: 10px;
	color: #8a9caf;
}

:deep(.zoom-dropdown-popper.el-popper) {
	padding: 4px;
	border-color: #d9e5ef;
	border-radius: 8px;
	box-shadow: 0 10px 24px rgb(42 74 105 / 14%);
}

:deep(.zoom-dropdown-popper .el-dropdown-menu) {
	display: flex;
	flex-direction: column;
	gap: 0;
	min-width: 112px;
	padding: 4px;
}

:deep(.zoom-dropdown-popper .el-dropdown-menu__item) {
	box-sizing: border-box;
	justify-content: center;
	height: 32px;
	min-height: 32px;
	padding: 8px;
	font-size: 10px;
	line-height: 16px;
	color: #58718b;
	border-radius: 5px;
}

:deep(.zoom-dropdown-popper .el-dropdown-menu__item:hover),
:deep(.zoom-dropdown-popper .el-dropdown-menu__item.is-active) {
	color: #28658f;
	background: #edf7fe;
}

.selection-actions {
	top: 14px;
	left: 50%;
	transform: translateX(-50%);
}

.selection-actions-label {
	padding: 0 3px;
	font-size: 12px;
	font-weight: 600;
	color: #554bb5;
	white-space: nowrap;
}

:deep(.canvas-bottom-right .el-button),
:deep(.selection-actions .el-button) {
	color: #64748b;
}

:deep(.canvas-bottom-right .el-button.is-text:hover),
:deep(.selection-actions .el-button.is-text:hover),
:deep(.canvas-bottom-right .el-button.is-active) {
	color: var(--ctff-brand-color);
	background: var(--ctff-brand-color-background);
}

.canvas-error {
	position: absolute;
	inset: 0;
	display: grid;
	place-items: center;
	background: rgb(247 249 253 / 90%);
}

:deep(.canvas-toolbar .el-button.is-text) {
	color: var(--ctff-text-color-secondary);
}

:deep(.canvas-toolbar .el-button.is-text:not(.is-disabled):hover),
:deep(.canvas-toolbar .el-button.is-text:not(.is-disabled):focus-visible) {
	color: var(--ctff-brand-color);
	background: var(--ctff-brand-color-background);
}

:deep(.canvas-toolbar .el-button.is-text:not(.is-disabled):active),
:deep(.canvas-toolbar .el-button.is-text:not(.is-disabled).is-active) {
	color: var(--ctff-brand-color-active);
	background: var(--ctff-brand-color-background);
}

:deep(.canvas-toolbar .el-button.is-text.is-disabled) {
	color: var(--ctff-text-color-quaternary);
	background: transparent;
}

:deep(.canvas-toolbar .el-input__wrapper),
:deep(.canvas-toolbar .el-select__wrapper) {
	background: #fff;
	box-shadow: inset 0 0 0 1px #dbe5ef;
}

:deep(.canvas-toolbar .el-input__inner),
:deep(.canvas-toolbar .el-select__selected-item),
:deep(.canvas-toolbar .el-input__prefix),
:deep(.canvas-toolbar .el-input__suffix) {
	color: #3a4961;
}

:deep(.canvas-toolbar .el-button--primary.is-plain:not(.is-disabled)) {
	color: var(--ctff-brand-color);
	background: var(--ctff-brand-color-background);
	border-color: var(--ctff-brand-color-disabled-border);
}

:deep(.canvas-toolbar .el-button--primary.is-plain:not(.is-disabled):hover),
:deep(.canvas-toolbar .el-button--primary.is-plain:not(.is-disabled):focus-visible) {
	color: var(--ctff-brand-color-hover);
	border-color: var(--ctff-brand-color-hover);
}

:deep(.canvas-toolbar .el-button--primary.is-plain:not(.is-disabled):active) {
	color: var(--ctff-brand-color-active);
	border-color: var(--ctff-brand-color-active);
}

:deep(.canvas-toolbar .el-button--primary:not(.is-plain, .is-disabled)) {
	color: var(--ctff-solid-text-color);
	background: var(--ctff-brand-color);
	border-color: var(--ctff-brand-color);
	box-shadow: 0 4px 12px rgb(var(--ctff-brand-color-rgb) / 22%);
}

:deep(.canvas-toolbar .el-button--primary:not(.is-plain, .is-disabled):hover),
:deep(.canvas-toolbar .el-button--primary:not(.is-plain, .is-disabled):focus-visible) {
	background: var(--ctff-brand-color-hover);
	border-color: var(--ctff-brand-color-hover);
}

:deep(.canvas-toolbar .el-button--primary:not(.is-plain, .is-disabled):active) {
	background: var(--ctff-brand-color-active);
	border-color: var(--ctff-brand-color-active);
}

.drawer-header {
	display: flex;
	gap: 8px;
	align-items: center;
	width: 100%;
	margin-right: -24px;
}

:deep(.model-drawer .el-drawer__header) {
	padding: 18px 24px 10px;
	margin-bottom: 0;
}

:deep(.model-drawer .el-drawer__body) {
	padding: 0 24px 20px;
}

.back-button {
	font-weight: 600;
}

.drawer-title-text {
	flex: 1;
	overflow: hidden;
	text-overflow: ellipsis;
	font-size: 16px;
	font-weight: 600;
	white-space: nowrap;
}

.drawer-footer {
	display: flex;
	gap: 8px;
	align-items: center;
	width: 100%;
}

.drawer-status {
	display: flex;
	flex-direction: column;
	gap: 8px;
	margin-bottom: 12px;
}

.save-error-alert {
	box-sizing: border-box;
	width: 100%;
}

.save-error-body {
	display: flex;
	flex-wrap: wrap;
	gap: 4px 8px;
	align-items: center;
}

.save-error-details {
	width: 100%;
	font-size: 12px;
	color: var(--ctff-text-color-secondary);
}

.footer-spacer {
	flex: 1;
}

.model-tabs {
	min-height: 520px;
}

:deep(.model-drawer .el-drawer__body:has(.model-tabs .metric-tab-hint)) {
	display: flex;
	flex-direction: column;
	padding-bottom: 6px;
}

.model-tabs:has(.metric-tab-hint),
.model-tabs:has(.metric-tab-hint) :deep(.el-tabs__content) {
	flex: 1;
	min-height: 0;
}

.model-tabs :deep(.el-tab-pane:has(> .metric-tab-hint)) {
	display: flex;
	flex-direction: column;
	height: 100%;
}

.model-tabs :deep(.el-tab-pane:has(> .metric-tab-hint) > .metric-viewport) {
	flex: 1;
	height: auto;
}
</style>
