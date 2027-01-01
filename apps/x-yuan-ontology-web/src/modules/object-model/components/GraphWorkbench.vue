<template>
	<section ref="root" class="workbench" :class="{ expanded, 'with-classes': mode === 'all' && !!diagram.deck }">
		<BusinessInstances ref="businessInstances" :state="dimensionState" />
		<BusinessTypeMap
			v-if="businessOwner && businessGroups.length"
			:initial-owner="businessOwner"
			:groups="businessGroups"
			:initial-dim="businessDim"
			:initial-term="businessTerm"
			:writable="dimensionState.facts.writable"
			:back="mode === 'hierarchy' ? '类型继承' : '全量拓扑'"
			@close="businessOwner = ''"
			@action="(kind, id, dim, term) => businessInstances?.open(kind, id, dim, term)"
		>
			<template #actions="{ item, owner }">
				<button
					v-if="filterableDimensions.has(item.dimensionId)"
					@click="
						$router.push({
							name: 'object-instance-modeling',
							query: {
								from: 'classifications',
								type: owner,
								dim: item.dimensionId,
								term: item.termId,
								filter: '1',
								children: '1'
							}
						})
					"
				>
					交叉筛选
				</button>
			</template>
		</BusinessTypeMap>
		<div v-if="catalogOpen && narrow" class="catalog-backdrop" @click="catalogOpen = false"></div>
		<GraphCatalog
			v-show="catalogOpen"
			:title="modelTitle"
			:version="versionLabel"
			:objects="available"
			:total="totalRelations"
			:pins="pins"
			:groups="catalogGroups"
			:styles="styles"
			:degrees="degrees"
			:current="
				mode === 'focus'
					? selected
					: mode === 'hierarchy'
						? inspected || treeRoot
						: detail && (!selectedLink || linkSelection?.inherited) && !bundle
							? selected
							: ''
			"
			:active-domain="mode === 'domains' ? centerDomain : domain"
			@domain="selectCatalogDomain"
			@select="catalogSelect"
			@close="catalogOpen = false"
		/>
		<section class="pane">
			<header class="bar">
				<nav aria-label="对象建模视图">
					<button
						v-if="!catalogOpen"
						class="icon"
						aria-expanded="false"
						aria-controls="graph-catalog"
						title="展开对象目录"
						aria-label="展开对象目录"
						@click="catalogOpen = true"
					>
						<PanelIcon collapsed />
					</button>
					<button
						v-for="tab in tabs"
						:key="tab.id"
						type="button"
						class="view-tab"
						:aria-pressed="mode === tab.id"
						@click="switchTab(tab.id)"
					>
						<ElIcon><component :is="tab.icon" /></ElIcon>{{ tab.label }}
					</button>
				</nav>
				<ElSelect
					ref="searchBox"
					:model-value="undefined"
					class="search"
					:placeholder="mode === 'all' && showClassifications ? '搜索对象、关系、属性或分类' : '搜索对象、关系或属性'"
					filterable
					remote
					:remote-method="searchFor"
					:prefix-icon="Search"
					@change="locate"
				>
					<ElOption v-for="match in found" :key="match.value" :value="match.value" :label="match.name">
						{{ match.name }} <small>{{ match.type }}</small>
					</ElOption>
				</ElSelect>
				<button
					v-if="hasFilterOptions"
					class="icon"
					:class="{ on: filtering || filterActive }"
					title="对象筛选"
					aria-label="对象筛选"
					:aria-expanded="filtering"
					@click="filtering = !filtering"
				>
					<ElIcon><SettingsIcon /></ElIcon>
				</button>
				<button class="icon" title="刷新模型" @click="store.loadGraph()">
					<ElIcon><Refresh /></ElIcon>
				</button>
				<ElDropdown trigger="click" @command="exportSelection">
					<button class="icon" title="导出视图或模型包" aria-label="导出视图或模型包">
						<ElIcon><Download /></ElIcon>
					</button>
					<template #dropdown
						><ElDropdownMenu>
							<ElDropdownItem command="svg" :disabled="!nodes.length || !!emptyReason || !!store.loadError"
								>导出视图 SVG</ElDropdownItem
							>
							<ElDropdownItem divided command="json" :disabled="store.loading || !!store.loadError">
								导出当前模型包 JSON
							</ElDropdownItem>
						</ElDropdownMenu></template
					></ElDropdown
				>
				<template v-if="editing">
					<button class="icon" title="图谱显示设置" aria-label="图谱显示设置" @click="openSettings()">
						<ElIcon><SetUp /></ElIcon>
					</button>
					<button class="icon" title="手工布局" @click="emit('manual')">
						<ElIcon><Rank /></ElIcon>
					</button>
					<button class="action" @click="importer?.open()">
						<ElIcon><Upload /></ElIcon>导入
					</button>
					<ElDropdown trigger="click" @command="add">
						<button class="action primary">
							<ElIcon><Plus /></ElIcon>新增<ElIcon><ArrowDown /></ElIcon>
						</button>
						<template #dropdown>
							<ElDropdownMenu>
								<ElDropdownItem command="object">新增对象</ElDropdownItem>
								<ElDropdownItem command="relation" :disabled="!store.visibleObjects.length">新增关系</ElDropdownItem>
								<ElDropdownItem command="attribute" :disabled="!store.visibleObjects.length">新增属性</ElDropdownItem>
							</ElDropdownMenu>
						</template>
					</ElDropdown>
					<button class="action" @click="editing = false">完成编辑</button>
				</template>
				<button v-else class="action primary" @click="editing = true">
					<ElIcon><EditPen /></ElIcon>编辑模型
				</button>
			</header>
			<section v-loading="!firstLayoutReady || store.loading" class="surface">
				<div v-if="mode === 'all'" class="options">
					<strong class="model-title" :title="modelTitle">{{ modelTitle }}</strong>
					<small v-if="versionLabel" class="version">{{ versionLabel }}</small>
					<small>{{ domainIds.length }} 个领域</small>
					<small v-if="editing" class="main-help">{{
						view ? "勾选节点角标，在详情中勾选主线关系" : "选择或新建主线后标记节点和关系"
					}}</small>
					<div class="spacer"></div>
					<button v-if="storyFrame" class="action story-back" @click="leaveStory">
						<ElIcon><Back /></ElIcon>返回{{ storyFrame.title }}
					</button>
					<div v-else-if="!matrixPair.length && range !== 'out'" class="switcher density" role="group" aria-label="连线密度">
						<button
							v-for="opt in densities"
							:key="opt.id"
							:class="{ on: density === opt.id }"
							:aria-pressed="density === opt.id"
							:title="opt.hint"
							@click="chooseDensity(opt.id)"
						>
							{{ opt.title }}
						</button>
					</div>
					<div class="switcher routing" role="group" aria-label="走线方式">
						<button
							:class="{ on: diagonal }"
							:aria-pressed="diagonal"
							aria-label="斜向连线"
							title="以圆角斜线连接不同高度的对象"
							@click="routing = 'diagonal'"
						>
							<svg viewBox="0 0 18 18" aria-hidden="true"><path d="M2 14H4Q5 14 6 13L12 5Q13 4 14 4H16" /></svg
							><span>斜向<span class="long-name">连线</span></span>
						</button>
						<button
							:class="{ on: routing === 'independent' }"
							:aria-pressed="routing === 'independent'"
							aria-label="独立连线"
							title="独立连线"
							@click="routing = 'independent'"
						>
							<svg viewBox="0 0 18 18" aria-hidden="true"><path d="M2 4H16M2 9H16M2 14H16" /></svg
							><span>独立<span class="long-name">连线</span></span>
						</button>
						<button
							:class="{ on: bundled }"
							:aria-pressed="bundled"
							aria-label="等宽线束"
							title="同起点或同终点的连线共用等宽线束"
							@click="routing = 'bundled'"
						>
							<svg viewBox="0 0 18 18" aria-hidden="true"><path d="M2 9H16M5 9Q8 9 9 6T13 3H16M5 9Q8 9 9 12T13 15H16" /></svg
							><span><span class="long-name">等宽</span>线束</span>
						</button>
					</div>
					<ElDropdown
						v-if="!matrixPair.length && (mainlines.length || editing || personalOnly)"
						trigger="click"
						:max-height="360"
						@command="chooseMainline"
					>
						<button class="action view-button" :class="{ on: !!storyFrame }" :title="mainlineTitle">
							<ElIcon><RouteIcon /></ElIcon>
							<small v-if="storyFrame">仅看</small><small v-else-if="view">主线</small> <span>{{ mainlineTitle }}</span
							><ElIcon><ArrowDown /></ElIcon>
						</button>
						<template #dropdown>
							<ElDropdownMenu class="graph-options-menu" :class="{ 'mainline-menu': mainlines.length }">
								<ElDropdownItem v-if="mainlines.length || personalOnly" command="all" :class="{ 'is-active': allSelected }">
									{{ allTitle }}<ElIcon v-if="allSelected"><Check /></ElIcon>
								</ElDropdownItem>
								<ElDropdownItem
									v-for="item in mainlineChoices"
									:key="item.key"
									:command="item.key"
									:class="{ 'is-active': viewId === item.key }"
								>
									<span class="option-title" :title="item.title">{{ item.title }}</span
									><ElIcon v-if="viewId === item.key"><Check /></ElIcon>
								</ElDropdownItem>
								<ElDropdownItem v-if="personalOnly || localLinks.size || localObjects.size" command="personal">
									仅显示个人重点<ElIcon v-if="personalOnly"><Check /></ElIcon>
								</ElDropdownItem>
								<ElDropdownItem v-if="editing" divided command="new">
									<ElIcon><Plus /></ElIcon>新建主线
								</ElDropdownItem>
								<li v-if="mainlines.length" class="story-actions" role="presentation">
									<ul role="group" aria-label="主线显示">
										<ElDropdownItem command="focus" :disabled="!canFocus" :class="{ 'is-active': !!storyFrame }">
											<ElIcon v-if="storyFrame"><Check /></ElIcon>{{ view ? "仅看当前主线" : "仅看主线" }}
										</ElDropdownItem>
										<ElDropdownItem command="off" :class="{ 'is-active': !highlighted }">
											<ElIcon v-if="!highlighted"><Check /></ElIcon>不突出主线
										</ElDropdownItem>
									</ul>
								</li>
							</ElDropdownMenu>
						</template>
					</ElDropdown>
					<button v-if="matrixPair.length" class="action on" title="清除矩阵筛选" @click="setRange('all')">
						{{ domainName(matrixPair[0]) }} → {{ domainName(matrixPair[1]) }} <ElIcon><Close /></ElIcon>
					</button>
					<ElDropdown v-else trigger="click" @command="setRange">
						<button class="action range-button" title="关系范围（按关系定义计数）" :class="{ on: range !== 'all' }">
							<ElIcon><Filter /></ElIcon><small>范围</small>{{ activeRange.title }} {{ activeRange.count
							}}<ElIcon><ArrowDown /></ElIcon>
						</button>
						<template #dropdown>
							<ElDropdownMenu class="graph-options-menu">
								<ElDropdownItem v-for="opt in scopes" :key="opt.id" :command="opt.id" :class="{ 'is-active': range === opt.id }">
									{{ opt.title }} {{ opt.count }}<ElIcon v-if="range === opt.id"><Check /></ElIcon>
								</ElDropdownItem>
							</ElDropdownMenu>
						</template>
					</ElDropdown>
					<button v-if="filterActive && !filtering" class="action" @click="clearFilters">
						<ElIcon><Close /></ElIcon>清除筛选
					</button>
					<ElCheckbox v-if="hasClassifications" v-model="showClassifications" class="show-classes">显示业务类型</ElCheckbox>
					<button class="action relation-action" title="关系矩阵" aria-label="关系矩阵" @click="matrix = true">
						<ElIcon><MatrixIcon /></ElIcon><span>关系矩阵</span>
					</button>
					<button class="action relation-action" title="关系清单" aria-label="关系清单" @click="openList()">
						<ElIcon><ListIcon /></ElIcon><span>关系清单</span>
					</button>
				</div>
				<div v-else class="options subtools">
					<div v-if="mode !== 'path'" class="switcher history">
						<button :disabled="!past.length" title="后退" @click="travel(-1)">
							<ElIcon><Back /></ElIcon>
						</button>
						<button :disabled="!future.length" title="前进" @click="travel(1)">
							<ElIcon><Right /></ElIcon>
						</button>
					</div>
					<template v-if="mode === 'domains'">
						<ElSelect :model-value="centerDomain" placeholder="聚焦领域" :prefix-icon="Grid" @change="pivotDomain">
							<ElOption v-for="d in cards" :key="d.id" :label="d.name" :value="d.id">
								{{ d.name }} · {{ d.objects.length }} 个对象类型
							</ElOption>
						</ElSelect>
						<small>点击领域切换中心，点击数字查看跨域关系</small>
						<div class="spacer"></div>
						<button class="action" @click="domainDrawer = true">领域清单</button>
					</template>
					<template v-else-if="mode === 'focus'">
						<ElSelect v-model="selected" filterable placeholder="选择中心对象">
							<ElOption v-for="o in stats" :key="o.id" :value="o.id" :label="o.name"
								>{{ o.name }} <small>{{ o.id }}</small></ElOption
							>
						</ElSelect>
						<div class="direction-controls">
							<ElSelect v-model="direction" aria-label="按方向筛选" :prefix-icon="SetUp">
								<ElOption label="全部方向" value="both" /><ElOption label="仅出向" value="out" /><ElOption
									label="仅入向"
									value="in"
								/><ElOption label="仅自关联" value="self" />
							</ElSelect>
							<button class="highlight-toggle" role="switch" :aria-checked="onlyKeys" @click="onlyKeys = !onlyKeys">
								<i :class="{ enabled: onlyKeys }"></i>只看重点
							</button>
						</div>
						<button
							v-if="depth === 1 && ring.list.length > 8"
							class="action"
							@click="
								unfold = !unfold;
								page = 0;
							"
						>
							{{ unfold ? "收起" : "展开全部 · " + ring.list.length }}
						</button>
						<ElSelect v-model="depth" class="depth" aria-label="邻域深度"
							><ElOption v-for="n in 3" :key="n" :value="n" :label="n + ' 跳邻域'"
						/></ElSelect>
					</template>
					<template v-else-if="mode === 'hierarchy'">
						<ElSelect
							:model-value="treeRoot"
							:empty-values="[null, undefined]"
							filterable
							aria-label="继承范围"
							:prefix-icon="TreeIcon"
							@change="pivotTree"
						>
							<ElOption label="全部继承关系" value="" />
							<ElOption v-for="id in treeRoots" :key="id" :value="id" :label="label(id)" />
						</ElSelect>
						<button v-if="parentId" class="action" @click="pivotTree(parentId)">↑ 上一级</button>
						<ElCheckbox v-if="hasClassifications" v-model="showClassifications" class="show-classes">显示业务类型</ElCheckbox>
					</template>
					<template v-else-if="mode === 'path'">
						<div class="switcher">
							<button :disabled="!stories.length" :class="{ on: !!savedPath }" @click="useStory(stories[0])">预设路径</button>
							<button :class="{ on: !savedPath }" @click="shortestMode">最短路径</button>
						</div>
						<ElSelect
							v-if="savedPath"
							:model-value="savedPath"
							placeholder="选择预设路径"
							:prefix-icon="Guide"
							@change="pickStory"
						>
							<ElOption v-for="s in stories" :key="s.key" :label="s.name" :value="s.key" />
						</ElSelect>
						<template v-else>
							<small>起点</small
							><ElSelect v-model="selected" filterable placeholder="起点"
								><ElOption v-for="o in stats" :key="o.id" :value="o.id" :label="o.name"
							/></ElSelect>
							<button class="icon" title="交换起点和终点" :disabled="!target" @click="swap">
								<ElIcon><Switch /></ElIcon>
							</button>
							<small>终点</small
							><ElSelect v-model="target" filterable clearable placeholder="终点"
								><ElOption v-for="o in stats" :key="o.id" :value="o.id" :label="o.name"
							/></ElSelect>
							<ElSelect v-model="directed" aria-label="查找方式" :prefix-icon="Guide"
								><ElOption label="顺箭头查找" :value="true" /><ElOption label="双向查找" :value="false"
							/></ElSelect>
						</template>
					</template>
					<button v-if="mode === 'path' && currentPath.length" class="action" @click="openOverview">路径详情</button>
					<div v-if="pages > 1" class="switcher">
						<button :disabled="page === 0" title="上一页" @click="page--">‹</button>{{ page + 1 }} / {{ pages
						}}<button :disabled="page + 1 === pages" title="下一页" @click="page++">›</button>
					</div>
				</div>
				<div v-if="filtering" class="filters">
					<ElSelect v-if="presentation?.categories?.length" v-model="category" placeholder="全部分类" clearable>
						<ElOption v-for="c in presentation.categories" :key="c.id" :label="c.name" :value="c.id" />
					</ElSelect>
					<ElSelect v-if="view?.groups?.length" v-model="group" placeholder="视图分组" clearable>
						<ElOption v-for="g in view.groups" :key="g.id" :label="g.name" :value="g.id" />
					</ElSelect>
					<button class="action" @click="clearFilters">清除筛选</button>
				</div>
				<div class="content">
					<div
						ref="stage"
						class="stage"
						:data-term="markedTerm"
						@mouseleave="clearWireHover"
						@wheel="wheel"
						@pointerdown="down"
						@pointermove="move"
						@pointerup="release"
						@lostpointercapture="drag = undefined"
					>
						<div v-if="firstLayoutReady && ((!nodes.length && !inspectedDomain) || store.loadError || emptyReason)" class="empty">
							<ElIcon :size="38"><Connection /></ElIcon>
							<b>{{
								store.loadError ||
								emptyReason ||
								(mode === "path" && filtered.length
									? "当前范围内没有可用路径"
									: store.visibleObjects.length
										? "没有符合筛选条件的对象"
										: "从第一个对象开始")
							}}</b>
							<button v-if="store.loadError" class="action" @click="store.loadGraph()">重新加载</button>
							<button v-else-if="mode === 'path' && target && directed && !savedPath" class="action" @click="directed = false">
								双向查找
							</button>
							<button
								v-else-if="mode === 'focus' && filtered.length && (onlyKeys || direction !== 'both')"
								class="action"
								@click="startFocus(selected)"
							>
								清除筛选
							</button>
							<template v-else-if="store.visibleObjects.length">
								<button v-if="mode !== 'hierarchy'" class="action" @click="clearFilters">查看全部</button>
								<button v-else-if="filterActive" class="action" @click="switchTab('hierarchy')">清除筛选</button>
							</template>
							<template v-else>
								<button
									class="action primary"
									@click="
										editing = true;
										add('object');
									"
								>
									新增对象
								</button>
								<button
									class="action"
									@click="
										editing = true;
										importer?.open();
									"
								>
									导入模型包
								</button>
							</template>
						</div>
						<div
							v-else-if="firstLayoutReady"
							class="scene"
							:data-branching="!!diagram.deck"
							:class="{ dense: zoom < 0.76, dynamic: density === 'dynamic' }"
							:style="{
								transform: 'translate(' + pan.x + 'px,' + pan.y + 'px) scale(' + zoom + ')',
								'--vertex-width': nodeWidth + 'px',
								'--vertex-height': nodeHeight + 'px',
								width: bounds.width + 'px',
								height: bounds.height + 'px'
							}"
						>
							<ClassBranches
								v-if="mode === 'all' && diagram.forest"
								:forest="diagram.forest"
								:marked="markedTerm"
								:owner="active"
								@hover="hovered = $event"
								@choose="chooseTerm"
								@expand="expandTree"
								@locate="locateOwner"
								@jump="jumpTo"
							/>
							<ClassificationNodes
								v-else-if="visibleClassifications.length"
								:groups="visibleClassifications"
								@open="openBusiness"
							/>
							<GraphExplorer
								v-if="exploring"
								:mode="mode"
								:plan="explorer"
								:info="exploreInfo"
								:loops="ring.loops"
								:inspected="selectedLink && !linkSelection?.inherited ? '' : inspected"
								:selected-edges="detailEdges"
								@inspect="inspectCard"
								@focus="focusCard"
								@edges="inspectEdges"
							/>
							<template v-else>
								<div
									v-for="region in diagram.regions"
									:key="region.id"
									class="region"
									:style="{
										left: region.x + 'px',
										top: region.y + 'px',
										width: region.width + 'px',
										height: region.height + 'px',
										'--tone': mode === 'hierarchy' ? '#3665be' : styles.get(region.items[0].id)?.domainColor,
										'--wash': mode === 'all' ? styles.get(region.items[0].id)?.fill : undefined
									}"
								>
									<button
										v-if="mode === 'all' && crossBadges.has(region.id)"
										class="cross-badge"
										:data-domain-id="region.id"
										:class="{ on: inspection?.id === region.id || breakdown?.selected === region.id }"
										:aria-label="crossBadges.get(region.id)?.hint"
										:aria-pressed="inspection?.kind === 'cross' && inspection.id === region.id"
										:title="crossBadges.get(region.id)?.hint"
										@click="inspectArea('cross', region.id)"
									>
										跨域 {{ crossBadges.get(region.id)?.text }} ↗
									</button>
									<button class="region-header" :disabled="mode === 'hierarchy'" @click="chooseDomain(region.id)">
										<ElIcon><component :is="mode === 'hierarchy' ? Share : styles.get(region.items[0].id)?.domainIcon" /></ElIcon>
										<span>{{ mode === "hierarchy" ? "第 " + (Number(region.id) + 1) + " 层" : domainName(region.id) }}</span>
										<b>{{ region.items.length }}</b>
									</button>
								</div>
								<svg class="edges" :class="{ bundled, diagonal }" :width="diagram.width" :height="diagram.height">
									<defs>
										<marker
											v-for="(arrow, kind) in arrowStyles"
											:id="'arrow-' + kind"
											:key="kind"
											viewBox="0 0 8 8"
											refX="7.8"
											refY="4"
											:markerWidth="arrow.size"
											:markerHeight="arrow.size"
											markerUnits="userSpaceOnUse"
											orient="auto"
										>
											<path d="M0 0 8 4 0 8 1.6 4Z" :fill="arrow.color" />
										</marker>
									</defs>
									<rect v-if="mainlineBand" class="mainline-band" v-bind="mainlineBand" rx="12" fill="#fff" opacity=".54" />
									<g
										v-for="(stroke, index) in strokes"
										:key="'stroke/' + index"
										class="wire-group"
										:class="{ highlight: stroke.hot, faded: dimWires && !stroke.hot }"
									>
										<path class="clearance" :d="stroke.d" />
										<path class="ink" :d="stroke.d" />
									</g>
									<g
										v-for="l in tracedLines"
										:key="l.edge.id + '/' + l.edge.target"
										:class="{ lit: l.hot, dim: dimWires && !l.hot, preview: l.preview, cross: !same(l.edge) }"
										:data-from="l.edge.source"
										:data-to="l.edge.target"
									>
										<path
											:d="l.d"
											class="wire"
											:marker-end="l.arrow ? 'url(#arrow-' + (l.hot || l.preview ? 'strong' : 'soft') + ')' : undefined"
										/>
										<path
											class="branch-hit"
											:d="l.d"
											@mouseenter="traceWires($event, [l.edge])"
											@mouseleave="clearWireHover"
											@click="openBundle(l.edge)"
										/>
									</g>
									<g v-for="line in projectedRoutes" :key="branchKey(line.edge)" class="projected-mainline">
										<path
											class="projected-wire"
											:class="{ faded: wireFocus && !isLit(line) && !hoveredWires?.includes(line.edge) }"
											:d="line.d"
											:data-from="line.edge.source"
											:data-to="line.edge.target"
											marker-end="url(#arrow-strong)"
										/>
										<path
											class="branch-hit"
											:d="line.d"
											@mouseenter="traceWires($event, [line.edge])"
											@mouseleave="clearWireHover"
											@click="openBundle(line.edge)"
										/>
									</g>
									<g v-if="inheritedRoutes.length" class="inherited-preview">
										<path
											v-for="line in inheritedRoutes"
											:key="JSON.stringify([line.edge.source, line.edge.target])"
											class="inherited-wire"
											:class="{ faded: wireFocus && !isLit(line) && !hoveredWires?.includes(line.edge) }"
											:data-from="line.edge.source"
											:data-to="line.edge.target"
											:d="line.d"
											marker-end="url(#arrow-inherited)"
										/>
										<template v-if="detailObject">
											<path
												v-for="line in inheritedRoutes"
												:key="'hit/' + JSON.stringify([line.edge.source, line.edge.target])"
												class="branch-hit inherited-hit"
												:d="line.d"
												@mouseenter="traceWires($event, [line.edge])"
												@mouseleave="clearWireHover"
											/>
											<path
												v-for="(trunk, i) in inheritedTrunks"
												:key="'shared/' + i"
												class="branch-hit inherited-hit"
												:d="trunk.d"
												@mouseenter="traceWires($event, trunk.edges)"
												@mouseleave="clearWireHover"
											/>
										</template>
									</g>
									<path
										v-for="(trunk, index) in wireGroups.trunks"
										:key="'trunk/' + index"
										class="branch-hit trunk-hit"
										:d="trunk.d"
										@mouseenter="traceWires($event, trunk.edges)"
										@mouseleave="clearWireHover"
										@click="pinTrunk(trunk.edges)"
									/>
									<g
										v-for="tag in labels"
										:key="JSON.stringify(['label', tag.edge.source, tag.edge.target, tag.inherited])"
										class="edge-label"
										:class="{
											strong: tag.transient || isLit(tag),
											dim: wireFocus && !tag.transient && !isLit(tag),
											'inherited-preview': tag.inherited,
											'hover-label': tag.transient
										}"
										:data-label-from="tag.edge.source"
										:data-label-to="tag.edge.target"
										:transform="'translate(' + tag.x + ' ' + tag.y + ')'"
										:role="tag.inherited || tag.transient ? undefined : 'button'"
										:tabindex="tag.inherited || tag.transient ? undefined : 0"
										:aria-label="tag.name"
										@mouseenter="traceWires($event, [tag.edge])"
										@mouseleave="clearWireHover"
										@click="!tag.inherited && openBundle(tag.edge)"
										@keydown.enter.prevent="!tag.inherited && openBundle(tag.edge)"
									>
										<line v-if="tag.leader" :x2="tag.leader.x" :y2="tag.leader.y" />
										<rect :x="-tag.width / 2" :y="-tag.height / 2" :width="tag.width" :height="tag.height" rx="5" />
										<text
											v-for="(part, i) in tag.rows"
											:key="i"
											:y="(i - (tag.rows.length - 1) / 2) * 14 + 4.5"
											text-anchor="middle"
										>
											{{ part }}
										</text>
									</g>
								</svg>

								<button
									v-for="o in nodes"
									:key="o.id"
									class="vertex"
									:data-linked="markedOwner === o.id"
									:data-long="o.name.length >= 6"
									:data-object-id="o.id"
									:aria-pressed="mode === 'all' ? detailObject === o.id : undefined"
									:data-mainline="marked.has(o.id)"
									:class="{
										important: important(o.id),
										classified: mode === 'all' && classificationHeights.has(o.id),
										overview: allSelected && !singleMainline && !active && !previewEdge && !inspection && !wireFocus,
										muted: muted(o.id),
										abstract: o.isAbstract
									}"
									:style="{
										left: diagram.positions.get(o.id)?.x + 'px',
										top: diagram.positions.get(o.id)?.y + 'px',
										'--tone': styles.get(o.id)?.color
									}"
									:title="o.name + ' · ' + o.id + ' · ' + (o.attributeCount || 0) + ' 个属性' + mainlineHint(o.id)"
									@mousemove="!pinnedTrunk && hovered !== o.id && (hovered = o.id)"
									@mouseleave="hovered = ''"
									@click="select(o.id)"
									@dblclick="startFocus(o.id)"
								>
									<ElIcon v-if="important(o.id) || mode !== 'all'"><component :is="styles.get(o.id)?.icon" /></ElIcon
									><i v-else class="dot"></i><span>{{ o.name }}</span>
								</button>

								<template v-if="editing && mode === 'all'">
									<button
										v-for="o in nodes.filter(item => canMark(item.id))"
										:key="'mainline-' + o.id"
										class="main-flag"
										:class="{ flagged: marked.has(o.id) }"
										:style="{ left: diagram.positions.get(o.id)?.x + 'px', top: diagram.positions.get(o.id)?.y + 'px' }"
										role="checkbox"
										:aria-label="o.name + ' 主线'"
										:aria-checked="marked.has(o.id)"
										:disabled="savingMark"
										:title="o.name + (marked.has(o.id) ? ' · 移除节点及相连的主线关系' : ' · 标记为主线节点')"
										@click.stop="toggleMainline(o.id)"
									>
										<ElIcon v-if="marked.has(o.id)"><Check /></ElIcon>
									</button>
								</template>
							</template>
						</div>
						<div
							v-if="mode === 'hierarchy' && !store.loadError && explorer.levels?.length"
							class="tree-guide"
							:style="{ '--guide-width': guideWidth + 'px' }"
						>
							<template v-for="(level, index) in explorer.levels" :key="level.number">
								<i v-if="index" class="level-rule" :style="{ top: pan.y + level.top * zoom + 'px' }"></i>
								<span v-if="index % levelStride === 0" class="level-title" :style="{ top: pan.y + level.y * zoom + 'px' }"
									>第 {{ level.number }} 层</span
								>
							</template>
						</div>
						<div v-if="pinnedTrunk" class="switcher pinned-controls">
							<button class="on" @click="listTrunk">查看线束关系</button>
							<button title="取消固定 (Esc)" aria-label="取消固定" @click="clearTrace">
								<ElIcon><Close /></ElIcon>
							</button>
						</div>
					</div>
					<aside
						v-if="detail && (selectedLink || bundle || inspection || inspectedDomain || routeDetails.length || current)"
						:key="detailKey"
						ref="detailPanel"
						:class="{ floating: beforeExpansion && !beforeExpansion.open }"
						@keydown.esc.capture="escapeInspector"
					>
						<button class="icon dismiss" title="关闭详情" @click="dismiss()">
							<PanelIcon right />
						</button>
						<template v-if="selectedLink">
							<button
								v-if="bundle || inspection || routeDetails.length || inspectedDomain || inspected"
								class="action"
								@click="returnToDetails"
							>
								← 返回详情
							</button>
							<small v-else>关系定义</small>
							<h3>
								{{ selectedLink.name }}
								<button
									class="star"
									:class="{ marked: linkMarked }"
									:title="linkMarked ? '取消重点关系' : '标记为重点关系'"
									@click="flipLink"
								>
									<ElIcon><component :is="linkMarked ? StarFilled : Star" /></ElIcon>
								</button>
							</h3>
							<small>{{ selectedLink.id }}</small>
							<div v-if="linkSelection?.inherited" class="inherited-source">
								继承自 {{ sourceNames(linkSelection.inherited) }}
							</div>
							<div class="relation-endpoints">
								{{ label(selectedLink.sourceType) }} → <strong>{{ selectedLink.name }}</strong> →
								{{ linkTarget ? label(linkTarget) : linkTargets.length + " 个目标类型" }}
								<small v-if="linkTarget">
									{{ objectDomain(selectedLink.sourceType) }}
									<template v-if="home(selectedLink.sourceType) !== home(linkTarget)">→ {{ objectDomain(linkTarget) }}</template>
								</small>
							</div>
							<div v-if="editableLinks.length" class="branch-mainline">
								<h4>主线关系 · {{ view?.name }}</h4>
								<ElCheckbox
									v-for="edge in editableLinks"
									:key="edge.target"
									:model-value="selection.has(edge)"
									:disabled="savingMark"
									@change="toggleMainline(edge)"
								>
									{{ label(edge.source) }} → {{ edge.name }} → {{ label(edge.target) }}
								</ElCheckbox>
								<small>勾选关系会同时标记两端节点。</small>
							</div>
							<p class="relation-bounds">
								出向基数 {{ cardinalityText(selectedLink.sourceCardinality) }} · 入向基数
								{{ cardinalityText(selectedLink.targetCardinality) }}
							</p>
							<p>{{ selectedLink.definition }}</p>
							<h4>关系属性 · {{ selectedLink.attributeCount || 0 }}</h4>
							<div class="chips">
								<span v-for="(name, i) in selectedLink.attributeNames" :key="i">{{ name }}</span>
							</div>
							<template v-if="linkTargets.length > 1">
								<h4>全部目标类型 · {{ linkTargets.length }}</h4>
								<div class="chips target-types">
									<span
										v-for="id in linkTargets"
										:key="id"
										:class="{ chosen: id === linkTarget || linkSelection?.inherited?.declarations.some(e => e.target === id) }"
										:title="objectDomain(id) + ' · ' + id"
										>{{ label(id) }}</span
									>
								</div>
							</template>
							<button v-if="editing" class="action primary" @click="store.openRelation(selectedLink.id)">
								{{ linkSelection?.inherited ? "编辑原关系及属性" : "编辑关系及属性" }}
							</button>
						</template>
						<template v-else-if="bundle">
							<button v-if="inspected || inspection" class="action" @click="bundle = undefined">← 返回详情</button>
							<small v-else>合并连线</small>
							<h3>{{ label(bundle.source) }} → {{ label(bundle.target) }}</h3>
							<h4>业务关系 · {{ bundleMembers.length }}</h4>
							<GraphRelationRows
								:items="bundleMembers"
								:label="label"
								:domain="objectDomain"
								:mainline="selection.has"
								:editable="canMark(bundle.source)"
								:saving="savingMark"
								:highlight="traceMembers"
								@mark="toggleMainline"
								@preview="rowPreview = $event"
								@pick="openEdge"
							/>
						</template>
						<template v-else-if="inspection && !inspected && breakdown">
							<small>{{ inspection.kind === "cross" ? "跨域关系" : "自关联" }}</small>
							<h3>
								{{ inspection.kind === "cross" ? domainName(inspection.id) : "自关联" }} · {{ breakdown.all.length }} 个分支
							</h3>
							<GraphBranches
								:data="breakdown"
								:domain-name="domainName"
								:home="home"
								:label="label"
								@peer="choosePeer"
								@relation="chooseDefinition"
								@preview="previewEdge = $event"
								@pick="openEdge"
							/>
						</template>
						<template v-else-if="inspectedDomain">
							<small>领域详情</small>
							<h3>{{ inspectedDomain.name }}</h3>
							<p>{{ inspectedDomain.description || "暂无领域说明" }}</p>
							<template v-if="inspectedDomain.objects.length">
								<div class="row-actions">
									<button class="action" @click="listDomain(centerDomain, false)">域内 {{ inspectedDomain.internal }} 条</button>
									<button class="action" @click="listDomain(centerDomain, true)">跨域 {{ inspectedDomain.external }} 条</button>
									<button class="action" @click="chooseDomain(centerDomain)">查看域内拓扑</button>
								</div>
								<h4>对象类型 · {{ inspectedDomain.objects.length }}</h4>
								<button v-for="o in inspectedDomain.objects" :key="o.id" class="link-row" @click="startFocus(o.id)">
									<span>{{ o.name }}</span>
									<small>聚焦 →</small>
								</button>
							</template>
							<template v-else>
								<h4>对象类型 · 0</h4>
								<p>该领域暂时没有对象类型。可在当前模型的关系清单中按编号、名称或端点查询。</p>
								<button class="action primary" @click="listAllRelations">
									<ElIcon><ListIcon /></ElIcon>查询关系清单
								</button>
							</template>
						</template>
						<template v-else-if="routeDetails.length">
							<small>路径详情</small>
							<h3>{{ savedPath ? mainPath?.name : "最短路径" }} · {{ routeDetails.length }} 跳</h3>
							<p>箭头按模型定义显示，步骤按查找顺序排列。</p>
							<button class="link-row" @click="inspectCard(routeDetails[0].from)">{{ label(routeDetails[0].from) }}</button>
							<template v-for="(step, i) in routeDetails" :key="i">
								<button class="link-row" @click="openEdge(step.edge)">
									<span>{{ step.reverse ? "↑" : "↓" }} {{ step.edge.name }}</span
									><small v-if="step.reverse">逆向经过</small>
								</button>
								<button class="link-row" @click="inspectCard(step.to)">{{ label(step.to) }}</button>
							</template>
							<button v-if="savedPath" class="action" @click="shortestMode">对比最短路径</button>
						</template>
						<template v-else-if="current">
							<button v-if="inspection" class="action" @click="inspected = ''">
								← 返回{{ inspection.kind === "cross" ? "跨域关系" : "自关联" }}
							</button>
							<small>{{ domainName(current.domainId) }} {{ current.isAbstract ? " · 抽象类型" : "" }}</small>
							<h3>
								{{ current.name }}
								<button
									class="star"
									:class="{ marked: pinned.has(current.id) }"
									:title="pinned.has(current.id) ? '移出重点对象' : '加入重点对象'"
									@click="localObjects.set(current.id, !pinned.has(current.id))"
								>
									<ElIcon><component :is="pinned.has(current.id) ? StarFilled : Star" /></ElIcon>
								</button>
							</h3>
							<small>{{ current.id }}</small>
							<div v-if="canMark(current.id)" class="node-mainline">
								<ElCheckbox :model-value="marked.has(current.id)" :disabled="savingMark" @change="toggleMainline(current.id)"
									>主线</ElCheckbox
								>
								<small>{{ view?.name || "默认主线" }}</small>
							</div>
							<p>{{ current.definition }}</p>
							<div class="row-actions">
								<button v-if="editing" class="action primary" @click="store.openObject(current.id)">编辑对象</button>
								<button v-if="editing" class="action" @click="emit('attribute', current.id)">新增属性</button>
								<button v-if="editing" class="action" @click="add('relation')">新增关系</button>
								<button v-if="editing" class="action" @click="openSettings()">图标与重点</button>
								<button
									v-if="canExpandCurrent"
									class="action"
									:class="{ on: !linesCollapsed }"
									:aria-pressed="!linesCollapsed"
									@click="toggleLines"
								>
									{{ linesCollapsed ? "展开连线" : "收起连线" }}
								</button>
								<button v-if="mode !== 'focus' || current.id !== selected" class="action" @click="startFocus(current.id)">
									设为焦点
								</button>
								<button class="action" @click="changeMode('path', current.id)">从此查路径</button>
							</div>
							<button v-if="mode === 'path' && currentPath.length" class="link-row" @click="openOverview">
								<span>← 返回路径详情</span>
							</button>
							<button v-if="typeLineage[1]" class="link-row" @click="showParent(typeLineage[1].id)">
								<span>父类型 · {{ typeLineage[1].name }}</span
								><small>查看继承 →</small>
							</button>
							<button
								v-if="mode === 'hierarchy' && children.has(current.id) && current.id !== treeRoot"
								class="link-row"
								@click="pivotTree(current.id)"
							>
								<span>直接子类型 · {{ children.get(current.id)?.length }}</span
								><small>查看分支 →</small>
							</button>
							<ElTabs :key="current.id" v-model="activePane" class="details-tabs" stretch>
								<ElTabPane :label="'业务关系 · ' + connected.length">
									<p v-if="!connected.length">暂无业务关系</p>
									<section
										v-for="(section, index) in connections"
										:key="section.key"
										class="connection-group"
										:class="{ 'same-direction': connections[index - 1]?.title === section.title }"
									>
										<h4 class="connection-title">
											<span>{{ section.title }} · {{ section.items.length }}</span>
											<span v-if="section.origin" class="inherited-source">继承自 {{ section.origin }}</span>
										</h4>
										<GraphRelationRows
											:items="section.items"
											:inherited-from="section.origin"
											:mainline="selection.has"
											:editable="canMark(current.id)"
											:saving="savingMark"
											:label="label"
											:domain="objectDomain"
											:highlight="traceMembers"
											@mark="toggleMainline"
											@preview="rowPreview = $event"
											@pick="openEdge"
										/>
									</section>
								</ElTabPane>
								<ElTabPane :label="'属性 · ' + (typeLineage[0]?.declaredNames.length ?? 0)">
									<template v-for="(owner, i) in typeLineage" :key="owner.id">
										<h4>
											{{ i ? "继承自 " + owner.name : owner.missingParent ? "可用属性" : "本类型声明" }} ·
											{{ owner.declaredNames.length }}
										</h4>
										<div class="chips">
											<span v-for="(name, j) in owner.declaredNames" :key="j">{{ name }}</span>
										</div>
									</template>
								</ElTabPane>
								<ElTabPane name="classification" :label="'分类 · ' + dimensions.length">
									<ObjectDimensions
										:key="current.id + ':' + dimensionReloadKey"
										:object-type-ref="current.id"
										:state="dimensionState"
									/>
								</ElTabPane>
								<ElTabPane name="metrics" lazy :label="configuredMetrics ? '指标 · ' + configuredMetrics.length : '指标'">
									<ObjectMetricList v-if="configuredMetrics" :items="configuredMetrics" :target-id="linkedMetricId" />
									<p v-else-if="metricError">
										指标加载失败
										<ElButton link type="primary" @click="retryMetrics++">重试</ElButton>
									</p>
									<p v-else>正在加载指标…</p>
								</ElTabPane>
							</ElTabs>
						</template>
					</aside>
				</div>
				<footer>
					<button v-if="mode === 'hierarchy' && (treeRoot || filterActive)" class="action" @click="switchTab('hierarchy')">
						查看全部继承
					</button>
					<button
						v-else-if="mode !== 'hierarchy' && (filterActive || range !== 'all' || matrixPair.length || mode !== 'all')"
						class="action"
						@click="resetGraph"
					>
						查看全部
					</button>
					<div v-if="mode === 'domains'" class="legend">
						<span><i class="blue"></i>关联最多</span><span><i></i>跨域关系</span
						><span
							>本域连接 {{ ring.list.filter(g => g.edges.length).length }} 个领域 ·
							{{ crossTotals.get(centerDomain) || 0 }} 条</span
						>
					</div>
					<div v-else-if="mode === 'focus'" class="legend">
						<span><i class="blue"></i>重点关系</span><span><i></i>其他关系</span
						><span
							>已显示 {{ depth === 1 ? displayedCount : shown.length }} /
							{{ depth === 1 ? directEdges.length : shown.length }} 条</span
						>
					</div>
					<div v-else-if="mode === 'path'" class="legend">
						<span><i class="blue"></i>模型关系方向</span
						><span>{{ savedPath ? "预设路径" : "最短路径" }} · {{ currentPath.length }} 跳</span>
					</div>
					<div v-else-if="mode === 'hierarchy'" class="legend tree-legend">
						<span>父类型<i></i>直接子类型</span
						><span>{{ explorer.cards.length }} 个类型 · {{ explorer.links.length }} 条继承关系</span>
						<button v-if="classificationCount" class="class-key" @click="openBusiness(visibleClassifications[0]!.id)">
							<b></b>业务类型 {{ classificationCount }} 种 ›
						</button>
					</div>
					<div v-else class="summary">
						对象 <b>{{ nodes.length }} / {{ available.length }}</b> <span class="sep"></span>
						{{ mode === "hierarchy" ? "继承" : "关系" }}
						<b>{{ counts }} / {{ mode === "hierarchy" ? edges.length : totalRelations }}</b>
						<span class="branch-total"
							>分支 <b>{{ shown.length }}</b></span
						>
						<span v-if="density === 'story' && projectedRoutes.length" class="branch-total"
							>主线连线 <b>{{ painted.length + projectedRoutes.length }}</b> 条，含 {{ projectedRoutes.length }} 条继承关系</span
						>
						<span v-else class="branch-total" title="直接关系按方向和端点合并计数，另列继承主线">
							画布连线
							<b
								><span class="route-count" :style="{ minWidth: String(shownBundles.length).length + 'ch' }">{{
									painted.length
								}}</span>
								/ {{ shownBundles.length }}</b
							>
							<span v-if="mainlineRoutes.length" :class="{ 'hidden-count': !projectedRoutes.length }">
								+ {{ mainlineRoutes.length }} 继承</span
							>
						</span>
					</div>
					<button
						v-if="mode === 'all' && loopCount"
						class="action loop-button"
						:class="{ on: inspection?.kind === 'loops' }"
						@click="inspectArea('loops', '')"
					>
						↻ 自关联 {{ loopCount }}
					</button>
					<button v-if="inspection?.kind === 'cross' && !detail" class="action" @click="detail = true">跨域明细</button>
					<button v-if="mode === 'all' && beforeExpansion" class="action on" @click="closeLocalView()">返回全图</button>
					<div v-if="mode === 'all' && !inspection" class="legend topology-legend">
						<span v-if="highlighted && emphasized.size" :title="emphasizedTitle"
							><i class="active-edge"></i><span>{{ emphasizedTitle }}</span></span
						>
						<span v-if="density !== 'story'"
							><i></i>{{ range === "in" ? "域内关系" : highlighted && emphasized.size ? "其他业务关系" : "业务关系" }}</span
						>
						<span v-if="density !== 'story'"><i class="dashed"></i>继承关系</span>
						<button v-if="classificationCount" class="class-key" title="定位分类区或返回对象区" @click="toggleDeck()">
							<b></b>业务类型
						</button>
					</div>
					<div v-else class="spacer"></div>
					<div class="zoom">
						<template v-if="nodes.length"
							><button title="缩小" @click="scale(1 / 1.2)">
								<ElIcon><Minus /></ElIcon>
							</button>
							<button title="还原至 100%" @click="scale(1 / zoom)">{{ Math.round(zoom * 100) }}%</button>
							<button title="放大" @click="scale(1.2)">
								<ElIcon><Plus /></ElIcon>
							</button>
							<button title="适应窗口" @click="fitWindow">
								<ElIcon><Aim /></ElIcon>
							</button> </template
						><button title="全屏" @click="toggleFull">
							<ElIcon><FullScreen /></ElIcon>
						</button>
					</div>
				</footer>
			</section>
		</section>
		<ElDrawer v-model="domainDrawer" title="领域清单" size="min(600px,95vw)" append-to-body
			><DomainOverview
				:cards="cards"
				:paths="shortcuts"
				@domain="chooseDomain"
				@focus="startFocus"
				@list="listDomain"
				@path="startPath"
		/></ElDrawer>
		<PackageImport ref="importer" @published="published" />
		<GraphSettings ref="settings" :icons="icons" :palette="palette" @saved="showSettings" />
		<ElDialog v-model="matrix" title="关系矩阵 · 行为来源领域，列为目标领域" width="min(1050px,94vw)" append-to-body>
			<div class="matrix">
				<table>
					<thead>
						<tr>
							<th>连线数</th>
							<th v-for="id in domainIds" :key="id">{{ domainName(id) }}</th>
						</tr>
					</thead>
					<tbody>
						<tr v-for="a in domainIds" :key="a">
							<th>{{ domainName(a) }}</th>
							<td v-for="b in domainIds" :key="b">
								<button
									v-if="grid.get(a + '/' + b)"
									:style="{ background: 'rgba(46,111,239,' + Math.min(0.42, 0.08 + Number(grid.get(a + '/' + b)) * 0.03) + ')' }"
									@click="chooseCell(a, b)"
								>
									{{ grid.get(a + "/" + b) }}</button
								><span v-else>·</span>
							</td>
						</tr>
					</tbody>
				</table>
			</div>
		</ElDialog>
		<ElDrawer
			v-model="listing"
			:title="'关系清单 · ' + listGroups.length + ' 条定义 · ' + rows.length + ' 个分支'"
			size="min(520px,95vw)"
			append-to-body
		>
			<p v-if="pair.length">{{ pairLabel }} <ElButton link type="primary" @click="pair = []">显示全部</ElButton></p>
			<ElInput v-model="listQuery" :prefix-icon="Search" placeholder="搜索关系编号、名称、起点或终点" clearable />
			<div v-for="g in listGroups" :key="g.id" class="list-group">
				<button
					v-if="g.items.length > 1"
					class="relation-row definition-row"
					:aria-expanded="expandedDefinitions.has(g.id)"
					@click="toggleDefinition(g.id)"
				>
					<span>{{ label(g.source) }}</span
					><strong>{{ g.name }}</strong
					><span>{{ g.items.length }} 个目标 {{ expandedDefinitions.has(g.id) ? "⌃" : "⌄" }}</span
					><small>{{ g.id }}</small>
				</button>
				<template v-if="g.items.length === 1 || expandedDefinitions.has(g.id)">
					<button v-for="e in g.items" :key="e.target" class="relation-row" @click="openEdge(e)">
						<span>{{ label(e.source) }}</span
						><strong>→ {{ e.name }} →</strong><span>{{ label(e.target) }}</span
						><small>{{ e.id }}</small>
					</button>
				</template>
			</div>
			<p v-if="!listGroups.length">暂无符合条件的关系</p>
		</ElDrawer>
		<ElDialog v-model="chooseOwner" title="为哪个对象新增属性？" width="420px" append-to-body>
			<ElSelect filterable placeholder="选择对象" @change="beginAttribute"
				><ElOption v-for="o in available" :key="o.id" :value="o.id" :label="o.name">{{ o.name }} {{ o.id }}</ElOption></ElSelect
			>
		</ElDialog>
	</section>
