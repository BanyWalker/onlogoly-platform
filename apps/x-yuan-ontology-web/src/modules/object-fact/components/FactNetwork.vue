<template>
	<div class="fact-network" :class="{ wide }">
		<div class="net-head fw-row">
			<div class="fw-fill">
				<div class="fw-row net-heading">
					<button
						class="net-title fw-cut"
						:title="title"
						@click="mode === 'rel' ? openFinder('focus') : globalView ? showAll(false) : $emit('open', root.instanceId)"
					>
						{{ title }}<ElIcon v-if="mode === 'rel'"><ArrowDown /></ElIcon>
					</button>
					<span
						v-if="!globalView && (mode !== 'rel' || (kind !== 'pairs' && kind !== 'path'))"
						class="fw-badge fw-cut"
						:title="root.businessIdentityText || root.instanceId"
						>{{ mode === "rel" ? root.typeName : identity }}</span
					>
				</div>
				<div class="net-counts">
					<button @click="showAll(false)">
						{{ net.nodes.length.toLocaleString() }} {{ mode === "atlas" && !atlasRelation ? "个已关联实例" : "个实例" }}
					</button>
					·
					<button @click="showAll(true)">{{ net.records.toLocaleString() }} 条关系</button>
					<button v-if="mode === 'atlas' && !atlasRelation" @click="showIsolated">· {{ isolatedCount }} 个未关联</button>
					<span v-if="reach"> · 最远 {{ range.layers.length - 1 }} 跳</span>
					<button v-if="activeRefs.length" class="evidencecount" @click="listItems('资料引用', activeRefs)">
						· {{ activeRefs.length }} 条资料引用
					</button>
					<button v-if="customGroups.length" class="review-legend custom" @click="showReview(true)">
						模型外 {{ customGroups.length }} 组
					</button>
					<button v-if="deviations.length" class="review-legend deviation" @click="showReview(false)">
						偏离模型 {{ deviations.length }} 组
					</button>
					<ElTooltip :content="scopeNote" placement="bottom"
						><button aria-label="拓扑范围说明">
							<ElIcon><InfoFilled /></ElIcon></button
					></ElTooltip>
				</div>
			</div>
			<div class="fw-seg view-switch">
				<button
					v-for="opt in modes"
					:key="opt.key"
					:class="{ active: mode === opt.key }"
					:aria-pressed="mode === opt.key"
					@click="navigate(opt.key)"
				>
					<ElIcon><component :is="opt.icon" /></ElIcon>{{ opt.title }}
				</button>
			</div>
			<button
				v-if="globalView && mode !== 'rel'"
				class="fw-button atlas-path"
				title="两点路径"
				aria-label="两点路径"
				@click="openAtlasPath"
			>
				<ElIcon><Guide /></ElIcon><span>两点路径</span>
			</button>
			<button
				class="fw-button find-toggle"
				:aria-label="findTitle"
				@click="openFinder(reach ? 'target' : mode === 'rel' ? 'focus' : 'graph')"
			>
				<ElIcon><Search /></ElIcon><span>{{ findTitle }}</span>
			</button>
		</div>
		<section class="map-pane">
			<template v-if="mode === 'rel'">
				<div class="fw-row relTools">
					<div v-if="kind === 'node'" class="fw-seg levels">
						<button v-for="i in [1, 2]" :key="i" :class="{ active: depth === i }" :aria-pressed="depth === i" @click="level(i)">
							{{ hopText(i) }}
						</button>
						<div class="depth-menu" @focusout="hideMenu" @keydown.esc.stop="menu = false">
							<button :class="{ active: reach }" :aria-expanded="menu" aria-haspopup="true" @click="menu = !menu">
								{{ hopText(reach ? depth : 0) }} <ElIcon><ArrowDown /></ElIcon>
							</button>
							<div v-if="menu" class="depth-list">
								<button
									v-for="i in depths"
									:key="i"
									:class="{ active: depth === i }"
									@mousedown.prevent
									@click="
										menu = false;
										level(i);
									"
								>
									{{ hopText(i) }} <ElIcon v-if="depth === i"><Check /></ElIcon>
								</button>
							</div>
						</div>
					</div>
					<button v-else class="fw-button" @click="leaveSpecial">
						<ElIcon><ArrowLeft /></ElIcon>{{ kind === "pairs" ? "返回概览" : "返回实例关系" }}
					</button>
					<template v-if="reach">
						<select v-model="links" aria-label="连线显示方式" class="fw-input">
							<option value="all">全部连线</option>
							<option value="near">终点的直接关系</option>
							<option value="path">仅路径连线</option>
						</select>
						<button class="fw-button chooseEnd" @click="openFinder('target')">
							<ElIcon><Search /></ElIcon
							><span class="fw-cut">{{ target.instanceId === focus ? "选择终点" : target.displayName }}</span
							><ElIcon><ArrowDown /></ElIcon>
						</button>
					</template>
					<template v-else>
						<template v-if="kind === 'node'">
							<button v-if="branch" class="fw-text fw-cut" @click="level(2)">
								已展开 {{ index.nodes.get(branch)?.displayName }} ×
							</button>
							<select v-model="direction" class="fw-input" aria-label="关系方向">
								<option value="all">全部方向</option>
								<option value="in">指向中心</option>
								<option value="out">从中心出发</option>
							</select>
						</template>
						<select v-if="kind === 'node' || kind === 'pairs'" v-model="name" class="fw-input" aria-label="关系类型">
							<option value="">全部关系</option>
							<option v-for="opt in names" :key="opt">{{ opt }}</option>
						</select>
						<template v-if="kind === 'node' && anchor">
							<label class="proofSwitch"
								><input
									type="checkbox"
									:checked="showing"
									@change="
										showProof = !showing;
										proofPage = 0;
									"
								/>显示资料依据</label
							>
							<select
								v-if="showing"
								class="fw-input proofOwner"
								:title="anchor.displayName"
								:value="anchor.instanceId"
								aria-label="查看哪个实例的资料依据"
								@change="
									proof = ($event.target as HTMLSelectElement).value;
									proofPage = 0;
								"
							>
								<option v-for="n in owners" :key="n.instanceId" :value="n.instanceId">{{ n.displayName }}</option>
							</select>
						</template>
						<small v-else-if="proofStatus === 'failed'">资料依据加载失败，请刷新</small>
						<small v-if="kind === 'citation'" class="fw-cut">引用此资料的实例和关系</small>
						<span v-if="kind === 'path'" class="fw-cut"
							>{{ net.nodes[0]?.displayName }} → {{ net.nodes.at(-1)?.displayName }} · {{ detail.edges.length }} 步</span
						>
					</template>
					<button class="fw-button fw-end toolAction" aria-label="两点路径" title="两点路径" @click="openFinder('path')">
						<ElIcon><Guide /></ElIcon><span>两点路径</span>
					</button>
					<button class="fw-button toolAction" aria-label="关系列表" title="关系列表" @click="showAll(true)">
						<ElIcon><List /></ElIcon><span>关系列表</span>
					</button>
				</div>
				<div
					v-if="
						!reach && kind !== 'path' && (pages > 1 || (kind === 'node' && (search || (showing && documents.length > proofSize))))
					"
					class="fw-row moreRels"
				>
					<template v-if="pages > 1">
						<span v-if="detail.selectionPages">已选 {{ selectedIds.size }} 个实例</span>
						<span v-else-if="kind === 'node'"
							>共 {{ visible.total.toLocaleString() }} 个实例 · {{ visible.direct.toLocaleString() }} 条直接关系</span
						>
						<button class="fw-icon" aria-label="上一批" :disabled="batch === 0" @click="batch--">
							<ElIcon><ArrowLeft /></ElIcon></button
						>{{ batch + 1 }} / {{ pages
						}}<button class="fw-icon" aria-label="下一批" :disabled="batch >= pages - 1" @click="batch++">
							<ElIcon><ArrowRight /></ElIcon>
						</button>
					</template>
					<template v-if="kind === 'node'">
						<button v-if="search" class="fw-text" @click="search = ''">{{ search }} ×</button>
						<button v-else-if="pages > 1" class="fw-text" @click="openFinder('neighbor')">查找相邻实例</button>
						<template v-if="showing && documents.length > proofSize"
							><span class="fw-end">资料依据</span
							><button class="fw-icon" :disabled="!proofPage" aria-label="上一批资料" @click="proofPage--">‹</button
							>{{ proofPage + 1 }} / {{ Math.ceil(documents.length / proofSize)
							}}<button
								class="fw-icon"
								:disabled="(proofPage + 1) * proofSize >= documents.length"
								aria-label="下一批资料"
								@click="proofPage++"
							>
								›
							</button></template
						>
					</template>
				</div>
				<div v-if="reach" id="hop-bar">
					<button
						v-for="(band, i) in range.layers"
						:key="i"
						:class="{ on: walk.dist.get(target.instanceId) === i }"
						@click="i ? openFinder('target', i) : inspect(focus)"
					>
						{{ i ? i + " 跳" : "起点" }} <b v-if="i">{{ band.length.toLocaleString() }}</b>
					</button>
				</div>
			</template>
			<div v-else-if="mode === 'group' && !globalView" class="fw-seg group-scopes">
				<button :class="{ active: !limited && scope === 'local' }" @click="groupScope('local')">实例全景</button>
				<button :class="{ active: !limited && scope === 'connected' }" @click="groupScope('connected')">全部连通</button
				><button v-if="limited" class="active" @click="switchMode('rel')">{{ hopText(depth) }}以内</button>
			</div>
			<div
				ref="board"
				class="net-board"
				:class="{ dragging }"
				@wheel.prevent="wheel"
				@pointerdown="down"
				@pointermove="move"
				@pointerup="up"
				@pointercancel="up"
				@click.capture="catchDrag"
				@click.self="close"
			>
				<div
					v-if="mode === 'group'"
					class="world"
					:class="{ overview: globalView }"
					:style="{ transform: 'translate(' + x + 'px,' + y + 'px) scale(' + zoom + ')' }"
				>
					<section
						v-for="b in graph.blocks"
						:key="b.key"
						class="branch"
						:style="{
							left: b.x - b.w / 2 + 'px',
							top: b.y - b.h / 2 + 'px',
							width: b.w + 'px',
							height: b.h + 'px',
							'--c': groupAppearance(b.members[0]!).color
						}"
					>
						<div class="fw-row">
							<ElIcon><component :is="groupAppearance(b.members[0]!).icon" /></ElIcon>
							<strong>{{ b.title }} · {{ b.members.length.toLocaleString() }}</strong>
							<button class="fw-icon fw-end" :aria-label="'收起' + b.title" title="收起分组" @click.stop="collapse(b.key)">
								<ElIcon><Fold /></ElIcon>
							</button>
						</div>
					</section>
					<svg class="wires" width="1" height="1">
						<defs>
							<marker id="fact-tip" viewBox="0 0 8 8" refX="7.8" refY="4" markerWidth="7" markerHeight="7" orient="auto">
								<path d="M0 0 L8 4 L0 8Z" fill="#7b9aca" />
							</marker>
						</defs>
						<g
							v-for="(w, i) in paths"
							:key="i"
							v-memo="[w, active.on, active.links.has(w.link), hoverLink === w.link, pinned === w.link]"
							class="wire"
							:class="{
								direct: w.link.source.center || w.link.target.center,
								custom: w.link.groups.some(e => e.modelStatus === 'CUSTOM'),
								deviation: w.link.groups.some(e => e.modelStatus === 'DEVIATION'),
								lit: active.links.has(w.link),
								weak: active.on && !active.links.has(w.link)
							}"
							role="button"
							:tabindex="expanded.size ? -1 : 0"
							:aria-label="wireTitle(w.link)"
							@keydown.enter.stop="showLink(w.link)"
							@click.stop="showLink(w.link)"
							@pointerenter="hoverLink = w.link"
							@pointerleave="hoverLink = undefined"
						>
							<title>{{ wireTitle(w.link) }}</title>
							<path class="hit" :d="w.d" />
							<path class="line" :d="w.d" marker-end="url(#fact-tip)" />
							<g v-if="w.visible || hoverLink === w.link || pinned === w.link" :transform="'translate(' + w.x + ',' + w.y + ')'">
								<rect :width="w.width" :x="-w.width / 2" y="-11" height="22" rx="4" />
								<text text-anchor="middle" y="4.5">{{ w.text }}</text>
							</g>
						</g>
					</svg>
					<button
						v-for="n in graph.cards"
						:key="n.key"
						v-memo="[
							n,
							active.on,
							active.cards.has(n),
							groupAppearance(n.members[0]!).color,
							groupAppearance(n.members[0]!).icon,
							groupAppearance(n.members[0]!).mark
						]"
						class="node"
						:class="{ hub: n.center, item: n.branch, weak: active.on && !active.cards.has(n), lit: active.cards.has(n) }"
						:style="{
							left: n.x - n.w / 2 + 'px',
							top: n.y - n.h / 2 + 'px',
							width: n.w + 'px',
							height: n.h + 'px',
							'--c': groupAppearance(n.members[0]!).color
						}"
						:title="cardTitle(n)"
						@click.stop="showCard(n)"
						@pointerenter="hover = n"
						@pointerleave="hover = undefined"
					>
						<template v-if="n.branch">
							<component
								:is="groupAppearance(n.members[0]!).mark"
								v-if="groupAppearance(n.members[0]!).mark"
								class="entry-mark"
							/>
							<i v-else></i><span>{{ n.title }}</span>
						</template>
						<template v-else>
							<span class="node-title" :class="{ long: n.center && n.title.length > 10 }">
								<ElIcon><component :is="groupAppearance(n.members[0]!).icon" /></ElIcon>
								<strong :class="{ 'fw-cut': !n.center }">{{ n.title }}</strong>
								<b v-if="n.members.length > 1">{{ n.members.length.toLocaleString() }}</b>
							</span>
							<span v-if="n.center" class="fw-cut">{{ root.typeName }} · {{ identity }}</span>
							<template v-else>
								<span
									v-for="(item, i) in n.members.slice(0, 2)"
									:key="item.instanceId"
									class="fw-cut previewName"
									:title="item.displayName + ' · 查看实例关系'"
									@click.stop="explore(item.instanceId)"
								>
									{{ globalView ? item.displayName : shortName(item.displayName)
									}}{{ i === 1 && n.members.length > 2 ? " 等" : "" }}
								</span>
							</template>
						</template>
					</button>
				</div>
				<FactAtlas
					v-else-if="mode === 'atlas'"
					ref="atlasCanvas"
					:net="net"
					:selected="selectedIds"
					:kind="atlasKind"
					:route="atlasEdges"
					:active-edge="atlasEdge"
					:appearance="appearance"
					:x="x"
					:y="y"
					:z="zoom"
					:width="viewWidth"
					:height="viewHeight"
					@node="toggleListNode"
					@edges="showAtlasEdge"
					@close="close"
				/>
				<FactGraphCanvas
					v-else-if="mode === 'dense' || reach"
					ref="mapCanvas"
					:index="index"
					:net="net"
					:layers="reach ? range.layers : []"
					:target="reach ? target : root"
					:member="member"
					:selected-ids="selection?.ids"
					:links="reach ? links : density"
					:appearance="appearance"
					:x="x"
					:y="y"
					:z="zoom"
					:width="viewWidth"
					:height="viewHeight"
					:dense="mode === 'dense' ? dense : undefined"
					@node="toggleNode"
					@center="explore"
					@edges="lineHit"
					@close="close"
				/>
				<div
					v-else-if="diagram.cards.length"
					class="world"
					:style="{ transform: 'translate(' + x + 'px,' + y + 'px) scale(' + zoom + ')' }"
				>
					<FactRelationCards
						ref="relationCards"
						:diagram="diagram"
						:evidence="evidence"
						:kind="kind"
						:appearance="cardAppearance"
						:selected="selectedIds"
						@member="toggleNode"
						@edge="inspectEdge"
						@center="explore"
					/>
				</div>
				<button
					v-if="mode === 'atlas' && atlasRelation"
					class="fw-button atlas-filter"
					aria-label="清除关系筛选"
					@pointerdown.stop
					@click.stop="setRelation('')"
				>
					{{ atlasRelation }} · {{ net.records }} 条 <ElIcon><Close /></ElIcon>
				</button>
				<svg
					v-if="mode === 'group' && mini"
					class="minimap"
					:viewBox="mini.viewBox"
					:style="{ width: mini.w + 'px', height: mini.h + 'px' }"
					aria-label="点击缩略图定位"
					@pointerdown.stop
					@click.stop="moveMini"
				>
					<rect
						v-for="part in graph.parts"
						:key="part.key"
						:x="part.x - part.w / 2"
						:y="part.y - part.h / 2"
						:width="part.w"
						:height="part.h"
						rx="8"
						:fill="part.center ? '#2462ff' : appearance(part.members[0]!).color"
						:opacity="part.center ? 1 : 0.45"
					/>
					<rect
						:x="-x / zoom"
						:y="-y / zoom"
						:width="viewWidth / zoom"
						:height="viewHeight / zoom"
						fill="#2165ff19"
						stroke="#2165ff"
						vector-effect="non-scaling-stroke"
					/>
				</svg>
			</div>
			<div v-if="reach || atlasTrail" id="chain">
				<div class="chainTitle fw-row">
					<ElIcon><Guide /></ElIcon
					><b>{{
						steps.length
							? "最短路径 · " + steps.length + " 跳"
							: range.layers.length > 1
								? "选择其他实例可查看路径"
								: "该实例没有直接业务关系"
					}}</b
					><small>{{ reach && !targetId ? "已选一个最远实例 · " : "" }}箭头为原始关系方向</small>
					<template v-if="atlasTrail">
						<button class="fw-text fw-end" @click="openAtlasPath">更换起终点</button>
						<button class="fw-icon" aria-label="关闭路径" @click="atlasTrail = undefined">
							<ElIcon><Close /></ElIcon>
						</button>
					</template>
					<button v-else-if="steps.length" class="fw-text fw-end" @click="isolatePath">单独查看 ›</button>
				</div>
				<div class="chainBody">
					<template v-for="(n, i) in chain" :key="n.instanceId">
						<button v-if="i" class="pathLink" @click="inspectEdge(steps[i - 1]!.edge)">
							{{ steps[i - 1]!.edge.relationName }}<i :class="{ rev: steps[i - 1]!.edge.sourceInstanceId === n.instanceId }"></i>
						</button>
						<button
							:class="{ origin: !i, end: i === steps.length }"
							class="pathNode"
							:style="{ '--t': appearance(n).color }"
							:title="n.displayName"
							@click="atlasTrail ? selectMember(n.instanceId) : inspect(n.instanceId)"
						>
							<small
								><ElIcon><component :is="appearance(n).icon" /></ElIcon>{{ n.typeName }}</small
							>
							<span class="pathName">{{ n.displayName }}</span>
						</button>
					</template>
				</div>
			</div>
			<footer class="fw-row">
				<template v-if="mode === 'group'">
					<button v-if="expanded.size || expandable.length" class="fw-button" @click="toggleAll">
						<ElIcon><component :is="expanded.size ? Fold : Expand" /></ElIcon
						>{{ expanded.size ? "聚合显示" : net.nodes.length > MAX_CARDS ? "展开说明" : "全部展开" }}
					</button>
					<button
						v-if="!globalView"
						class="fw-icon"
						aria-label="定位当前实例"
						title="定位当前实例"
						@click="locate(root.instanceId)"
					>
						<ElIcon><Aim /></ElIcon>
					</button>
					<button class="fw-icon" aria-label="导出当前拓扑" title="导出本图实例和关系" @click="$emit('download')">
						<ElIcon><Download /></ElIcon>
					</button>
					<select v-if="expanded.size" class="fw-input branch-jump" aria-label="定位分支" @change="jumpBranch">
						<option value="">定位分支</option>
						<option v-for="part in graph.parts" :key="part.key" :value="part.key">
							{{ part.title }} · {{ part.members.length }}
						</option>
					</select>
					<span v-if="hoverLink" class="net-help fw-cut">{{ hoverLink.name }} · {{ hoverLink.count }} 条记录</span>
					<span v-else-if="expanded.size" class="net-help fw-cut">选择分支放大，点击实例查看明细 · 拖拽平移，滚轮缩放</span>
					<span v-else class="net-help fw-cut">点击节点看实例，点击连线看关系 · 拖拽平移，滚轮缩放</span>
				</template>
				<FactAtlasLegend
					v-else-if="mode === 'atlas'"
					v-model:kind="atlasKind"
					:full="library.full"
					:net="net"
					:appearance="appearance"
					:relation="atlasRelation"
					@filter="setRelation"
				/>
				<template v-else>
					<button class="fw-button" @click="fit(true)">
						<ElIcon><FullScreen /></ElIcon>适应画布
					</button>
					<select v-if="mode === 'dense'" v-model="density" class="fw-input" aria-label="连线显示方式">
						<option value="auto">按需显示连线</option>
						<option value="all">显示全部连线</option>
						<option value="none">隐藏连线</option>
					</select>
					<span v-if="mode === 'rel'" class="net-help legend">{{ reach ? "业务关系" : "实例关系" }}</span>
					<span v-if="mode === 'rel'" class="net-help legend" :class="{ dash: !reach, route: reach }">{{
						reach ? "最短路径" : "资料依据"
					}}</span>
					<span class="net-help fw-cut">{{
						reach
							? "点击实例看路径，点击线看记录，滚轮放大看名称"
							: mode === "dense"
								? "悬停预览名称，点击圆点查看实例"
								: "单击看详情、双击切换中心、点击连线看记录"
					}}</span>
				</template>
				<div class="fw-row fw-end zoom-tools">
					<button class="fw-icon" aria-label="缩小" @click="scale(0.8)">
						<ElIcon><Minus /></ElIcon>
					</button>
					<button class="percent" @click="scale(1 / zoom)">{{ Math.round(zoom * 100) }}%</button>
					<button class="fw-icon" aria-label="放大" @click="scale(1.25)">
						<ElIcon><Plus /></ElIcon>
					</button>
					<button
						v-if="mode === 'group' || mode === 'atlas'"
						class="fw-icon"
						title="适应画布"
						aria-label="适应画布"
						@click="fit(true)"
					>
						<ElIcon><ScaleToOriginal /></ElIcon>
					</button>
					<button
						class="fw-icon"
						:title="wide ? '退出全屏' : '全屏'"
						:aria-label="wide ? '退出全屏' : '全屏'"
						@click="wide = !wide"
					>
						<ElIcon><FullScreen /></ElIcon>
					</button>
				</div>
			</footer>
		</section>
		<aside v-if="panel" class="net-side">
			<div class="fw-row side-title">
				<button v-if="member && selection" class="fw-icon" @click="member = ''">
					<ElIcon><ArrowLeft /></ElIcon>
				</button>
				<h3 class="fw-cut">{{ member ? index.nodes.get(member)?.typeName : selection?.title }}</h3>
				<button class="fw-icon fw-end" aria-label="关闭明细" @click="close">
					<ElIcon><Close /></ElIcon>
				</button>
			</div>
			<template v-if="member">
				<div v-if="mode === 'atlas' && !index.adjacent.has(member)" class="trail">
					此实例没有业务关系，未在图中绘制。
					<button @click="navigate('dense')">在实例分布中查看 ›</button>
				</div>
				<div class="side-actions fw-row">
					<button class="fw-button primary" @click="explore(member)">查看实例关系</button>
					<button v-if="sideBranch" class="fw-button" @click="expandFrom(member)">沿此展开</button>
					<button v-if="evidence.citedBy.has(member) || evidence.usedBy.has(member)" class="fw-button" @click="showSources">
						查看引用
					</button>
					<button
						v-if="mode !== 'group'"
						class="fw-button"
						@click="
							explore(member);
							changeGroup();
						"
					>
						全部连通
					</button>
				</div>
				<div v-if="trail.length > 1" class="trail">
					<small>从 {{ root.displayName }} 出发 · {{ trail.length }} 跳</small>
					<button v-for="step in trail" :key="step.edge.groupId" @click="$emit('records', step.edge)">
						{{ step.edge.targetInstanceId === step.id ? "→" : "←" }} {{ step.edge.relationName }} ·
						{{ index.nodes.get(step.id)?.displayName }}
					</button>
				</div>
				<FactInspector
					:id="member"
					:center="root.instanceId"
					compact
					:editing="editing"
					@edit="$emit('edit', $event)"
					@open="$emit('open', $event)"
					@map="recenter"
					@records="$emit('records', $event)"
				/>
			</template>
			<template v-else-if="selection">
				<template v-if="(mode === 'atlas' || mode === 'rel') && selection.ids">
					<div v-if="pickedList" class="trail picked-summary">
						<span
							>选中实例之间 <b>{{ pickedEdges.inside }}</b> 条关系</span
						>
						<span
							>与其他实例相连 <b>{{ pickedEdges.outside }}</b> 条关系</span
						>
						<span v-if="mode === 'atlas' && pickedIsolated">其中 {{ pickedIsolated }} 个未关联，未在图中绘制</span>
						<button v-if="selection.ids.size === 2" class="fw-button primary" @click="openAtlasPath">查找两点路径</button>
						<button v-if="pickedEdges.inside + pickedEdges.outside" class="fw-button" @click="showPickedEdges()">
							查看关联记录
						</button>
					</div>
					<button v-else class="fw-text pairs-button" @click="showPicked(selection.ids)">‹ 返回已选实例</button>
				</template>
				<button v-if="pinned" class="fw-button primary pairs-button" @click="openPairs(pinned.groups)">查看实例关系</button>
				<div class="side-tools">
					<button v-if="selection.card && selection.card.members.length > 1" class="fw-button" @click="expand(selection.card)">
						在图中展开 {{ selection.card.members.length }} 个实例
					</button>
					<input v-model.trim="filter" class="fw-input" placeholder="筛选当前列表" aria-label="筛选当前列表" />
					<small>共 {{ items.length.toLocaleString() }} 项</small>
				</div>
				<template
					v-for="item in items.slice((page - 1) * size, page * size)"
					:key="'instanceId' in item ? item.instanceId : item.groupId"
				>
					<div v-if="'instanceId' in item" class="fw-row result-wrap">
						<button class="net-result" @click="selectMember(item.instanceId)">
							<ElIcon v-if="mode === 'rel' && pickedList" class="picked-icon" :style="{ '--c': cardAppearance(item).color }">
								<component :is="cardAppearance(item).mark ?? cardAppearance(item).icon" />
							</ElIcon>
							{{ item.displayName }}<small>{{ item.typeName }} · {{ item.businessIdentityText || item.instanceId }}</small>
						</button>
						<button
							v-if="pickedList"
							class="fw-icon"
							:aria-label="'取消选中' + item.displayName"
							@click="toggleListNode(item.instanceId)"
						>
							<ElIcon><Close /></ElIcon>
						</button>
					</div>
					<div v-else class="net-pair">
						<div class="fw-row">
							<b
								>{{ item.relationName
								}}{{ item.modelStatus === "CUSTOM" ? " · 模型外" : item.modelStatus === "DEVIATION" ? " · 待复核" : "" }}</b
							><button class="fw-text fw-end" @click="inspectEdge(item)">
								{{ item.recordCount ? item.recordCount + " 条记录 ›" : "查看资料 ›" }}
							</button>
						</div>
						<button @click="selectMember(item.sourceInstanceId)">
							{{ index.nodes.get(item.sourceInstanceId)?.displayName }}
						</button>
						→
						<button @click="selectMember(item.targetInstanceId)">
							{{ index.nodes.get(item.targetInstanceId)?.displayName }}
						</button>
						<small v-if="atlasEdge" class="edge-ids">{{ item.recordIds.join(" · ") }}</small>
					</div>
				</template>
				<div v-if="!items.length" class="fw-message">未找到匹配项</div>
				<ElPagination
					v-if="items.length > size"
					v-model:current-page="page"
					size="small"
					:pager-count="5"
					:page-size="size"
					:total="items.length"
					layout="prev,pager,next"
				/>
				<div v-if="(mode === 'atlas' || mode === 'rel') && pickedList" class="picked-relations">
					<b>选中实例之间的关系</b>
					<div v-if="!pickedEdges.inner.length" class="fw-message">这些实例之间没有直接关系</div>
					<button v-for="e in pickedEdges.inner.slice(0, size)" :key="e.groupId" class="net-result" @click="inspectEdge(e)">
						{{ e.relationName }} · {{ e.recordCount }} 条记录
						<small
							>{{ index.nodes.get(e.sourceInstanceId)?.displayName }} →
							{{ index.nodes.get(e.targetInstanceId)?.displayName }}</small
						>
					</button>
					<button v-if="pickedEdges.inner.length > size" class="fw-text" @click="showPickedEdges(true)">
						查看全部 {{ pickedEdges.inner.length }} 组
					</button>
				</div>
			</template>
		</aside>
		<FactAtlasPath ref="atlasPath" :index="index" @found="showAtlasPath" />
		<ElDialog
			v-model="finder"
			:title="fileTitle"
			width="min(540px,94vw)"
			append-to-body
			destroy-on-close
			@opened="finderInput?.focus()"
		>
			<div class="graph-picker">
				<div v-if="pick === 'path'" class="pathChoice">
					<b>起点</b
					><button
						@click="
							changingStart = !changingStart;
							term = '';
							finderInput?.focus();
						"
					>
						{{ index.nodes.get(pathStart)?.displayName }} · {{ changingStart ? "取消更换" : "更换" }}
					</button>
				</div>
				<input
					ref="finderInput"
					v-model.trim="term"
					type="search"
					:placeholder="
						pick === 'path'
							? changingStart
								? '搜索起点实例'
								: '搜索终点实例'
							: pick === 'graph'
								? '查找图内实例或关系'
								: '搜索实例、编号或业务标识'
					"
					@keydown.enter="selectFirst"
				/>
				<label v-if="pick === 'path'"><input v-model="allowDocs" type="checkbox" /> 允许经过资料依据</label>
				<p v-if="pick === 'path'">双向查找全库最短路径，箭头保留关系原始方向。资料引用仅用于追溯。</p>

				<div class="pick-results" @scroll="scrollPick">
					<button v-for="n in candidates.slice(0, limit)" :key="n.instanceId" @click="take(n)">
						<ElIcon :size="19" :color="appearance(n).color"><component :is="appearance(n).icon" /></ElIcon>
						<span
							>{{ n.displayName }}<small>{{ n.typeName }} · {{ n.instanceId }}</small></span
						>
						<b v-if="pick === 'target'">{{ walk.dist.get(n.instanceId) }} 跳</b>
					</button>
					<button v-if="matchingEdges.length" @click="showMatches">
						<ElIcon><Share /></ElIcon>查看匹配的 {{ matchingEdges.length }} 组关系
					</button>
					<div v-if="!candidates.length && !matchingEdges.length">没有匹配的实例</div>
				</div>
			</div></ElDialog
		>
	</div>
