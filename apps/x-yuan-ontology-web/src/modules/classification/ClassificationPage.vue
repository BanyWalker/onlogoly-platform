<template>
	<section v-loading="loading" class="ctff-content-page class-page" aria-label="多维分类">
		<BusinessInstances ref="business" :state="dimensionState" />
		<ElAlert v-if="error" :title="error" type="error" show-icon :closable="false">
			<ElButton link type="primary" @click="load">重新加载</ElButton>
		</ElAlert>
		<template v-else-if="catalog">
			<div v-if="!allDims.length" class="panel blank">
				<ElEmpty description="暂无分类维度" :image-size="64">
					<template #image
						><ElIcon class="empty-symbol"><CollectionTag /></ElIcon
					></template>
					<p v-if="facts.writable">可先创建分类目录，稍后再关联对象。</p>
					<ElButton v-if="facts.writable" type="primary" :icon="Plus" @click="createDimension">新建分类维度</ElButton>
				</ElEmpty>
			</div>
			<div v-else class="class-layout">
				<aside class="panel dimension-list">
					<div class="line panel-heading">
						<h3>分类维度</h3>
						<span class="count">{{ dims.length }}</span>
						<ElButton
							v-if="facts.writable"
							type="primary"
							link
							:icon="Plus"
							aria-label="新建维度"
							title="新建维度"
							@click="createDimension"
						>
							新增
						</ElButton>
					</div>
					<div class="scope-box">
						<ElInput v-model="dimQuery" clearable :prefix-icon="Search" placeholder="搜索维度" aria-label="搜索维度" />
						<ElSelect
							v-if="catalog.types.length"
							v-model="scope"
							filterable
							:empty-values="[null, undefined]"
							placeholder="全部维度"
							aria-label="按关联对象筛选"
						>
							<ElOption value="" label="全部维度" />
							<ElOption value=":free" label="未关联" />
							<ElOptionGroup label="关联对象">
								<ElOption v-for="t in catalog.types" :key="t.id" :value="t.id" :label="t.name" />
							</ElOptionGroup>
						</ElSelect>
					</div>
					<div ref="dimensionList" class="scroll">
						<section v-for="group in dimensionGroups" :key="group.key" class="dim-group" :aria-label="group.fullName">
							<h4 class="dim-group-title" :title="group.fullName">{{ group.label }}</h4>
							<div v-for="item in group.items" :key="item.id" class="dim-row" :class="{ active: dim?.id === item.id }">
								<button class="dim-pick" :aria-pressed="dim?.id === item.id" @click="pickDim(item.id)">
									<ElIcon><CollectionTag /></ElIcon>
									<strong :title="dimensionLabel(item, allDims)">{{ dimensionLabel(item, allDims) }}</strong>
									<small
										v-if="linkedCounts.get(item.id)"
										class="dim-links"
										:title="linkedCounts.get(item.id) + ' 个关联对象类型'"
										:aria-label="linkedCounts.get(item.id) + ' 个关联对象类型'"
									>
										<ElIcon><Link /></ElIcon>{{ linkedCounts.get(item.id) }}
									</small>
									<small>{{ item.terms.length }} 项</small>
								</button>
								<div class="node-end">
									<NodeActions :name="dimensionLabel(item, allDims)" title="维度操作" @command="dimensionAction(item, $event)">
										<template v-if="canConfigure(item)">
											<ElDropdownItem command="edit" :icon="Setting">配置</ElDropdownItem>
											<ElDropdownItem v-if="catalog.types.length" command="link" :icon="Connection">管理关联对象</ElDropdownItem>
										</template>
										<ElDropdownItem command="history" :icon="Clock">变更记录</ElDropdownItem>
										<ElDropdownItem
											v-if="canConfigure(item)"
											command="delete"
											:icon="Delete"
											divided
											style="color: var(--el-color-danger)"
											>删除</ElDropdownItem
										>
									</NodeActions>
									<ElIcon v-if="dim?.id === item.id"><ArrowRight /></ElIcon>
								</div>
							</div>
						</section>
					</div>
				</aside>
				<div v-if="!dim || !dir" class="panel blank">
					<ElEmpty description="没有匹配的分类维度" :image-size="70">
						<ElButton @click="resetFilters">清除筛选</ElButton>
					</ElEmpty>
				</div>
				<div v-else class="manager">
					<header class="line panel dim-heading">
						<div class="intro">
							<h2>{{ dim.name }} <ElTag v-if="!dim.linked" type="info">未关联</ElTag></h2>
							<small :title="namesOf(activeTypes)"
								>{{ scopeLabel }} · {{ dim.multi ? "多选" : "单选" }}{{ dim.leaf ? " · 仅末级" : ""
								}}<template v-if="dim.linked"> · {{ nodesLoading || nodeError ? "—" : nodes.length }} 个适用实例</template></small
							>
						</div>
						<ElPopover v-if="dim.linked" ref="typesPopover" trigger="click" width="310">
							<template #reference
								><ElButton ref="scopeButton" text type="primary" :icon="Connection"
									>适用对象 · {{ activeTypes.length }}</ElButton
								></template
							>
							<strong>适用对象</strong>
							<div class="scope-list">
								<ElButton
									v-for="item in typeOptions"
									:key="item.key"
									text
									:type="item.key === baseFilter ? 'primary' : 'default'"
									@click="selectType(item.key)"
								>
									{{ item.title }} · {{ directTypes(dim).includes(item.key) ? "直接关联" : "继承" }} · {{ item.count }} 个实例
								</ElButton>
							</div>
							<ElButton
								v-if="canConfigure(dim)"
								link
								type="primary"
								@click="
									typesPopover?.hide();
									openLink();
								"
								>管理关联对象</ElButton
							>
						</ElPopover>
						<ElButton v-else-if="canConfigure(dim)" text type="primary" :icon="Plus" @click="openLink">选择适用对象</ElButton>
						<ElButton v-if="canConfigure(dim)" text :icon="Setting" @click="dimensionAction(dim, 'edit')">编辑维度</ElButton>
						<ElButton v-if="dim.linked" :icon="Share" @click="openGraph">查看图谱</ElButton>
						<ElButton v-if="dim.linked" :icon="Filter" :disabled="nodesLoading || !!nodeError" @click="filterDrawer?.show()"
							>交叉筛选</ElButton
						>
						<ElButton v-if="inherited" link type="primary" @click="scope = sourceType"
							>来源 · {{ typeNames.get(sourceType) }}</ElButton
						>
					</header>
					<div class="panes">
						<section class="panel directory">
							<div class="line panel-heading">
								<h3>分类目录</h3>
								<span class="count">{{ dir.rows.length }}</span>
								<ElButton v-if="facts.writable && !inherited" type="primary" link :icon="Plus" @click="termDialog?.show()"
									>新增</ElButton
								>
							</div>
							<div class="tree-query">
								<ElInput v-model="termQuery" clearable :prefix-icon="Search" placeholder="搜索分类名称或编码" />
							</div>
							<div ref="termList" class="scroll">
								<button :class="{ active: !selected }" class="tree-row" @click="selected = ''">
									<ElIcon><Files /></ElIcon>全部分类<small v-if="dim.linked">{{ nodes.length }}</small>
								</button>
								<div
									v-for="row in visible"
									:key="row.id"
									class="tree-row"
									:class="{ active: selected === row.id }"
									:style="{ paddingLeft: 10 + Math.min(row.ancestors.length, 5) * 12 + 'px' }"
								>
									<button
										v-if="row.branch && !termQuery.trim()"
										class="caret"
										:aria-label="folded.has(row.id) ? '展开 ' + row.name : '收起 ' + row.name"
										:aria-expanded="!folded.has(row.id)"
										@click="toggleBranch(row.id)"
									>
										<ElIcon><component :is="folded.has(row.id) ? ArrowRight : ArrowDown" /></ElIcon>
									</button>
									<ElIcon v-if="!row.linkedTypeRef"><component :is="row.branch ? Folder : PriceTag" /></ElIcon>
									<ElIcon
										v-if="row.linkedTypeRef"
										:color="stats.has(row.id) ? 'var(--el-color-success)' : 'var(--el-text-color-secondary)'"
										:title="(stats.has(row.id) ? '关联已有类型 · ' : '类型关联已暂停 · ') + typeNames.get(row.linkedTypeRef)"
										><Link
									/></ElIcon>
									<button class="name" :title="row.path" @click="selected = row.id">{{ row.name }}</button>
									<div class="node-end">
										<NodeActions v-if="facts.writable && !inherited" :name="row.name" @command="termAction(row, $event)" />
										<small v-if="dim.linked">{{ counts.get(row.id) || 0 }}</small>
									</div>
								</div>
								<ElEmpty v-if="!visible.length" :image-size="48" :description="termQuery ? '无匹配分类' : '暂无分类项'" />
								<button v-if="dim.linked" class="tree-row" :class="{ active: selected === missing }" @click="selected = missing">
									<ElIcon><FolderDelete /></ElIcon>未归类<small>{{ counts.get(missing) || 0 }}</small>
								</button>
							</div>
							<footer v-if="dir.rows.some(row => row.branch) && !termQuery.trim()" class="tree-actions">
								<ElButton link @click="folded.clear()">全部展开</ElButton
								><ElButton link @click="folded = new Set(dir.rows.filter(t => t.branch).map(t => t.id))">全部收起</ElButton>
							</footer>
							<div class="legend">
								<small class="line"
									><ElIcon><PriceTag /></ElIcon>仅分类</small
								>
								<small class="line"
									><ElIcon color="var(--el-color-success)"><Link /></ElIcon>业务类型</small
								>
								<small class="line" title="拟按分类归属、属性和关系组合条件识别类型"
									><ElIcon><Box /></ElIcon>条件定义类型<span class="design-badge">设计中</span></small
								>
							</div>
						</section>
						<section :key="dim.id + ':' + selected" v-loading="nodesLoading" class="panel preview">
							<div class="preview-heading">
								<small class="line crumb"
									><button @click="selected = ''">{{ dim.name }}</button>
									<template v-for="id in term?.ancestors" :key="id"
										><ElIcon><ArrowRight /></ElIcon
										><button @click="revealTerm(id)">{{ dir.byId.get(id)?.name }}</button></template
									>
								</small>
								<div class="line title-line">
									<h2>{{ term?.name || (selected === missing ? "未归类" : "全部分类") }}</h2>
									<ElTag v-if="term?.code" type="info">{{ term.code }}</ElTag>
									<template v-if="term && canConfigure(dim)">
										<ElButton
											text
											circle
											:icon="EditPen"
											aria-label="编辑分类项"
											title="编辑分类项"
											@click="termDialog?.show(term.parentId, term)"
										/>
										<ElButton type="primary" :icon="Operation" class="end" @click="settings?.show()">类型设置</ElButton>
									</template>
								</div>
								<p v-if="term?.description" class="term-description">{{ term.description }}</p>
								<div v-if="term && stat" class="diagram">
									<button class="stage" @click="showTypes">
										<small class="line"
											>建档类型<ElIcon class="end"><InfoFilled /></ElIcon
										></small>
										<span v-for="t in breakdown.slice(0, 2)" :key="t.key" class="line"
											><ElIcon><Box /></ElIcon>{{ t.title }}<b class="end">{{ t.count }}</b></span
										>
										<small v-if="breakdown.length > 2">另有 {{ breakdown.length - 2 }} 类</small>
									</button>
									<div class="arrow"></div>
									<button class="stage" @click="canConfigure(dim) ? settings?.show() : (tab = 'definition')">
										<small>分类范围</small><strong>{{ dim.name }} = {{ term.name }}</strong
										><small>{{ term.branch ? "包含下级分类" : "按实例归属匹配" }}</small>
									</button>
									<div class="arrow"></div>
									<button class="stage destination" @click="openGraph">
										<small class="line"
											>业务类型<ElIcon class="end"><TopRight /></ElIcon
										></small>
										<strong>{{ nodeLabel }}</strong>
										<small>{{ stat.count }} 个实例 · {{ rules.length }} 条规则</small>
									</button>
								</div>
								<div v-else-if="term && dim.linked" class="line flat">
									<ElIcon><PriceTag /></ElIcon><b>仅分类</b
									><small>{{ bound.length > 1 ? "共用目录，各对象类型分别维护实例归属。" : "用于筛选与汇总" }}</small>
									<ElButton v-if="canConfigure(dim)" link type="primary" class="end" @click="settings?.show(true)"
										>设为业务类型<ElIcon><ArrowRight /></ElIcon
									></ElButton>
								</div>
								<div v-if="term && stat" class="business-actions">
									<ElButton @click="business?.open('list', stat.owner, dim.id, term.id)"
										>查看业务类型实例 ({{ stat.count }})</ElButton
									>
									<template v-if="facts.writable">
										<ElButton @click="business?.open('add', stat.owner, dim.id, term.id)">添加已有实例</ElButton>
										<ElButton type="primary" :icon="Plus" @click="business?.open('create', stat.owner, dim.id, term.id)"
											>新建{{ term.name }}</ElButton
										>
									</template>
								</div>
								<p v-if="term?.linkedTypeRef && !stat" class="term-description">
									与「{{ typeNames.get(term.linkedTypeRef) }}」的类型关联已暂停。请检查适用对象、维度继承和可选分支。
								</p>
							</div>
							<div v-if="!dim.linked" class="free-scope">
								<h3 class="line">
									<ElIcon><Folder /></ElIcon>独立分类目录
								</h3>
								<p>当前未关联对象。可先维护目录和分类项，选择适用对象后再登记实例归属。</p>
								<ElButton v-if="canConfigure(dim)" type="primary" plain @click="openLink">选择适用对象</ElButton>
							</div>
							<template v-else>
								<nav class="line detail-tabs" aria-label="分类详情">
									<button :aria-pressed="tab === 'list'" @click="tab = 'list'">
										关联实例 <span class="count">{{ members.length }}</span>
									</button>
									<button :aria-pressed="tab === 'definition'" @click="tab = 'definition'">
										{{ stat ? "类型定义" : "分类说明" }}
									</button>
									<button v-if="stat && term?.linkedTypeRef" :aria-pressed="tab === 'rules'" @click="tab = 'rules'">
										专属规则 <span class="count">{{ rules.length }}</span>
									</button>
								</nav>
								<div v-if="tab === 'definition'" class="detail-body">
									<div class="line">
										<h3>{{ stat ? nodeLabel : "目录信息" }}</h3>
										<ElButton v-if="stat" class="end" link type="primary" @click="openGraph">在对象建模中查看 ↗</ElButton>
									</div>
									<dl>
										<dt>适用范围</dt>
										<dd>{{ namesOf(activeTypes) }}</dd>
										<dt>分类路径</dt>
										<dd>{{ dim.name }}{{ term ? " / " + term.path : selected === missing ? " / 未归类" : "" }}</dd>
										<dt>归属方式</dt>
										<dd>
											{{ dim.multi ? "多选" : "单选" }}{{ dim.leaf ? " · 仅末级" : "" }}{{ dim.filter ? " · 可筛选" : ""
											}}{{ dim.summary ? " · 摘要优先" : "" }}
										</dd>
										<dt>建模方式</dt>
										<dd>{{ stat ? "动态业务类型" : "仅分类" }}</dd>
										<dt>成员认定</dt>
										<dd>
											{{
												stat
													? "仅统计「" +
														typeNames.get(stat.owner) +
														"」及其已启用该维度的子类型中，归入当前分类或下级分类的实例。"
													: "按分类项记录归属，保留实例的建档类型。"
											}}
										</dd>
										<dt>分类实例</dt>
										<dd>
											{{ members.length }} 个<template v-if="stat"
												>，其中 {{ stat.count }} 个符合此业务类型，{{ stat.total - stat.count }} 个仅分类</template
											>
										</dd>
										<template v-if="stat"
											><dt>专属要求</dt>
											<dd>{{ rules.map(r => r.name).join("、") || "暂无" }}</dd></template
										>
									</dl>
								</div>
								<div v-else-if="tab === 'rules' && term && stat" class="detail-body">
									<div class="line">
										<h3>必填属性与关系</h3>
										<ElButton v-if="canConfigure(dim)" class="end" :icon="Plus" @click="ruleDialog = true">新增规则</ElButton>
									</div>
									<p>校验计入「{{ nodeLabel }}」的 {{ stat.count }} 个实例。缺失时提示补充，不阻止保存。</p>
									<div v-for="(rule, i) in rules" :key="rule.key" class="line rule-row">
										<ElTag :type="rule.kind === 'attribute' ? 'primary' : 'success'">{{
											rule.kind === "attribute" ? "属性" : "出向关系"
										}}</ElTag>
										<strong>{{ rule.name }}</strong
										><small>必填 · {{ rule.gaps }} 个待补充</small>
										<ElButton v-if="canConfigure(dim)" link type="danger" class="end" :disabled="saving" @click="removeRule(i)"
											>移除</ElButton
										>
									</div>
									<ElEmpty v-if="!rules.length" :image-size="52" description="暂无专属规则" />
									<ElButton
										v-if="gapCount"
										link
										type="primary"
										@click="
											problem = true;
											tab = 'list';
											baseFilter = q = '';
											page = 1;
										"
										>查看待补充的 {{ gapCount }} 个实例</ElButton
									>
									<ElDialog
										v-model="ruleDialog"
										title="新增规则"
										append-to-body
										align-center
										width="min(440px,92vw)"
										@closed="ruleKey = ''"
									>
										<ElForm label-position="top"
											><ElFormItem label="选择需要填写的属性或建立的出向关系">
												<ElSelect
													v-model="ruleKey"
													filterable
													placeholder="搜索属性或关系"
													no-data-text="该类型暂无其他属性或出向关系"
												>
													<ElOption
														v-for="item in availableRules"
														:key="item.key"
														:value="item.key"
														:label="(item.kind === 'attribute' ? '属性' : '出向关系') + ' · ' + item.name"
													/>
												</ElSelect> </ElFormItem
										></ElForm>
										<template #footer
											><ElButton @click="ruleDialog = false">取消</ElButton
											><ElButton type="primary" :disabled="!ruleKey" :loading="saving" @click="addRule"
												>保存规则</ElButton
											></template
										>
									</ElDialog>
								</div>
								<template v-else>
									<div class="line panel-heading instance-heading">
										<ElInput v-model="q" :prefix-icon="Search" clearable placeholder="搜索实例或代码" class="instance-search" />
										<ElSelect
											v-if="activeTypes.length > 1"
											v-model="baseFilter"
											:empty-values="[null, undefined]"
											filterable
											class="type-filter"
											aria-label="筛选建档类型"
										>
											<ElOption value="" label="全部建档类型" />
											<ElOption v-for="t in typeOptions" :key="t.key" :value="t.key" :label="t.title" />
										</ElSelect>
										<ElCheckbox v-if="applicable.length > 1" v-model="includeChildren">含子类型</ElCheckbox>
										<ElButton
											v-if="rules.length"
											text
											:bg="problem"
											:type="gapCount ? 'warning' : 'primary'"
											@click="problem = !problem"
											>待补充 {{ gapCount }}</ElButton
										>
										<template v-if="facts.writable">
											<ElButton
												class="end"
												:icon="Link"
												:disabled="!pool.length || !dir.rows.length || !!nodeError"
												@click="assignDialog?.show(selected)"
												>调整归属</ElButton
											>
											<ElButton
												type="primary"
												plain
												:icon="Plus"
												:disabled="!dir.rows.length || !!nodeError || nodesLoading"
												@click="assignDialog?.link(selected)"
												>{{ stat ? "按目录归类" : "新增关联" }}</ElButton
											>
										</template>
									</div>
									<div v-if="nodeError" class="main-empty">
										<ElResult icon="warning" :sub-title="nodeError"
											><template #extra><ElButton @click="load">刷新</ElButton></template></ElResult
										>
									</div>
									<div v-else class="scroll table-box">
										<table>
											<thead>
												<tr>
													<th>
														<button @click="sort = sort === 1 ? -1 : 1">
															实例名称 <ElIcon><Sort /></ElIcon>
														</button>
													</th>
													<th>建档类型</th>
													<th>分类归属</th>
													<th v-if="stat">{{ rules.length ? "规则校验" : "业务类型" }}</th>
													<th>操作</th>
												</tr>
											</thead>
											<tbody>
												<tr v-for="n in slice" :key="n.instanceId">
													<td>
														<button class="node-link" title="查看实例" @click="browse(n.instanceId)">{{ n.displayName }}</button
														><small>{{ n.businessIdentityText || n.instanceId }}</small>
													</td>
													<td>
														<span class="line"
															><ElIcon><Box /></ElIcon>{{ n.typeName }}</span
														>
													</td>
													<td>
														<div class="tags">
															<ElTag
																v-for="id in dim.links[n.instanceId]"
																:key="id"
																effect="light"
																:title="dir.byId.get(id)?.path"
																@click="revealTerm(id)"
																>{{ dir.byId.get(id)?.name }}</ElTag
															><small v-if="!dim.links[n.instanceId]?.length">未归类</small>
														</div>
													</td>
													<td v-if="stat">
														<small v-if="!matchesType(n.objectTypeRef)">仅分类</small>
														<ElTooltip v-else-if="stat.missingRules?.[n.instanceId]?.length" :content="missingText(n.instanceId)">
															<ElButton link type="warning" @click="browse(n.instanceId)"
																>待补充 {{ stat.missingRules[n.instanceId]?.length }}</ElButton
															>
														</ElTooltip>
														<span v-else class="pass">{{ rules.length ? "通过" : "符合" }}</span>
													</td>
													<td>
														<ElButton link type="primary" @click="browse(n.instanceId)">查看实例</ElButton>
														<ElPopover v-if="facts.writable" trigger="click" width="115">
															<template #reference><ElButton link :icon="MoreFilled" aria-label="实例操作" /></template>
															<ElButton text @click="assignDialog?.show('', n.instanceId)">调整归属</ElButton>
															<ElButton
																v-if="facts.writable && term && dim.links[n.instanceId]?.includes(term.id)"
																link
																type="danger"
																@click="unlinkInstance(n)"
																>解除关联</ElButton
															></ElPopover
														>
													</td>
												</tr>
											</tbody>
										</table>
										<ElEmpty
											v-if="!total"
											:image-size="56"
											:description="q || problem || baseFilter ? '没有匹配的实例' : '暂无实例'"
										/>
									</div>
									<footer>
										<span>共 {{ total }} 个实例 · 按档案去重</span>
										<ElPagination
											v-if="total > 20"
											v-model:current-page="page"
											v-model:page-size="size"
											:page-sizes="[20, 50, 100]"
											size="small"
											layout="sizes,prev,pager,next"
											:pager-count="5"
											:total="total"
										/>
									</footer>
								</template>
							</template>
						</section>
					</div>
					<ClassificationFilter
						v-if="dim.linked"
						ref="filterDrawer"
						cross
						:type="baseFilter"
						:selection="initialFacets"
						:dimensions="filterDimensions"
						:nodes="nodes"
						:types="typeOptions"
						:type-nodes="catalog.types"
						:children="includeChildren"
						:scope-dimension="dim.id"
						@apply="crossFilter"
					/>
					<TypeSettingsDrawer
						v-if="term && canConfigure(dim)"
						:key="dim.id + term.id"
						ref="settings"
						:term="term"
						:dir="dir"
						:catalog="catalog"
						:members="members"
						:loading="nodesLoading || !!nodeError"
						:saving="saving"
						:save="saveTerms"
						@scope="openLink"
					/>
					<TermDialog :key="'term' + reloadKey" ref="termDialog" :dir="dir" :saving="saving" :save="saveTerms" />
					<AssignmentDialog
						v-if="dim.linked"
						:key="'assign' + reloadKey"
						ref="assignDialog"
						:types="catalog?.types ?? []"
						:dir="dir"
						:nodes="pool"
						:saving="saving"
						:commit="commit"
						@linked="selectLinkedTerm"
						@browse="browse()"
					/>
				</div>
			</div>
			<ElDialog
				v-model="linkOpen"
				class="classification-dialog"
				align-center
				title="管理关联对象"
				width="min(540px,94vw)"
				append-to-body
				destroy-on-close
			>
				<ElForm v-if="dim" label-position="top" @submit.prevent="linkDimension">
					<ElFormItem label="分类维度">{{ dim.name }}</ElFormItem>
					<ElFormItem label="直接关联的对象类型（可多选）">
						<TypePicker
							v-model="targets"
							:types="catalog.types"
							:domains="catalog.domains"
							:disabled="dim.inheritedTypeRefs"
							label="直接关联的对象类型"
						/>
						<small v-if="dim.terms.some(t => t.linkedTypeRef) && bindingChanged"
							>只暂停超出适用范围的关联。重新纳入范围后自动恢复。</small
						>
					</ElFormItem>
					<ElFormItem v-if="dim.inheritedTypeRefs?.length" label="通过父类型继承">{{
						namesOf(dim.inheritedTypeRefs)
					}}</ElFormItem>
					<ul v-if="targets.length && dir?.rows.length" class="binding-ranges" aria-label="各对象的可选范围">
						<li v-for="id in targets" :key="id">
							<strong>{{ typeNames.get(id) ?? id }}</strong>
							<span :title="rangeLabel(id)">{{ rangeLabel(id) }}</span>
							<ElButton link type="primary" :aria-label="'编辑关联：' + (typeNames.get(id) ?? id)" @click="rangeType = id">
								编辑关联
							</ElButton>
						</li>
					</ul>
					<p v-if="added.length">将关联 {{ namesOf(added) }}</p>
					<p v-if="removed.length" style="color: var(--el-color-warning-dark-2)">将解绑 {{ namesOf(removed) }}</p>
					<p v-if="removed.length && !targets.length && !dim.inheritedTypeRefs?.length">解绑后保留分类目录，维度将变为未关联。</p>
				</ElForm>
				<template #footer>
					<ElButton @click="linkOpen = false">取消</ElButton>
					<ElButton type="primary" :loading="saving" :disabled="!bindingChanged" @click="linkDimension">{{
						removed.length ? "预览变更" : "保存关联"
					}}</ElButton>
				</template>
			</ElDialog>
			<BranchRangeDialog
				v-if="linkOpen && rangeType && dir"
				:object-name="typeNames.get(rangeType) ?? rangeType"
				:directory="dir"
				:initial-roots="currentRoots(rangeType)"
				@apply="applyRange"
				@cancel="rangeType = ''"
			/>
			<DimensionDialog
				:key="reloadKey"
				ref="editor"
				:domains="catalog.domains"
				:types="catalog.types"
				:saving="saving"
				:commit="commit"
				@select="focusDimension"
			/>
			<ElDrawer v-model="historyOpen" :title="(dim?.name ?? '') + ' · 变更记录'" append-to-body size="min(450px,96vw)">
				<ElTimeline v-if="events.length"
					><ElTimelineItem
						v-for="event in events"
						:key="event.operationId"
						:timestamp="new Date(event.operatedAt).toLocaleString()"
						>{{ event.label }} · {{ event.operatedBy }}</ElTimelineItem
					></ElTimeline
				>
				<ElEmpty v-else description="暂无变更记录" />
			</ElDrawer>
		</template>
	</section>