</template>
<script setup lang="ts">
import { computed, nextTick, onMounted, onBeforeUnmount, ref, shallowRef, watch, type Component } from "vue";
import { ElMessage } from "element-plus";
import {
	Search,
	Filter,
	EditPen,
	Plus,
	Download,
	Upload,
	Grid,
	Connection,
	Back,
	Switch,
	Aim,
	Share,
	Guide,
	Check,
	Star,
	Close,
	Minus,
	FullScreen,
	Refresh,
	Rank,
	SetUp,
	Box,
	ArrowDown,
	Right,
	StarFilled
} from "@element-plus/icons-vue";
import { useRoute } from "vue-router";
import BusinessInstances from "../../classification/BusinessInstances.vue";
import BusinessTypeMap from "../../classification/BusinessTypeMap.vue";
import ClassificationNodes from "./ClassificationNodes.vue";
import ClassBranches from "./ClassBranches.vue";
import { branchLayout, compactFrame, maxOverviewZoom, minOverviewZoom, type Expansion } from "../classification-layout";
import { domainColors, domainFills, palette } from "../graph-colors";
import { useClassificationCanvas } from "../use-classification-canvas";
import { classStacks, placeClassStacks } from "../classification-nodes";
import { exportView, serializeModel } from "../graph-export";
import { objectModelApi } from "../api";
import { useObjectModelStore } from "../store";
import ObjectDimensions from "@/modules/classification/ObjectDimensions.vue";
import ObjectMetricList from "@/modules/metrics/ObjectMetricList.vue";
import { loadMetricIndex, type MetricSummary } from "@/modules/metrics/workbench.js";
import { applies } from "@/modules/classification/model";
import type { useDimensions } from "@/modules/classification/useDimensions";
import GraphSettings from "./GraphSettings.vue";
import GraphExplorer from "./GraphExplorer.vue";
import { exploreLayout, groupDomains, neighbors, routeSteps, lineage, treeInsets, type Neighbor } from "../exploration";
import GraphCatalog from "./GraphCatalog.vue";
import GraphBranches from "./GraphBranches.vue";
import GraphRelationRows from "./GraphRelationRows.vue";
import { cardinalityText, relationTargetIds, type GraphPackage } from "../types";
import PanelIcon from "../../../components/PanelIcon.vue";
import {
	graphIcons as icons,
	MatrixIcon,
	ListIcon,
	SettingsIcon,
	RouteIcon,
	FocusIcon,
	TreeIcon,
	TopologyIcon
} from "../graph-icons";
import {
	byDefinition,
	displayBranches,
	inspectBranches,
	collectMainlines,
	hasMainline,
	inheritedBetween,
	mainlineNodes,
	mainlineSelection,
	toggleBranch,
	type Density
} from "../graph-density";
import { routeTopology, placeLabels, placeFocusLabels, groupWires } from "../topology-routing";
import DomainOverview from "./DomainOverview.vue";
import {
	branchKey,
	bundleBranches,
	focusBranches,
	type BranchBundle,
	branches,
	declaringTypes,
	inheritedBranches,
	type InheritedBranch,
	layout,
	nodeWidth,
	nodeHeight,
	relationDegrees,
	neighborhood,
	shortestPath,
	type Branch
} from "../topology";
import PackageImport from "./PackageImport.vue";