</template>
<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch, type Component } from "vue";
import {
	Aim,
	ArrowDown,
	ArrowRight,
	Check,
	Files,
	Grid,
	Connection,
	Guide,
	List,
	Search,
	Share,
	ArrowLeft,
	Close,
	Download,
	Expand,
	Fold,
	FullScreen,
	InfoFilled,
	Minus,
	Plus,
	ScaleToOriginal
} from "@element-plus/icons-vue";
import { ElMessage } from "element-plus";
import type { FactSummary, FactRelationGroup, RelationRecordContext } from "../types";
import { captionWidth, overviewPaths, wireCaption } from "../network-routing";
import {
	type Cluster,
	type FactIndex,
	type Wire,
	type Scope,
	layoutNetwork,
	matchesNode,
	otherEnd,
	pathSteps,
	wirePath,
	MAX_CARDS
} from "../network";
import FactInspector from "./FactInspector.vue";
import { useFactExplore } from "../useFactExplore";
import type { CardStyle } from "../topology-symbols";
import { hopText } from "../network-explore";
import { relationLayout } from "../network-cards";
import FactRelationCards from "./FactRelationCards.vue";
import FactGraphCanvas from "./FactGraphCanvas.vue";
import FactAtlas from "./FactAtlas.vue";
import FactAtlasPath from "./FactAtlasPath.vue";
import FactAtlasLegend from "./FactAtlasLegend.vue";
import { atlasSelection, pairKey } from "../atlas";
const props = defineProps<{
	startInOverview: boolean;
	revision: number;
	index: FactIndex;
	root: FactSummary;
	editing: boolean;
	appearance: (node: FactSummary) => { color: string; icon: Component };
	cardAppearance: (node: FactSummary) => CardStyle;
}>();
const emit = defineEmits<{
	download: [];
	isolated: [];
	open: [id: string];
	center: [id: string];
	records: [edge: RelationRecordContext];
	edit: [id: string];
}>();
const scope = defineModel<Scope>("scope", { required: true });
const expanded = ref(new Set<string>()),
	wide = ref(false);