</template>
<script setup lang="ts">
import { computed, ref, shallowRef, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { ElMessage, ElMessageBox } from "element-plus";
import {
	Plus,
	CollectionTag,
	Link,
	ArrowRight,
	ArrowDown,
	Connection,
	Clock,
	Delete,
	Setting,
	Filter,
	Search,
	Files,
	PriceTag,
	FolderDelete,
	Sort,
	Box,
	Folder,
	Share,
	EditPen,
	Operation,
	InfoFilled,
	TopRight,
	MoreFilled
} from "@element-plus/icons-vue";
import { factApi } from "../object-fact/api";
import { matchesNode } from "../object-fact/network";
import type { FactSummary, FactError } from "../object-fact/types";
import {
	typePath,
	applicableTypes,
	applies,
	bindingPath,
	directTypes,
	dimensionLabel,
	groupDimensionsByScope,
	missing,
	activeBusinessTerm,
	tree,
	type Dimension,
	type Directory,
	type Term,
	type Facets,
	type Requirement
} from "./model";
import BusinessInstances from "./BusinessInstances.vue";
import { useDimensions } from "./useDimensions";
import DimensionDialog from "./DimensionDialog.vue";
import NodeActions from "./NodeActions.vue";
import TypePicker from "./TypePicker.vue";
import ClassificationFilter from "./ClassificationFilter.vue";
import TypeSettingsDrawer from "./TypeSettingsDrawer.vue";
import TermDialog from "./TermDialog.vue";
import AssignmentDialog from "./AssignmentDialog.vue";
import BranchRangeDialog from "./BranchRangeDialog.vue";

const router = useRouter(),
	route = useRoute();
const dimensionState = useDimensions();
const business = ref<InstanceType<typeof BusinessInstances>>();
const { catalog, loading, error, load, commit, saving, facts, reloadKey } = dimensionState;
const editor = ref<InstanceType<typeof DimensionDialog>>(),
	termDialog = ref<InstanceType<typeof TermDialog>>(),
	assignDialog = ref<InstanceType<typeof AssignmentDialog>>();
const scope = ref(""),
	dimQuery = ref(""),
	dimId = ref(""),
	selected = ref(""),
	termQuery = ref(""),
	folded = ref(new Set<string>());
const q = ref(""),
	page = ref(1),
	size = ref(20),
	sort = ref(0);
const allDims = computed(() => catalog.value?.classificationDimensions ?? []);
const typeNames = computed(() => new Map(catalog.value?.types.map(t => [t.id, t.name])));
const namesOf = (ids: string[]) => ids.map(id => typeNames.value.get(id) ?? id).join("、");
const dimensionList = ref<HTMLElement>();
const groupedDims = computed(() => groupDimensionsByScope(allDims.value));
const dimensionGroups = computed(() => {
	const keyword = dimQuery.value.trim().toLowerCase();
	return groupedDims.value.flatMap(({ key, ids, items }) => {
		const visible = items.filter(
			d =>
				(!scope.value || (scope.value === ":free" ? !ids.length : applies(d, scope.value))) &&
				(d.name + " " + d.id).toLowerCase().includes(keyword)
		);
		if (!visible.length) return [];
		const fullName = namesOf(ids) || "未关联对象";
		const label = ids.length > 2 ? namesOf(ids.slice(0, 2)) + " 等 " + ids.length + " 类" : fullName;
		return [{ key, label, fullName, items: visible }];
	});
});
const linkedCounts = computed(
	() => new Map(allDims.value.map(d => [d.id, new Set(d.terms.map(t => t.linkedTypeRef).filter(Boolean)).size]))
);
const dims = computed(() => dimensionGroups.value.flatMap(group => group.items));
const dim = computed(() => dims.value.find(d => d.id === dimId.value) ?? dims.value[0]);
// Deep links, scope edits and layout changes can all move the selected row.
function revealDimension() {
	const list = dimensionList.value;
	const row = list?.querySelector<HTMLElement>(".dim-row.active");
	if (!list || !row) return;
	const heading = row.parentElement?.querySelector<HTMLElement>(".dim-group-title");
	const area = list.getBoundingClientRect();
	const rect = row.getBoundingClientRect();
	const top = area.top + (heading?.offsetHeight ?? 0);
	if (rect.top < top) list.scrollTop += rect.top - top;
	else if (rect.bottom > area.bottom) list.scrollTop += rect.bottom - area.bottom + 8;
}
watch([dimensionGroups, () => dim.value?.id], revealDimension, { flush: "post" });
watch(dimensionList, (list, _, onCleanup) => {
	if (!list) return;
	const observer = new ResizeObserver(revealDimension);
	observer.observe(list);
	onCleanup(() => observer.disconnect());
});
const settings = ref<InstanceType<typeof TypeSettingsDrawer>>();
const filterDrawer = ref<InstanceType<typeof ClassificationFilter>>();
const tab = ref("list"),
	baseFilter = ref(""),
	problem = ref(false);
const termList = ref<HTMLElement>();
const includeChildren = ref(false);
const typesPopover = ref<{ hide: () => void }>();
const scopeButton = ref<{ $el: HTMLButtonElement }>();
function showTypes() {
	scopeButton.value?.$el.click();
}
function selectType(id: string) {
	typesPopover.value?.hide();
	tab.value = "list";
	baseFilter.value = id;
}
const typeId = computed(() =>
	dim.value?.linked ? (applies(dim.value, scope.value) ? scope.value : (directTypes(dim.value)[0] ?? "")) : ""
);
const activeTypes = computed(() => (dim.value ? applicableTypes(dim.value, catalog.value?.types ?? []) : []));
const inherited = computed(() => !!dim.value?.inheritedTypeRefs?.includes(typeId.value));
const sourceType = computed(() => (dim.value ? (bindingPath(dim.value, catalog.value?.types ?? [], typeId.value)[0] ?? "") : ""));
function canConfigure(item: Dimension) {
	return facts.writable && !item.inheritedTypeRefs?.includes(scope.value);
}
const applicable = computed(() =>
	dim.value && baseFilter.value ? applicableTypes(dim.value, catalog.value?.types ?? [], baseFilter.value) : []
);
const scopeLabel = computed(() =>
	activeTypes.value.length > 3
		? namesOf(activeTypes.value.slice(0, 2)) + " 等 " + activeTypes.value.length + " 类"
		: namesOf(activeTypes.value) || "未关联对象"
);
const queryTypes = computed(() => activeTypes.value.join(","));
const filterDimensions = computed(() =>
	allDims.value
		.filter(d => d.filter && activeTypes.value.some(id => applies(d, id)))
		.sort((a, b) => Number(b.id === dim.value?.id) - Number(a.id === dim.value?.id))
);
const initialFacets = computed<Facets>(() => (dim.value?.filter && selected.value ? { [dim.value.id]: [selected.value] } : {}));
function crossFilter(type: string, selection: Facets, children: boolean) {
	void router.push({
		name: "object-instance-modeling",
		query: {
			from: "classifications",
			filter: "1",
			dim: dim.value!.id,
			term: selected.value || undefined,
			type,
			children: children ? "1" : undefined,
			facets: JSON.stringify(selection)
		}
	});
}
const dir = computed(() => (dim.value ? tree(dim.value) : undefined));
const term = computed(() => dir.value?.byId.get(selected.value));
const stats = computed(
	() =>
		new Map(
			(catalog.value?.classificationNodeStats ?? [])
				.filter(
					row =>
						row.dimensionId === dim.value?.id &&
						dir.value &&
						activeBusinessTerm(dir.value, catalog.value!.types, row.owner, row.termId)
				)
				.map(row => [row.termId, row])
		)
);
const stat = computed(() => stats.value.get(selected.value));
const matchedTypes = computed(
	() => new Set(activeTypes.value.filter(id => stat.value && typePath(catalog.value!.types, id).includes(stat.value.owner)))
);
function matchesType(id: string) {
	return matchedTypes.value.has(id);
}
const nodeLabel = computed(() => {
	const owner = typeNames.value.get(stat.value?.owner ?? "");
	return owner === term.value?.name ? owner : owner + " › " + term.value?.name;
});
function openGraph() {
	const owner = stat.value?.owner ?? stats.value.values().next().value?.owner;
	void router.push({
		name: "object-model",
		query: {
			classificationType: owner ?? typeId.value,
			classificationView: owner ? "business" : "all",
			dimension: dim.value?.id,
			term: stat.value?.termId
		}
	});
}
const ruleDialog = ref(false),
	ruleKey = ref("");
const ruleChoices = computed(() => {
	const owner = stat.value?.owner,
		cat = catalog.value;
	if (!cat || !owner) return [];
	const path = typePath(cat.types, owner);
	const fields = cat.types.find(t => t.id === owner)?.attributes ?? [];
	return [
		...fields.map(a => ({ kind: "attribute" as const, ref: a.id, name: a.name, key: "attribute:" + a.id })),
		...cat.relations
			.filter(r => path.includes(r.sourceType))
			.map(r => ({ kind: "relation" as const, ref: r.id, name: r.name, key: "relation:" + r.id }))
	];
});
const rules = computed(() =>
	(term.value?.requirements ?? []).map((r, i) => {
		const key = r.kind + ":" + r.ref;
		return {
			...r,
			key,
			name: ruleChoices.value.find(v => v.key === key)?.name ?? "已失效 · " + r.ref,
			gaps: Object.values(stat.value?.missingRules ?? {}).filter(list => list.includes(i)).length
		};
	})
);
const gapCount = computed(() => Object.keys(stat.value?.missingRules ?? {}).length);
const availableRules = computed(() => ruleChoices.value.filter(t => !rules.value.some(r => r.key === t.key)));
function missingText(id: string) {
	return "待补充 · " + stat.value?.missingRules?.[id]?.map(i => rules.value[i]?.name).join("、");
}
async function saveRules(requirements: Requirement[]) {
	const id = term.value!.id;
	return saveTerms(
		dim.value!.terms.map(t => (t.id !== id ? t : { ...t, requirements: requirements.length ? requirements : undefined })),
		id
	);
}
async function addRule() {
	const value = availableRules.value.find(t => t.key === ruleKey.value);
	if (value && (await saveRules([...(term.value?.requirements ?? []), { kind: value.kind, ref: value.ref }])))
		ruleDialog.value = false;
}
async function removeRule(index: number) {
	const current = term.value;
	if (!current?.requirements || !(await confirmAction("确定移除「" + rules.value[index]!.name + "」的必填提示？", "移除规则")))
		return;
	if (current === term.value) await saveRules(current.requirements.filter((_, i) => i !== index));
}
const visible = computed(() => dir.value?.visible(termQuery.value, folded.value) ?? []);
const nodes = shallowRef<FactSummary[]>([]),
	nodesLoading = ref(false),
	nodeError = ref("");
const counts = computed(() => dir.value?.counts(nodes.value) ?? new Map<string, number>());
function byType(rows: FactSummary[]) {
	const result = new Map<string, number>();
	for (const row of rows) result.set(row.objectTypeRef, (result.get(row.objectTypeRef) ?? 0) + 1);
	return activeTypes.value.map(key => ({ key, title: typeNames.value.get(key) ?? key, count: result.get(key) ?? 0 }));
}
const typeOptions = computed(() => byType(nodes.value));
const members = computed(() =>
	selected.value ? nodes.value.filter(n => dir.value?.matches(n.instanceId, [selected.value])) : nodes.value
);
const breakdown = computed(() => byType(members.value).sort((a, b) => b.count - a.count));
const pool = computed(() =>
	!baseFilter.value
		? nodes.value
		: nodes.value.filter(n =>
				includeChildren.value ? applicable.value.includes(n.objectTypeRef) : baseFilter.value === n.objectTypeRef
			)
);
const filtered = computed(() => {
	const query = q.value.trim().toLowerCase(),
		d = dir.value;
	const result = pool.value.filter(
		n =>
			(!problem.value || stat.value?.missingRules?.[n.instanceId]?.length) &&
			(!selected.value || d?.matches(n.instanceId, [selected.value])) &&
			matchesNode(n, query)
	);
	return sort.value ? result.sort((a, b) => sort.value * a.displayName.localeCompare(b.displayName, "zh-CN")) : result;
});
const total = computed(() => filtered.value.length);
const slice = computed(() => filtered.value.slice((page.value - 1) * size.value, page.value * size.value));
watch(
	[selected, () => dim.value?.id],
	() => {
		tab.value = "list";
		q.value = "";
		sort.value = 0;
		problem.value = false;
		ruleDialog.value = false;
		baseFilter.value = activeTypes.value.includes(scope.value) ? scope.value : "";
	},
	{ flush: "sync" }
);
watch(scope, () => {
	baseFilter.value = activeTypes.value.includes(scope.value) ? scope.value : "";
});
watch(
	baseFilter,
	() => {
		includeChildren.value = false;
	},
	{ flush: "sync" }
);
watch(activeTypes, ids => {
	if (!ids.includes(baseFilter.value)) baseFilter.value = "";
});
watch(stat, current => {
	if (!current && tab.value === "rules") tab.value = "list";
	if (!current?.missingRules) problem.value = false;
});
watch(
	[selected, termList],
	() => {
		const list = termList.value;
		const row = list?.querySelector<HTMLElement>(".tree-row.active");
		if (list && row) {
			const y = row.getBoundingClientRect().top - list.getBoundingClientRect().top;
			if (y < 0 || y + row.offsetHeight > list.clientHeight) list.scrollTop += y - 40;
		}
	},
	{ flush: "post" }
);
watch([q, selected, size, sort, baseFilter, includeChildren, problem], () => (page.value = 1));
watch(total, n => (page.value = Math.max(1, Math.min(page.value, Math.ceil(n / size.value)))));
function pickDim(id: string) {
	dimId.value = id;
	termQuery.value = q.value = "";
	selected.value = dir.value?.rows.find(t => t.linkedTypeRef)?.id ?? dir.value?.rows.find(t => !t.branch)?.id ?? "";
	baseFilter.value = activeTypes.value.includes(scope.value) ? scope.value : "";
	folded.value.clear();
	page.value = 1;
}
function resetFilters() {
	scope.value = dimQuery.value = "";
}
function focusDimension(id: string) {
	if (!dims.value.some(d => d.id === id)) resetFilters();
	if (dim.value?.id !== id || dimId.value !== id) pickDim(id);
}
function createDimension() {
	editor.value?.show(scope.value === ":free" ? "" : scope.value);
}
function toggleBranch(id: string) {
	if (folded.value.has(id)) folded.value.delete(id);
	else folded.value.add(id);
}
watch(
	[scope, dimQuery],
	() => {
		if (!dims.value.some(d => d.id === dimId.value)) pickDim(dims.value[0]?.id ?? "");
	},
	{ flush: "sync" }
);
let first = true;
watch(catalog, current => {
	if (!current) return;
	if (first) {
		const requested =
			allDims.value.find(d => d.id === route.query.dim) ?? allDims.value.find(d => applies(d, String(route.query.type ?? "")));
		if (requested && typeof route.query.type === "string" && applies(requested, route.query.type)) scope.value = route.query.type;
		pickDim(requested?.id ?? allDims.value[0]?.id ?? "");
		if (typeof route.query.term === "string") selected.value = route.query.term;
		if (typeof route.query.search === "string") q.value = route.query.search;
		includeChildren.value = route.query.children === "1";
		first = false;
	}
	if (selected.value !== missing && !term.value) selected.value = "";
});
watch([queryTypes, () => catalog.value?.revision], async ([id, revision], _, onCleanup) => {
	let active = true;
	onCleanup(() => {
		active = false;
	});
	if (!id) {
		nodes.value = [];
		nodesLoading.value = false;
		nodeError.value = "";
		return;
	}
	nodes.value = [];
	nodeError.value = "";
	nodesLoading.value = true;
	try {
		const data: FactSummary[] = [];
		// Batch large scopes to keep URLs bounded, even for dimensions with filtering disabled.
		const types = activeTypes.value;
		for (let i = 0; i < types.length; i += 32) {
			const type = types.slice(i, i + 32).join(",");
			let received = 0;
			for (let p = 1; ; p++) {
				const result = await factApi.list({ type, page: p, pageSize: 1000 });
				if (!active) return;
				if (result.revision !== revision) throw new Error("实例已发生变更，请刷新后重试");
				data.push(...result.items);
				received += result.items.length;
				if (received >= result.total || !result.items.length) break;
			}
		}
		nodes.value = [...new Map(data.map(n => [n.instanceId, n])).values()];
	} catch (e) {
		if (active) {
			nodes.value = [];
			nodeError.value = (e as Error).message;
		}
	} finally {
		if (active) nodesLoading.value = false;
	}
});
async function confirmAction(message: string, action: string) {
	try {
		await ElMessageBox.confirm(message, action, { type: "warning", confirmButtonText: action, cancelButtonText: "取消" });
		return true;
	} catch {
		return false;
	}
}
const linkOpen = ref(false),
	targets = ref<string[]>([]);
const rangeType = ref("");
const rangeDraft = ref(new Map<string, string[]>());
const bound = computed(() => (dim.value ? directTypes(dim.value) : []));
const added = computed(() => targets.value.filter(id => !bound.value.includes(id)));
const removed = computed(() => bound.value.filter(id => !targets.value.includes(id)));
const originalRoots = (id: string) => dim.value?.branchRootsByType?.[id] ?? [];
const currentRoots = (id: string) => rangeDraft.value.get(id) ?? originalRoots(id);
const changedRanges = computed(() =>
	targets.value.filter(id => {
		const draft = rangeDraft.value.get(id);
		if (!draft) return false;
		const original = originalRoots(id);
		return draft.length !== original.length || draft.some(root => !original.includes(root));
	})
);
const bindingChanged = computed(() => !!(added.value.length || removed.value.length || changedRanges.value.length));
watch(reloadKey, () => (linkOpen.value = false));
function rangeLabel(id: string) {
	return (
		currentRoots(id)
			.map(root => dir.value?.byId.get(root)?.path ?? root)
			.join("、") || "完整目录"
	);
}
function applyRange(roots: string[]) {
	rangeDraft.value.set(rangeType.value, roots);
	rangeType.value = "";
}
function openLink() {
	targets.value = [...bound.value];
	rangeType.value = "";
	rangeDraft.value.clear();
	linkOpen.value = true;
}
async function linkDimension() {
	const d = dim.value;
	if (!d || !bindingChanged.value) return;
	const objectTypeRefs = [...bound.value.filter(id => targets.value.includes(id)), ...added.value];
	const saved = changedRanges.value.length
		? await commit({
				op: "bind-and-restrict",
				id: d.id,
				objectTypeRefs,
				ranges: Object.fromEntries(changedRanges.value.map(id => [id, currentRoots(id)]))
			})
		: await commit({ op: "bindings", id: d.id, objectTypeRefs });
	if (saved) {
		linkOpen.value = false;
		if (dim.value?.id !== d.id || !dims.value.some(item => item.id === d.id)) focusDimension(d.id);
	}
}
function selectLinkedTerm(id: string) {
	q.value = "";
	page.value = 1;
	revealTerm(id);
}
async function unlinkInstance(node: FactSummary) {
	const d = dim.value,
		t = term.value;
	const ids = d?.links[node.instanceId];
	if (!d || !t || !ids?.includes(t.id)) return;
	if (await confirmAction(`确认解除「${node.displayName}」与「${t.path}」的关联？`, "解除关联")) {
		await commit({ op: "assign", id: d.id, changes: { [node.instanceId]: ids.filter(id => id !== t.id) } });
	}
}
async function saveTerms(terms: Term[], key: string) {
	const d = dim.value!;
	const { id, name, objectTypeRef, linked, multi, leaf, summary, filter } = d;
	const definition = { id, name, objectTypeRef, linked, multi, leaf, summary, filter };
	if (!(await commit({ op: "configure", id: d.id, dimension: { ...definition, terms } }))) return false;
	revealTerm(key);
	return true;
}
function revealTerm(key: string) {
	termQuery.value = "";
	selected.value = key;
	for (const ancestor of term.value?.ancestors ?? []) folded.value.delete(ancestor);
}
async function termAction(row: Directory["rows"][number], action: string) {
	if (action === "add") return termDialog.value?.show(row.id);
	if (action === "edit") return termDialog.value?.show(row.parentId, row);
	if (action !== "delete") return;
	if (row.branch || Object.values(dim.value!.links).some(ids => ids.includes(row.id)))
		return ElMessage.warning("请先移走子项和已关联的实例");
	if (await confirmAction("确认删除「" + row.name + "」？", "删除分类"))
		await saveTerms(
			dim.value!.terms.filter(item => item.id !== row.id),
			selected.value === row.id ? row.parentId : selected.value
		);
}
const historyOpen = ref(false);
const events = ref<{ operationId: string; operatedAt: string; operatedBy: string; label: string }[]>([]);
async function dimensionAction(d: Dimension, command: string) {
	if (command !== "history" && !canConfigure(d)) return;
	if (dim.value?.id !== d.id) pickDim(d.id);
	if (command === "edit") return editor.value?.show(typeId.value, d);
	if (command === "link") return openLink();
	if (command === "delete") {
		if (await commit({ op: "delete", id: d.id })) {
			if (!allDims.value.length) resetFilters();
			pickDim("");
		}
		return;
	}
	try {
		events.value = [];
		for (let p = 1; ; p++) {
			const result = await factApi.batches(p, d.id);
			for (const item of result.items) {
				const event = item as typeof item & {
					dimensionId?: string;
					ids?: string[];
					action?: string;
					previousTypeRefs?: string[];
					objectTypeRefs?: string[];
					ranges?: Record<string, string[]>;
					targetType?: string;
					linked?: boolean;
					count?: number;
					classifications?: Record<string, string[]>;
				};
				if (event.dimensionId !== d.id && !event.ids?.includes(d.id) && !event.classifications?.[d.id]) continue;
				const before = namesOf(event.previousTypeRefs ?? []) || "未关联";
				const after = namesOf(event.objectTypeRefs ?? []) || "未关联";
				const label =
					event.action === "restrict"
						? "调整可选分支 · " + ((item as { targetType?: string }).targetType ?? "")
						: event.action === "inherit"
							? (event.linked ? "启用继承" : "取消继承") + " · " + ((item as { targetType?: string }).targetType ?? "")
							: event.action === "bindings" || event.action === "bind-and-restrict" || event.action === "configure-and-bind"
								? [
										event.action === "bindings" || before !== after ? "直接关联 · " + before + " → " + after : "",
										event.ranges ? "调整可选分支 · " + namesOf(Object.keys(event.ranges)) : ""
									]
										.filter(Boolean)
										.join("；")
								: event.action === "link"
									? (event.linked ? "关联对象" : "解绑对象") + (event.targetType ? " · " + namesOf([event.targetType]) : "")
									: event.action === "create"
										? "创建维度"
										: event.action === "configure"
											? "更新维度或目录"
											: "调整归属 · " + (event.count ?? 1) + " 个实例";
				events.value.push({ operationId: item.operationId, operatedAt: item.operatedAt, operatedBy: item.operatedBy, label });
			}
			if (!result.items.length || p * 30 >= result.total) break;
		}
		if (dim.value?.id === d.id) historyOpen.value = true;
	} catch (e) {
		ElMessage.error((e as FactError).message);
	}
}
function browse(id?: string) {
	void router.push({
		name: "object-instance-modeling",
		query: {
			from: "classifications",
			type: nodes.value.find(n => n.instanceId === id)?.objectTypeRef || baseFilter.value || typeId.value,
			children: includeChildren.value && applicable.value.length > 1 ? "1" : undefined,
			dim: dim.value!.id,
			term: selected.value || undefined,
			search: q.value || undefined,
			focus: id,
			filter: id ? undefined : "1"
		}
	});
}
</script>
<style scoped>
.business-actions {
	display: flex;
	flex-wrap: wrap;
	gap: 8px;
	margin-top: 10px;
}

.business-actions .el-button {
	height: auto;
	min-height: 32px;
	margin: 0;
	white-space: normal;
}
</style>
<style scoped src="./classification.css"></style>
<style>
.el-dialog.classification-dialog {
	display: flex;
	flex-direction: column;
	max-height: calc(100dvh - 40px);
	padding: 0;
	overflow: hidden;
	background: var(--ctff-bg-color-container);
}

.classification-dialog .el-dialog__body {
	min-height: 0;
	overflow-y: auto;
}

.classification-dialog .el-dialog__header,
.classification-dialog .el-dialog__footer {
	flex-shrink: 0;
}

.classification-dialog .el-form-item:last-child {
	margin-bottom: 0;
}
</style>