const emit = defineEmits<{ manual: []; attribute: [id: string] }>();
const store = useObjectModelStore();
const { dimensionState, metricRevision } = defineProps<{
	dimensionState: ReturnType<typeof useDimensions>;
	metricRevision: number;
}>();
const { catalog: classificationCatalog, reloadKey: dimensionReloadKey } = dimensionState;
const dimensions = computed(() =>
	(classificationCatalog.value?.classificationDimensions ?? []).filter(d => applies(d, current.value?.id ?? ""))
);
const graphRoute = useRoute();
const showClassifications = ref(true);
const classificationStacks = computed(() => {
	const data = classificationCatalog.value;
	return classStacks(data?.classificationDimensions ?? [], data?.types ?? [], data?.classificationNodeStats ?? []);
});
const filterableDimensions = computed(
	() => new Set(classificationCatalog.value?.classificationDimensions?.filter(d => d.filter).map(d => d.id))
);
const businessInstances = ref<InstanceType<typeof BusinessInstances>>();
const businessOwner = ref(""),
	businessDim = ref(""),
	businessTerm = ref("");
const businessGroups = computed(() =>
	[...classificationStacks.value.values()].map(g => ({ id: g.id, name: g.items[0]!.ownerName, items: g.items }))
);
function openBusiness(id: string, dim = "", term = "") {
	businessOwner.value = id;
	businessDim.value = dim;
	businessTerm.value = term;
}
const classificationHeights = computed(
	() => new Map(showClassifications.value ? [...classificationStacks.value].map(([id, g]) => [id, g.height] as const) : [])
);
const importer = ref<InstanceType<typeof PackageImport>>();
const settings = ref<InstanceType<typeof GraphSettings>>();
const expanded = ref(false),
	stage = ref<HTMLElement>();
// The catalog determines which layout to use. Wait for both initial requests
// and the real stage size once, keeping the graph visible on later refreshes.
const stageMeasured = ref(false);
const firstLayoutReady = ref(false);
watch(
	() => stageMeasured.value && !store.loading && (!dimensionState.loading.value || !!store.loadError),
	() => {
		firstLayoutReady.value = true;
	},
	{ once: true }
);
const tabs = [
	{ id: "all", label: "全量拓扑", icon: TopologyIcon },
	{ id: "domains", label: "领域总览", icon: MatrixIcon },
	{ id: "focus", label: "对象聚焦", icon: FocusIcon },
	{ id: "path", label: "路径探索", icon: RouteIcon },
	{ id: "hierarchy", label: "类型继承", icon: TreeIcon }
];
const arrowStyles = {
	soft: { size: 7, color: "#829bbb" },
	strong: { size: 7.5, color: "var(--edge-active)" },
	inherited: { size: 8, color: "var(--edge-inherited)" }
};
const editing = ref(false),
	mode = ref("all"),
	viewId = ref("all"),
	category = ref(""),
	group = ref(""),
	domain = ref("");
const selected = ref(""),
	hovered = ref(""),
	linesCollapsed = ref(false),
	target = ref(""),
	depth = ref(1),
	direction = ref("both"),
	directed = ref(true),
	range = ref("all");
const detail = ref(false),
	listing = ref(false),
	matrix = ref(false),
	filtering = ref(false),
	savedPath = ref(""),
	search = ref("");
const pair = ref<string[]>([]),
	linkSelection = ref<{ id: string; target?: string; inherited?: InheritedBranch }>(),
	bundle = ref<Pick<Branch, "source" | "target">>(),
	listQuery = ref("");
const presentation = computed(() =>
	store.packages.length === 1 && store.visibleObjects.every(o => o.packageId === store.packages[0].id)
		? store.packages[0]
		: undefined
);
const viewKey = (owner: string, id: string) => JSON.stringify([owner, id]);
const views = computed(() => {
	const owners = presentation.value
		? [presentation.value]
		: [{ id: "", name: "", views: store.workspacePresentation.views }, ...store.packages];
	return owners.flatMap(owner =>
		(owner.views ?? []).map(view => ({
			key: viewKey(owner.id, view.id),
			owner: owner.id,
			title: owners.length > 1 && owner.name ? owner.name + " · " + view.name : view.name,
			view
		}))
	);
});
const selectedView = computed(() => views.value.find(v => v.key === viewId.value));
const view = computed(() => selectedView.value?.view);
const mainlines = computed(() => views.value.filter(v => hasMainline(v.view)));
const mainlineChoices = computed(() =>
	editing.value ? views.value : views.value.filter(v => hasMainline(v.view) || v === selectedView.value)
);
const allSelected = computed(() => viewId.value === "all");
const singleMainline = computed(() => !!view.value || (allSelected.value && mainlines.value.length === 1));
const personalOnly = computed(() => viewId.value === "personal");
const highlighted = computed(() => viewId.value !== "off");
const allTitle = computed(() => (mainlines.value.length ? "全部主线 (" + mainlines.value.length + ")" : "默认视图"));
const mainlineTitle = computed(
	() => selectedView.value?.title ?? (allSelected.value ? allTitle.value : personalOnly.value ? "个人重点" : "不突出主线")
);
const emphasizedTitle = computed(() => {
	if (detailEdges.value || wireFocus.value) return "当前查看的关系";
	if (active.value) return label(active.value) + " 的关联关系" + mainlineHint(active.value);
	return allSelected.value ? (mainlines.value.length ? "全部主线" : "重点关系") : mainlineTitle.value;
});
const modelTitle = computed(() => presentation.value?.name || "对象图谱");
const versionLabel = computed(() => presentation.value?.version.replace(/^v?/i, "v"));
const root = ref<HTMLElement>(),
	catalogOpen = ref(false),
	narrow = ref(false);
// Keep manual toggles within a view. A narrow catalog overlays the canvas.
watch([() => mode.value === "all", narrow], ([topology, overlay]) => {
	catalogOpen.value = !topology && !overlay;
});
const searchBox = ref<{ focus: () => void }>();
const matrixPair = ref<string[]>([]);
const domainDrawer = ref(false),
	inspected = ref(""),
	page = ref(0),
	onlyKeys = ref(false),
	unfold = ref(false),
	tree = ref(""),
	pivot = ref("");