const {
	limited,
	mode,
	globalView,
	home,
	focus,
	library,
	grouped,
	walk,
	depth,
	targetId,
	links,
	range,
	kind,
	reach,
	target,
	steps: reachSteps,
	atlasRelation,
	evidence,
	proofStatus,
	proof,
	showProof,
	proofPage,
	batch,
	direction,
	name,
	search,
	branch,
	visible,
	owners,
	anchor,
	showing,
	documents,
	proofSize,
	pages,
	names,
	detail,
	net,
	dense,
	level,
	switchMode,
	openPairs,
	expandFrom,
	findPath,
	chooseTarget,
	reset
} = useFactExplore(props, scope, close, (): ReadonlySet<string> => selectedIds.value);
const density = ref("auto");
const modes = [
	{ key: "group", title: "概览", icon: Files },
	{ key: "atlas", title: "全库图谱", icon: Connection },
	{ key: "rel", title: "实例关系", icon: Share },
	{ key: "dense", title: "实例分布", icon: Grid }
] as const;
const depths = computed(() => [0, ...walk.value.layers.map((_, i) => i).slice(3)]);
const atlasCanvas = ref<InstanceType<typeof FactAtlas>>();
const relationCards = ref<InstanceType<typeof FactRelationCards>>();
const atlasPath = ref<InstanceType<typeof FactAtlasPath>>();
const atlasKind = ref(""),
	atlasEdge = ref("");
const atlasTrail = shallowRef<{ start: string; steps: ReturnType<typeof pathSteps> }>();
const atlasEdges = computed(() => atlasTrail.value?.steps.map(s => s.edge) ?? []);
const steps = computed(() => atlasTrail.value?.steps ?? reachSteps.value);
const isolatedCount = computed(() => props.index.nodes.size - props.index.adjacent.size);
const chain = computed(() => [
	atlasTrail.value ? props.index.nodes.get(atlasTrail.value.start)! : props.root,
	...steps.value.map(s => props.index.nodes.get(s.id)!)
]);
function showIsolated() {
	wide.value = false;
	emit("isolated");
}
function openAtlasPath() {
	const ids = [...selectedIds.value];
	const item = atlasEdge.value && selection.value?.items[0];
	const edge = item && "groupId" in item ? item : undefined;
	const start = atlasTrail.value?.start ?? edge?.sourceInstanceId ?? ids[0] ?? focus.value;
	const end = atlasTrail.value?.steps.at(-1)?.id ?? edge?.targetInstanceId ?? (ids.length === 2 ? ids[1] : "");
	atlasPath.value?.show(start, end);
}
function showAtlasPath(start: string, trail: ReturnType<typeof pathSteps>) {
	if (mode.value === "atlas") setRelation("");
	else switchMode("atlas");
	atlasTrail.value = { start, steps: trail };
	nextTick(fit);
}
function setRelation(relation: string) {
	close();
	atlasRelation.value = relation;
}
function showAtlasEdge(groups: FactRelationGroup[]) {
	const edge = groups[0]!;
	const key = pairKey(edge.sourceInstanceId, edge.targetInstanceId);
	if (atlasEdge.value === key) return close();
	const ids = selection.value?.ids;
	close();
	atlasEdge.value = key;
	selection.value = { title: "关系详情", items: groups, ids };
}
const menu = ref(false),
	finder = ref(false),
	finderInput = ref<HTMLInputElement>(),
	term = ref(""),
	limit = ref(50),
	allowDocs = ref(false),
	pathStart = ref(""),
	changingStart = ref(false);
function hideMenu(ev: FocusEvent) {
	if (!(ev.currentTarget as HTMLElement).contains(ev.relatedTarget as Node | null)) menu.value = false;
}
type Pick = "target" | "focus" | "path" | "neighbor" | "graph";
const pick = ref<Pick>("focus"),
	layer = ref(0);