const hasFilterOptions = computed(() => !!(presentation.value?.categories?.length || view.value?.groups?.length));
const filterActive = computed(() => !!(domain.value || group.value || category.value));
watch(hasFilterOptions, available => {
	if (!available) filtering.value = false;
});
function openSettings(create = false) {
	const owner = actionOwner.value;
	if (owner === undefined) return ElMessage.info("请先选中要设置的对象");
	const viewId = selectedView.value?.owner === owner ? selectedView.value.view.id : "";
	settings.value?.open(owner, viewId, current.value?.id, create);
}
function showSettings(owner: string, id: string) {
	resetGraph();
	chooseView(viewKey(owner, id));
}
const domainName = (id: string) => store.domainNameMap.get(id) ?? id;
const available = computed(() => (firstLayoutReady.value ? store.visibleObjects : []));
const allObjects = computed(() => new Map(available.value.map(o => [o.id, o])));
const allRelations = computed(() => new Map(store.visibleRelations.map(r => [r.id, r])));
const selectedLink = computed(() => linkSelection.value && allRelations.value.get(linkSelection.value.id));
const linkTargets = computed(() => (selectedLink.value ? relationTargetIds(selectedLink.value) : []));
const linkTarget = computed(() => {
	const targetId = linkSelection.value?.target;
	if (targetId && linkTargets.value.includes(targetId)) return targetId;
	return linkTargets.value.length === 1 ? linkTargets.value[0] : undefined;
});
function label(id: string) {
	return allObjects.value.get(id)?.name ?? id;
}
const domainTones = computed(() =>
	domainColors(
		store.packages,
		store.domains.map(d => d.domainId)
	)
);
function domainStyle(id: string, owner?: GraphPackage) {
	const key = owner?.domains.find(d => d.domainId === id)?.id;
	const defaults = owner?.appearance?.domainDefaults?.find(s => s.id === key);
	return {
		domainColor: domainTones.value.get(id) ?? palette.get("blue")!,
		domainIcon: icons.get(defaults?.iconKey ?? "") ?? Box
	};
}
const styles = computed(() => {
	const map = new Map<string, { color: string; icon: Component; domainColor: string; domainIcon: Component; fill?: string }>();
	const packages = new Map(store.packages.map(p => [p.id, p]));
	for (const item of store.visibleObjects) {
		const p = packages.get(item.packageId ?? "");
		const { domainColor, domainIcon } = domainStyle(item.domainId, p);
		const override = (p ?? store.workspacePresentation).appearance?.objectOverrides?.find(s => s.id === item.id);
		const color = palette.get(override?.colorKey ?? "") ?? domainColor;
		const icon = icons.get(override?.iconKey ?? "") ?? domainIcon;
		map.set(item.id, { color, icon, domainColor, domainIcon, fill: domainFills.get(domainColor) });
	}
	return map;
});
const filtered = computed(() => {
	const categories = new Set([category.value]);
	for (let n = 0; n < (presentation.value?.categories?.length ?? 0); n++) {
		const size = categories.size;
		for (const c of presentation.value?.categories ?? []) if (c.parentId && categories.has(c.parentId)) categories.add(c.id);
		if (size === categories.size) break;
	}
	const members = view.value?.groups?.find(g => g.id === group.value)?.objectIds;
	return available.value.filter(
		o =>
			(!domain.value || o.domainId === domain.value) &&
			(!category.value || o.categoryIds?.some(c => categories.has(c))) &&
			(!members || members.includes(o.id))
	);
});
const catalogGroups = computed(() => {
	const directory = new Map(store.domains.map(d => [d.domainId, d]));
	return groupDomains(store.domains, available.value).map(({ id, objects }) => {
		const style = (objects.length ? styles.value.get(objects[0].id) : undefined) ?? domainStyle(id, presentation.value);
		return {
			id,
			name: domainName(id),
			description: directory.get(id)?.description,
			objects,
			tone: style.domainColor,
			icon: style.domainIcon
		};
	});
});
const allBranches = computed(() => branches(available.value, store.visibleRelations));
const selectedBranches = computed(() => {
	const link = selectedLink.value;
	if (!link) return [];
	return allBranches.value.filter(e => e.id === link.id && (!linkTarget.value || e.target === linkTarget.value));
});
const editableLinks = computed(() =>
	selectedLink.value && canMark(selectedLink.value.sourceType)
		? linkSelection.value?.inherited
			? [linkSelection.value.inherited]
			: selectedBranches.value
		: []
);
const bundleMembers = computed(() => {
	const endpoints = bundle.value;
	return endpoints
		? [...allBranches.value, ...projectedMainline.value].filter(
				e =>
					e.source === endpoints.source && e.target === endpoints.target && (density.value !== "story" || selection.value.has(e))
			)
		: [];
});
const totalRelations = computed(() => new Set(allBranches.value.map(e => e.id)).size);
const degrees = computed(() => relationDegrees(allBranches.value));
const edges = computed(() => branches(filtered.value, store.visibleRelations, mode.value === "hierarchy"));
function same(edge: Branch) {
	return allObjects.value.get(edge.source)?.domainId === allObjects.value.get(edge.target)?.domainId;
}
const scopes = computed(() =>
	[
		{ id: "all", title: "全部" },
		{ id: "in", title: "域内" },
		{ id: "out", title: "跨域" }
	].map(opt => ({
		...opt,
		count: new Set(edges.value.filter(e => opt.id === "all" || same(e) === (opt.id === "in")).map(e => e.id)).size
	}))
);
const activeRange = computed(() => scopes.value.find(s => s.id === range.value) ?? scopes.value[0]);
function setRange(id: string) {
	if (mode.value === "all") dismiss();
	range.value = id;
	matrixPair.value = [];
}
function chooseCell(a: string, b: string) {
	storyFrame.value = undefined;
	matrix.value = false;
	range.value = "all";
	matrixPair.value = [a, b];
	dismiss();
}
function inRange(e: Branch) {
	if (matrixPair.value.length) return home(e.source) === matrixPair.value[0] && home(e.target) === matrixPair.value[1];
	return range.value === "all" || same(e) === (range.value === "in");
}
const edgeScope = computed(() => edges.value.filter(inRange));
const stories = computed(() =>
	views.value.flatMap(v => (v.view.paths ?? []).map(path => ({ ...path, viewId: v.key, key: JSON.stringify([v.key, path.id]) })))
);
const mainPath = computed(() => stories.value.find(p => p.key === savedPath.value));
const allMainlines = computed(() =>
	collectMainlines(
		allBranches.value,
		mainlines.value.map(v => v.view)
	)
);
const selection = computed(() =>
	allSelected.value ? allMainlines.value : collectMainlines(allBranches.value, view.value ? [view.value] : [])
);
const marked = computed(() => new Set(selection.value.byObject.keys()));
const projectedMainline = computed(() => {
	if (mode.value !== "all" || !selection.value.inherited.size || matrixPair.value.length) return [];
	const visible = new Set(filtered.value.filter(o => marked.value.has(o.id)).map(o => o.id));
	return inheritedBetween(available.value, allBranches.value, visible).filter(e => selection.value.has(e) && inRange(e));
});
function mainlineHint(id: string) {
	const names = selection.value.byObject.get(id);
	return allSelected.value && names?.length ? " · 主线 " + names.join("、") : "";
}
const spine = computed(() => edges.value.filter(e => selection.value.has(e)));
const densities = [
	{ id: "dynamic", title: "动态", hint: "按拥挤程度收起连线，分类块仅预览部分节点，可按需展开" },
	{ id: "full", title: "完整", hint: "显示当前范围的全部连线，保留所有关联类型，分类块可按需展开或收起" }
] as const;
type PreferredDensity = Exclude<Density, "story">;
const preferredDensity = ref<PreferredDensity>("dynamic");
const routing = ref<"diagonal" | "independent" | "bundled">("diagonal");
const bundled = computed(() => mode.value === "all" && routing.value === "bundled");
const diagonal = computed(() => mode.value === "all" && routing.value === "diagonal");
const storyFrame = ref<{
	title: string;
	range: string;
	view: string;
	group: string;
	zoom: number;
	pan: { x: number; y: number };
	moved: boolean;
}>();
// Only explicit area controls change the canvas. Object and relation details use the complete model.
const inspection = ref<{ kind: "cross" | "loops"; id: string }>();
const peer = ref<string>(),
	definition = ref(""),
	previewEdge = ref<Branch>();
const home = (id: string) => allObjects.value.get(id)?.domainId ?? "";
const objectDomain = (id: string) => domainName(home(id));
const inspectionEdges = computed(() => (density.value === "story" ? [...mainEdges.value] : shown.value));
const breakdown = computed(() =>
	inspection.value ? inspectBranches(inspectionEdges.value, inspection.value, home, peer.value, definition.value) : undefined
);
const loopCount = computed(() => inspectionEdges.value.filter(e => e.source === e.target).length);
const shownBundles = computed(() => bundleBranches(shown.value));
const mainEdges = computed(() => new Set(shown.value.filter(selection.value.has)));
// Personal stars affect browsing only. The mainline-only view always uses the saved branches.
const keyEdges = computed(() =>
	density.value === "story" ? mainEdges.value : new Set(highlighted.value ? shown.value.filter(isKey) : [])
);
// Visibility in the condensed overview is independent of visual emphasis.
const retainedMainEdges = computed(() =>
	highlighted.value ? keyEdges.value : new Set(shown.value.filter(allMainlines.value.has))
);
function hasVisibleNode(ids: Map<string, string[]>) {
	return range.value === "all" && nodes.value.some(node => ids.has(node.id));
}
const hasStory = computed(
	() => mainEdges.value.size > 0 || projectedMainline.value.length > 0 || hasVisibleNode(selection.value.byObject)
);
// With no mainline selected, focus previews all mainlines in the current range.
const canFocus = computed(() =>
	view.value || allSelected.value
		? hasStory.value
		: shown.value.some(allMainlines.value.has) || hasVisibleNode(allMainlines.value.byObject)
);
const density = computed<Density>(() => {
	if (mode.value !== "all" || matrixPair.value.length) return "full";
	if (storyFrame.value && hasStory.value) return "story";
	return range.value === "out" ? "full" : preferredDensity.value;
});
function chooseDensity(choice: PreferredDensity) {
	if (beforeExpansion.value) closeLocalView();
	hovered.value = "";
	preferredDensity.value = choice;
	clearTerm();
	nextTick(() => {
		const d = diagram.value;
		if (d.forest && (zoom.value < 0.5 || pan.value.y + d.height * zoom.value < viewport.value.h * 0.45)) fit();
	});
}
function enterStory() {
	if (!canFocus.value || storyFrame.value) return;
	dismiss();
	storyFrame.value = {
		title: range.value === "out" ? "跨域" : preferredDensity.value === "dynamic" ? "动态" : "完整",
		range: range.value,
		view: viewId.value,
		group: group.value,
		zoom: zoom.value,
		pan: { ...pan.value },
		moved
	};
	if (!view.value) viewId.value = "all";
}
function leaveStory() {
	const frame = storyFrame.value;
	if (!frame) return;
	dismiss();
	storyFrame.value = undefined;
	range.value = frame.range;
	viewId.value = frame.view;
	group.value = frame.group;
	nextTick(() => {
		zoom.value = frame.zoom;
		pan.value = frame.pan;
		moved = frame.moved;
	});
}
function chooseDefinition(id: string) {
	definition.value = id;
	previewEdge.value = undefined;
	linkSelection.value = undefined;
	bundle.value = undefined;
}
function choosePeer(id?: string) {
	peer.value = id;
	chooseDefinition("");
}
// Keep the stage width fixed while inspecting. Reuse an open panel, otherwise
// float any requested details above the graph and restore the prior selection on exit.
function panelSnapshot() {
	return {
		open: detail.value,
		selected: selected.value,
		inspected: inspected.value,
		linesCollapsed: linesCollapsed.value,
		bundle: bundle.value,
		link: linkSelection.value,
		scroll: detailPanel.value?.scrollTop ?? 0
	};
}
const beforeExpansion = ref<ReturnType<typeof panelSnapshot>>();
function closeLocalView() {
	const prior = beforeExpansion.value;
	dismiss();
	if (!prior) return;
	selected.value = prior.selected;
	if (!prior.open) return;
	detail.value = true;
	inspected.value = prior.inspected;
	linesCollapsed.value = prior.linesCollapsed;
	bundle.value = prior.bundle;
	linkSelection.value = prior.link;
	nextTick(() => {
		if (detailPanel.value) detailPanel.value.scrollTop = prior.scroll;
	});
}
function inspectArea(kind: "cross" | "loops", id: string) {
	if (inspection.value?.kind === kind && inspection.value.id === id) return closeLocalView();
	beforeExpansion.value ??= panelSnapshot();
	linesCollapsed.value = false;
	hovered.value = "";
	inspected.value = "";
	choosePeer();
	inspection.value = { kind, id };
	detail.value = beforeExpansion.value.open || kind === "loops";
}
function toggleLines() {
	if (beforeExpansion.value) return closeLocalView();
	if (linesCollapsed.value) beforeExpansion.value = panelSnapshot();
	hovered.value = "";
	linesCollapsed.value = !linesCollapsed.value;
}
const savingMark = ref(false);
function canMark(id: string) {
	return editing.value && !!view.value && (allObjects.value.get(id)?.packageId ?? "") === selectedView.value?.owner;
}
async function toggleMainline(item: string | Branch) {
	if (savingMark.value || !canMark(typeof item === "string" ? item : item.source)) return;
	const activeView = selectedView.value;
	if (!activeView) return;
	const { owner, view: original } = activeView;
	const version = store.modelVersion;
	const current = mainlineSelection(allBranches.value, original);
	let emphasis;
	if (typeof item === "string") {
		const ids = new Set(current.objectIds);
		if (ids.has(item)) ids.delete(item);
		else ids.add(item);
		emphasis = mainlineNodes([...ids], current.branches, current.inheritedBranches);
	} else emphasis = toggleBranch(current, item);
	const next = views.value
		.filter(v => v.owner === owner)
		.map(v => (v.key === activeView.key ? { ...original, emphasis } : v.view));
	savingMark.value = true;
	try {
		await objectModelApi.savePresentation({ packageId: owner, views: next }, version);
		await store.loadGraph();
	} catch (e) {
		ElMessage.error((e as Error).message);
	} finally {
		savingMark.value = false;
	}
}
const currentPath = computed(() => {
	if (mode.value !== "path") return [];
	const path = mainPath.value;
	if (path) {
		const matches = path.steps.map(s => edgeScope.value.find(e => e.id === s.relationId && e.target === s.targetId));
		return matches.every(Boolean) ? (matches as Branch[]) : [];
	}
	return selected.value && target.value ? shortestPath(edgeScope.value, selected.value, target.value, directed.value) : [];
});
const nodes = computed<typeof available.value>(() => {
	if (mode.value === "focus" && depth.value === 1 && selected.value) {
		const ids = new Set([selected.value, ...pageGroups.value.map(g => g.id)]);
		return filtered.value.filter(o => ids.has(o.id));
	}
	if (mode.value === "focus" && selected.value) {
		const ids = neighborhood(focusScope.value, selected.value, depth.value, direction.value);
		return filtered.value.filter(o => ids.has(o.id));
	}
	if (mode.value === "path" && (target.value || savedPath.value)) {
		const ids = new Set(currentPath.value.flatMap(e => [e.source, e.target]));
		return filtered.value.filter(o => ids.has(o.id));
	}
	return filtered.value;
});
const shown = computed(() => {
	if (mode.value === "path") return currentPath.value;
	if (mode.value === "focus" && depth.value === 1) return directEdges.value;
	if (mode.value === "focus" && selected.value)
		return focusBranches(focusScope.value, selected.value, depth.value, direction.value);
	const ids = new Set(nodes.value.map(o => o.id));
	return edgeScope.value.filter(e => ids.has(e.source) && ids.has(e.target));
});
const counts = computed(() => new Set(shown.value.map(e => e.id)).size);
const stats = computed(() => [...filtered.value].sort((a, b) => (degrees.value.get(b.id) ?? 0) - (degrees.value.get(a.id) ?? 0)));
const localObjects = ref(new Map<string, boolean>()),
	localLinks = ref(new Map<string, boolean>());
const pinned = computed(() => {
	const defaults = personalOnly.value ? [] : marked.value.size ? [...marked.value] : undefined;
	const ids = new Set(
		defaults !== undefined
			? defaults
			: [...available.value]
					.sort((a, b) => (degrees.value.get(b.id) ?? 0) - (degrees.value.get(a.id) ?? 0))
					.slice(0, 5)
					.map(o => o.id)
	);
	for (const [id, show] of localObjects.value)
		if (show) ids.add(id);
		else ids.delete(id);
	return ids;
});
const pins = computed(() => {
	const list = Array.from(pinned.value).flatMap(id => {
		const o = allObjects.value.get(id);
		return o ? [o] : [];
	});
	if (!allSelected.value || list.length <= 5) return list;
	// Keep the catalog usable when many mainlines overlap. Retain explicit personal stars.
	return list
		.sort((a, b) => (degrees.value.get(b.id) ?? 0) - (degrees.value.get(a.id) ?? 0))
		.filter((o, i) => i < 5 || localObjects.value.get(o.id));
});
function isKey(e: Branch) {
	return localLinks.value.get(branchKey(e)) ?? selection.value.has(e);
}
const linkMarked = computed(() => selectedBranches.value.some(isKey));
function flipLink() {
	const next = !linkMarked.value;
	for (const edge of selectedBranches.value) localLinks.value.set(branchKey(edge), next);
}
function keyBranch(e: Branch) {
	return mode.value === "all" && keyEdges.value.has(e);
}
const emphasized = computed(() => {
	const ids = new Set<string>();
	if (!highlighted.value || mode.value !== "all") return ids;
	if (range.value === "all" && !matrixPair.value.length) {
		for (const id of marked.value) ids.add(id);
		if (density.value !== "story") for (const [id, on] of localObjects.value) if (on) ids.add(id);
	}
	for (const e of [...keyEdges.value, ...projectedMainline.value]) {
		ids.add(e.source);
		ids.add(e.target);
	}
	return ids;
});
const retained = computed(() => new Set((breakdown.value?.visible ?? canvasEdges.value).flatMap(e => [e.source, e.target])));
// Use the panel's current level, not the transient hover or the saved navigation target.
const detailObject = computed(() =>
	mode.value === "all" && detail.value && (!selectedLink.value || linkSelection.value?.inherited) && !bundle.value
		? inspected.value
		: ""
);
const detailEdges = computed(() => {
	if (exploring.value && listing.value && manualRows.value) return new Set(manualRows.value);
	if (!detail.value) return;
	if (mode.value === "hierarchy" && inspected.value)
		return new Set(shown.value.filter(e => e.source === inspected.value || e.target === inspected.value));
	if (linkSelection.value?.inherited) return;
	const link = selectedLink.value,
		pair = bundle.value;
	if (!link && !pair) return;
	const matches = shown.value.filter(e =>
		link
			? e.id === link.id && (!linkTarget.value || e.target === linkTarget.value)
			: e.source === pair?.source && e.target === pair.target
	);
	return matches.length ? new Set(matches) : undefined;
});
function important(id: string) {
	if (detailObject.value === id) return true;
	if (wireFocus.value) return wireFocus.value.nodes.has(id);
	if (previewEdge.value) return previewEdge.value.source === id || previewEdge.value.target === id;
	if (inspection.value) return retained.value.has(id);
	if (active.value) return active.value === id;
	return emphasized.value.has(id);
}
function muted(id: string) {
	if (detailObject.value === id) return false;
	if (wireFocus.value) return !important(id);
	if (previewEdge.value) return !important(id);
	if (inspection.value || density.value === "story") return !important(id) && !retained.value.has(id);
	if (active.value) return !adjacent.value.has(id);
	return (range.value !== "all" || matrixPair.value.length > 0) && !retained.value.has(id);
}
const active = computed(() => {
	if (inspection.value || detailEdges.value) return "";
	return detailObject.value || hovered.value || (mode.value === "focus" ? selected.value : "");
});
// Keep the same set of routes when a hover becomes a selection, even as
// the panel opens and the pointer passes over other nodes.
const lineOwner = computed(() => (mode.value === "all" && !linesCollapsed.value ? active.value : ""));
const adjacent = computed(() => {
	const ids = new Set([active.value]);
	for (const { edge } of inheritedRoutes.value) {
		ids.add(edge.source);
		ids.add(edge.target);
	}
	for (const e of canvasEdges.value)
		if (e.source === active.value || e.target === active.value) {
			ids.add(e.source);
			ids.add(e.target);
		}
	return ids;
});
const current = computed(() => allObjects.value.get(inspected.value || selected.value));
const metricIndex = shallowRef<Map<string, MetricSummary[]>>();
const metricError = ref(false);
const retryMetrics = ref(0);
const configuredMetrics = computed(() => {
	if (current.value && metricIndex.value) return metricIndex.value.get(current.value.id) ?? [];
	return undefined;
});
// One snapshot covers every type. Invalidate on save or model refresh, not on each node click.
watch(
	[() => !!(detail.value && current.value), () => metricRevision, dimensionReloadKey, retryMetrics],
	async ([visible, revision, model], [, previousRevision, previousModel], onCleanup) => {
		if (revision !== previousRevision || model !== previousModel) metricIndex.value = undefined;
		if (!visible || metricIndex.value) return;
		metricError.value = false;
		const request = new AbortController();
		onCleanup(() => request.abort());
		try {
			const index = await loadMetricIndex(request.signal);
			if (!request.signal.aborted) metricIndex.value = index;
		} catch {
			if (!request.signal.aborted) metricError.value = true;
		}
	},
	{ immediate: true }
);
const actionOwner = computed(() =>
	current.value ? (current.value.packageId ?? "") : (selectedView.value?.owner ?? store.defaultPackageId)
);
const detailPanel = ref<HTMLElement>();
const detailKey = computed(() => {
	if (selectedLink.value) return JSON.stringify(["relation", selectedLink.value.id, linkTarget.value]);
	if (bundle.value) return JSON.stringify(["bundle", bundle.value.source, bundle.value.target]);
	return inspected.value || inspection.value?.id || inspectedDomain.value?.id || current.value?.id;
});
const typeLineage = computed(() => lineage(current.value, allObjects.value));
function inheritedFor(id: string) {
	const chain = id === current.value?.id ? typeLineage.value : lineage(allObjects.value.get(id), allObjects.value);
	if (chain.length < 2) return [];
	return inheritedBranches(allBranches.value, id, new Set(chain.slice(1).map(o => o.id)));
}
function isInherited(edge?: { id: string }): edge is InheritedBranch {
	return !!edge && "declarations" in edge;
}
function sourcesFor(edge: InheritedBranch) {
	const ids = new Set(declaringTypes(edge));
	return typeLineage.value.filter(owner => ids.has(owner.id));
}
function sourceNames(edge: InheritedBranch) {
	return declaringTypes(edge).map(label).join("、");
}
const inheritedConnections = computed(() => (current.value ? inheritedFor(current.value.id) : []));
const connected = computed(() => {
	const id = current.value?.id;
	if (!id) return [];
	return [...allBranches.value.filter(e => e.source === id || e.target === id), ...inheritedConnections.value];
});
const connections = computed(() => {
	const sections = new Map<string, { key: string; title: string; origin: string; depth: number; items: Branch[] }>();
	const directions = ["出向关系", "入向关系", "自关联"];
	for (const edge of connected.value) {
		const title = directions[edge.source === edge.target ? 2 : edge.source === current.value?.id ? 0 : 1];
		const sources = isInherited(edge) ? sourcesFor(edge) : [];
		const key = JSON.stringify([title, ...sources.map(o => o.id)]);
		if (!sections.has(key))
			sections.set(key, {
				key,
				title,
				origin: sources.map(o => o.name).join("、"),
				depth: sources.length ? typeLineage.value.indexOf(sources[0]) : 0,
				items: []
			});
		sections.get(key)!.items.push(edge);
	}
	return [...sections.values()].sort((a, b) => directions.indexOf(a.title) - directions.indexOf(b.title) || a.depth - b.depth);
});
// Keep the diagram's branch identities when a group opens in the drawer.
const manualRows = shallowRef<Branch[]>();

const pairType = ref<"domains" | "cross">("domains");
const pairLabel = computed(() => {
	const [a, b] = pair.value;
	if (pairType.value === "cross") return domainName(a) + " · 跨域";
	return domainName(a) + " → " + domainName(b);
});
function includesPair(e: Branch) {
	const [a, b] = pair.value;
	if (!a) return true;
	const from = allObjects.value.get(e.source)?.domainId,
		to = allObjects.value.get(e.target)?.domainId;
	if (pairType.value === "cross") return from !== to && (from === a || to === a);
	return from === a && to === b;
}
const rows = computed(() =>
	(manualRows.value ?? shown.value).filter(
		e =>
			includesPair(e) &&
			[label(e.source), e.name, label(e.target), e.id].join(" ").toLowerCase().includes(listQuery.value.trim().toLowerCase())
	)
);
const listGroups = computed(() => byDefinition(rows.value));
const expandedDefinitions = ref(new Set<string>());
function toggleDefinition(id: string) {
	if (expandedDefinitions.value.has(id)) expandedDefinitions.value.delete(id);
	else expandedDefinitions.value.add(id);
}
watch(listing, () => expandedDefinitions.value.clear());
const visibleGroups = computed(() => {
	if (!filterActive.value) return catalogGroups.value;
	const visible = new Set(filtered.value);
	return catalogGroups.value.flatMap(group => {
		if (!group.objects.length) return mode.value === "domains" ? [group] : [];
		const objects = group.objects.filter(o => visible.has(o));
		return objects.length ? [{ ...group, objects }] : [];
	});
});
const domainIds = computed(() => visibleGroups.value.map(d => d.id));
const grid = computed(() => {
	const totals = new Map<string, number>();
	for (const edge of edges.value) {
		const key = allObjects.value.get(edge.source)?.domainId + "/" + allObjects.value.get(edge.target)?.domainId;
		totals.set(key, (totals.get(key) ?? 0) + 1);
	}
	return totals;
});
const crossTotals = computed(() => {
	const totals = new Map<string, number>();
	for (const edge of density.value === "story" ? mainEdges.value : edgeScope.value) {
		if (same(edge)) continue;
		for (const id of [edge.source, edge.target]) {
			const key = allObjects.value.get(id)?.domainId;
			if (key) totals.set(key, (totals.get(key) ?? 0) + 1);
		}
	}
	return totals;
});
const cards = computed(() =>
	visibleGroups.value.map(group => ({
		...group,
		internal: grid.value.get(group.id + "/" + group.id) ?? 0,
		external: crossTotals.value.get(group.id) ?? 0
	}))
);
const inspectedDomain = computed(() =>
	mode.value === "domains" ? cards.value.find(d => d.id === centerDomain.value) : undefined
);
const routeDetails = computed(() =>
	mode.value === "path" && !inspected.value && currentPath.value.length
		? routeSteps(savedPath.value ? currentPath.value[0].source : selected.value, currentPath.value)
		: []
);
function openOverview() {
	dismiss();
	detail.value = true;
}
const shortcuts = computed(() => {
	const ids = new Set(shown.value.map(e => JSON.stringify([e.id, e.target])));
	return views.value.flatMap(({ owner, view, title }) =>
		(view.paths ?? [])
			.filter(p => p.steps.length && p.steps.every(s => ids.has(JSON.stringify([s.relationId, s.targetId]))))
			.map(p => ({
				owner,
				view: view.id,
				id: p.id,
				name: p.name,
				title: title + " · " + p.steps.map(s => allRelations.value.get(s.relationId)?.name).join(" → ")
			}))
	);
});
function startPath(p: { owner: string; view: string; id: string }) {
	domainDrawer.value = false;
	resetGraph();
	viewId.value = viewKey(p.owner, p.view);
	changeMode("path");
	savedPath.value = JSON.stringify([viewId.value, p.id]);
}
function startFocus(id: string) {
	domainDrawer.value = false;
	onlyKeys.value = false;
	unfold.value = false;
	depth.value = 1;
	direction.value = "both";
	changeMode("focus", id);
}
function openBundle(edge: BranchBundle) {
	clearTrace();
	bundle.value = undefined;
	if (edge.members.length === 1) return openEdge(edge.members[0]);
	linkSelection.value = undefined;
	bundle.value = { source: edge.source, target: edge.target };
	detail.value = true;
}
function listAllRelations() {
	openList();
	manualRows.value = allBranches.value;
}
function listDomain(id: string, cross: boolean) {
	domainDrawer.value = false;
	openList(id, id, cross ? "cross" : "domains");
}
function openList(a?: string, b?: string, type: "domains" | "cross" = "domains") {
	manualRows.value = undefined;
	pairType.value = type;
	pair.value = a && b ? [a, b] : [];
	listQuery.value = "";
	matrix.value = false;
	listing.value = true;
}
let previousScroll = 0;
function openEdge(edge: { id: string; target?: string }) {
	clearTrace();
	if (!selectedLink.value) previousScroll = detailPanel.value?.scrollTop ?? 0;
	previewEdge.value = undefined;
	if (listing.value) bundle.value = undefined;
	listing.value = false;
	if (isInherited(edge)) {
		const targets = new Set(edge.declarations.map(e => e.target));
		linkSelection.value = { id: edge.id, target: targets.size === 1 ? edge.declarations[0].target : undefined, inherited: edge };
	} else linkSelection.value = { id: edge.id, target: edge.target };
	detail.value = true;
}
function returnToDetails() {
	linkSelection.value = undefined;
	nextTick(() => {
		if (detailPanel.value) detailPanel.value.scrollTop = previousScroll;
	});
}
function select(id: string) {
	clearTerm();
	clearTrace();
	if (beforeExpansion.value && !inspection.value && inspected.value !== id) closeLocalView();
	linesCollapsed.value = false;
	inspected.value = "";
	if (mode.value === "path") {
		savedPath.value = "";
		if (!selected.value || target.value) {
			selected.value = id;
			target.value = "";
		} else target.value = id;
		return;
	}
	linkSelection.value = undefined;
	bundle.value = undefined;
	selected.value = id;
	if (mode.value === "all") inspected.value = id;
	hovered.value = "";
	detail.value = true;
}
function dismiss() {
	clearTrace();
	beforeExpansion.value = undefined;
	linesCollapsed.value = false;
	inspection.value = undefined;
	choosePeer();
	detail.value = false;
	inspected.value = "";
	hovered.value = "";
}
function changeMode(value: string, id?: string) {
	storyFrame.value = undefined;
	const prior = current.value;
	dismiss();
	page.value = 0;
	mode.value = value;
	setRange("all");
	if (id) selected.value = id;
	if (value === "focus" || value === "path") {
		if (!filtered.value.some(o => o.id === selected.value))
			selected.value = pins.value.find(o => filtered.value.includes(o))?.id ?? stats.value[0]?.id ?? "";
	}
	if (value === "domains" && prior && domainIds.value.includes(prior.domainId)) pivot.value = prior.domainId;
	if (value === "hierarchy") tree.value = "";
	if (value === "path") {
		target.value = "";
		savedPath.value = "";
		directed.value = true;
		const story = stories.value.find(p => p.viewId === viewId.value) ?? stories.value[0];
		if (!id && story) useStory(story);
	}
	nextTick(fit);
}
function switchTab(tab: string) {
	domainDrawer.value = false;
	filtering.value = false;
	if (tab === "all" || tab === "domains" || tab === "hierarchy") {
		domain.value = "";
		category.value = "";
		group.value = "";
	}
	if (tab === "focus") startFocus(current.value?.id ?? selected.value);
	else changeMode(tab);
}
function clearFilters() {
	filtering.value = false;
	domain.value = "";
	category.value = "";
	group.value = "";
	selected.value = "";
	changeMode("all");
}
function resetGraph() {
	preferredDensity.value = "dynamic";
	viewId.value = "all";
	clearFilters();
}
async function published() {
	await store.loadGraph();
	resetGraph();
}
function isEmptyDomain(id: string) {
	return catalogGroups.value.find(d => d.id === id)?.objects.length === 0;
}
function selectCatalogDomain(id: string) {
	if (mode.value !== "domains" && !isEmptyDomain(id)) return;
	if (narrow.value && isEmptyDomain(id)) catalogOpen.value = false;
	if (mode.value !== "domains") switchTab("domains");
	pivotDomain(id);
}
function chooseDomain(id: string) {
	domainDrawer.value = false;
	if (isEmptyDomain(id)) return selectCatalogDomain(id);
	clearFilters();
	domain.value = id;
}
function chooseMainline(key: string) {
	if (key === "focus") return storyFrame.value ? leaveStory() : enterStory();
	if (key === "new") return openSettings(true);
	if (key === "off" || key === "personal") storyFrame.value = undefined;
	chooseView(key);
}
function chooseView(key?: string) {
	viewId.value = key || "all";
	group.value = "";
	if (mode.value === "path") {
		if (key) changeMode("path");
		else shortestMode();
	} else if (mode.value === "all") dismiss();
}
function catalogSelect(id: string) {
	if (narrow.value) catalogOpen.value = false;
	if (mode.value === "hierarchy" && edges.value.some(e => e.source === id || e.target === id)) {
		if (!explorer.value.cards.some(card => card.id === id)) pivotTree("");
		inspectCard(id);
		return;
	}
	if (mode.value !== "all") {
		if (filtered.value.some(o => o.id === id)) return startFocus(id);
		clearFilters();
	}
	select(id);
}
function searchFor(query: string) {
	const needle = query.trim().toLowerCase();
	search.value = needle;
}
const found = computed(() => {
	const result: { value: string; name: string; type: string }[] = [];
	if (!search.value) return result;
	for (const o of available.value) {
		if ([o.name, o.id, ...(o.attributeNames ?? [])].some(t => t.toLowerCase().includes(search.value)))
			result.push({ value: "o" + o.id, name: o.name, type: domainName(o.domainId) + " · " + o.id });
	}
	for (const r of store.visibleRelations) {
		if ([r.id, r.name, ...(r.attributeNames ?? [])].some(t => t.toLowerCase().includes(search.value)))
			result.push({ value: "r" + r.id, name: r.name, type: "关系 · " + r.id });
	}
	if (mode.value === "all" && showClassifications.value)
		for (const g of visibleClassifications.value)
			for (const t of g.items)
				if ((t.name + " " + t.dimension + " " + t.code).toLowerCase().includes(search.value))
					result.push({
						name: t.name,
						type: t.ownerName + " · " + t.dimension,
						value: "c" + JSON.stringify([g.id, t.dimensionId, t.termId])
					});
	return result.slice(0, 80);
});
function locate(result: string) {
	if (result.startsWith("c")) {
		search.value = "";
		const [o, d, t] = JSON.parse(result.slice(1));
		locateTerm(o, d, t);
		return;
	}
	if (mode.value !== "all" && !(mode.value === "hierarchy" && result[0] === "o")) clearFilters();
	search.value = "";
	const id = result.slice(1);
	if (result[0] === "r") {
		bundle.value = undefined;
		openEdge({ id });
	} else {
		catalogSelect(id);
	}
}
const viewport = ref({ w: 1100, h: 700, paneWidth: 1100 }),
	zoom = ref(1),
	pan = ref({ x: 0, y: 0 });
const layoutRatio = ref(1.6);
const treeWidth = ref(viewport.value.w);
let moved = false;
const openTrees = ref<Expansion>({ dynamic: new Set(), full: new Set() });
const diagram = computed(() => {
	if (mode.value === "all" && classificationStacks.value.size) {
		const branch = branchLayout(
			nodes.value,
			classificationStacks.value,
			marked.value,
			density.value === "full",
			openTrees.value,
			viewport.value
		);
		if (branch) {
			if (showClassifications.value) return branch;
			// Toggling the type groups should not rearrange the objects.
			return { ...branch, height: branch.deck, forest: undefined, classificationBoxes: [] };
		}
	}
	const plan = layout(
		nodes.value,
		edges.value,
		layoutRatio.value,
		mode.value,
		singleMainline.value ? spine.value : [],
		marked.value
	);
	return { ...plan, forest: undefined, deck: 0, classificationBoxes: [] };
});
const { locateTerm, chooseTerm, markedTerm, clearTerm, expandTree, locateOwner, jumpTo, toggleDeck } = useClassificationCanvas({
	stage,
	pan,
	zoom,
	openTrees,
	diagram: () => diagram.value,
	moved: () => {
		moved = true;
	},
	fit: () => fit()
});
const markedOwner = computed(
	() => markedTerm.value && diagram.value.forest?.find(g => g.nodes.some(n => n.key === markedTerm.value))?.id
);

const mainlineBand = computed(() => {
	if (
		mode.value !== "all" ||
		!singleMainline.value ||
		!mainEdges.value.size ||
		inspection.value ||
		matrixPair.value.length ||
		range.value !== "all"
	)
		return;
	const { positions, width } = diagram.value;
	const points = [...marked.value].flatMap(id => positions.get(id) ?? []).sort((a, b) => a.x - b.x);
	if (points.length < 2 || !points.every(p => p.y === points[0].y)) return;
	return { x: 12, y: points[0].y - 28, width: width - 24, height: 56 };
});
const exploring = computed(() => mode.value !== "all" && !(mode.value === "focus" && depth.value > 1));
const children = computed(() => {
	const result = new Map<string, string[]>();
	const ids = new Set(filtered.value.map(o => o.id));
	for (const o of filtered.value)
		if (o.parentTypeId && ids.has(o.parentTypeId)) {
			if (!result.has(o.parentTypeId)) result.set(o.parentTypeId, []);
			result.get(o.parentTypeId)!.push(o.id);
		}
	return result;
});
// Owners without inheritance edges still need a place in the hierarchy.
const hierarchyHeights = computed(() => {
	const ids = new Set(filtered.value.map(o => o.id));
	return new Map([...classificationHeights.value].filter(([id]) => ids.has(id)));
});
const treeRoots = computed(() => {
	const roots = new Set(children.value.keys());
	for (const o of filtered.value) {
		if (hierarchyHeights.value.has(o.id) && !(o.parentTypeId && children.value.has(o.parentTypeId))) roots.add(o.id);
	}
	return roots;
});
const treeRoot = computed(() => (treeRoots.value.has(tree.value) ? tree.value : ""));
const parentId = computed(() => {
	const parent = allObjects.value.get(treeRoot.value)?.parentTypeId;
	return parent && children.value.has(parent) ? parent : "";
});
const centerDomain = computed<string>(() =>
	domainIds.value.includes(pivot.value) ? pivot.value : ([...cards.value].sort((a, b) => b.external - a.external)[0]?.id ?? "")
);
const focusScope = computed(() =>
	edgeScope.value.filter(e => (!onlyKeys.value || isKey(e)) && (direction.value !== "self" || e.source === e.target))
);
const directEdges = computed(() => edgeScope.value.filter(e => e.source === selected.value || e.target === selected.value));
const ring = computed(() => {
	if (mode.value === "domains")
		return neighbors(centerDomain.value, domainIds.value, edgeScope.value, id => allObjects.value.get(id)?.domainId ?? "");
	const filteredEdges = directEdges.value.filter(e => {
		if (onlyKeys.value && !isKey(e)) return false;
		if (direction.value === "both") return true;
		if (direction.value === "self") return e.source === e.target;
		if (e.source === e.target) return false;
		return direction.value === "in" ? e.target === selected.value : e.source === selected.value;
	});
	return neighbors(
		selected.value,
		filtered.value.map(o => o.id),
		filteredEdges,
		undefined,
		isKey,
		pinned.value
	);
});
const pageSize = computed(() => (mode.value === "domains" ? 12 : unfold.value ? 10 : 8));
const pages = computed(() => {
	if (mode.value !== "domains" && !(mode.value === "focus" && unfold.value && depth.value === 1)) return 1;
	return Math.max(1, Math.ceil(ring.value.list.length / pageSize.value));
});
const pageGroups = computed<Neighbor[]>(() => {
	if (mode.value === "hierarchy")
		return edges.value.map(edge => ({ id: edge.source, edges: [edge], outgoing: true, incoming: false, strong: false }));
	return ring.value.list.slice(page.value * pageSize.value, (page.value + 1) * pageSize.value);
});
const displayedCount = computed(() => pageGroups.value.reduce((n, g) => n + g.edges.length, ring.value.loops.length));
const explorer = computed(() => {
	const center =
		mode.value === "domains"
			? centerDomain.value
			: mode.value === "hierarchy"
				? treeRoot.value
				: mode.value === "path" && savedPath.value
					? (currentPath.value[0]?.source ?? "")
					: selected.value;
	return exploreLayout(
		mode.value,
		center,
		pageGroups.value,
		currentPath.value,
		layoutRatio.value,
		mode.value === "hierarchy"
			? treeRoot.value && classificationHeights.value.size
				? viewport.value.w
				: treeWidth.value
			: undefined,
		mode.value === "hierarchy" ? hierarchyHeights.value : classificationHeights.value
	);
});
const hasClassifications = computed(() =>
	mode.value === "hierarchy" && !treeRoot.value
		? filtered.value.some(o => classificationStacks.value.has(o.id))
		: (mode.value === "hierarchy" ? explorer.value.cards : nodes.value).some(card => classificationStacks.value.has(card.id))
);
const visibleClassifications = computed(() => {
	if (!showClassifications.value) return [];
	if (mode.value === "all") return diagram.value.forest ?? [];
	return mode.value === "hierarchy" ? placeClassStacks(classificationStacks.value, explorer.value.cards) : [];
});
const classificationCount = computed(() => visibleClassifications.value.reduce((n, g) => n + g.items.length, 0));
const bounds = computed(() => (exploring.value ? explorer.value : diagram.value));
const emptyReason = computed(() => {
	if (!filtered.value.length) return "";
	if (mode.value === "hierarchy" && !treeRoots.value.size) return "当前范围没有父子类型";
	if (mode.value === "path" && !currentPath.value.length)
		return !target.value && !savedPath.value ? "选择起点和终点查看路径" : "当前范围内没有可用路径";
	if (mode.value === "focus" && depth.value === 1 && !displayedCount.value) return "当前筛选下没有直接关系";
	return "";
});
function exploreInfo(id: string) {
	if (mode.value === "domains") {
		const card = cards.value.find(c => c.id === id);
		return { name: domainName(id), subtitle: (card?.objects.length ?? 0) + " 个对象类型", color: card?.tone, icon: card?.icon };
	}
	const style = styles.value.get(id);
	return {
		name: label(id),
		subtitle: domainName(allObjects.value.get(id)?.domainId ?? ""),
		icon: style?.icon,
		color: style?.color
	};
}
function pivotDomain(id: string) {
	pivot.value = id;
	page.value = 0;
	dismiss();
	if (inspectedDomain.value?.objects.length === 0) detail.value = true;
}
function showParent(id: string) {
	if (!children.value.has(id)) clearFilters();
	changeMode("hierarchy");
	pivotTree(id);
}
const activePane = ref<string | number>("0");
const linkedMetricId = ref("");
watch(
	inspected,
	() => {
		activePane.value = "0";
		linkedMetricId.value = "";
	},
	{ flush: "sync" }
);
function pivotTree(id: string) {
	tree.value = id;
	page.value = 0;
	dismiss();
}
function inspectCard(id: string) {
	if (mode.value === "domains") {
		if (id === centerDomain.value) openOverview();
		else pivotDomain(id);
	} else {
		inspected.value = id;
		linkSelection.value = undefined;
		bundle.value = undefined;
		detail.value = true;
	}
}
function focusCard(id: string) {
	if (mode.value !== "domains") startFocus(id);
}
function inspectEdges(edges: Branch[]) {
	if (mode.value === "hierarchy") return inspectCard(edges[0].source);
	if (edges.length === 1 && mode.value !== "domains") return openEdge(edges[0]);
	openList();
	manualRows.value = edges;
}
function useStory(story: (typeof stories.value)[number]) {
	if (!story) return;
	dismiss();
	savedPath.value = story.key;
	group.value = "";
	domain.value = "";
	category.value = "";
}
function pickStory(key: string) {
	const story = stories.value.find(s => s.key === key);
	if (story) useStory(story);
}
function shortestMode() {
	const route = currentPath.value;
	if (savedPath.value && route.length) {
		selected.value = route[0].source;
		target.value = route.at(-1)!.target;
	}
	savedPath.value = "";
	dismiss();
}
function swap() {
	const id = target.value;
	target.value = selected.value;
	selected.value = id;
}
watch([selected, direction, onlyKeys, depth], () => {
	if (!traveling && mode.value === "focus") {
		page.value = 0;
		unfold.value = false;
		dismiss();
	}
});
watch([selected, target, directed], () => {
	if (mode.value === "path") dismiss();
});
watch(pages, n => {
	if (page.value >= n) page.value = n - 1;
});
watch([mode, page, pivot, tree, savedPath, depth, direction, unfold, onlyKeys], () => nextTick(fit));
watch(
	viewId,
	() => {
		if (mode.value === "all") fit();
	},
	{ flush: "post" }
);
watch(hasStory, available => {
	if (!available) storyFrame.value = undefined;
});
function snapshot() {
	return {
		mode: mode.value,
		selected: selected.value,
		domain: domain.value,
		category: category.value,
		group: group.value,
		pivot: pivot.value,
		tree: tree.value,
		view: viewId.value,
		saved: savedPath.value,
		target: target.value,
		direction: direction.value,
		only: onlyKeys.value,
		page: page.value,
		depth: depth.value,
		unfold: unfold.value,
		directed: directed.value,
		range: range.value,
		matrixPair: [...matrixPair.value]
	};
}
type Visit = ReturnType<typeof snapshot>;
const past = ref<Visit[]>([]),
	future = ref<Visit[]>([]);