const findTitle = computed(() => (reach.value ? "查找终点" : mode.value === "rel" ? "查找实例" : "图中查找"));
const fileTitle = computed(
	() =>
		({
			target: layer.value ? "第 " + layer.value + " 跳 · 选择终点" : "查找终点",
			focus: "查找实例",
			path: "两点路径",
			neighbor: "查找相邻实例",
			graph: "图中查找"
		})[pick.value]
);
const candidates = computed(() => {
	let nodes: FactSummary[];
	if (pick.value === "target") nodes = layer.value ? range.value.layers[layer.value]! : net.value.nodes;
	else if (pick.value === "neighbor") {
		const ids = new Set(
			(props.index.adjacent.get(focus.value) ?? [])
				.filter(
					e =>
						(!name.value || name.value === e.relationName) &&
						(direction.value === "all" || (direction.value === "in" ? e.targetInstanceId : e.sourceInstanceId) === focus.value)
				)
				.map(e => otherEnd(e, focus.value))
		);
		nodes = [...ids].map(id => props.index.nodes.get(id)!);
	} else if (pick.value === "graph") nodes = net.value.nodes;
	else nodes = [...props.index.nodes.values()];
	const q = term.value.toLowerCase();
	const result = nodes.filter(
		n =>
			(pick.value !== "path" || changingStart.value || n.instanceId !== pathStart.value) &&
			(matchesNode(n, q) || evidence.value.terms.get(n.instanceId)?.some(s => s.includes(q)))
	);
	if (!q) return result;
	const exact = (n: FactSummary) =>
		Number(
			n.instanceId.toLowerCase() === q || n.displayName.toLowerCase() === q || evidence.value.terms.get(n.instanceId)?.includes(q)
		);
	return result.sort((a, b) => exact(b) - exact(a));
});
const matchingEdges = computed(() =>
	pick.value === "graph" && term.value
		? net.value.edges.filter(e => e.relationName.toLowerCase().includes(term.value.toLowerCase()))
		: []
);
function showMatches() {
	finder.value = false;
	listItems("图内关系", matchingEdges.value);
}
function selectFirst() {
	const first = candidates.value[0];
	if (first) take(first);
	else if (matchingEdges.value.length) showMatches();
}
watch(term, () => (limit.value = 50));
function scrollPick(ev: Event) {
	const el = ev.target as HTMLElement;
	if (el.scrollHeight - el.scrollTop - el.clientHeight < 100) limit.value += 50;
}
function openFinder(next: Pick, i = 0) {
	pick.value = next;
	layer.value = i;
	term.value = "";
	limit.value = 50;
	pathStart.value = focus.value;
	changingStart.value = false;
	allowDocs.value = evidence.value.labels.has(focus.value);
	finder.value = true;
}
function take(n: FactSummary) {
	const id = n.instanceId;
	if (pick.value === "target") setTarget(id);
	else if (pick.value === "focus") explore(id);
	else if (pick.value === "path") {
		if (changingStart.value) {
			pathStart.value = id;
			changingStart.value = false;
			term.value = "";
			if (evidence.value.labels.has(id)) allowDocs.value = true;
			finderInput.value?.focus();
			return;
		}
		if (!findPath(id, allowDocs.value, pathStart.value)) return;
		globalView.value = false;
	} else if (pick.value === "neighbor") {
		search.value = id;
	} else {
		inspect(id);
		if (mode.value === "group") nextTick(() => locate(id));
	}
	finder.value = false;
}
function isolatePath() {
	findPath(target.value.instanceId, false);
}
function leaveSpecial() {
	if (kind.value === "pairs") {
		switchMode("group");
		kind.value = "node";
		level(depth.value);
	} else if (kind.value === "path") {
		kind.value = "node";
		close();
	} else level(1);
}
function setTarget(id: string) {
	if (!chooseTarget(id)) return false;
	if (zoom.value !== 1 || x.value || y.value) {
		const p = mapCanvas.value?.position(id);
		if (p && (p.px < 38 || p.py < 25 || p.px > viewWidth.value - 38 || p.py > viewHeight.value - 25)) {
			x.value += viewWidth.value / 2 - p.px;
			y.value += viewHeight.value / 2 - p.py;
		}
	}
	return true;
}
function navigate(next: typeof mode.value) {
	if (next === mode.value) return;
	if (next === "rel") {
		if (pinned.value) return openPairs(pinned.value.groups);
		if (member.value) return explore(member.value);
		if (globalView.value) return openFinder("focus");
	}
	const ids = globalView.value && mode.value !== "rel" ? selectedIds.value : undefined;
	switchMode(next);
	if (ids?.size && next !== "rel") showPicked(ids);
}
function groupScope(next: Scope) {
	level(next === "connected" ? 0 : 1);
	scope.value = next;
}
function explore(id: string) {
	switchMode("rel");
	reset();
	if (id !== focus.value) emit("center", id);
}
function selectFromList(id: string) {
	if (mode.value === "rel" && kind.value === "node" && !reach.value) return toggleListNode(id);
	if (mode.value === "atlas" || (mode.value === "group" && globalView.value)) return toggleListNode(id);
	if (reach.value && setTarget(id)) return;
	if (mode.value === "dense" && net.value.nodes.some(n => n.instanceId === id)) {
		inspect(id);
		return;
	}
	explore(id);
}
function inspect(id: string) {
	close();
	selectMember(id);
}
function toggleNode(id: string) {
	if (mode.value === "rel" && !reach.value && kind.value === "node") return togglePicked(id, false);
	if (mode.value === "dense" && selection.value?.ids) return toggleListNode(id);
	if (member.value === id || (reach.value && targetId.value === id)) {
		deselectNode();
	} else if (reach.value) setTarget(id);
	else inspect(id);
}
function deselectNode() {
	if (member.value) close();
	else if (reach.value && targetId.value && targetId.value !== focus.value) setTarget(focus.value);
	else home();
}
function clearSelection() {
	atlasRelation.value = "";
	if (mode.value === "rel" && !reach.value && selectedIds.value.size) {
		if (kind.value === "node") level(1);
		else close();
	} else if (globalView.value) close();
	else home();
}
function toggleListNode(id: string) {
	if (mode.value === "rel") relationCards.value?.commitPick();
	togglePicked(id, true);
}
function togglePicked(id: string, fromList: boolean) {
	// Only the initial list choice can change the center. Adding or removing
	// other instances keeps both the relationship view and its center.
	const local = mode.value === "rel";
	if (local && fromList && !selectedIds.value.size && id !== focus.value && kind.value === "node" && !reach.value) {
		explore(id);
		nextTick(() => {
			if (mode.value === "rel" && focus.value === id && !selectedIds.value.size) inspect(id);
		});
		return;
	}
	const ids = new Set(selectedIds.value);
	if (!ids.delete(id)) ids.add(id);
	if (!ids.size) return local || globalView.value ? close() : clearSelection();
	if (!local && (mode.value !== "dense" || !globalView.value)) {
		if (mode.value !== "atlas") switchMode("atlas");
		if (atlasRelation.value && !net.value.nodes.some(n => n.instanceId === id)) atlasRelation.value = "";
	}
	showPicked(ids);
}
function locateAtlas(id: string) {
	const p = atlasCanvas.value?.position(id);
	if (!p || (p.x >= 30 && p.y >= 30 && p.x <= viewWidth.value - 30 && p.y <= viewHeight.value - 30)) return;
	x.value += viewWidth.value / 2 - p.x;
	y.value += viewHeight.value / 2 - p.y;
}
function showPicked(ids: Set<string>) {
	const nodes = [...ids].map(id => props.index.nodes.get(id)!);
	if (nodes.length === 1) return inspect(nodes[0]!.instanceId);
	close();
	selection.value = { title: "已选实例", items: nodes, ids };
}
function inspectEdge(e: FactRelationGroup) {
	if (!e.recordCount) {
		inspect(e.sourceInstanceId);
		return;
	}
	emit("records", e);
}
function listItems(title: string, items: Item[]) {
	close();
	selection.value = { title, items };
}
function lineHit(edges: FactRelationGroup[]) {
	if (edges.length === 1) inspectEdge(edges[0]!);
	else listItems("重叠连线 · 选择关系", edges);
}
function showSources() {
	const id = member.value;
	explore(id);
	if (id === focus.value) kind.value = "citation";
	else
		nextTick(() => {
			kind.value = "citation";
		});
}
function changeGroup() {
	globalView.value = false;
	switchMode("group");
	groupScope("connected");
}
const title = computed(() =>
	mode.value === "rel" && kind.value === "path"
		? "两点路径"
		: mode.value === "rel" && kind.value === "pairs"
			? "实例关系明细"
			: globalView.value
				? "全库总览"
				: mode.value === "rel" && kind.value === "citation"
					? "资料引用"
					: props.root.displayName
);
const activeRefs = computed(() => (mode.value === "rel" && !reach.value ? detail.value.refs : []));
const sideBranch = computed(
	() =>
		mode.value === "rel" &&
		!reach.value &&
		kind.value === "node" &&
		member.value !== focus.value &&
		props.index.adjacent.get(focus.value)?.some(e => otherEnd(e, focus.value) === member.value)
);
const scopeNote = computed(() =>
	mode.value === "atlas"
		? "按实例展示全库业务关系。同向连线合并，关系数按原始记录统计。未关联实例可在左侧查看。"
		: limited.value
			? "当前范围包含从起点出发指定跳数以内的实例及其全部业务关系。"
			: globalView.value
				? "包括全部实例、独立关系和未关联实例。"
				: mode.value === "rel"
					? reach.value
						? "按最短距离分层，保留范围内的全部业务关系。"
						: "数量为当前画布中的实例和关系记录，虚线资料引用单独计数。"
					: scope.value === "local"
						? "包含所有直接关联。在其他同类型实例距离更近或相同的节点处停止扩展，保留范围内的交叉关系。卡片数字为实例数，组内关系显示为回环。" +
							(net.value.boundary ? "另有 " + net.value.boundary.toLocaleString() + " 条跨范围关系，可切换至全部连通查看。" : "")
						: "沿入向、出向不限跳数遍历全部可达实例。箭头保持原始方向，关系数量按记录计算。"
);
function groupAppearance(n: FactSummary): CardStyle {
	return globalView.value ? props.cardAppearance(n) : props.appearance(n);
}
const graph = computed(() => {
	const g = layoutNetwork(grouped.value, expanded.value);
	if (!globalView.value || expanded.value.size || !g.cards.length) return g;
	// Only space out the collapsed overview. Route edges against the final card bounds.
	const portrait = viewWidth.value < viewHeight.value;
	for (const c of g.cards) {
		c.h = c.members.length > 1 ? 100 : 78;
		if (portrait) [c.x, c.y] = [c.y * 1.24, c.x * 0.77];
		else {
			c.x *= 1.055;
			if (narrow.value) c.y *= 1.18;
		}
	}
	g.left = Math.min(...g.cards.map(c => c.x - c.w / 2)) - 22;
	g.top = Math.min(...g.cards.map(c => c.y - c.h / 2)) - 50;
	g.width = Math.max(...g.cards.map(c => c.x + c.w / 2)) + 22 - g.left;
	g.height = Math.max(...g.cards.map(c => c.y + c.h / 2)) + 50 - g.top;
	return g;
});
const paths = computed(() => {
	const { cards, links, blocks } = graph.value;
	const routes = !blocks.length && cards.length <= 40 && links.length <= 100 ? overviewPaths(cards, links) : undefined;
	const reverse = new Set(graph.value.links.map(w => JSON.stringify([w.target.key, w.source.key])));
	return links.map(link => {
		const text = wireCaption(link.name);
		return {
			visible: false,
			...(routes?.get(link) ?? wirePath(link, reverse.has(JSON.stringify([link.source.key, link.target.key])))),
			link,
			text,
			width: captionWidth(text) + (globalView.value ? 3 : 0)
		};
	});
});
const identity = computed(() => {
	const value = props.root.businessIdentityText;
	return value && value.length <= 15 ? value : props.root.instanceId;
});
function shortName(label: string) {
	const prefix = props.root.displayName;
	const rest = label.startsWith(prefix + " · ") ? label.slice(prefix.length + 3) : "";
	return rest.length >= 3 ? rest : label;
}
const label = (n: Cluster) => (n.members.length === 1 ? n.members[0]!.displayName : n.title);
function cardTitle(n: Cluster) {
	const first = n.members[0]!;
	if (n.members.length === 1)
		return [first.displayName, first.typeName, first.businessIdentityText || first.instanceId].join(" · ");
	return (
		n.title +
		" · " +
		n.members.length +
		" 个实例\n" +
		n.members
			.slice(0, 6)
			.map(v => v.displayName)
			.join("\n")
	);
}
function wireTitle(link: Wire) {
	const names = [...new Set(link.groups.map(g => g.relationName))].join("、");
	const ends =
		link.source === link.target && link.source.members.length > 1
			? label(link.source) + "组内 · " + names
			: [label(link.source), names, label(link.target)].join(" → ");
	return ends + " · " + link.count + " 条记录";
}
const expandable = computed(() => graph.value.cards.filter(c => c.members.length > 1));
const hover = shallowRef<Cluster>(),
	hoverLink = shallowRef<Wire>(),
	pinned = shallowRef<Wire>();
const filter = ref(""),
	member = ref(""),
	page = ref(1),
	size = 12;
type Item = FactSummary | FactRelationGroup;
const selection = shallowRef<{ title: string; items: Item[]; card?: Cluster; ids?: Set<string> }>();
const panel = computed(() => !!(selection.value || member.value));
const selectedIds = computed<Set<string>>(() => {
	if (selection.value?.ids) return selection.value.ids;
	const implicitFocus = !globalView.value && (mode.value !== "rel" || reach.value);
	const id = member.value || (reach.value && targetId.value) || (implicitFocus ? focus.value : "");
	return new Set(id ? [id] : []);
});
const hasSelection = computed(
	() =>
		!!(
			selectedIds.value.size ||
			selection.value?.card ||
			(mode.value === "rel" && (reach.value || !!name.value || !!search.value || direction.value !== "all" || !!branch.value)) ||
			atlasKind.value ||
			atlasRelation.value ||
			atlasEdge.value ||
			atlasTrail.value
		)
);
const pickedEdges = computed(() =>
	atlasSelection(mode.value === "rel" ? library.value.full.edges : net.value.edges, selectedIds.value)
);
const pickedList = computed(
	() => !!selection.value?.ids && !!selection.value.items[0] && "instanceId" in selection.value.items[0]
);
const pickedIsolated = computed(() => [...selectedIds.value].filter(id => !props.index.adjacent.has(id)).length);
function showPickedEdges(onlyInner = false) {
	const { inner, outer } = pickedEdges.value;
	const ids = selection.value?.ids;
	close();
	selection.value = {
		title: onlyInner ? "选中实例之间的关系" : "已选实例的关联记录",
		items: onlyInner ? inner : [...inner, ...outer],
		ids
	};
}
const items = computed(() => {
	const q = filter.value.toLowerCase();
	const data = selection.value?.items ?? [];
	return q
		? data.filter(item =>
				"instanceId" in item
					? matchesNode(item, q)
					: item.relationName.toLowerCase().includes(q) ||
						item.recordIds.some(id => id.toLowerCase().includes(q)) ||
						matchesNode(props.index.nodes.get(item.sourceInstanceId)!, q) ||
						matchesNode(props.index.nodes.get(item.targetInstanceId)!, q)
			)
		: data;
});
const trail = computed(() => pathSteps(net.value, member.value));
const active = computed(() => {
	const cards = new Set<Cluster>(),
		links = new Set<Wire>();
	const picked = hover.value ?? (graph.value.owners.get(member.value) || selection.value?.card);
	const edge = hoverLink.value ?? pinned.value;
	const ids = selection.value?.ids;
	if (ids) {
		for (const id of ids) {
			const card = graph.value.owners.get(id);
			if (card) cards.add(card);
		}
		for (const wire of graph.value.links) {
			if (wire.groups.some(g => ids.has(g.sourceInstanceId) || ids.has(g.targetInstanceId))) {
				links.add(wire);
				cards.add(wire.source);
				cards.add(wire.target);
			}
		}
	} else if (hoverLink.value || (!hover.value && !member.value && edge)) {
		if (edge) {
			links.add(edge);
			cards.add(edge.source);
			cards.add(edge.target);
		}
	} else if (picked) {
		cards.add(picked);
		for (const w of graph.value.links) {
			if (
				(w.source === picked || w.target === picked) &&
				(!member.value ||
					hover.value ||
					w.groups.some(g => g.sourceInstanceId === member.value || g.targetInstanceId === member.value))
			) {
				links.add(w);
				cards.add(w.source);
				cards.add(w.target);
			}
		}
		if (!hover.value)
			for (const step of trail.value) {
				const w = graph.value.links.find(l => l.groups.includes(step.edge));
				if (w) {
					links.add(w);
					cards.add(w.source);
					cards.add(w.target);
				}
			}
	}
	return { cards, links, on: cards.size > 0 };
});
function close() {
	atlasEdge.value = atlasKind.value = "";
	atlasTrail.value = undefined;
	filter.value = "";
	member.value = "";
	selection.value = undefined;
	pinned.value = undefined;
	page.value = 1;
}
function showCard(c: Cluster) {
	if (selection.value?.ids && c.members.length === 1) return toggleListNode(c.members[0]!.instanceId);
	if (selection.value?.card === c || (c.members.length === 1 && member.value === c.members[0]!.instanceId)) return close();
	close();
	if (c.members.length === 1) member.value = c.members[0]!.instanceId;
	else selection.value = { title: c.title, items: c.members, card: c };
}
function showLink(link: Wire) {
	close();
	pinned.value = link;
	selection.value = { title: wireTitle(link), items: link.groups };
}
const customGroups = computed(() => net.value.edges.filter(e => e.modelStatus === "CUSTOM"));
const deviations = computed(() => net.value.edges.filter(e => e.modelStatus === "DEVIATION"));
function showReview(custom: boolean) {
	close();
	selection.value = custom
		? { title: "模型外关系", items: customGroups.value }
		: { title: "偏离模型的关系", items: deviations.value };
}
function showAll(edges: boolean) {
	if (edges && activeRefs.value.length) return listItems("关系列表 · 含资料依据", detail.value.edges);
	close();
	selection.value = edges ? { title: "图内关系组", items: net.value.edges } : { title: "图内实例", items: net.value.nodes };
}
function selectMember(id: string) {
	member.value = id;
	if (mode.value === "atlas") nextTick(() => locateAtlas(id));
	if (mode.value === "group" && expanded.value.size) locate(id);
}