let traveling = false;
watch(
	snapshot,
	(_, last) => {
		if (traveling) return;
		past.value.push(last);
		if (past.value.length > 75) past.value.shift();
		future.value = [];
	},
	{ flush: "post" }
);
function travel(delta: number) {
	const s = (delta === -1 ? past : future).value.pop();
	if (!s) return;
	(delta === -1 ? future : past).value.push(snapshot());
	traveling = true;
	dismiss();
	mode.value = s.mode;
	selected.value = s.selected;
	domain.value = s.domain;
	category.value = s.category;
	group.value = s.group;
	tree.value = s.tree;
	pivot.value = s.pivot;
	viewId.value = s.view;
	storyFrame.value = undefined;
	savedPath.value = s.saved;
	target.value = s.target;
	direction.value = s.direction;
	onlyKeys.value = s.only;
	page.value = s.page;
	depth.value = s.depth;
	unfold.value = s.unfold;
	directed.value = s.directed;
	range.value = s.range;
	matrixPair.value = s.matrixPair;
	nextTick(() => {
		traveling = false;
		fit();
	});
}
// Determine coverage on independent routes. Changing the drawing style must
// not change which relationships are shown. Route once, even for hover reveals.
const routeEdges = computed(() => bundleBranches(mode.value === "all" ? edges.value : shown.value));
const lines = computed(() => routeTopology(diagram.value, routeEdges.value, spine.value));
const dynamicEdges = computed(() =>
	displayBranches(shown.value, "dynamic", retainedMainEdges.value, home, lines.value, shownBundles.value)
);
const overviewEdges = computed(() =>
	density.value === "dynamic" ? dynamicEdges.value : displayBranches(shown.value, density.value, retainedMainEdges.value, home)
);
const bundledLines = computed(() => routeTopology(diagram.value, routeEdges.value, spine.value, new Set(dynamicEdges.value)));
const diagonalLines = computed(() => routeTopology(diagram.value, routeEdges.value, spine.value, "diagonal"));
// Saved inheritance is a presentation layer. Keep the underlying branch
// counts and routes intact, and yield to the inspector's own previews.
const mainlineRoutes = computed(() => {
	const projected = projectedMainline.value;
	if (!projected.length) return [];
	const style = diagonal.value ? "diagonal" : bundled.value ? new Set(projected) : undefined;
	return routeTopology(diagram.value, bundleBranches(projected), projected, style).map(line => ({ ...line, hot: true }));
});
const projectedRoutes = computed(() =>
	inspection.value || previewEdge.value || (active.value && density.value !== "story") ? [] : mainlineRoutes.value
);
// The transient layer has its own routes. It never changes the layout, the
// density calculation, the declared edges, or any relationship counts.
const inheritedRoutes = computed(() => {
	const id = lineOwner.value;
	if (!id || density.value === "story" || pinnedTrunk.value) return [];
	const inherited = id === current.value?.id ? inheritedConnections.value : inheritedFor(id);
	const positions = diagram.value.positions;
	const projected = inherited.filter(e => positions.has(e.source) && positions.has(e.target) && inRange(e));
	if (!projected.length) return [];
	const style = diagonal.value ? "diagonal" : bundled.value ? new Set(projected) : undefined;
	return routeTopology(diagram.value, bundleBranches(projected), [], style);
});
const inheritedTrunks = computed(() => (bundled.value ? groupWires(inheritedRoutes.value).trunks : []));
const rowPreview = shallowRef<Branch>();
const pinnedTrunk = shallowRef<BranchBundle[]>();
const hoveredWires = shallowRef<BranchBundle[]>();
const hoveringLabel = ref(false);
function traceWires(event: MouseEvent, edges: BranchBundle[]) {
	if (!stage.value || drag) return;
	// Keep the existing inline label still while the pointer is over it.
	hoveringLabel.value = (event.currentTarget as Element).classList.contains("edge-label");
	hoveredWires.value = edges;
}
function clearWireHover() {
	hoveredWires.value = undefined;
}
function clearTrace() {
	clearWireHover();
	rowPreview.value = undefined;
	pinnedTrunk.value = undefined;
}
function pinTrunk(edges: BranchBundle[]) {
	clearWireHover();
	pinnedTrunk.value = pinnedTrunk.value === edges ? undefined : edges;
}
function listTrunk() {
	openList();
	manualRows.value = pinnedTrunk.value?.flatMap(e => e.members);
}
watch([routing, overviewEdges, inspection, linesCollapsed, peer, definition], clearTrace);
const condensed = computed(() => density.value === "dynamic" && overviewEdges.value.length < shown.value.length);
const foldedLines = computed(() => {
	if (!condensed.value) return [];
	const visible = new Set(overviewEdges.value);
	return shownBundles.value.filter(line => !visible.has(line.members[0]));
});
const canExpandCurrent = computed(() => {
	const id = current.value?.id;
	return !inspection.value && !!id && foldedLines.value.some(e => e.source === id || e.target === id);
});
const inspectedLines = computed(() => new Set(breakdown.value?.visible));
const canvasEdges = computed(() => {
	const scope = shown.value;
	if (mode.value !== "all") return scope;
	const edge = previewEdge.value;
	if (edge) return scope.filter(e => e.id === edge.id && e.target === edge.target);
	if (breakdown.value) {
		const { visible, selected, group } = breakdown.value;
		if (inspection.value?.kind !== "cross" || selected || group) return visible;
		return [...new Set([...overviewEdges.value, ...visible])];
	}
	const row = rowPreview.value && !isInherited(rowPreview.value) && !pinnedTrunk.value ? rowPreview.value : undefined;
	const selectedEdges = detailEdges.value;
	const owner = lineOwner.value;
	if (condensed.value && (owner || row || selectedEdges)) {
		const visible = [...overviewEdges.value];
		for (const { source, target, members } of foldedLines.value) {
			if (
				source === owner ||
				target === owner ||
				(selectedEdges && members.some(e => selectedEdges.has(e))) ||
				(row && source === row.source && target === row.target)
			)
				visible.push(...members);
		}
		return visible;
	}
	return overviewEdges.value;
});
function hot(edge: Branch) {
	if (previewEdge.value) return previewEdge.value.id === edge.id && previewEdge.value.target === edge.target;
	if (detailEdges.value) return detailEdges.value.has(edge);
	if (inspection.value) return inspectedLines.value.has(edge);
	if (active.value) return active.value === edge.source || active.value === edge.target;
	return keyBranch(edge);
}
const painted = computed(() => {
	const visible = new Set(canvasEdges.value);
	const routes = bundled.value ? bundledLines.value : diagonal.value ? diagonalLines.value : lines.value;
	return routes
		.flatMap(l => {
			const members = l.edge.members.filter(e => visible.has(e));
			if (!members.length) return [];
			const edge =
				members.length === l.edge.members.length
					? l.edge
					: { ...members[0], name: members.length === 1 ? members[0].name : members.length + " 种关系", members };
			return [{ ...l, edge, hot: members.some(hot) }];
		})
		.sort((a, b) => Number(a.hot) - Number(b.hot));
});
const wireGroups = computed(() => groupWires(bundled.value ? painted.value : []));
// Hovering a node can temporarily reveal extra routes. Reset the highlight if
// the pointer moves onto a route that is removed on leaving that node.
watch(() => (mode.value === "all" ? painted.value : undefined), clearWireHover);
const traceMembers = computed(() => (pinnedTrunk.value ?? hoveredWires.value)?.flatMap(edge => edge.members));
const wireFocus = computed(() => {
	if (mode.value !== "all" && !detailEdges.value && !hoveredWires.value) return;
	const row = rowPreview.value,
		selection = detailEdges.value;
	// Trace the projected endpoints, not the parent's original branch. Use
	// members from the rendered bundle so the row, label and wire agree.
	const inherited = isInherited(row) ? row : linkSelection.value?.inherited;
	if (inherited && !pinnedTrunk.value) {
		const { id, source, target } = inherited;
		const members = [...inheritedRoutes.value, ...projectedRoutes.value]
			.find(line => line.edge.source === source && line.edge.target === target)
			?.edge.members.filter(e => e.id === id);
		if (!members?.length) return;
		return { edges: new Set(members), nodes: new Set([source, target]) };
	}
	// Passing over another wire on the way to the panel must not dim the selection.
	if (detailObject.value && !pinnedTrunk.value && !row) return;
	let members = traceMembers.value;
	if (!pinnedTrunk.value && row) members = canvasEdges.value.filter(e => e.id === row.id && e.target === row.target);
	else if (!pinnedTrunk.value && selection) members = canvasEdges.value.filter(e => selection.has(e));
	if (!members?.length) return;
	return { edges: new Set(members), nodes: new Set(members.flatMap(e => [e.source, e.target])) };
});
const dimWires = computed(() => !!(active.value || inspection.value || wireFocus.value));
function isLit(line: { edge: BranchBundle; hot?: boolean }) {
	const focus = wireFocus.value;
	return focus ? line.edge.members.some(e => focus.edges.has(e)) : !!line.hot;
}
const strokes = computed(() => {
	const result: { d: string; hot: boolean }[] = [];
	for (const group of wireGroups.value.groups) {
		const cold: string[] = [],
			hot: string[] = [];
		for (const line of group) (isLit(line) ? hot : cold).push(line.d);
		if (cold.length) result.push({ d: cold.join(" "), hot: false });
		if (hot.length) result.push({ d: hot.join(" "), hot: true });
	}
	return result.sort((a, b) => Number(a.hot) - Number(b.hot));
});
// Draw one arrow per landing port. Keep the hit paths in their original
// order so moving across a junction never reorders the targets under the cursor.
const tracedLines = computed(() => {
	const arrows = new Map<string, { hot: boolean; arrow: boolean }>();
	return painted.value.map(line => {
		const hot = isLit(line);
		const item = { ...line, hot, preview: !hot && hoveredWires.value?.includes(line.edge), arrow: true };
		if (bundled.value) {
			const end = line.points.at(-1)!;
			const key = end.x + "/" + end.y;
			const prev = arrows.get(key);
			if (prev && !item.hot) item.arrow = false;
			else {
				if (prev) prev.arrow = false;
				arrows.set(key, item);
			}
		}
		return item;
	});
});
// Unlike the domain catalogue, canvas badges count directed bundles, not target branches.
const crossBadges = computed(() => {
	const totals = new Map<string, number>(),
		visible = new Map<string, number>();
	function add(counts: Map<string, number>, edge: Branch) {
		const source = home(edge.source),
			target = home(edge.target);
		if (source === target) return;
		for (const key of [source, target]) counts.set(key, (counts.get(key) ?? 0) + 1);
	}
	for (const line of shownBundles.value) if (density.value !== "story" || line.members.some(keyBranch)) add(totals, line);
	for (const line of painted.value) add(visible, line.edge);
	const badges = new Map<string, { text: string; hint: string }>();
	for (const [id, total] of totals) {
		const count = visible.get(id) ?? 0;
		const action = inspection.value?.id === id ? "返回全图" : "展开全部跨域连线";
		badges.set(id, {
			text: count === total ? String(total) : count + " / " + total,
			hint: domainName(id) + " · 跨域连线已显示 " + count + " 条，共 " + total + " 条 · " + action
		});
	}
	return badges;
});
const labels = computed(() => {
	const routesInView = projectedRoutes.value.length ? [...painted.value, ...projectedRoutes.value] : painted.value;
	// Only focus lifts the overview's label limits. Use every directed pair,
	// including repeated targets, multiple definitions and inherited routes.
	const pointing = hoveringLabel.value ? undefined : hoveredWires.value;
	const selection = pinnedTrunk.value || rowPreview.value || detailEdges.value;
	if (active.value || selection || pointing || previewEdge.value) {
		const focused = routesInView.filter(
			line => ((active.value || previewEdge.value) && line.hot) || (selection && isLit(line)) || pointing?.includes(line.edge)
		);
		const routes = [
			...focused.map(line => ({
				...line,
				inherited: false,
				// A preview over a different line must not capture the cursor or replace the selection.
				transient: !!pointing?.includes(line.edge) && !(detailObject.value && line.hot) && !(selection && isLit(line))
			})),
			...inheritedRoutes.value.map(line => ({ ...line, hot: true, inherited: true, transient: !detailObject.value }))
		];
		return placeFocusLabels(routes, diagram.value, active.value).map(tag => ({
			...tag,
			name: tag.edge.members.map(m => m.name).join("、")
		}));
	}
	if (mode.value === "all" && allSelected.value && !singleMainline.value && !inspection.value && painted.value.length > 6)
		return [];
	const labeled = new Set<string>();
	// The unfocused overview keeps its existing density rules.
	const showNames = painted.value.filter(l => l.hot).length < 15;
	const candidates = routesInView
		.filter(l => (l.hot && (showNames || l.edge.members.some(keyBranch))) || painted.value.length <= 6)
		.reverse()
		.map(l => {
			const main = l.edge.members.filter(keyBranch);
			const name = !main.length || inspection.value ? l.edge.name : main.length === 1 ? main[0].name : main.length + " 种关系";
			return { ...l, name, inherited: false };
		});
	const boxes = placeLabels(candidates, diagram.value);
	return candidates.flatMap((line, i) => {
		const box = boxes[i];
		if (!box) return [];
		// A single definition can have many target branches. Avoid repeating its label on every branch.
		if (inspection.value && line.edge.members.length === 1) {
			if (labeled.has(line.edge.id)) return [];
			labeled.add(line.edge.id);
		}
		return [{ ...line, ...box, rows: [line.name], height: 24, leader: undefined, transient: false }];
	});
});
// The tree uses the whole work area as its reference, including the space
// temporarily occupied by the inspector. Opening the panel never refits it.
const guideWidth = 76;
// Keep the pinned text legible even when zoomed far out.
const levelStride = computed(() => {
	const levels = explorer.value.levels ?? [];
	let spacing = Infinity;
	for (let i = 1; i < levels.length; i++) spacing = Math.min(spacing, levels[i].y - levels[i - 1].y);
	return Math.max(1, Math.ceil(22 / (spacing * zoom.value)));
});
let treeZoom: number | undefined;
let beforeInspect: { x: number; y: number } | undefined;
function revealTreeCard() {
	if (mode.value !== "hierarchy") return;
	if (!detail.value) {
		if (beforeInspect) pan.value = beforeInspect;
		beforeInspect = undefined;
		return;
	}
	const card = explorer.value.cards.find(c => c.id === inspected.value);
	const area = stage.value?.getBoundingClientRect();
	if (!area || !card?.width || !card.height) return;
	const right = Math.min(area.right, detailPanel.value?.getBoundingClientRect().left ?? area.right) - area.left;
	function adjust(position: number, size: number, start: number, end: number) {
		const radius = (size * zoom.value) / 2 + 14;
		if (end - start < radius * 2) return (start + end) / 2 - position;
		return Math.max(start + radius - position, Math.min(0, end - radius - position));
	}
	const { x, y } = pan.value;
	const dx = adjust(x + card.x * zoom.value, card.width, guideWidth, right);
	const dy = adjust(y + card.y * zoom.value, card.height, 0, area.height);
	if (dx || dy) {
		beforeInspect ??= pan.value;
		pan.value = { x: x + dx, y: y + dy };
	}
}
watch([inspected, detail], revealTreeCard, { flush: "post" });
function fitTree(explicit = false) {
	const { w, h } = viewport.value;
	treeWidth.value = stage.value?.parentElement?.clientWidth || w;
	layoutRatio.value = treeWidth.value / h;
	const { width, height, cards } = explorer.value;
	if (treeRoot.value && classificationCount.value && cards.length) {
		const left = Math.min(...cards.map(c => c.x - (c.width ?? 160) / 2)),
			right = Math.max(...cards.map(c => c.x + (c.width ?? 160) / 2));
		const top = Math.min(...cards.map(c => c.y - (c.height ?? 52) / 2)),
			bottom = Math.max(...cards.map(c => c.y + (c.height ?? 52) / 2 + (classificationHeights.value.get(c.id) ?? 0)));
		const area = stage.value?.getBoundingClientRect();
		const panel = detailPanel.value?.getBoundingClientRect();
		const usable = area && panel && panel.left > area.left ? Math.min(w, panel.left - area.left) : w;
		const room = Math.max(160, usable - guideWidth);
		zoom.value = Math.max(0.03, Math.min(1.2, (room - 64) / (right - left), (h - 72) / (bottom - top)));
		pan.value = { x: guideWidth + room / 2 - ((left + right) * zoom.value) / 2, y: h / 2 - ((top + bottom) * zoom.value) / 2 };
		beforeInspect = undefined;
		return;
	}
	const available = (explicit ? w : treeWidth.value) - guideWidth;
	const auto = Math.max(0.03, Math.min(1, (available - 36) / (width - treeInsets.left - treeInsets.right), (h - 40) / height));
	if (explicit) treeZoom = w < treeWidth.value ? auto : undefined;
	zoom.value = treeZoom ?? auto;
	pan.value = {
		x: guideWidth + available / 2 - ((width + treeInsets.left - treeInsets.right) * zoom.value) / 2,
		y: (h - height * zoom.value) / 2
	};
	beforeInspect = undefined;
	revealTreeCard();
}
function fitWindow() {
	if (mode.value === "hierarchy") fitTree(true);
	else fit(true);
}
function fit(entire = false) {
	if (!firstLayoutReady.value) return;
	clearTerm();
	moved = false;
	if (mode.value === "hierarchy") return fitTree();
	treeZoom = undefined;
	beforeInspect = undefined;
	layoutRatio.value =
		(mode.value === "all" ? stage.value?.parentElement?.clientWidth || viewport.value.w : viewport.value.w) / viewport.value.h;
	const { width, height } = bounds.value;
	const { w, h } = viewport.value;
	const maxZoom = mode.value === "all" && !entire ? maxOverviewZoom : 1.25;
	const fitScale = Math.min((w - 42) / width, (h - 40) / height, maxZoom);
	if (mode.value === "all" && (diagram.value.deck || (!entire && fitScale < minOverviewZoom))) {
		const frame = compactFrame(w, h, width, height, entire === true);
		zoom.value = frame.zoom;
		pan.value = frame.pan;
	} else {
		zoom.value = Math.max(0.03, fitScale);
		pan.value = { x: (w - width * zoom.value) / 2, y: (h - height * zoom.value) / 2 };
	}
	if (!entire && mode.value === "all" && activePane.value === "metrics" && inspected.value === metricOwner.value) {
		const point = diagram.value.positions.get(inspected.value);
		const area = stage.value?.getBoundingClientRect();
		if (!point || !area) return;
		// On narrower screens the inspector overlays the stage instead of resizing it.
		const right = Math.min(area.right, detailPanel.value?.getBoundingClientRect().left ?? area.right) - area.left;
		const x = pan.value.x + point.x * zoom.value;
		const y = pan.value.y + point.y * zoom.value;
		const dx = Math.min(right / 2, (nodeWidth * zoom.value) / 2 + 44);
		const dy = Math.min(area.height / 2, (nodeHeight * zoom.value) / 2 + 44);
		pan.value.x += Math.max(dx - x, Math.min(0, right - dx - x));
		pan.value.y += Math.max(dy - y, Math.min(0, area.height - dy - y));
	}
}
function scale(factor: number, x = viewport.value.w / 2, y = viewport.value.h / 2) {
	moved = true;
	const next = Math.min(3, Math.max(0.03, zoom.value * factor));
	if (mode.value === "hierarchy") {
		beforeInspect = undefined;
		treeZoom = next;
	}
	pan.value = { x: x + ((pan.value.x - x) * next) / zoom.value, y: y + ((pan.value.y - y) * next) / zoom.value };
	zoom.value = next;
}
function wheel(event: WheelEvent) {
	event.preventDefault();
	const box = stage.value!.getBoundingClientRect();
	scale(event.deltaY < 0 ? 1.12 : 1 / 1.12, event.clientX - box.left, event.clientY - box.top);
}
let drag: { x: number; y: number } | undefined;
function down(e: PointerEvent) {
	if (e.button !== 0 || (e.target as Element).closest("button,.branch-hit,.edge-label,.rays g")) return;
	pointerOrigin = { x: e.clientX, y: e.clientY };
	drag = { x: e.clientX - pan.value.x, y: e.clientY - pan.value.y };
	stage.value?.setPointerCapture(e.pointerId);
}
let pointerOrigin: { x: number; y: number } | undefined;
function release(e: PointerEvent) {
	if (drag && pointerOrigin && Math.hypot(pointerOrigin.x - e.clientX, pointerOrigin.y - e.clientY) < 4) {
		clearTerm();
		if (pinnedTrunk.value) clearTrace();
		else closeLocalView();
	}
	drag = undefined;
	pointerOrigin = undefined;
}
function move(e: PointerEvent) {
	if (drag) {
		if (pointerOrigin && Math.hypot(pointerOrigin.x - e.clientX, pointerOrigin.y - e.clientY) < 4) return;
		pointerOrigin = undefined;
		moved = true;
		beforeInspect = undefined;
		pan.value = { x: e.clientX - drag.x, y: e.clientY - drag.y };
	}
}
watch(
	[classificationHeights, treeRoot],
	() => {
		if (mode.value === "hierarchy" || mode.value === "all") fit();
	},
	{ flush: "post" }
);
// A shared link opens the selected story once the graph is available.
// Do not pick an arbitrary package if view IDs collide.
watch(
	() => {
		const id = graphRoute?.query.mainline;
		if (!firstLayoutReady.value || typeof id !== "string" || graphRoute.query.classificationType) return;
		const matches = mainlines.value.filter(v => v.view.id === id);
		return matches.length === 1 ? matches[0].key : undefined;
	},
	async key => {
		if (!key) return;
		switchTab("all");
		chooseView(key);
		await nextTick();
		if (viewId.value === key) enterStory();
	},
	{ immediate: true, flush: "post" }
);
// Wait for the same visible node set as a canvas click. A background refresh
// with the same IDs must not reopen the inspector or undo a later selection.
const metricOwner = computed(() => {
	const query = graphRoute?.query;
	const id = query?.metricType;
	return query?.kind !== "relation" && typeof id === "string" && allObjects.value.has(id) ? id : "";
});
watch(
	[metricOwner, () => graphRoute?.query.metric],
	([id, metric]) => {
		if (!id) return;
		switchTab("all");
		select(id);
		activePane.value = "metrics";
		linkedMetricId.value = typeof metric === "string" ? metric : "";
	},
	{ immediate: true, flush: "post" }
);
let openedType = "";
watch(
	[() => graphRoute?.query.classificationType, allObjects, classificationCatalog],
	async ([id, objects, catalog]) => {
		if (!id) {
			openedType = "";
			return;
		}
		if (typeof id !== "string" || !catalog || !objects.has(id) || openedType === id) return;
		openedType = id;
		if (graphRoute.query.classificationView === "business" && classificationStacks.value.has(id)) {
			openBusiness(id, String(graphRoute.query.dimension ?? ""), String(graphRoute.query.term ?? ""));
			return;
		}
		const parent = objects.get(id)?.parentTypeId;
		if (graphRoute.query.classificationView === "hierarchy" && classificationStacks.value.has(id))
			showClassifications.value = true;
		const branch = treeRoots.value.has(id) ? id : parent && children.value.has(parent) ? parent : "";
		if (graphRoute.query.classificationView === "hierarchy" && branch) {
			switchTab("hierarchy");
			pivotTree(branch);
			inspectCard(id);
		} else {
			switchTab("all");
			select(id);
		}
		activePane.value = "classification";
		await nextTick();
		fit();
	},
	{ immediate: true, flush: "post" }
);
let observer: ResizeObserver, rootObserver: ResizeObserver;
onMounted(() => {
	observer = new ResizeObserver(entries => {
		const { width: w, height: h } = entries[0].contentRect;
		if (!w || !h) return;
		const previous = viewport.value;
		viewport.value = { w, h, paneWidth: stage.value?.parentElement?.clientWidth || w };
		stageMeasured.value = true;
		if (mode.value === "hierarchy") {
			if (treeWidth.value !== stage.value?.parentElement?.clientWidth || previous.h !== h) fitTree();
			else if (treeRoot.value && classificationCount.value && previous.w !== w) fitTree();
			else revealTreeCard();
			return;
		}
		if (moved) {
			pan.value = { x: pan.value.x + (w - previous.w) / 2, y: pan.value.y + (h - previous.h) / 2 };
		} else fit();
	});
	observer.observe(stage.value!);
	rootObserver = new ResizeObserver(([entry]) => {
		narrow.value = entry.contentRect.width < 1330;
	});
	rootObserver.observe(root.value!);
});
onBeforeUnmount(() => {
	observer?.disconnect();
	rootObserver?.disconnect();
});
watch(
	() =>
		mode.value === "hierarchy" ? edges.value.map(e => e.source + "/" + e.target).join("|") : nodes.value.map(o => o.id).join("/"),
	() => fit(),
	{ flush: "post" }
);
watch(views, () => {
	if (!allSelected.value && !personalOnly.value && highlighted.value && !selectedView.value) {
		viewId.value = "all";
		group.value = "";
		storyFrame.value = undefined;
	}
});
watch(
	() => store.visibleObjects,
	() => {
		if (selected.value && !current.value) {
			selected.value = "";
			detail.value = false;
		}
	}
);
watch(canExpandCurrent, canExpand => {
	if (canExpand || inspection.value) return;
	if (beforeExpansion.value) closeLocalView();
	linesCollapsed.value = false;
});
watch(shown, () => {
	if (inspection.value && !breakdown.value?.all.length) dismiss();
});
watch(allBranches, () => {
	if (bundle.value && !bundleMembers.value.length) bundle.value = undefined;
	if (linkSelection.value && !selectedLink.value) linkSelection.value = undefined;
	if (!selectedLink.value && !bundle.value && !inspection.value && !inspected.value && mode.value === "all") detail.value = false;
});
watch(filtered, items => {
	const visible = new Set(items.map(o => o.id));
	if (mode.value === "all" && inspected.value && !visible.has(inspected.value)) dismiss();
	if (selected.value && !visible.has(selected.value)) {
		selected.value = mode.value === "focus" || mode.value === "path" ? (stats.value[0]?.id ?? "") : "";
		if (!selected.value) detail.value = false;
	}
	if (target.value && !visible.has(target.value)) target.value = "";
});
function exportSelection(command: string) {
	if (command === "json") {
		if (actionOwner.value === undefined) return ElMessage.info("请先选中要导出的模型中的对象");
		return download(actionOwner.value);
	}
	if (command !== "svg") return;
	const scene = stage.value?.querySelector<HTMLElement>(".scene");
	if (scene)
		exportView(
			scene,
			modelTitle.value + " · " + tabs.find(t => t.id === mode.value)?.label,
			zoom.value,
			mode.value === "hierarchy" ? explorer.value.levels : undefined
		);
}
async function download(id: string) {
	try {
		const body = await objectModelApi.fetchPackage(id);
		const link = document.createElement("a");
		link.download = (id || "object-model") + ".json";
		link.href = URL.createObjectURL(new Blob([serializeModel(body)], { type: "application/json" }));
		link.click();
		setTimeout(() => URL.revokeObjectURL(link.href), 1000);
	} catch (e) {
		ElMessage.error((e as Error).message);
	}
}
function add(kind: string) {
	if (kind === "object") store.startCreateObject(actionOwner.value);
	if (kind === "relation") store.startCreateRelation(current.value?.id ?? "", "", actionOwner.value);
	if (kind === "attribute") {
		if (current.value) emit("attribute", current.value.id);
		else chooseOwner.value = true;
	}
}
const chooseOwner = ref(false);
function beginAttribute(id: string) {
	chooseOwner.value = false;
	emit("attribute", id);
}
function toggleFull() {
	expanded.value = !expanded.value;
}
// A closed Element Plus select also consumes Escape. Let an open dropdown
// close first, then exit the local view on the next keypress.
function escapeInspector(event: KeyboardEvent) {
	if (
		!inspection.value ||
		!(event.target instanceof HTMLElement) ||
		!event.target.matches('[role="combobox"][aria-expanded="false"]')
	)
		return;
	event.stopPropagation();
	closeLocalView();
}
function escape(event: KeyboardEvent) {
	if (businessOwner.value) return;
	if (event.key === "Escape" && markedTerm.value) {
		clearTerm();
		return;
	}
	if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
		event.preventDefault();
		searchBox.value?.focus();
	}
	if (event.key === "Escape" && !document.querySelector(".el-overlay:not([style*='display: none'])")) {
		if (pinnedTrunk.value) clearTrace();
		else if (detail.value || beforeExpansion.value) closeLocalView();
		else if (hoveredWires.value) clearWireHover();
		else if (hovered.value && condensed.value) hovered.value = "";
		else if (storyFrame.value) leaveStory();
		else expanded.value = false;
	}
}
onMounted(() => window.addEventListener("keydown", escape));
onBeforeUnmount(() => window.removeEventListener("keydown", escape));
</script>
<style scoped>
.show-classes {
	flex: none;
	margin: 0 6px;
}