function recenter(id: string) {
	if (mode.value === "rel" || globalView.value) return explore(id);
	close();
	wide.value = false;
	emit("center", id);
}
watch(filter, () => (page.value = 1));
function expand(c: Cluster) {
	if (graph.value.cards.length + c.members.length - 1 > MAX_CARDS) return limitMessage();
	close();
	expanded.value.add(c.key);
	nextTick(() => focusBranch(c.key));
}
function collapse(key: string) {
	close();
	expanded.value.delete(key);
}
function limitMessage() {
	ElMessage.info("当前范围较大。为保持流畅，画布最多同时展开 " + MAX_CARDS + " 个卡片，可点击分组分页浏览全部成员。");
}
function toggleAll() {
	if (!expanded.value.size && net.value.nodes.length > MAX_CARDS) return limitMessage();
	close();
	expanded.value = expanded.value.size ? new Set() : new Set(expandable.value.map(c => c.key));
}

const board = ref<HTMLDivElement>(),
	viewWidth = ref(0),
	viewHeight = ref(0),
	x = ref(0),
	y = ref(0),
	zoom = ref(1),
	dragging = ref(false);
const mapCanvas = ref<InstanceType<typeof FactGraphCanvas>>();
const narrow = computed(() => viewWidth.value / Math.max(1, viewHeight.value) < 1.39);
const diagram = computed(() =>
	relationLayout(
		detail.value.net.nodes,
		detail.value.edges,
		detail.value.net.focus,
		kind.value,
		narrow.value,
		evidence.value.labels
	)
);
const scene = computed(() =>
	mode.value === "atlas"
		? net.value
		: mode.value === "group"
			? graph.value
			: mode.value === "dense"
				? dense.value
				: reach.value
					? range.value
					: diagram.value
);
const mini = computed(() => {
	const g = graph.value;
	if (
		viewWidth.value < 570 ||
		viewHeight.value < 320 ||
		(zoom.value * g.width <= viewWidth.value * 1.15 && zoom.value * g.height <= viewHeight.value * 1.15)
	)
		return;
	const ratio = Math.min(160 / g.width, 110 / g.height);
	return { viewBox: [g.left, g.top, g.width, g.height].join(" "), w: g.width * ratio, h: g.height * ratio };
});
function moveMini(ev: MouseEvent) {
	const rect = (ev.currentTarget as SVGSVGElement).getBoundingClientRect(),
		g = graph.value;
	x.value = viewWidth.value / 2 - (g.left + ((ev.clientX - rect.left) / rect.width) * g.width) * zoom.value;
	y.value = viewHeight.value / 2 - (g.top + ((ev.clientY - rect.top) / rect.height) * g.height) * zoom.value;
}
function focusBranch(key: string) {
	const part = graph.value.parts.find(p => p.key === key);
	if (!part || !board.value) return;
	const w = board.value.clientWidth,
		h = board.value.clientHeight;
	const z = Math.max(0.85, Math.min(1.25, w / (part.w + 100), h / (part.h + 70)));
	zoom.value = z;
	x.value = Math.max(w / 2 - part.x * z, 24 - (part.x - part.w / 2) * z);
	y.value = Math.max(h / 2 - part.y * z, 24 - (part.y - part.h / 2) * z);
}
function jumpBranch(ev: Event) {
	const select = ev.target as HTMLSelectElement;
	if (select.value) focusBranch(select.value);
	select.value = "";
}
function fit(manual = false) {
	const el = board.value;
	const g = scene.value;
	if (!el?.clientWidth || !el.clientHeight) return;
	viewWidth.value = el.clientWidth;
	viewHeight.value = el.clientHeight;
	if (!("width" in g) || !Number.isFinite(g.width)) {
		zoom.value = 1;
		x.value = 0;
		y.value = 0;
		return;
	}
	const autoOverview = !manual && mode.value === "group" && globalView.value && !expanded.value.size;
	const maxZoom = autoOverview ? 1 : mode.value === "rel" ? 1.24 : 1.35;
	zoom.value = Math.min(maxZoom, el.clientWidth / g.width, el.clientHeight / g.height);
	x.value = (el.clientWidth - g.width * zoom.value) / 2 - g.left * zoom.value;
	y.value = (el.clientHeight - g.height * zoom.value) / 2 - g.top * zoom.value;
}
function scale(factor: number, cx = (board.value?.clientWidth ?? 0) / 2, cy = (board.value?.clientHeight ?? 0) / 2) {
	const z = Math.max(0.02, Math.min(mode.value === "group" ? 3.5 : 12, zoom.value * factor));
	x.value = cx + ((x.value - cx) * z) / zoom.value;
	y.value = cy + ((y.value - cy) * z) / zoom.value;
	zoom.value = z;
}
function locate(id: string) {
	const card = graph.value.owners.get(id),
		el = board.value;
	if (!card || !el) return;
	zoom.value = Math.max(zoom.value, 1.1);
	x.value = el.clientWidth / 2 - card.x * zoom.value;
	y.value = el.clientHeight / 2 - card.y * zoom.value;
}
function wheel(ev: WheelEvent) {
	const rect = board.value!.getBoundingClientRect();
	scale(Math.exp(-Math.max(-400, Math.min(400, ev.deltaY)) * 0.0018), ev.clientX - rect.left, ev.clientY - rect.top);
}
let pan: { id: number; x: number; y: number; left: number; top: number } | undefined,
	block = false;
function down(e: PointerEvent) {
	if (e.button !== 0 || (e.target as Element).closest(".branch button")) return;
	block = false;
	pan = { id: e.pointerId, x: e.clientX, y: e.clientY, left: x.value, top: y.value };
}
function move(e: PointerEvent) {
	if (!pan || pan.id !== e.pointerId || !e.buttons) return;
	const dx = e.clientX - pan.x,
		dy = e.clientY - pan.y;
	if (!dragging.value && Math.hypot(dx, dy) < 4) return;
	board.value?.setPointerCapture(e.pointerId);
	dragging.value = true;
	x.value = pan.left + dx;
	y.value = pan.top + dy;
}
function up() {
	block = dragging.value;
	dragging.value = false;
	pan = undefined;
}
function catchDrag(e: MouseEvent) {
	if (block) {
		e.stopPropagation();
		block = false;
	}
}
function handleKey(e: KeyboardEvent) {
	if (e.key === "Escape" && !document.querySelector(".el-overlay:not([style*='display: none'])")) {
		if (menu.value) menu.value = false;
		else if (panel.value || atlasTrail.value || atlasKind.value) close();
		else wide.value = false;
	}
}
let observer: ResizeObserver;
watch(grouped, () => {
	if (mode.value !== "atlas") close();
	expanded.value = new Set();
});
const poses = new Map<string, { scene: unknown; x: number; y: number; zoom: number; width: number; height: number }>();
function restore() {
	const pose = poses.get(mode.value);
	if (
		pose &&
		pose.scene === scene.value &&
		pose.width === board.value?.clientWidth &&
		pose.height === board.value?.clientHeight
	) {
		viewWidth.value = pose.width;
		viewHeight.value = pose.height;
		x.value = pose.x;
		y.value = pose.y;
		zoom.value = pose.zoom;
	} else fit();
}
let previousMode = mode.value;
watch(
	scene,
	(_, old) => {
		menu.value = false;
		if (previousMode !== mode.value)
			poses.set(previousMode, {
				scene: old,
				x: x.value,
				y: y.value,
				zoom: zoom.value,
				width: viewWidth.value,
				height: viewHeight.value
			});
		previousMode = mode.value;
		hover.value = undefined;
		hoverLink.value = undefined;
		restore();
	},
	{ flush: "post" }
);
onMounted(() => {
	observer = new ResizeObserver(() => {
		const el = board.value;
		if (
			!el ||
			!el.clientWidth ||
			!el.clientHeight ||
			(el.clientWidth === viewWidth.value && el.clientHeight === viewHeight.value)
		)
			return;
		if (mode.value === "group" && expanded.value.size && mini.value) {
			x.value += (el.clientWidth - viewWidth.value) / 2;
			y.value += (el.clientHeight - viewHeight.value) / 2;
			viewWidth.value = el.clientWidth;
			viewHeight.value = el.clientHeight;
			if (member.value) locate(member.value);
		} else fit();
	});
	observer.observe(board.value!);
	fit();
	window.addEventListener("keydown", handleKey);
});
onBeforeUnmount(() => {
	observer?.disconnect();
	window.removeEventListener("keydown", handleKey);
});
defineExpose({
	scope,
	net,
	fit,
	wide,
	home,
	globalView,
	selectFromList,
	activeRefs,
	mode,
	evidence,
	selectedIds,
	hasSelection,
	toggleListNode,
	clearSelection
});
</script>
<style scoped>
.fact-network {
	position: relative;
	display: grid;
	flex: 1;
	grid-template-rows: auto minmax(0, 1fr);
	grid-template-columns: minmax(0, 1fr) auto;
	min-width: 0;
	min-height: 0;
	container: network / inline-size;
	background: #f8faff;
}