.show-classes :deep(.el-checkbox__label) {
	font-size: 13px;
}

.legend .class-key {
	display: inline-flex;
	gap: 6px;
	align-items: center;
	font: inherit;
	color: #53657f;
	cursor: pointer;
	background: none;
	border: none;
}

.class-key b {
	width: 18px;
	border-top: 2px dashed #8294ae;
}

.node-mainline {
	display: flex;
	gap: 12px;
	align-items: center;
	margin-top: 6px;
}

.branch-mainline {
	display: grid;
	gap: 4px;
}

.branch-mainline .el-checkbox {
	height: auto;
	margin: 0;
	white-space: normal;
}

.scene .main-flag {
	position: absolute;
	z-index: 6;
	display: flex;
	align-items: center;
	justify-content: center;
	width: 19px;
	height: 19px;
	padding: 0;
	color: white;
	cursor: pointer;
	background: white;
	border: 1.5px solid #90aada;
	border-radius: 6px;
	box-shadow: 0 1px 4px #22346b1a;
	transform: translate(calc(var(--vertex-width) / 2 - 13px), calc(var(--vertex-height) / -2 - 8px));
}

.scene .main-flag:hover,
.scene .main-flag:focus-visible {
	outline: 3px solid #92b7ff80;
	border-color: #2563eb;
}

.scene .main-flag.flagged {
	color: white;
	background: #195ae6;
	border: 1.5px solid white;
}

.scene .main-flag .el-icon {
	font-size: 14px;
}

.scene .main-flag:disabled {
	cursor: wait;
}

.workbench {
	--blue: #2463e9;
	--border: #dbe4f1;
	--edge-active: #5f809b;
	--edge-inherited: #93a7b8;

	position: relative;
	display: flex;
	flex: 1;
	min-width: 0;
	min-height: 0;
	container-type: inline-size;
	overflow: hidden;
	font-size: 13px;
	color: #203951;
	background: #fff;
}

.pane {
	display: flex;
	flex: 1;
	flex-direction: column;
	min-width: 0;
	container-type: inline-size;
}

.catalog-backdrop {
	position: absolute;
	inset: 0;
	z-index: 7;
	background: #172d5422;
}

@container (max-width:1329px) {
	.catalog {
		position: absolute;
		inset: 0 auto 0 0;
		z-index: 8;
		box-shadow: 8px 0 25px #16325b13;
	}
}

.workbench.expanded {
	position: fixed;
	inset: 0;
	z-index: 1500;
}

.workbench button,
.matrix button,
.relation-row {
	font: inherit;
	cursor: pointer;
}

.workbench button {
	display: inline-flex;
	gap: 6px;
	align-items: center;
	justify-content: center;
	white-space: nowrap;
	transition:
		background 0.15s,
		color 0.15s;
}

.workbench button:hover,
.link-row:hover,
.relation-row:hover {
	color: var(--blue, #2463e9);
	background: #f0f6ff;
}

.bar,
.bar nav,
.options,
.filters,
footer,
.switcher,
.zoom,
.row-actions,
.chips {
	display: flex;
	gap: 8px;
	align-items: center;
}

.bar {
	z-index: 1;
	flex-wrap: wrap;
	row-gap: 4px;
	min-height: 56px;
	padding: 0 18px;
	background: white;
	border-bottom: 1px solid var(--border);
}

.bar nav {
	gap: 14px;
	max-width: 100%;
	margin-right: auto;
	overflow: auto;
}

.bar nav button {
	height: 54px;
	font-size: 14px;
	color: #536782;
	border-bottom: 2px solid transparent;
}

.bar .view-tab {
	border-radius: 0;
	transition: none;
}

.bar .view-tab:hover {
	color: var(--blue);
	background: transparent;
}

.bar .view-tab[aria-pressed="true"] {
	font-weight: 600;
	color: var(--blue);
	border-color: var(--blue);
}

.bar .icon > svg,
.dismiss > svg {
	width: 18px;
	height: 18px;
}

.bar .el-icon,
.action .el-icon,
.icon .el-icon,
.zoom .el-icon {
	font-size: 16px;
}

.search {
	flex: 1;
	min-width: 160px;
	max-width: 245px;
}

.search :deep(.el-select__wrapper) {
	background: #f6f8fc;
	box-shadow: 0 0 0 1px #dfe8f4 inset;
}

.icon {
	width: 30px;
	height: 32px;
	color: #4c6582;
	border-radius: 6px;
}

.action,
.switcher,
.zoom,
.summary {
	color: #395476;
	background: white;
	border: 1px solid var(--border);
	border-radius: 7px;
	box-shadow: 0 2px 4px #23467605;
}

.action {
	height: 34px;
	padding: 0 12px;
}

.action.primary {
	color: white;
	background: var(--blue);
	border-color: var(--blue);
}

.action.primary:hover {
	color: white;
	background: #194dce;
}

.switcher {
	gap: 1px;
	padding: 3px;
}

.switcher button,
.zoom button {
	height: 26px;
	padding: 0 10px;
	border-radius: 4px;
}

.on,
.switcher button.on {
	color: var(--blue);
	background: #e9f0ff;
}

.surface {
	position: relative;
	display: flex;
	flex: 1;
	flex-direction: column;
	min-height: 0;
	background-color: #f8faff;
	background-image: radial-gradient(#dbe5f5 0.8px, transparent 0.8px);
	background-size: 20px 20px;
}

.options,
.filters,
footer {
	flex-wrap: wrap;
	gap: 10px;
	padding: 12px 18px 0;
}

.subtools .el-select {
	width: 166px;
}

.subtools .depth {
	width: 108px;
}

.subtools .history button {
	padding: 0 7px;
	font-size: 17px;
}

.direction-controls,
.legend,
.legend span {
	display: flex;
	align-items: center;
}

.direction-controls {
	background: white;
	border: 1px solid var(--border);
	border-radius: 7px;
	box-shadow: 0 2px 4px #23467605;
}

.direction-controls .el-select {
	width: 135px;
}

.direction-controls :deep(.el-select__wrapper) {
	background: transparent;
	box-shadow: none;
}

.highlight-toggle {
	height: 32px;
	padding: 0 10px;
	color: #395476;
	background: white;
	border-radius: 7px;
}

.view-button span,
.options .model-title,
.legend span {
	max-width: 170px;
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
}

.options .view-button,
.options .range-button {
	padding: 0 10px;
	font-variant-numeric: tabular-nums;
}

.options .view-button small,
.options .range-button small {
	font-size: inherit;
	color: #607996;
}

.options .view-button.on,
.options .range-button.on {
	border-color: #97b6fa;
}

.options .view-button.on small {
	color: inherit;
}

.graph-options-menu {
	min-width: 166px;
	padding: 5px;
}

.graph-options-menu :deep(.el-dropdown-menu__item) {
	padding: 4px 10px;
	line-height: 25px;
	border-radius: 5px;
}

.graph-options-menu :deep(.el-dropdown-menu__item.is-active) {
	color: #2463e9;
	background: #edf4ff;
}

.graph-options-menu :deep(.is-active .el-icon) {
	margin-right: 0;
	margin-left: auto;
}

.option-title {
	max-width: min(290px, 60vw);
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
}

.graph-options-menu.mainline-menu {
	min-width: 260px;
	padding-bottom: 0;
}

.story-actions {
	position: sticky;
	bottom: 0;
	padding: 7px 8px;
	margin: 4px -5px 0;
	background: white;
	border-top: 1px solid #dfe7f4;
}

.story-actions ul {
	display: flex;
	gap: 6px;
	padding: 0;
	margin: 0;
}

.story-actions :deep(.el-dropdown-menu__item) {
	flex: 1;
	gap: 4px;
	justify-content: center;
	padding: 3px 6px;
	white-space: nowrap;
	border: 1px solid #d8e3f5;
}

.story-actions :deep(.el-dropdown-menu__item:not(.is-disabled):is(:hover, :focus, .is-active)) {
	color: #2463e9;
	background: #edf4ff;
	border-color: #aac4ff;
}

.story-actions :deep(.is-active .el-icon) {
	margin: 0;
}

.highlight-toggle i {
	width: 28px;
	height: 16px;
	padding: 2px;
	background: #b7c6d8;
	border-radius: 10px;
	transition: background 0.16s;
}

.highlight-toggle i::before {
	display: block;
	width: 12px;
	height: 12px;
	content: "";
	background: white;
	border-radius: 50%;
	transition: transform 0.16s;
}

.highlight-toggle i.enabled {
	background: #286cf3;
}

.highlight-toggle i.enabled::before {
	transform: translateX(12px);
}

.routing svg {
	width: 16px;
	height: 16px;
	fill: none;
	stroke: currentcolor;
	stroke-width: 1.6;
	stroke-linecap: round;
}

.options .routing button.on,
.options .density button.on {
	color: white;
	background: #2463ea;
}

.options .switcher button {
	gap: 5px;
}

.options .switcher span {
	font-variant-numeric: tabular-nums;
}

.switcher button:disabled,
.options button:disabled {
	color: #bcc8da;
	cursor: default;
	background: white;
}

.version {
	padding: 2px 6px;
	background: #ebeff5;
	border-radius: 5px;
}

.star {
	font-size: 20px;
	vertical-align: middle;
	color: #879cb6;
}

.star.marked {
	color: #f0a014;
}

.legend {
	gap: 12px;
	font-size: 12px;
	color: #526985;
}

.legend span {
	gap: 7px;
	max-width: 255px;
}

.legend i {
	position: relative;
	flex: none;
	width: 25px;
	height: 2px;
	color: #8ea5c3;
	background: currentColor;
}

.legend i::after {
	position: absolute;
	top: -3px;
	right: -1px;
	content: "";
	border-top: 4px solid transparent;
	border-bottom: 4px solid transparent;
	border-left: 7px solid currentColor;
}

.legend i.blue {
	color: var(--blue);
}

.legend i.active-edge {
	color: var(--edge-active);
}

.tree-legend i {
	width: 15px;
	transform: rotate(90deg);
}

.legend i.dashed {
	color: var(--edge-inherited);
	background: repeating-linear-gradient(to right, currentColor 0 5px, transparent 5px 8px);
}

.sep {
	display: inline-block;
	height: 12px;
	margin: 0 5px;
	vertical-align: middle;
	border-left: 1px solid #dbe5ef;
}

@container (max-width:1240px) {
	.routing svg {
		display: none;
	}
}

@container (max-width:1080px) {
	.options .action {
		padding: 0 8px;
	}

	.options .switcher button {
		padding: 0 6px;
	}

	.options .model-title {
		max-width: 120px;
	}

	.options small:not(.version) {
		display: none;
	}

	.options .spacer {
		flex-basis: 0;
	}
}

@container (max-width:730px) {
	.options .legend,
	.legend:not(.topology-legend) span:not(:last-child) {
		display: none;
	}

	.options .model-title {
		font-size: 14px;
	}
}

.options .model-title {
	font-size: 17px;
	font-weight: 650;
	color: #183255;
}

.filters .el-select {
	width: 175px;
}

.filters .el-checkbox {
	height: 28px;
}

.spacer {
	flex: 1;
}

small,
.trail {
	font-size: 12px;
	color: #697f9e;
}

.trail {
	flex: 1;
	min-width: 100px;
	overflow-wrap: anywhere;
}

.content {
	position: relative;
	display: flex;
	flex: 1;
	min-height: 0;
	overflow: hidden;
}

.stage {
	position: relative;
	flex: 1;
	min-width: 0;
	overflow: hidden;
	touch-action: none;
	cursor: grab;
	user-select: none;
}

.stage:active {
	cursor: grabbing;
}

.scene {
	position: absolute;
	transform-origin: 0 0;
}

.tree-guide {
	position: absolute;
	inset: 0;
	pointer-events: none;
}

.tree-guide::before {
	position: absolute;
	inset: 0 auto 0 0;
	width: var(--guide-width);
	pointer-events: auto;
	content: "";
	background: linear-gradient(to right, #f8faff 86%, transparent);
}

.tree-guide .level-title {
	position: absolute;
	left: 0;
	width: var(--guide-width);
	font-size: 14px;
	font-weight: 600;
	line-height: 20px;
	color: #577196;
	text-align: center;
	transform: translateY(-50%);
}

.tree-guide .level-rule {
	position: absolute;
	right: 18px;
	left: 18px;
	border-top: 1px dashed #ccdcef;
}

.empty {
	display: flex;
	flex-direction: column;
	gap: 14px;
	align-items: center;
	justify-content: center;
	height: 100%;
	color: #6784b4;
}

.region {
	position: absolute;
	background: var(--wash, color-mix(in srgb, var(--tone) 9%, white));
	border: 1.2px solid color-mix(in srgb, var(--tone) 46%, white);
	border-radius: 17px;
}

.workbench .cross-badge {
	position: absolute;
	top: 10px;
	right: 10px;
	z-index: 3;
	height: 26px;
	padding: 0 8px;
	font-size: 13px;
	color: #425e81;
	background: white;
	border: 1px solid color-mix(in srgb, var(--tone) 22%, white);
	border-radius: 7px;
}

.workbench .cross-badge.on,
.workbench .cross-badge:hover {
	color: #175ade;
	background: #e8f1ff;
	border-color: #99b6f6;
}

.region:has(.cross-badge) .region-header {
	max-width: calc(100% - 151px);
}

.region:has(.cross-badge) {
	container-type: inline-size;
}

@container (max-width:260px) {
	.region:has(.cross-badge) .region-header {
		left: 7px;
		gap: 3px;
		max-width: calc(100% - 101px);
	}

	.region:has(.cross-badge) .region-header .el-icon,
	.region:has(.cross-badge) .region-header b {
		display: none;
	}

	.workbench .cross-badge {
		right: 5px;
		padding: 0 4px;
		font-size: 11px;
	}
}

.region-header {
	position: absolute;
	top: 11px;
	left: 16px;
	z-index: 2;
	max-width: calc(100% - 25px);
	color: var(--tone);
	background: var(--wash, white);
	border-radius: 5px;
}

.region-header span,
.vertex span {
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
}

.region-header span {
	font-size: 16px;
	font-weight: 650;
	color: color-mix(in srgb, var(--tone) 62%, #132039);
}

.region-header b {
	min-width: 26px;
	padding: 3px 6px;
	font-size: 13px;
	color: color-mix(in srgb, var(--tone) 76%, #132039);
	background: color-mix(in srgb, var(--tone) 19%, white);
	border-radius: 6px;
}

.region-header .el-icon {
	font-size: 18px;
}

.edges {
	position: absolute;
	inset: 0;
	overflow: visible;
	pointer-events: none;
}

/* Keep the classification connectors behind the relation labels while inspecting a node. */
.scene:has(.vertex:hover, .vertex[aria-pressed="true"]) :deep(.class-stack.links) {
	z-index: 0;
}

.wire {
	opacity: 0.67;
	fill: none;
	stroke: #829aba;
	stroke-width: 1.4;
	stroke-linecap: round;
	stroke-linejoin: round;
}

.cross .wire {
	opacity: 0.43;
	stroke-width: 1.18;
}

.dim .wire {
	opacity: 0.1;
}

.lit .wire {
	opacity: 1;
}

.lit .wire,
.wire-group.highlight .ink,
.projected-wire {
	stroke: var(--edge-active);
	stroke-width: 1.65;
}

/* Keep the generous pointer target invisible, including while another link is selected. */
.branch-hit {
	pointer-events: stroke;
	cursor: pointer;
	fill: none;
	stroke: transparent;
	stroke-width: 9;
}

.bundled .branch-hit {
	stroke-width: 7;
}

.wire-group {
	fill: none;
	stroke-linecap: round;
	stroke-linejoin: round;
}

.wire-group.faded,
.edge-label.dim {
	opacity: 0.14;
}

.wire-group .clearance {
	stroke: #f6f9ff;
	stroke-width: 4.4;
}

.wire-group .ink {
	stroke: #8da7c9;
	stroke-width: 1.45;
}

.wire-group.highlight .clearance {
	stroke-width: 3.5;
}

.pinned-controls {
	position: absolute;
	right: 18px;
	bottom: 10px;
	z-index: 3;
}

.edge-label {
	pointer-events: all;
	cursor: pointer;
}

.edge-label rect {
	fill: white;
	stroke: #d9e3ef;
}

.edge-label line {
	pointer-events: none;
	stroke: var(--edge-inherited);
	stroke-width: 1.25;
}

.edge-label text {
	font-size: 13px;
	fill: #526885;
}

.edge-label.strong rect {
	stroke: #cddae4;
}

.edge-label.strong text {
	font-weight: 500;
	fill: #4f687e;
}

.edge-label:hover rect {
	fill: #f1f5f8;
}

.inherited-wire {
	fill: none;
	stroke: var(--edge-inherited);
	stroke-width: 1.6;
	stroke-linecap: round;
	stroke-dasharray: 6 4;
}

.projected-wire {
	fill: none;
	stroke-linecap: round;
	stroke-dasharray: 8 3;
}

.projected-wire.faded,
.inherited-wire.faded {
	opacity: 0.15;
}

.edges .inherited-hit,
.edge-label.inherited-preview {
	cursor: default;
}

.edge-label.hover-label {
	pointer-events: none;
}

.edge-label.inherited-preview rect {
	stroke-dasharray: 4 3;
}

.edge-label.inherited-preview text {
	fill: #617589;
}

.vertex .dot {
	flex: none;
	width: 6px;
	height: 6px;
	background: var(--tone);
	border-radius: 50%;
}

.workbench .vertex {
	position: absolute;
	z-index: 2;
	gap: 4px;
	width: var(--vertex-width);
	height: var(--vertex-height);
	padding: 0 5px;
	font-size: 14px;
	line-height: 1;
	color: #1a3359;
	background: white;
	border: 1.25px solid color-mix(in srgb, var(--tone) 56%, white);
	border-radius: 8px;
	box-shadow: 0 2px 3px #28477f06;
	transform: translate(-50%, -50%);
}

.vertex .el-icon {
	flex-shrink: 0;
	font-size: 14px;
	color: var(--tone);
}

.vertex span {
	max-height: var(--vertex-height);
	padding-block: 2px;
}

.vertex.classified span,
.vertex[data-long="true"] span {
	text-wrap: balance;
	overflow-wrap: anywhere;
	white-space: normal;
}

.vertex.abstract {
	border-style: dashed;
	border-width: 2px;
}

.vertex.important,
.vertex:hover {
	color: white !important;
	background: var(--blue) !important;
	border-color: var(--blue);
	box-shadow: 0 4px 9px #2064e732;
}

.vertex.important .el-icon,
.vertex:hover .el-icon {
	color: white;
}

.vertex[aria-pressed="true"] {
	outline: 3px solid #2463e936;
	outline-offset: 2px;
}

.vertex.important.overview:not(:hover) {
	color: #2055bd !important;
	background: #edf3ff !important;
	border-color: #739efe;
	box-shadow: 0 2px 4px #164ec410;
}

.vertex.important.overview:not(:hover) .el-icon {
	color: var(--blue);
}

.vertex.muted {
	opacity: 0.55;
}

.vertex.important {
	padding-inline: 3px;
	font-weight: 600;
}

.scene.dense .region-header span {
	font-size: 18px;
}

.scene.dense .wire {
	opacity: 0.42;
}

.scene.dense .cross .wire {
	opacity: 0.28;
}

.scene.dynamic .cross:not(.dim, .lit) .wire {
	opacity: 0.58;
	stroke-width: 1.35;
}

.scene.dynamic.dense g:not(.dim, .lit) .wire {
	opacity: 0.5;
	stroke-width: 1;
	vector-effect: non-scaling-stroke;
}

.scene.dense .lit .wire {
	opacity: 1;
}

.scene.dense .dim .wire {
	opacity: 0.07;
}

.scene:not(.dense) .edges.diagonal g:not(.dim, .lit) .wire {
	opacity: 0.72;
	stroke: #819ab9;
	stroke-width: 1.6;
}

.scene:not(.dense) .edges.diagonal g.cross:not(.dim, .lit) .wire {
	opacity: 0.55;
	stroke: #899fbb;
	stroke-width: 1.35;
}

/* In bundled mode the individual paths carry markers and hit targets only. */
.scene .edges.bundled g .wire {
	stroke: none;
}

.scene .edges.bundled g:not(.dim) .wire {
	opacity: 1;
}

.scene .edges g.preview .wire {
	opacity: 0.74;
	stroke: var(--edge-active);
	stroke-width: 1.35;
}

aside {
	position: relative;
	width: min(315px, 80%);
	padding: 20px;
	margin: 12px 16px 0 0;
	overflow: auto;
	line-height: 1.65;
	overflow-wrap: anywhere;
	background: white;
	border: 1px solid var(--border);
	border-radius: 12px;
	box-shadow: 0 6px 20px #203b7409;
}

aside.floating {
	position: absolute;
	inset: 0 0 0 auto;
	z-index: 5;
}

aside h3 {
	margin: 8px 0 0;
	font-size: 19px;
	font-weight: 650;
}

.details-tabs {
	margin-top: 12px;
}

.details-tabs :deep(.el-tabs__header) {
	margin-bottom: 12px;
}

.details-tabs :deep(.el-tabs__item) {
	height: 34px;
	padding: 0 3px;
	font-size: 12px;
}

.details-tabs :deep(.el-tab-pane > h4:first-child) {
	margin-top: 0;
}

aside h4 {
	margin: 19px 0 8px;
	font-weight: 600;
}

.details-tabs :deep(.el-tabs__content:has(.connection-group)) {
	overflow: clip;
}

.connection-group + .connection-group {
	margin-top: 14px;
}

.connection-group.same-direction {
	margin-top: 4px;
}

aside .connection-title {
	position: sticky;
	top: -20px;
	z-index: 1;
	display: flex;
	flex-wrap: wrap;
	gap: 4px 8px;
	align-items: center;
	justify-content: space-between;
	padding: 5px 0;
	margin: 0;
	background: white;
}

.inherited-source {
	width: fit-content;
	max-width: 100%;
	padding: 1px 6px;
	font-size: 12px;
	font-weight: 500;
	color: #315fa7;
	background: #f2f7ff;
	border: 1px dashed #acc8f4;
	border-radius: 5px;
}

aside > .inherited-source {
	margin-top: 10px;
}

aside p {
	margin: 12px 0;
	color: #516782;
}

.relation-endpoints {
	padding: 10px 12px;
	margin-top: 14px;
	background: #f2f6ff;
	border-radius: 6px;
}

.relation-endpoints small {
	display: block;
	margin-top: 4px;
}

.relation-endpoints strong {
	color: var(--blue);
}

.target-types .chosen {
	color: white;
	background: var(--blue);
}

.relation-bounds {
	font-size: 12px;
}

.row-actions,
.chips {
	flex-wrap: wrap;
}

.row-actions:has([aria-pressed]) .action {
	padding-inline: 8px;
}

.chips span {
	padding: 3px 8px;
	font-size: 12px;
	color: #4066a4;
	background: #eff5ff;
	border-radius: 5px;
}

.dismiss {
	position: absolute;
	top: 8px;
	right: 9px;
}

.workbench .link-row,
.relation-row {
	display: flex;
	gap: 8px;
	justify-content: space-between;
	width: 100%;
	padding: 10px 0;
	text-align: left;
	white-space: normal;
	border-bottom: 1px solid #edf1f8;
}

.link-row span,
.relation-row strong {
	color: #3265ce;
}

.list-group .definition-row {
	padding-inline: 7px;
	background: #f5f8ff;
	border-radius: 6px;
}

.list-group .definition-row ~ .relation-row {
	padding-left: 16px;
}

.relation-row {
	display: grid;
	grid-template-columns: 1fr 1.35fr 1fr;
	align-items: center;
	font-size: 13px;
	color: #28446a;
}

.relation-row small {
	grid-column: 1/-1;
}

footer {
	gap: 14px;
	padding: 0 18px 13px;
}

.summary,
.zoom {
	min-height: 34px;
	padding: 3px 9px;
	font-size: 12px;
	line-height: 26px;
}

.branch-total {
	margin-left: 8px;
}

/* Hover previews must not rewrap the footer and resize the stage under the pointer. */
.route-count {
	display: inline-block;
	font-variant-numeric: tabular-nums;
	text-align: right;
}

.hidden-count {
	visibility: hidden;
}

.topology-legend {
	flex: 1 0 0;
}

.topology-legend > span[title] {
	display: grid;
	grid-template-columns: auto minmax(4em, max-content);
}

.topology-legend > span[title] span {
	display: block;
}

.topology-legend > span:not([title]) {
	flex-shrink: 0;
}

@container (min-width:821px) and (max-width:975px) {
	.bar {
		gap: 5px;
		padding-inline: 10px;
	}

	.bar nav {
		gap: 9px;
	}

	.bar .search {
		max-width: 200px;
	}
}

@container (max-width:1020px) {
	.options .model-title {
		max-width: 115px;
	}

	.subtools .el-select {
		max-width: 144px;
	}
}

.summary b {
	color: #1e4174;
}

.zoom {
	gap: 2px;
	padding: 3px;
}

.matrix {
	max-height: 63vh;
	overflow: auto;
}

.matrix table {
	font-size: 13px;
	color: #466084;
	text-align: center;
	white-space: nowrap;
	border-spacing: 3px;
	border-collapse: separate;
}

.matrix th {
	position: sticky;
	top: 0;
	padding: 8px;
	font-weight: 500;
	background: #f2f6fc;
}

.matrix th:first-child {
	left: 0;
	z-index: 1;
}

.matrix thead th:first-child {
	z-index: 2;
}

.matrix button {
	width: 100%;
	padding: 8px;
	border-radius: 4px;
}

.matrix button:hover {
	outline: 1px solid #2865ef;
}

@container (max-width:1130px) {
	.bar nav button:not(.icon) .el-icon {
		display: none;
	}

	.options:not(.subtools) {
		gap: 6px;
		padding-inline: 12px;
	}

	.options:not(.subtools) .version,
	.options:not(.subtools) .main-help {
		display: none;
	}

	.options .switcher button {
		padding-inline: 6px;
	}

	.options .view-button span {
		max-width: 120px;
	}

	.legend:not(.topology-legend, .tree-legend) {
		display: none;
	}

	.topology-legend,
	.topology-legend span {
		gap: 5px;
	}

	.topology-legend i {
		width: 20px;
	}

	.topology-legend span[title]:not(:only-child) {
		display: none;
	}
}

@container (max-width:960px) {
	footer {
		gap: 6px;
		padding-inline: 10px;
	}

	footer .action,
	.zoom button {
		padding-inline: 6px;
	}

	.options .relation-action span {
		display: none;
	}

	.options:not(.subtools) .model-title {
		max-width: 80px;
	}

	.options .view-button span {
		max-width: 100px;
	}

	.summary .branch-total {
		margin-left: 2px;
	}

	.options:not(.subtools) .action {
		padding-inline: 6px;
	}

	.bar .search {
		min-width: 110px;
	}
}

@container (max-width:810px) {
	.routing .long-name {
		display: none;
	}

	.options:not(.subtools) .model-title {
		font-size: 13px;
	}

	.options .view-button small,
	.options .range-button small {
		display: none;
	}
}

@container (max-width:1130px) {
	.bar nav {
		gap: 10px;
	}

	.bar nav button {
		font-size: 13px;
	}

	.bar:has(.action + .el-dropdown) nav {
		width: 100%;
	}

	.bar:has(.action + .el-dropdown) {
		padding-bottom: 8px;
	}

	.bar:has(.action + .el-dropdown) .search {
		margin-right: auto;
	}
}

@container (max-width:820px) {
	.bar nav {
		width: 100%;
	}

	.bar nav button {
		height: 40px;
	}

	.bar {
		padding: 0 12px 8px;
	}

	.bar .search {
		margin-right: auto;
	}

	.options,
	.filters {
		gap: 6px;
		padding: 8px 12px 0;
	}

	.action {
		padding: 0 8px;
	}

	.bar nav button:not(.icon) .el-icon {
		display: none;
	}

	aside {
		position: absolute;
		top: 0;
		right: 0;
		bottom: 0;
		z-index: 4;
	}

	footer {
		flex-wrap: wrap;
		gap: 5px;
		padding: 0 10px 10px;
	}
}

.scene[data-branching="true"] {
	font-family: "Microsoft YaHei UI", "Microsoft YaHei", sans-serif;
}

.scene[data-branching="true"] .vertex[data-linked="true"] {
	color: white;
	background: #546987;
	border-color: #546987;
	box-shadow: 0 0 0 4px #6e82a038;
}

.scene[data-branching="true"] .vertex[data-linked="true"] i {
	color: white;
	background: transparent;
}

.scene[data-branching="true"] .vertex[data-linked="true"] .dot {
	background: white;
}

@container (max-width:420px) {
	.with-classes .summary .branch-total {
		display: inline-block;
		white-space: nowrap;
	}
}

@container (min-width:961px) and (max-width:1150px) {
	.with-classes .options .relation-action span {
		display: none;
	}
}

@container (min-width:1050px) and (max-width:1370px) {
	.with-classes .options:not(.subtools) {
		gap: 7px;
		padding-inline: 11px;
	}

	.with-classes .options .action {
		padding-inline: 8px;
	}

	.with-classes .options .switcher button {
		padding-inline: 6px;
	}

	.with-classes footer {
		gap: 8px;
		padding-inline: 10px;
	}

	.with-classes footer .legend {
		gap: 8px;
	}

	.with-classes footer .legend i {
		width: 19px;
	}

	.with-classes .legend span {
		gap: 5px;
	}

	.with-classes footer .zoom button {
		padding-inline: 5px;
	}
}

@container (min-width:261px) and (max-width:300px) {
	.scene[data-branching="true"] .region:has(.cross-badge) .region-header {
		left: 10px;
		gap: 5px;
		max-width: calc(100% - 122px);
	}

	.scene[data-branching="true"] .region .cross-badge {
		right: 7px;
		padding: 0 6px;
		font-size: 12px;
	}
}

/* Emphasize the object graph. Keep ordinary links traceable behind the primary path. */
.workbench.with-classes {
	--edge-active: #386fb7;
}

.workbench.with-classes .scene .edge-label.strong text {
	fill: #365f85;
}

.scene[data-branching="true"] .region {
	border-radius: 13px;
}

.scene[data-branching="true"] .region-header {
	top: 6px;
	left: 12px;
}

.scene[data-branching="true"] .cross-badge {
	top: 6px;
}

.workbench.with-classes .scene .region-header span {
	font-size: 17.5px;
}

.workbench.with-classes .scene .vertex {
	font-weight: 500;
	color: #163459;
	box-shadow: 0 2px 4px #2344710a;
}

.workbench.with-classes .scene .vertex.important,
.workbench.with-classes .scene .vertex:hover,
.workbench.with-classes .scene .vertex[data-linked="true"] {
	color: white;
}

.workbench.with-classes .scene .vertex.important {
	box-shadow: 0 3px 8px #255fe830;
}

.workbench.with-classes .scene .edges:not(.bundled) g:not(.lit, .dim) .wire {
	opacity: 0.52;
	stroke: #7b98bc;
	stroke-width: 1.4;
}

.workbench.with-classes .scene .edges:not(.bundled) g.cross:not(.lit, .dim) .wire {
	opacity: 0.33;
	stroke-width: 1.28;
}

.workbench.with-classes .scene:not(.dynamic) .edges:not(.bundled) g.cross:not(.lit, .dim) .wire {
	opacity: 0.26;
}

</style>