.fact-network.wide {
	position: fixed;
	inset: 0;
	z-index: 1450;
}

.map-pane {
	display: flex;
	flex: 1;
	flex-direction: column;
	min-width: 0;
	min-height: 0;
	container: map / inline-size;
	background-color: #f8faff;
	background-image: radial-gradient(#d6e1f4 0.8px, transparent 1px);
	background-size: 18px 18px;
}

.net-head {
	grid-column: 1/-1;
	min-width: 0;
	height: 76px;
	padding: 12px 19px 9px;
	background-image: radial-gradient(#d6e1f4 0.8px, transparent 1px);
	background-size: 18px 18px;
}

.net-title {
	display: block;
	max-width: 100%;
	font-size: 18px;
	font-weight: 650;
	line-height: 27px;
	text-align: left;
}

.net-heading .fw-badge {
	max-width: 36%;
}

.net-counts {
	display: flex;
	flex-wrap: wrap;
	column-gap: 3px;
	align-items: center;
	font-size: 12px;
	line-height: 20px;
	color: #536f98;
	white-space: nowrap;
}

.net-counts .el-icon {
	margin-left: 4px;
	vertical-align: middle;
}

.review-legend {
	margin-left: 8px;
}

.review-legend.custom {
	color: #2476ce;
	border-bottom: 1px dashed;
}

.review-legend.deviation {
	color: #b45c05;
	border-bottom: 1px solid;
}

.net-title:hover,
.net-counts button:hover {
	color: var(--blue);
}

.net-board {
	position: relative;
	flex: 1;
	min-height: 0;
	overflow: hidden;
	touch-action: none;
	cursor: grab;
	user-select: none;
}

.net-board.dragging,
.net-board.dragging * {
	cursor: grabbing;
}

.world {
	position: absolute;
	top: 0;
	left: 0;
	width: 0;
	height: 0;
	transform-origin: 0 0;
}

.branch {
	position: absolute;
	padding: 6px 12px;
	color: var(--c);
	pointer-events: none;
	background: color-mix(in srgb, var(--c) 6%, white);
	border: 1px dashed color-mix(in srgb, var(--c) 55%, white);
	border-radius: 10px;
}

.branch .fw-row {
	position: relative;
	z-index: 1;
}

.branch button {
	pointer-events: auto;
	background: white;
}

.minimap {
	position: absolute;
	right: 16px;
	bottom: 14px;
	cursor: crosshair;
	background: #fffffff0;
	border: 1px solid var(--line);
	border-radius: 8px;
	box-shadow: 0 4px 14px #203e751a;
}

.branch-jump {
	width: 112px;
}

.wires {
	position: absolute;
	top: 0;
	left: 0;
	overflow: visible;
}

.wire {
	color: #5074a4;
	cursor: pointer;
}

.wire .line {
	pointer-events: none;
	fill: none;
	stroke: #8ca8d6;
	stroke-width: 1.6;
}

.wire.direct .line {
	stroke: #7298e3;
}

.world:has(.branch) .wire:not(.lit) .line {
	stroke-opacity: 0.52;
	stroke-width: 1.2;
}

.wire.custom .line {
	stroke: #2476ce;
	stroke-dasharray: 6 4;
}

.wire.deviation .line {
	stroke: #d97706;
}

.wire .hit {
	fill: none;
	stroke: transparent;
	stroke-width: 14;
}

.wire.lit .line,
.wire:hover .line {
	stroke: var(--blue);
	stroke-width: 2.5;
}

.wire.lit,
.wire:hover {
	color: var(--blue);
}

.wire text {
	font-size: 12.5px;
	font-weight: 500;
	fill: currentColor;
}

.wire rect {
	fill: #f8faff;
}

.wire.weak {
	opacity: 0.16;
}

.node {
	position: absolute;
	display: flex;
	flex-direction: column;
	gap: 4px;
	align-items: stretch;
	justify-content: center;
	padding: 9px 10px;
	font-size: 13px;
	line-height: 17px;
	color: #465e7f;
	text-align: left;
	white-space: normal;
	background: #fff;
	border: 1px solid #d1def1;
	border-radius: 11px;
	box-shadow: 0 3px 9px #18366f09;
}

.node-title {
	display: flex;
	gap: 5px;
	align-items: center;
	font-size: 15px;
	line-height: 20px;
	color: #1c3759;
}

.node-title .el-icon {
	flex: none;
	font-size: 18px;
	color: var(--c);
}

.node-title b {
	flex: none;
	padding: 0 5px;
	margin-left: auto;
	font-size: 12px;
	color: color-mix(in srgb, var(--c) 77%, black);
	background: color-mix(in srgb, var(--c) 12%, white);
	border-radius: 5px;
}

.overview .node {
	color: #365372;
	border-color: color-mix(in srgb, var(--c) 13%, #edf1f8);
	box-shadow: 0 2px 5px #24406908;
}

.overview .node:not(.item) {
	gap: 1px;
	justify-content: flex-start;
	padding: 9px 10px;
	font-size: 12.5px;
	line-height: 21px;
}

.overview .node-title {
	gap: 6px;
	min-height: 30px;
	margin-bottom: 3px;
	font-size: 14.5px;
	color: #193353;
}

.overview .node-title .el-icon {
	width: 22px;
	height: 22px;
	font-size: 16px;
	background: color-mix(in srgb, var(--c) 8%, white);
	border-radius: 6px;
}

.overview .node-title b {
	padding: 0 2px;
	font-size: 12.5px;
	font-weight: 600;
	color: color-mix(in srgb, var(--c) 74%, #0b2246);
	background: transparent;
}

.overview .node .entry-mark {
	flex: none;
	font-size: 18px;
	color: var(--c);
}

.overview .node:is(:hover, .lit) {
	border-color: var(--c);
	box-shadow: 0 0 0 3px color-mix(in srgb, var(--c) 8%, white);
}

.node.hub {
	gap: 7px;
	align-items: center;
	color: white;
	background: linear-gradient(130deg, #4689ff, #2456ed);
	border-color: #2867ec;
	box-shadow:
		0 0 0 5px #dce9ff,
		0 5px 18px #275bba26;
}

.node.hub .node-title {
	font-size: 19px;
	line-height: 22px;
	color: #fff;
}

.node.hub .node-title.long {
	font-size: 14px;
	line-height: 19px;
}

.node.item {
	flex-direction: row;
	gap: 6px;
	align-items: center;
	justify-content: flex-start;
	padding: 0 9px;
	font-size: 12px;
	line-height: 16px;
	border-radius: 6px;
}

.node.item i {
	flex: none;
	width: 6px;
	height: 6px;
	background: var(--c);
	border-radius: 50%;
}

.node.item span,
.node.hub .node-title strong {
	display: -webkit-box;
	overflow: hidden;
	-webkit-line-clamp: 2;
	overflow-wrap: anywhere;
	-webkit-box-orient: vertical;
}

.node.hub span {
	max-width: 100%;
}

.node.hub .el-icon {
	font-size: 21px;
	color: white;
}

.node.weak {
	opacity: 0.42;
}

.node:hover,
.node.lit {
	border-color: #5592f5;
	box-shadow: 0 0 0 3px #3478e92b;
}

footer {
	flex: none;
	min-height: 49px;
	padding: 0 14px;
	background: #fff;
	border-top: 1px solid var(--line);
}

.net-help {
	font-size: 12px;
	color: #627999;
}

.zoom-tools {
	gap: 2px;
}

.percent {
	min-width: 49px;
}

.net-side {
	z-index: 2;
	width: clamp(306px, 28cqw, 390px);
	overflow: auto;
	overflow-wrap: anywhere;
	background: white;
	border-left: 1px solid var(--line);
}

.side-title {
	position: sticky;
	top: 0;
	z-index: 1;
	padding: 10px 15px;
	background: white;
	border-bottom: 1px solid var(--line);
}

.side-tools {
	display: grid;
	gap: 10px;
	padding: 14px 16px 8px;
}

.trail {
	display: grid;
	gap: 5px;
	padding: 11px 13px;
	margin: 11px 15px 0;
	background: #f2f6ff;
	border-radius: 8px;
}

.trail button,
.net-pair button {
	color: #215ac1;
	text-align: left;
}

.net-result,
.net-pair {
	display: block;
	width: 100%;
	padding: 12px 16px;
	line-height: 1.6;
	text-align: left;
	border-bottom: 1px solid #eaf0f9;
}

.net-result:hover {
	color: var(--blue);
	background: #f2f6ff;
}

.net-result small {
	display: block;
}

.net-pair .fw-row {
	margin-bottom: 5px;
}

.net-side .el-pagination {
	justify-content: center;
	padding: 12px 4px;
}

@container network (max-width:830px) {
	.net-side {
		position: absolute;
		top: 0;
		right: 0;
		bottom: 0;
		width: min(350px, 96%);
		box-shadow: -4px 0 24px #27457114;
	}
}

@container map (max-width:760px) {
	.net-help {
		display: none;
	}

	.zoom-tools {
		gap: 0;
	}
}

@container map (max-width:570px) {
	footer {
		flex-wrap: wrap;
		gap: 3px;
		padding: 5px 4px;
	}

	footer .fw-icon {
		width: 24px;
	}

	.percent {
		min-width: 41px;
	}
}

.net-heading .net-title {
	font-size: 19px;
}

.net-title .el-icon {
	margin-left: 7px;
	font-size: 13px;
	color: #7592b8;
}

.view-switch button {
	display: inline-flex;
	gap: 6px;
	align-items: center;
}

.view-switch .el-icon {
	font-size: 15px;
}

.find-toggle {
	width: 98px;
}

.net-counts .evidencecount {
	color: #087f80;
}

.group-scopes {
	align-self: flex-end;
	margin: 0 19px 5px;
}

.previewName {
	align-self: flex-start;
	max-width: 100%;
}

.previewName:hover {
	color: #1e60dc;
	text-decoration: underline;
	text-underline-offset: 2px;
}

.relTools {
	flex-wrap: wrap;
	gap: 10px;
	min-height: 48px;
	padding: 7px 10px;
	margin: 0 19px;
	font-size: 13px;
	color: #3f597b;
	background: #ffffffed;
	border: 1px solid #d9e3f2;
	border-radius: 9px;
	box-shadow: 0 2px 5px #1b477905;
}

.relTools .fw-button,
.relTools select {
	height: 31px;
	padding: 0 9px;
	font-size: 12.5px;
}

.relTools select {
	max-width: 140px;
}

.relTools .proofOwner {
	max-width: clamp(155px, 21cqw, 265px);
	color: #087f80;
}

.relTools .levels {
	padding: 3px;
	background: #f0f4fa;
	border: 0;
}

.relTools .levels button {
	min-width: 53px;
	height: 26px;
	font-size: 12.5px;
}

.relTools .levels button.active {
	background: white;
	box-shadow: 0 1px 4px #45689722;
}

.proofSwitch {
	display: flex;
	gap: 5px;
	align-items: center;
	font-size: 12.5px;
	color: #386676;
	white-space: nowrap;
	cursor: pointer;
}

.proofSwitch input {
	width: 14px;
	height: 14px;
	accent-color: #008c88;
	cursor: pointer;
}

.moreRels {
	flex-wrap: wrap;
	margin: 7px 19px 0;
	font-size: 12px;
	color: #5d759a;
}

.moreRels .fw-icon {
	width: 25px;
	height: 24px;
	background: white;
	border: 1px solid var(--line);
}

.depth-menu {
	position: relative;
}

.depth-menu .el-icon {
	font-size: 11px;
}

.depth-list {
	position: absolute;
	top: calc(100% + 7px);
	right: 0;
	z-index: 3;
	max-height: 245px;
	padding: 4px;
	overflow: auto;
	background: #fff;
	border: 1px solid #d4e1f4;
	border-radius: 8px;
	box-shadow: 0 4px 18px #24477a1a;
}

.relTools .levels .depth-list button {
	display: flex;
	align-items: center;
	justify-content: space-between;
	width: 102px;
	height: 32px;
}

.relTools .levels .depth-list button.active {
	background: #ebf3ff;
	box-shadow: none;
}

.legend::before {
	display: inline-block;
	width: 24px;
	margin-right: 6px;
	vertical-align: middle;
	content: "";
	border-top: 2px solid #6d95d6;
}

.legend.dash::before {
	border-top: 2px dashed #43acac;
}

.side-actions {
	flex-wrap: wrap;
	margin: 12px;
}

.pairs-button {
	margin: 12px 12px 0;
}

.graph-picker > input {
	width: 100%;
	padding: 10px;
	margin-bottom: 12px;
	outline-color: #729ff7;
	border: 1px solid #d6e2f6;
	border-radius: 6px;
}

.pick-results {
	max-height: 46vh;
	margin-top: 8px;
	overflow: auto;
}

.pick-results button {
	display: flex;
	gap: 10px;
	align-items: center;
	width: 100%;
	padding: 12px;
	font-size: 14px;
	color: #163458;
	text-align: left;
	cursor: pointer;
	background: #fff;
	border: 0;
}

.pick-results button:hover {
	background: #eff5ff;
}

.pick-results small {
	display: block;
	margin-top: 4px;
	color: #61799c;
}

.pick-results b {
	margin-left: auto;
	font-size: 12px;
	color: #2562ec;
	white-space: nowrap;
}

@container network (max-width:965px) {
	.find-toggle span,
	.view-switch .el-icon {
		display: none;
	}

	.find-toggle {
		width: 34px;
	}

	.view-switch button {
		padding: 0 7px;
	}

	.net-head {
		padding-right: 11px;
	}

	.net-heading .fw-badge {
		display: none;
	}
}

@container network (max-width:680px) {
	.net-head {
		flex-wrap: wrap;
		height: auto;
		min-height: 108px;
	}

	.net-head .fw-fill {
		flex-basis: 100%;
	}

	.net-counts {
		font-size: 11px;
	}

	.view-switch button {
		font-size: 12px;
	}
}

@container map (max-width:800px) {
	.relTools {
		gap: 5px;
		margin: 0 9px;
	}

	.chainTitle small {
		display: none;
	}
}

#hop-bar {
	display: flex;
	flex: none;
	gap: 0;
	align-items: center;
	justify-content: space-evenly;
	min-height: 45px;
	overflow: auto;
}

#hop-bar button {
	flex: 1;
	gap: 6px;
	padding: 0 3px;
	font-size: 12px;
	color: #526b91;
}

#hop-bar b {
	padding: 1px 6px;
	font-weight: 550;
	font-variant-numeric: tabular-nums;
	color: #235bc6;
	background: #e9f1ff;
	border-radius: 5px;
}

#hop-bar button.on {
	font-weight: 600;
	color: #1a5adb;
	background: transparent;
}

#hop-bar button.on b {
	color: white;
	background: #2e69ee;
}

#hop-bar button:hover {
	background: #e9f1ff;
}

.chooseEnd {
	justify-content: flex-start;
	max-width: 228px;
	color: #2453ad;
}

.reaching .legend.citation i {
	border-top: 2px solid var(--blue);
}

#chain {
	flex: none;
	min-width: 0;
	padding: 10px 14px 13px;
	margin: 12px 18px 14px;
	background: #fffffffa;
	border: 1px solid #d5e2f4;
	border-radius: 10px;
	box-shadow: 0 3px 8px #33588f08;
}

.chainTitle {
	gap: 7px;
	font-size: 13px;
	color: #25476f;
}

.chainTitle svg {
	color: var(--blue);
}

.chainTitle .link {
	min-height: 24px;
	font-size: 12px;
}

.chainTitle small {
	margin-left: 7px;
}

.chainBody {
	display: flex;
	gap: 5px;
	align-items: center;
	padding-top: 8px;
	overflow-x: auto;
	overscroll-behavior: contain;
}

.pathNode {
	display: flex;
	flex: 1 0 105px;
	flex-direction: column;
	gap: 4px;
	align-items: flex-start;
	justify-content: center;
	min-width: 105px;
	max-width: 218px;
	height: 76px;
	padding: 6px 10px;
	line-height: 1.38;
	text-align: left;
	white-space: normal;
	background: white;
	border: 1px solid #d0def0;
	border-radius: 8px;
}

.pathNode.origin {
	color: #fff;
	background: #2866ed;
	border-color: #2866ed;
}

.pathNode.end {
	background: #f4f8ff;
	border-color: #5591fa;
}

.pathNode small {
	display: flex;
	gap: 5px;
	align-items: center;
	font-size: 11.5px;
	color: var(--t);
	white-space: nowrap;
}

.pathNode.origin small {
	color: white;
}

.pathName {
	display: -webkit-box;
	overflow: hidden;
	-webkit-line-clamp: 2;
	font-size: 13px;
	font-weight: 600;
	overflow-wrap: anywhere;
	-webkit-box-orient: vertical;
}

.pathLink {
	display: flex;
	flex-direction: column;
	gap: 6px;
	min-width: 62px;
	padding: 5px 3px 20px;
	font-size: 12px;
	color: #3462ac;
}

.pathLink i {
	position: relative;
	display: block;
	width: 100%;
	border-top: 1.5px solid #648aca;
}

.pathLink i::after {
	position: absolute;
	top: -4px;
	right: 0;
	content: "";
	border-block: 3.5px solid transparent;
	border-left: 7px solid #648aca;
}

.pathLink i.rev {
	transform: rotate(180deg);
}

.pathLink:hover i {
	border-color: var(--blue);
}

.legend.route::before {
	border-color: #2768f6;
}

.net-title .el-icon {
	vertical-align: middle;
}

.net-counts {
	gap: 4px;
	font-size: 12.5px;
}

.relTools .chooseEnd {
	justify-content: flex-start;
	max-width: min(228px, 30cqw);
	color: #2453ad;
}

.relTools .proofOwner {
	text-overflow: ellipsis;
}

#hop-bar button {
	white-space: nowrap;
}

.net-side {
	min-width: 0;
}

.atlas-filter {
	position: absolute;
	top: 6px;
	left: 16px;
	color: #205dc5;
}

.result-wrap .net-result {
	min-width: 0;
}

.result-wrap .picked-icon {
	float: left;
	width: 30px;
	height: 30px;
	margin: 5px 10px 0 0;
	font-size: 18px;
	color: color-mix(in srgb, var(--c) 70%, #7287a4);
	background: color-mix(in srgb, var(--c) 6%, white);
	border-radius: 8px;
}

.result-wrap .fw-icon {
	margin-right: 10px;
}

.picked-summary {
	gap: 9px;
}

.picked-summary .primary {
	color: white;
}

.picked-relations {
	padding: 14px;
}

.picked-relations .net-result {
	padding-inline: 0;
}

.edge-ids {
	display: block;
	margin-top: 6px;
}

@container network (max-width:1080px) {
	.atlas-path span {
		display: none;
	}

	.atlas-path {
		width: 34px;
	}
}

@container network (max-width:790px) {
	.net-head:has(.atlas-path) {
		flex-wrap: wrap;
		height: auto;
	}

	.net-head:has(.atlas-path) .fw-fill {
		flex-basis: 100%;
	}
}

@container network (max-width:470px) {
	.net-head .view-switch button {
		padding-inline: 4px;
		font-size: 11px;
	}

	.net-head .atlas-path,
	.net-head .find-toggle {
		width: 28px;
		height: 28px;
		padding: 0;
	}

	.fact-network:not(.wide) .net-head .view-switch {
		margin-left: calc(0px - var(--actions));
	}

	.net-head {
		gap: 3px;
		padding-inline: 6px;
	}
}

#chain .pathNode {
	overflow: hidden;
}

#chain .pathNode small {
	max-width: 100%;
	overflow: hidden;
}

@container map (max-width:970px) {
	.relTools {
		gap: 6px;
		padding-inline: 7px;
		margin: 0 10px;
	}

	.relTools .levels button {
		min-width: 46px;
		padding: 0 7px;
	}

	.relTools .fw-button,
	.relTools select {
		padding: 0 6px;
		font-size: 12px;
	}

	.relTools .proofOwner {
		max-width: 128px;
	}

	.relTools .proofSwitch {
		gap: 2px;
		font-size: 12px;
	}
}

@container map (max-width:810px) {
	.relTools .toolAction span {
		display: none;
	}

	.relTools .toolAction {
		width: 30px;
	}

	.relTools .proofOwner {
		max-width: 112px;
	}

	#chain {
		margin: 6px 10px 10px;
	}
}

@container map (max-width:660px) {
	.relTools .chooseEnd {
		max-width: 140px;
	}

	.relTools .proofOwner {
		max-width: 150px;
	}

	.relTools .levels {
		margin-right: auto;
	}

	.moreRels {
		gap: 5px;
		margin: 6px 10px 0;
	}

	#chain .pathNode {
		height: 62px;
	}

	#chain .pathLink {
		min-width: 45px;
	}
}

.pathChoice {
	display: flex;
	gap: 10px;
	align-items: center;
	margin-bottom: 10px;
}

.pathChoice button {
	padding: 7px 11px;
	color: #205bcd;
	cursor: pointer;
	background: #eef5ff;
	border: 0;
	border-radius: 5px;
}

.graph-picker p {
	font-size: 12px;
	line-height: 1.6;
	color: #6781a3;
}
</style>
