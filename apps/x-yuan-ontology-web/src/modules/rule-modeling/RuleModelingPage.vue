<template>
	<section class="rule-page ctff-content-page" aria-label="规则建模工作台">
		<div class="rule-toolbar ctff-page-heading">
			<div>
				<h1>规则建模</h1>
				<p>定义约束、判定与证据，按版本进行静态检查和签认</p>
			</div>
			<ElButton :loading="loading" @click="refresh">刷新</ElButton>
		</div>
		<ElAlert v-if="fatalError" :title="fatalError" type="error" :closable="false" />
		<ElAlert
			v-if="capabilities && !capabilities.storageAvailable"
			:title="capabilities.storageMessage || '规则存储不可用'"
			type="error"
			:closable="false"
		/>
		<div class="rule-layout">
			<aside class="rule-directory" aria-label="规则资源目录">
				<div class="directory-tools">
					<div class="directory-heading"><span>规则资源</span><RuleResourceIcon /></div>
					<div class="directory-switch" role="group" aria-label="资源类型">
						<button
							type="button"
							:class="{ active: kind === 'RULE' }"
							:aria-pressed="kind === 'RULE'"
							:disabled="busy || saving"
							@click="switchKind('RULE')"
						>
							业务规则 <span>{{ kindCounts.RULE }}</span>
						</button>
						<button
							type="button"
							:class="{ active: kind === 'RULESET' }"
							:aria-pressed="kind === 'RULESET'"
							:disabled="busy || saving"
							@click="switchKind('RULESET')"
						>
							规则集 <span>{{ kindCounts.RULESET }}</span>
						</button>
					</div>
					<ElInput
						v-model="filters.q"
						class="directory-search"
						:prefix-icon="Search"
						clearable
						placeholder="搜索名称或规则标识"
						:aria-label="kind === 'RULE' ? '搜索规则' : '搜索规则集'"
					/>
					<div class="directory-filter-line">
						<ElSelect
							v-if="kind === 'RULE'"
							v-model="filters.category"
							class="directory-type-filter"
							clearable
							placeholder="全部类型"
							aria-label="规则类型筛选"
							><ElOption v-for="(label, category) in categories" :key="category" :label="label" :value="category"
						/></ElSelect>
						<span class="directory-count" aria-live="polite">{{ total }} 个资源</span>
					</div>
					<div v-if="hasFilters" class="directory-filter-summary">
						<span>已筛选 {{ total }} 个资源</span><button type="button" @click="resetFilters">清空筛选</button>
					</div>
				</div>
				<div ref="directoryList" v-loading="listLoading" class="directory-list" :aria-busy="listLoading">
					<div v-if="listError" class="directory-error" role="alert">
						<p>{{ listError }}</p>
						<ElButton size="small" @click="loadList">重试</ElButton>
					</div>
					<button
						v-for="row in listError ? [] : resources"
						:key="row.resourceKey"
						type="button"
						class="directory-item"
						:class="{ selected: bundle?.resourceKey === row.resourceKey }"
						:aria-current="bundle?.resourceKey === row.resourceKey ? 'true' : undefined"
						:disabled="busy || saving"
						@click="selectResource(row.resourceKey)"
					>
						<span class="directory-item-top">
							<span class="directory-rule-icon" :class="row.resourceKind === 'RULE' ? row.category : undefined"
								><RuleResourceIcon :category="row.resourceKind === 'RULE' ? row.category : undefined"
							/></span>
							<span class="directory-item-text"
								><strong :title="row.name || '未命名草稿'">{{ row.name || "未命名草稿" }}</strong
								><code :title="row.id || row.resourceKey">{{ row.id || row.resourceKey.slice(0, 8) }}</code></span
							>
						</span>
						<span class="directory-item-meta"
							><span class="directory-category" :class="row.resourceKind === 'RULE' ? row.category : undefined">{{
								row.resourceKind === "RULESET" ? "规则集" : categories[row.category] || "规则"
							}}</span
							><span class="directory-state"
								><span class="state-dot" :class="row.state.toLowerCase()" />{{
									row.state === "PUBLISHED" && row.releaseRevision ? `r${row.releaseRevision} 已发布` : stateNames[row.state]
								}}</span
							></span
						>
					</button>
					<ElEmpty
						v-if="!resources.length && !listLoading && !listError"
						:description="hasFilters ? '没有匹配的资源' : kind === 'RULE' ? '暂无规则' : '暂无规则集'"
						:image-size="55"
						><ElButton v-if="hasFilters" size="small" text type="primary" @click="resetFilters">清空筛选</ElButton></ElEmpty
					>
				</div>
				<div class="directory-footer">
					<div v-if="total > pageSize" class="directory-pagination" aria-label="资源分页">
						<ElButton
							size="small"
							text
							:icon="ArrowLeft"
							aria-label="上一页"
							:disabled="listLoading || offset === 0"
							@click="offset = Math.max(0, offset - pageSize)"
						/><span>{{ Math.floor(offset / pageSize) + 1 }} / {{ Math.ceil(total / pageSize) }}</span
						><ElButton
							size="small"
							text
							:icon="ArrowRight"
							aria-label="下一页"
							:disabled="listLoading || offset + pageSize >= total"
							@click="offset += pageSize"
						/>
					</div>
					<ElButton class="directory-create" :icon="Plus" :disabled="!writable" @click="startCreate"
						>新建{{ kind === "RULE" ? "规则" : "规则集" }}</ElButton
					>
				</div>
			</aside>
			<main v-loading="detailLoading" class="rule-workspace">
				<template v-if="bundle">
					<header class="rule-heading">
						<div class="rule-title">
							<strong :title="rule?.meta.name">{{ rule?.meta.name || "未命名草稿" }}</strong
							><ElTag size="small" effect="plain">{{
								bundle.resourceKind === "RULESET" ? "规则集" : categories[rule?.category ?? ""] || "原始草稿"
							}}</ElTag
							><ElTag size="small" :type="dirty ? 'warning' : 'info'">{{
								dirty ? "未保存" : bundle.hasUnpublishedChanges ? "工作草稿" : "已发布"
							}}</ElTag
							><code :title="rule?.meta.id">{{ rule?.meta.id || bundle.resourceKey.slice(0, 8) }}</code
							><span class="muted">d{{ bundle.draftRevision }} · s{{ bundle.semanticRevision }}</span>
						</div>
						<div class="rule-actions">
							<ElButton size="small" @click="preview">定义预览</ElButton
							><ElButton size="small" :disabled="!writable || busy" :loading="saving" @click="save">保存草稿</ElButton
							><ElButton size="small" type="primary" :disabled="!writable || busy" :loading="publishing" @click="publish"
								>正式发布</ElButton
							><ElDropdown trigger="click" @command="more"
								><ElButton size="small" aria-label="更多操作">•••</ElButton
								><template #dropdown
									><ElDropdownMenu
										><ElDropdownItem command="reports">发布报告</ElDropdownItem
										><ElDropdownItem command="raw">{{ rawMode ? "表单编辑" : "原文编辑" }}</ElDropdownItem
										><ElDropdownItem command="discard" :disabled="!writable || busy || !bundle.publications.length"
											>丢弃定义草稿</ElDropdownItem
										><ElDropdownItem command="delete" :disabled="!writable || busy || !!bundle.publications.length"
											>删除未发布资源</ElDropdownItem
										></ElDropdownMenu
									></template
								></ElDropdown
							>
						</div>
					</header>
					<ElAlert v-if="editError" :title="editError" type="error" :closable="false"
						><ElButton v-if="conflict" text @click="showConflict">查看服务器内容</ElButton></ElAlert
					>
					<ElTabs v-model="tab" class="rule-tabs">
						<ElTabPane v-if="bundle.resourceKind === 'RULESET'" label="成员与次序" name="members" />
						<ElTabPane label="基本信息" name="basic" />
						<template v-if="bundle.resourceKind === 'RULE'">
							<ElTabPane label="规则输入" name="inputs" /><ElTabPane label="条件与结果" name="logic" />
							<ElTabPane label="参数与语义" name="parameters" />
							<ElTabPane name="cases"
								><template #label
									>案例与复核 <span class="tab-count">{{ bundle.cases.filter(c => c.selected).length }}</span></template
								></ElTabPane
							>
						</template>
						<ElTabPane label="修订记录" name="history" />
					</ElTabs>
					<div class="rule-content">
						<template v-if="rawMode && !['cases', 'history'].includes(tab)"
							><div class="section-heading">
								<h3>原始定义</h3>
								<span class="muted">支持任意 JSON 值；未完成的 JSON 文本将作为字符串草稿保存。</span>
							</div>
							<ElInput
								v-model="rawText"
								type="textarea"
								:rows="24"
								class="json-editor"
								:disabled="!writable"
								aria-label="规则原始JSON"
						/></template>
						<RuleDefinitionEditor
							v-else-if="rule && ['basic', 'inputs', 'logic', 'parameters', 'members'].includes(tab)"
							:key="bundle.resourceKey"
							v-model="rule"
							:tab="tab"
							:kind="bundle.resourceKind"
							:writable="writable && !busy"
							:catalog="catalog"
							:evidence="bundle.evidence"
						/>
						<template v-else-if="tab === 'cases'">
							<div class="rule-review-bar">
								<div>
									<strong>规则语义签认</strong
									><ElTag size="small" :type="semanticReviewState === '已签认' ? 'success' : 'warning'">{{
										semanticReviewState
									}}</ElTag>
									<p>当前语义 s{{ bundle.semanticRevision }} · 签认绑定此语义版本与案例内容</p>
								</div>
								<ElButton
									size="small"
									:disabled="!capabilities?.canReview || !capabilities.storageAvailable || busy || dirty"
									@click="openReview()"
									>确认规则语义</ElButton
								>
							</div>
							<div class="section-heading">
								<h3>
									验证案例 <small>{{ bundle.cases.length }} 个</small>
								</h3>
								<span class="muted">{{ confirmedCaseCount }} / {{ bundle.cases.filter(c => c.selected).length }} 已签认</span>
							</div>
							<p class="muted case-description">输入异常案例与业务判断案例分别记录，预期结论由专家提供。</p>
							<div class="case-toolbar">
								<ElButton size="small" :icon="Plus" :disabled="!canEvidence || busy || !rule" @click="openCase()"
									>新增案例</ElButton
								><span class="muted">签认针对当前版本</span>
							</div>
							<ElTable class="rule-case-table" :data="bundle.cases" empty-text="暂无案例"
								><ElTableColumn label="案例 / 场景" min-width="240"
									><template #default="{ row }"
										><button type="button" class="case-title" @click="openCase(row as RuleCase)">
											{{ row.payload?.title || "未命名案例" }}
										</button>
										<div class="case-meta">
											<code :title="row.caseKey">{{ row.caseKey.slice(0, 8) }}</code> ·
											{{ polarityNames[row.payload?.type] || "待补充" }} · c{{ row.revision
											}}<span v-if="!row.selected"> · 已归档</span>
										</div></template
									></ElTableColumn
								><ElTableColumn label="类别" width="110"
									><template #default="{ row }"
										><ElTag size="small" effect="plain" :type="row.payload?.kind === 'BUSINESS' ? 'info' : 'warning'">{{
											row.payload?.kind === "BUSINESS"
												? "业务判断"
												: row.payload?.kind === "INPUT_VALIDATION"
													? "输入校验"
													: "待补充"
										}}</ElTag></template
									></ElTableColumn
								>
								<ElTableColumn label="预期结果" min-width="150"
									><template #default="{ row }">{{ expectedResultLabel(rule, row.payload) }}</template></ElTableColumn
								>
								<ElTableColumn label="签认" width="100"
									><template #default="{ row }"
										><ElTag
											effect="plain"
											:type="
												reviewState(row as RuleCase) === '已签认'
													? 'success'
													: reviewState(row as RuleCase) === '已否决'
														? 'danger'
														: 'warning'
											"
											size="small"
											>{{ reviewState(row as RuleCase) }}</ElTag
										></template
									></ElTableColumn
								><ElTableColumn label="" width="120" align="right"
									><template #default="{ row }"
										><ElButton
											size="small"
											text
											:disabled="!capabilities?.canReview || !capabilities.storageAvailable || busy || dirty"
											@click="openReview(row as RuleCase)"
											>签认</ElButton
										><ElButton size="small" text type="primary" @click="openCase(row as RuleCase)">查看 ›</ElButton></template
									></ElTableColumn
								></ElTable
							>
							<p class="case-footnote">修改条件、输入或参数后，原语义签认和案例签认失效。已发布修订及其证据保持固定。</p>
							<details class="case-evidence">
								<summary>
									业务依据 <span>{{ bundle.evidence.length }} 项</span>
								</summary>
								<div v-for="e in bundle.evidence" :key="e.evidenceKey" class="evidence-row">
									<div>
										<strong>{{ e.payload?.title || "未命名依据" }}</strong>
										<p class="muted">{{ e.payload?.source }} · v{{ e.revision }}</p>
									</div>
									<ElButton size="small" text @click="openEvidence(e)">查看</ElButton>
								</div>
								<ElButton size="small" :icon="Plus" :disabled="!canEvidence || busy" @click="openEvidence()">登记依据</ElButton>
							</details>
						</template>
						<template v-else-if="tab === 'history'">
							<h3>不可变发布版本</h3>
							<div
								v-for="publication in [...bundle.publications].reverse()"
								:key="publication.releaseRevision"
								class="history-row"
							>
								<div>
									<strong>正式发布 r{{ publication.releaseRevision }}</strong>
									<p class="muted">{{ formatTime(publication.publishedAt) }} · {{ publication.publishedBy }}</p>
								</div>
								<ElButton size="small" @click="showJson(`发布 r${publication.releaseRevision}`, publication)">查看快照</ElButton>
							</div>
							<p v-if="!bundle.publications.length" class="muted">暂无正式发布版本。</p>
							<h3>草稿修订</h3>
							<div v-for="revision in [...bundle.draftHistory].reverse()" :key="revision.draftRevision" class="history-row">
								<span
									>d{{ revision.draftRevision }} · s{{ revision.semanticRevision }}
									<span class="muted">{{ formatTime(revision.updatedAt) }} · {{ revision.updatedBy }}</span></span
								><ElButton size="small" text @click="showJson(`草稿 d${revision.draftRevision}`, revision.payload)"
									>查看</ElButton
								>
							</div>
						</template>
					</div>
				</template>
				<ElEmpty v-else :description="resources.length ? '从左侧选择规则继续建模' : '新建规则，开始配置业务判断'" :image-size="95"
					><ElButton type="primary" :disabled="!writable" @click="startCreate"
						>新建{{ kind === "RULE" ? "规则" : "规则集" }}</ElButton
					></ElEmpty
				>
			</main>
		</div>
	</section>
	<ElDialog v-if="bundle" v-model="reportsVisible" class="rule-dialog" :title="reportTitle" width="850px">
		<ElAlert
			v-if="operation"
			:title="`发布操作：${operationNames[operation.state] || operation.state}${operation.message ? ` · ${operation.message}` : ''}`"
			:type="operation.state === 'PUBLISHED' ? 'success' : 'info'"
			:closable="false"
			><ElButton v-if="operation.state === 'PENDING' || operation.state === 'UNKNOWN'" text @click="resumePolling"
				>继续查询</ElButton
			></ElAlert
		>
		<ElEmpty v-if="!bundle.reports.length" description="尚未尝试发布。保存草稿不会生成业务检查报告。" :image-size="70" />
		<section v-for="report in [...bundle.reports].reverse()" :key="report.reportKey" class="report-card">
			<div class="section-heading">
				<h3>d{{ report.sourceDraftRevision }} 发布检查</h3>
				<ElTag :type="report.stale || dirty ? 'warning' : report.passed ? 'success' : 'danger'">{{
					report.stale || dirty ? "已过期" : report.passed ? "检查通过" : `${report.issues.length} 个问题`
				}}</ElTag>
			</div>
			<p class="muted">{{ formatTime(report.createdAt) }} · {{ report.scope }}</p>
			<button v-for="(issue, index) in report.issues" :key="index" class="issue-row" type="button" @click="locateIssue(issue)">
				<strong>{{ issue.message }}</strong
				><code>{{ issue.code }} · {{ issue.jsonPointer }}</code>
			</button>
		</section>
	</ElDialog>
	<ElDialog
		v-model="createVisible"
		class="rule-dialog"
		:title="`新建${kind === 'RULE' ? '规则' : '规则集'}`"
		width="500px"
		:close-on-click-modal="false"
		><ElForm label-position="top"
			><ElFormItem label="名称"><ElInput v-model="createDraft.meta.name" /></ElFormItem
			><ElFormItem v-if="kind === 'RULE'" label="类型"
				><ElSelect v-model="createDraft.category"
					><ElOption v-for="(label, category) in categories" :key="category" :label="label" :value="category"
				/></ElSelect>
				<p class="muted">{{ categoryHelp[createDraft.category] }}</p></ElFormItem
			></ElForm
		><template #footer
			><ElButton @click="createVisible = false">取消</ElButton
			><ElButton type="primary" :loading="busy" @click="create">创建草稿</ElButton></template
		></ElDialog
	>
	<ElDialog
		v-model="evidenceVisible"
		class="rule-dialog"
		:title="evidenceItem ? `依据 v${evidenceItem.revision}` : '登记业务依据'"
		width="650px"
		:close-on-click-modal="false"
		><ElInput
			v-if="evidenceRawMode"
			v-model="evidenceRawText"
			type="textarea"
			:rows="14"
			class="json-editor"
			:disabled="!canEvidence || busy"
			aria-label="依据原文"
		/><ElForm v-else label-position="top" :disabled="!canEvidence || busy"
			><ElFormItem label="标题"><ElInput v-model="evidenceDraft.title" /></ElFormItem
			><ElFormItem label="来源"
				><ElInput v-model="evidenceDraft.source" placeholder="制度名称、版本、章节或来源地址" /></ElFormItem
			><ElFormItem label="固定正文"
				><ElInput
					v-model="evidenceDraft.content"
					type="textarea"
					:rows="10"
					placeholder="登记当前版本的具体依据正文；来源地址不会被自动抓取。" /></ElFormItem
		></ElForm>
		<p class="muted">保存产生新修订，已有案例仍引用原版本。需要采用新依据时，请编辑案例显式选择。</p>
		<template #footer
			><ElButton @click="evidenceVisible = false">关闭</ElButton
			><ElButton v-if="canEvidence" type="primary" :loading="busy" @click="saveEvidence">保存依据</ElButton></template
		></ElDialog
	>
	<ElDialog
		v-model="caseVisible"
		class="rule-dialog"
		:title="caseItem ? `案例 v${caseItem.revision}` : '新增案例'"
		width="850px"
		:close-on-click-modal="false"
		><ElInput
			v-if="caseRawMode"
			v-model="caseRawText"
			type="textarea"
			:rows="18"
			class="json-editor"
			:disabled="!canEvidence || busy"
			aria-label="案例原文"
		/><ElForm v-else-if="caseDraft && rule" label-position="top" :disabled="!canEvidence || busy"
			><div class="form-grid">
				<ElFormItem label="案例名称"><ElInput v-model="caseDraft.title" /></ElFormItem
				><ElFormItem label="用途"
					><ElSelect v-model="caseDraft.kind"
						><ElOption label="业务判断" value="BUSINESS" /><ElOption
							label="输入校验"
							value="INPUT_VALIDATION" /></ElSelect></ElFormItem
				><ElFormItem label="性质"
					><ElSelect v-model="caseDraft.type"
						><ElOption v-for="(name, value) in polarityNames" :key="value" :value="value" :label="name" /></ElSelect></ElFormItem
				><ElFormItem label="指定专家账户标识"><ElInput v-model="caseDraft.reviewerKey" /></ElFormItem>
			</div>
			<h3>逐项输入观测</h3>
			<div v-for="input in rule.common.inputs" :key="input.inputKey" class="step-card">
				<div class="section-heading">
					<strong>{{ input.name }} · {{ input.alias }}</strong
					><ElSelect v-model="caseDraft.observations.inputKnowledge[input.inputKey]" style="width: 170px"
						><ElOption label="已知 KNOWN" value="KNOWN" /><ElOption label="未知 UNKNOWN" value="UNKNOWN" /><ElOption
							label="未提供"
							value="NOT_PROVIDED"
					/></ElSelect>
				</div>
				<ElInput
					v-if="caseDraft.observations.inputKnowledge[input.inputKey] === 'KNOWN'"
					v-model="observationText[input.inputKey]"
					type="textarea"
					:rows="4"
					class="json-editor"
					:aria-label="`${input.name}案例观测JSON`"
				/><ElSelect
					v-if="input.mode === 'MANY'"
					v-model="caseDraft.observations.inputCompleteness[input.inputKey]"
					placeholder="集合完整性"
					><ElOption label="完整集合 COMPLETE（允许空集合）" value="COMPLETE" /><ElOption
						label="完整性未知 UNKNOWN"
						value="UNKNOWN"
				/></ElSelect>
			</div>
			<h3>预期与覆盖</h3>
			<div class="form-grid">
				<ElFormItem label="输入状态"
					><ElSelect v-model="caseDraft.expected.inputStatus"
						><ElOption label="有效 VALID" value="VALID" /><ElOption label="不完整 INCOMPLETE" value="INCOMPLETE" /><ElOption
							label="非法 INVALID"
							value="INVALID" /></ElSelect></ElFormItem
				><ElFormItem label="适用性"
					><ElSelect v-model="caseDraft.expected.applicability"
						><ElOption label="适用" value="APPLICABLE" /><ElOption label="不适用" value="NOT_APPLICABLE" /><ElOption
							label="适用前提未知"
							value="UNKNOWN" /></ElSelect></ElFormItem
				><ElFormItem label="判断状态"
					><ElSelect v-model="caseDraft.expected.judgmentStatus"
						><ElOption label="已判定" value="DETERMINED" /><ElOption label="需复核" value="NEED_REVIEW" /><ElOption
							label="不适用"
							value="NOT_APPLICABLE" /></ElSelect></ElFormItem
				><ElFormItem
					v-if="caseDraft.expected.judgmentStatus === 'DETERMINED' && caseDraft.expected.applicability === 'APPLICABLE'"
					label="业务结果"
					><ElSelect
						v-model="caseDraft.expected.outcome"
						:multiple="rule.category === 'Classification' && rule.categoryConfig.policy === 'MULTI'"
						><ElOption v-for="result in caseResults" :key="result.value" :value="result.value" :label="result.label" /></ElSelect
				></ElFormItem>
			</div>
			<ElFormItem label="覆盖目标"
				><ElSelect :model-value="caseDraft.coverageTargets.map(c => c.targetKey)" multiple @update:model-value="setCoverage"
					><ElOption
						v-for="target in coverageTargets"
						:key="target.key"
						:value="target.key"
						:label="target.label" /></ElSelect></ElFormItem
			><ElFormItem v-if="caseDraft.kind === 'INPUT_VALIDATION'" label="预期输入问题代码（逗号分隔）"
				><ElInput
					:model-value="caseDraft.expectedIssues?.join(',')"
					@update:model-value="
						caseDraft.expectedIssues = $event
							.split(',')
							.map(s => s.trim())
							.filter(Boolean)
					" /></ElFormItem
			><ElFormItem label="固定依据版本"
				><ElSelect
					:model-value="caseDraft.evidenceRefs.map(r => `${r.evidenceKey}:${r.evidenceRevision}`)"
					multiple
					@update:model-value="setCaseEvidence"
					><ElOption v-for="e in evidenceVersions" :key="e.key" :value="e.key" :label="e.label" /></ElSelect></ElFormItem></ElForm
		><template #footer
			><ElButton v-if="caseItem && canEvidence" :disabled="busy" @click="toggleCase(caseItem)">{{
				caseItem.selected ? "归档案例" : "采用案例"
			}}</ElButton
			><ElButton @click="caseVisible = false">关闭</ElButton
			><ElButton v-if="canEvidence" type="primary" :loading="busy" @click="saveCase">保存案例</ElButton></template
		></ElDialog
	>
	<ElDialog v-model="reviewVisible" class="rule-dialog" title="专家签认" width="640px" :close-on-click-modal="false"
		><p>
			<strong>{{ reviewItem ? reviewItem.payload?.title : rule?.meta.name }}</strong
			><span v-if="reviewItem"> · 案例 c{{ reviewItem.revision }}</span> · 语义 s{{ bundle?.semanticRevision }}
		</p>
		<p class="muted">
			请核对输入、预期、覆盖目标和固定依据。签认操作将记录为 {{ capabilities?.subject }}，服务器生成主体与时间。
		</p>
		<ElInput v-model="reviewComment" type="textarea" :rows="3" placeholder="复核意见" />
		<div v-for="review in reviewItem?.reviews || bundle?.reviews" :key="review.reviewKey" class="history-row">
			<span>{{ review.subject }} · {{ review.verdict }} · {{ formatTime(review.at) }}<br />{{ review.comment }}</span
			><ElTag
				size="small"
				:type="review.targetVersion === (reviewItem?.reviewToken || bundle?.reviewToken) ? 'info' : 'warning'"
				>{{ review.targetVersion === (reviewItem?.reviewToken || bundle?.reviewToken) ? "当前目标" : "历史目标" }}</ElTag
			>
		</div>
		<template #footer
			><ElButton @click="reviewVisible = false">取消</ElButton
			><ElButton :disabled="busy" @click="submitReview('NOTE')">记录意见</ElButton
			><ElButton type="danger" :disabled="busy" @click="submitReview('REJECTED')">否决</ElButton
			><ElButton type="primary" :disabled="busy" @click="submitReview('CONFIRMED')">确认</ElButton></template
		></ElDialog
	>
	<ElDialog v-model="jsonVisible" class="rule-dialog" :title="jsonTitle" width="900px">
		<pre class="json-preview">{{ jsonText }}</pre>
	</ElDialog>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from "vue";
import { onBeforeRouteLeave, useRoute } from "vue-router";
import { ArrowLeft, ArrowRight, Plus, Search } from "@element-plus/icons-vue";
import {
	ElAlert,
	ElButton,
	ElDialog,
	ElDropdown,
	ElDropdownMenu,
	ElDropdownItem,
	ElEmpty,
	ElForm,
	ElFormItem,
	ElInput,
	ElMessage,
	ElMessageBox,
	ElOption,
	ElSelect,
	ElTable,
	ElTableColumn,
	ElTag,
	ElTabs,
	ElTabPane,
	vLoading
} from "element-plus";
import RuleDefinitionEditor from "./components/RuleDefinitionEditor.vue";
import RuleResourceIcon from "./components/RuleResourceIcon.vue";
import { ruleApi } from "./api";
import {
	blankCase,
	blankConfig,
	blankRule,
	categories,
	categoryHelp,
	expectedResultLabel,
	formatTime,
	isRulePayload,
	isCasePayload,
	uid
} from "./model";
import type {
	Capabilities,
	Catalog,
	CasePayload,
	Evidence,
	Issue,
	Operation,
	ResourceSummary,
	RuleBundle,
	RuleCase,
	RulePayload
} from "./types";
const capabilities = ref<Capabilities>();
const catalog = ref<Catalog>({ objects: [], domains: [], publications: [], terminologyAvailable: false });
const resources = ref<ResourceSummary[]>([]),
	total = ref(0),
	offset = ref(0),
	kind = ref("RULE");
const filters = reactive({ q: "", category: "" });
const kindCounts = reactive<Record<string, number>>({ RULE: 0, RULESET: 0 });
const pageSize = 50;
const directoryList = ref<HTMLElement>();
const hasFilters = computed(() => !!(filters.q.trim() || (kind.value === "RULE" && filters.category)));
const listError = ref("");
function resetFilters() {
	Object.assign(filters, { q: "", category: "" });
}
const bundle = ref<RuleBundle>(),
	rule = ref<RulePayload>(),
	rawMode = ref(false),
	rawText = ref(""),
	tab = ref("logic");
const loading = ref(false),
	listLoading = ref(false),
	detailLoading = ref(false),
	busy = ref(false),
	saving = ref(false),
	publishing = ref(false);
const fatalError = ref(""),
	editError = ref(""),
	conflict = ref(false);
const writable = computed(() => !!capabilities.value?.canModel && !!capabilities.value.storageAvailable);
const canEvidence = computed(() => !!capabilities.value?.storageAvailable && (!!capabilities.value.canReview || writable.value));
const payload = computed<unknown>(() => (rawMode.value ? parseRaw(rawText.value) : rule.value));
const dirty = computed(() => !!bundle.value && JSON.stringify(payload.value) !== JSON.stringify(bundle.value.payload));
const stateNames: Record<string, string> = { DRAFT: "草稿", CHANGED: "有新草稿", PUBLISHED: "已发布" };
const polarityNames: Record<string, string> = { POSITIVE: "正例", NEGATIVE: "反例", BOUNDARY: "边界" };
const operationNames: Record<string, string> = {
	PENDING: "处理中",
	PUBLISHED: "发布成功",
	REJECTED: "检查未通过",
	STALE: "候选已过期",
	FAILED: "处理失败",
	INTERRUPTED: "服务重启中断",
	UNKNOWN: "等待查询回执"
};
const createVisible = ref(false),
	createDraft = ref(blankRule("RULE"));
let creationRequestKey = "";
const evidenceVisible = ref(false),
	evidenceItem = ref<Evidence>();
const evidenceDraft = reactive({ title: "", source: "", content: "" });
const evidenceRawMode = ref(false),
	evidenceRawText = ref("");
const caseVisible = ref(false),
	caseDraft = ref<CasePayload>(),
	caseItem = ref<RuleCase>();
const observationText = reactive<Record<string, string>>({});
const caseRawMode = ref(false),
	caseRawText = ref("");
const reviewVisible = ref(false),
	reviewItem = ref<RuleCase>(),
	reviewComment = ref("");
const jsonVisible = ref(false),
	jsonTitle = ref(""),
	jsonText = ref("");
const operation = ref<Operation>();
const reportsVisible = ref(false);
const reportTitle = "发布报告";
const semanticReviewState = computed(() => {
	const review = [...(bundle.value?.reviews ?? [])]
		.reverse()
		.find(r => r.targetVersion === bundle.value?.reviewToken && r.verdict !== "NOTE");
	return review ? (review.verdict === "CONFIRMED" ? "已签认" : "已否决") : "待签认";
});
const confirmedCaseCount = computed(() => bundle.value?.cases.filter(c => c.selected && reviewState(c) === "已签认").length ?? 0);
let pollTimer: ReturnType<typeof setTimeout> | undefined;
let searchTimer: ReturnType<typeof setTimeout> | undefined;
let listSequence = 0;
let selectionSequence = 0;
let disposed = false;
const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
function parseRaw(text: string) {
	try {
		return JSON.parse(text);
	} catch {
		return text;
	}
}
function failure(error: unknown) {
	return (error as { message?: string })?.message || "操作失败，请重试";
}
async function loadList() {
	clearTimeout(searchTimer);
	const sequence = ++listSequence;
	listLoading.value = true;
	listError.value = "";
	try {
		const result = await ruleApi.list({
			kind: kind.value,
			category: kind.value === "RULE" ? filters.category : "",
			q: filters.q.trim(),
			offset: offset.value,
			limit: pageSize
		});
		if (sequence === listSequence) {
			resources.value = result.items;
			total.value = result.total;
			if (!hasFilters.value) kindCounts[kind.value] = result.total;
		}
	} catch (e) {
		if (sequence === listSequence) listError.value = failure(e);
	} finally {
		if (sequence === listSequence) listLoading.value = false;
	}
}
async function loadCounts() {
	await Promise.all(
		["RULE", "RULESET"].map(async resourceKind => {
			const result = await ruleApi.list({ kind: resourceKind, offset: 0, limit: 1 });
			kindCounts[resourceKind] = result.total;
		})
	);
}
async function refresh() {
	if (!(await allowedToLeave())) return;
	loading.value = true;
	fatalError.value = "";
	try {
		const results = await Promise.all([ruleApi.capabilities(), ruleApi.catalog()]);
		capabilities.value = results[0];
		catalog.value = results[1];
		await Promise.all([loadList(), loadCounts()]);
		const key = bundle.value?.resourceKey || resources.value[0]?.resourceKey;
		if (key) await loadBundle(key);
	} catch (e) {
		fatalError.value = failure(e);
	} finally {
		loading.value = false;
	}
}
async function loadBundle(key: string) {
	const sequence = ++selectionSequence;
	detailLoading.value = true;
	try {
		const result = await ruleApi.bundle(key);
		if (sequence !== selectionSequence) return;
		applyBundle(result);
	} catch (e) {
		if (sequence === selectionSequence) editError.value = failure(e);
	} finally {
		if (sequence === selectionSequence) detailLoading.value = false;
	}
}
function applyBundle(result: RuleBundle) {
	bundle.value = result;
	rule.value = isRulePayload(result.payload) ? clone(result.payload) : undefined;
	rawText.value = JSON.stringify(result.payload, null, 2);
	rawMode.value = !rule.value;
	editError.value = "";
	conflict.value = false;
}
async function selectResource(key: string) {
	if (busy.value || saving.value || bundle.value?.resourceKey === key || !(await allowedToLeave())) return;
	clearTimeout(pollTimer);
	operation.value = undefined;
	rawMode.value = false;
	reportsVisible.value = false;
	await loadBundle(key);
}
async function switchKind(value: string) {
	if (busy.value || saving.value || value === kind.value || !(await allowedToLeave())) return;
	++selectionSequence;
	detailLoading.value = false;
	bundle.value = undefined;
	rule.value = undefined;
	kind.value = value;
	filters.category = "";
	offset.value = 0;
	clearTimeout(pollTimer);
	operation.value = undefined;
	reportsVisible.value = false;
	tab.value = value === "RULE" ? "logic" : "members";
	await loadList();
	if (kind.value === value && resources.value[0] && !listError.value) await loadBundle(resources.value[0].resourceKey);
}
async function allowedToLeave() {
	if (!dirty.value) return true;
	try {
		await ElMessageBox.confirm("当前定义尚未保存，先保存再继续？", "未保存的内容", {
			confirmButtonText: "保存并继续",
			cancelButtonText: "放弃本地修改",
			distinguishCancelAndClose: true,
			closeOnClickModal: false
		});
		return await save();
	} catch (action) {
		return action === "cancel";
	}
}
function startCreate() {
	createDraft.value = blankRule(kind.value);
	creationRequestKey = uid();
	createVisible.value = true;
}
async function create() {
	if (busy.value || !(await allowedToLeave())) return;
	busy.value = true;
	try {
		createDraft.value.categoryConfig = blankConfig(createDraft.value.category);
		const created = await ruleApi.create(kind.value, createDraft.value, creationRequestKey);
		createVisible.value = false;
		tab.value = "basic";
		resetFilters();
		offset.value = 0;
		await Promise.all([loadList(), loadCounts()]);
		await loadBundle(created.resourceKey);
	} catch (e) {
		ElMessage.error(failure(e));
	} finally {
		busy.value = false;
	}
}
async function save(): Promise<boolean> {
	if (!bundle.value || !writable.value || saving.value) return false;
	saving.value = true;
	editError.value = "";
	const sent = clone(payload.value),
		resourceKey = bundle.value.resourceKey;
	try {
		const saved = await ruleApi.save(resourceKey, bundle.value.generation, sent);
		const result = await ruleApi.bundle(resourceKey);
		if (result.generation !== saved.generation) {
			bundle.value = saved;
			editError.value = "草稿已保存，随后出现了新修订。请查看服务器内容后重新加载。";
			conflict.value = true;
			return false;
		}
		applyBundle(result);
		await loadList();
		ElMessage.success("草稿已保存");
		return true;
	} catch (e) {
		editError.value = failure(e);
		conflict.value = (e as { status?: number }).status === 412;
		if ((e as { code?: string }).code === "NETWORK_ERROR") {
			try {
				const current = await ruleApi.bundle(resourceKey);
				if (JSON.stringify(current.payload) === JSON.stringify(sent)) {
					applyBundle(current);
					ElMessage.success("已确认草稿保存成功");
					return true;
				}
			} catch {
				/* preserve local draft until commit can be confirmed */
			}
		}
		return false;
	} finally {
		saving.value = false;
	}
}
async function publish() {
	if (!bundle.value || busy.value) return;
	if (dirty.value && !(await save())) return;
	busy.value = true;
	publishing.value = true;
	const requestKey = uid(),
		key = bundle.value.resourceKey;
	try {
		const current = await ruleApi.bundle(key);
		if (current.generation !== bundle.value.generation) {
			editError.value = "服务器已有新修订，请核对后发布。";
			conflict.value = true;
			return;
		}
		bundle.value = current;
		operation.value = { requestKey, resourceKey: key, state: "UNKNOWN" };
		reportsVisible.value = true;
		operation.value = await ruleApi.publish(current, requestKey);
		await poll();
	} catch (e) {
		editError.value = failure(e);
		if (operation.value?.state === "UNKNOWN") schedulePoll();
	} finally {
		busy.value = false;
		publishing.value = false;
	}
}
function schedulePoll() {
	clearTimeout(pollTimer);
	if (!disposed) pollTimer = setTimeout(() => void poll(), 1000);
}
async function poll() {
	if (!operation.value || disposed) return;
	const key = operation.value.requestKey;
	try {
		const result = await ruleApi.operation(key);
		if (operation.value?.requestKey !== key) return;
		operation.value = result;
		if (result.state === "PENDING") {
			schedulePoll();
			return;
		}
		const current = await ruleApi.bundle(result.resourceKey);
		if (bundle.value?.resourceKey === result.resourceKey) {
			if (!dirty.value) applyBundle(current);
			else {
				bundle.value.reports = current.reports;
				bundle.value.publications = current.publications;
			}
		}
		await loadList();
		catalog.value = await ruleApi.catalog();
		if (result.state === "PUBLISHED") ElMessage.success(`已发布 r${result.releaseRevision}`);
	} catch (e) {
		editError.value = `${failure(e)}；可使用“继续查询”获取同一请求回执。`;
	}
}
function resumePolling() {
	void poll();
}
async function more(command: string) {
	if (!bundle.value) return;
	if (command === "reports") {
		reportsVisible.value = true;
		return;
	}
	if (command === "raw") {
		if (rawMode.value) {
			const next = parseRaw(rawText.value);
			if (!isRulePayload(next)) {
				ElMessage.info("当前结构需继续使用原文编辑，内容仍可保存。");
				return;
			}
			rule.value = clone(next);
			rawMode.value = false;
		} else {
			rawText.value = JSON.stringify(rule.value, null, 2);
			rawMode.value = true;
		}
		return;
	}
	try {
		await ElMessageBox.confirm(
			command === "discard" ? "恢复最近发布的定义？案例和依据的独立修订仍会保留。" : "删除此未发布资源？",
			"确认操作",
			{ confirmButtonText: "确认", cancelButtonText: "取消" }
		);
	} catch {
		return;
	}
	busy.value = true;
	try {
		if (command === "discard") {
			await ruleApi.discard(bundle.value.resourceKey, bundle.value.generation);
			await loadBundle(bundle.value.resourceKey);
		} else {
			await ruleApi.remove(bundle.value.resourceKey, bundle.value.generation);
			bundle.value = undefined;
			rule.value = undefined;
		}
		await Promise.all([loadList(), loadCounts()]);
		if (!bundle.value && resources.value[0]) await loadBundle(resources.value[0].resourceKey);
	} catch (e) {
		editError.value = failure(e);
	} finally {
		busy.value = false;
	}
}
function preview() {
	showJson("当前定义预览", payload.value);
}
function showJson(title: string, value: unknown) {
	jsonTitle.value = title;
	jsonText.value = JSON.stringify(value, null, 2);
	jsonVisible.value = true;
}
async function showConflict() {
	if (bundle.value)
		try {
			showJson("服务器当前内容（本地修改保留）", (await ruleApi.bundle(bundle.value.resourceKey)).payload);
		} catch (e) {
			ElMessage.error(failure(e));
		}
}
function openEvidence(item?: Evidence) {
	evidenceItem.value = item;
	evidenceRawMode.value =
		!!item &&
		(!item.payload ||
			typeof item.payload !== "object" ||
			![item.payload.title, item.payload.source, item.payload.content].every(v => typeof v === "string"));
	evidenceRawText.value = JSON.stringify(item?.payload ?? {}, null, 2);
	Object.assign(evidenceDraft, {
		title: !evidenceRawMode.value ? (item?.payload?.title ?? "") : "",
		source: !evidenceRawMode.value ? (item?.payload?.source ?? "") : "",
		content: !evidenceRawMode.value ? (item?.payload?.content ?? "") : ""
	});
	evidenceVisible.value = true;
}
async function reloadEvidenceAndCases() {
	if (!bundle.value) return;
	const current = await ruleApi.bundle(bundle.value.resourceKey);
	if (dirty.value) {
		bundle.value.cases = current.cases;
		bundle.value.evidence = current.evidence;
		bundle.value.reports = current.reports;
	} else applyBundle(current);
	await loadList();
}
async function saveEvidence() {
	if (!bundle.value) return;
	busy.value = true;
	try {
		await ruleApi.saveEvidence(
			bundle.value.resourceKey,
			evidenceRawMode.value ? parseRaw(evidenceRawText.value) : { ...evidenceItem.value?.payload, ...clone(evidenceDraft) },
			evidenceItem.value
		);
		evidenceVisible.value = false;
		await reloadEvidenceAndCases();
	} catch (e) {
		ElMessage.error(failure(e));
	} finally {
		busy.value = false;
	}
}
function openCase(item?: RuleCase) {
	if (!rule.value) return;
	caseItem.value = item;
	const value = item?.payload;
	caseRawMode.value = !!item && !isCasePayload(value);
	caseRawText.value = JSON.stringify(value ?? null, null, 2);
	caseDraft.value = isCasePayload(value) ? clone(value) : blankCase(rule.value, capabilities.value?.subject ?? "");
	for (const input of rule.value.common.inputs)
		observationText[input.inputKey] = JSON.stringify(caseDraft.value.observations.inputBindings[input.inputKey] ?? "", null, 2);
	caseVisible.value = true;
}
const caseResults = computed(() => {
	if (!rule.value) return [];
	const config = rule.value.categoryConfig;
	if (rule.value.category === "Constraint")
		return [
			{ value: "SATISFIED", label: "满足" },
			{ value: "VIOLATED", label: "违反" }
		];
	if (rule.value.category === "Eligibility")
		return [
			{ value: "ELIGIBLE", label: "具备资格" },
			{ value: "NOT_ELIGIBLE", label: "不具备资格" }
		];
	return [
		...(rule.value.category === "Decision" ? (config.conclusions ?? []) : (config.customCategories ?? [])).map(r => ({
			value: r.conclusionKey ?? r.categoryKey ?? "",
			label: `${r.name} · ${r.code}`
		})),
		...(rule.value.category === "Classification" ? [{ value: "UNCLASSIFIED", label: "未分类" }] : [])
	];
});
const coverageTargets = computed(() => {
	const c = rule.value?.categoryConfig;
	if (!c) return [];
	return [
		...(c.steps ?? []).map((step, index) => ({
			key: step.stepId,
			kind: "STEP",
			label: `${index + 1}. ${step.name || "未命名分支"}`
		})),
		...(
			[
				["assertion", "ASSERTION", "业务断言"],
				["precondition", "PRECONDITION", "适用前提"],
				["admission", "ADMISSION", "准入条件"]
			] as const
		).flatMap(([key, kind, label]) => (c[key]?.nodeId ? [{ key: c[key]!.nodeId, kind, label }] : [])),
		...(c.exclusions ?? []).map((e, index) => ({ key: e.nodeId, kind: "EXCLUSION", label: `排除条件 ${index + 1}` }))
	];
});
const evidenceVersions = computed(() =>
	(bundle.value?.evidence ?? []).flatMap(e =>
		e.versions.map(version => ({
			key: `${e.evidenceKey}:${version.revision}`,
			label: `${(version.payload as { title?: string })?.title || "未命名依据"} · v${version.revision}`
		}))
	)
);
function setCoverage(values: string[]) {
	if (caseDraft.value)
		caseDraft.value.coverageTargets = values.map(key => ({
			targetKey: key,
			kind: coverageTargets.value.find(c => c.key === key)?.kind ?? "STEP"
		}));
}
function setCaseEvidence(values: string[]) {
	if (caseDraft.value)
		caseDraft.value.evidenceRefs = values.map(v => {
			const [evidenceKey, revision] = v.split(":");
			return { evidenceKey: evidenceKey!, evidenceRevision: Number(revision) };
		});
}
async function saveCase() {
	if (!bundle.value || !caseDraft.value || !rule.value) return;
	busy.value = true;
	try {
		if (caseRawMode.value) {
			await ruleApi.saveCase(bundle.value.resourceKey, parseRaw(caseRawText.value), caseItem.value);
			caseVisible.value = false;
			await reloadEvidenceAndCases();
			return;
		}
		const saved = clone(caseDraft.value);
		for (const input of rule.value.common.inputs)
			saved.observations.inputBindings[input.inputKey] = parseRaw(observationText[input.inputKey] ?? "");
		if (saved.expected.judgmentStatus !== "DETERMINED" || saved.expected.applicability !== "APPLICABLE")
			delete saved.expected.outcome;
		if (saved.kind === "INPUT_VALIDATION") delete saved.expected.outcome;
		if (
			Array.isArray(saved.expected.outcome) &&
			saved.expected.outcome.length === 1 &&
			saved.expected.outcome[0] === "UNCLASSIFIED"
		)
			saved.expected.outcome = "UNCLASSIFIED";
		await ruleApi.saveCase(bundle.value.resourceKey, saved, caseItem.value);
		caseVisible.value = false;
		await reloadEvidenceAndCases();
	} catch (e) {
		ElMessage.error(failure(e));
	} finally {
		busy.value = false;
	}
}
function reviewState(item: RuleCase) {
	const review = [...item.reviews]
		.reverse()
		.find(r => r.subject === item.payload?.reviewerKey && r.targetVersion === item.reviewToken && r.verdict !== "NOTE");
	return review ? (review.verdict === "CONFIRMED" ? "已签认" : "已否决") : "待签认";
}
function openReview(item?: RuleCase) {
	reviewItem.value = item;
	reviewComment.value = "";
	reviewVisible.value = true;
}
async function submitReview(verdict: string) {
	if (!bundle.value || !capabilities.value?.canReview || !capabilities.value.storageAvailable || dirty.value) return;
	busy.value = true;
	try {
		await ruleApi.review(
			bundle.value.resourceKey,
			reviewItem.value?.reviewToken || bundle.value.reviewToken,
			verdict,
			reviewComment.value,
			reviewItem.value?.caseKey
		);
		reviewVisible.value = false;
		await reloadEvidenceAndCases();
	} catch (e) {
		ElMessage.error(failure(e));
	} finally {
		busy.value = false;
	}
}
async function toggleCase(item: RuleCase) {
	if (!bundle.value) return;
	let reason = "";
	if (item.selected) {
		try {
			const result = await ElMessageBox.prompt("归档保留历史签认，请填写退出本次候选的原因。", "归档案例", {
				confirmButtonText: "归档",
				cancelButtonText: "取消"
			});
			reason = result.value;
		} catch {
			return;
		}
	}
	busy.value = true;
	try {
		await ruleApi.selectCase(bundle.value.resourceKey, item, !item.selected, reason);
		caseVisible.value = false;
		await reloadEvidenceAndCases();
	} catch (e) {
		ElMessage.error(failure(e));
	} finally {
		busy.value = false;
	}
}
function locateIssue(issue: Issue) {
	reportsVisible.value = false;
	if (issue.jsonPointer.startsWith("/cases")) tab.value = "cases";
	else if (issue.jsonPointer.startsWith("/common/inputs")) tab.value = "inputs";
	else if (issue.jsonPointer.startsWith("/common")) tab.value = "parameters";
	else if (issue.jsonPointer.startsWith("/categoryConfig")) tab.value = "logic";
	else tab.value = "basic";
	ElMessage.info(`${issue.message}（${issue.jsonPointer}）`);
}
function beforeUnload(event: BeforeUnloadEvent) {
	if (dirty.value) {
		event.preventDefault();
		event.returnValue = "";
	}
}
function scheduleList(delay = 0) {
	clearTimeout(searchTimer);
	++listSequence;
	listLoading.value = true;
	directoryList.value?.scrollTo({ top: 0 });
	searchTimer = setTimeout(() => void loadList(), delay);
}
watch(
	[() => filters.q.trim(), () => filters.category],
	(values, previous) => {
		offset.value = 0;
		const queryOnly = values[0] !== previous[0] && values[1] === previous[1];
		scheduleList(queryOnly ? 250 : 0);
	},
	{ flush: "sync" }
);
watch(offset, () => scheduleList(), { flush: "sync" });
onBeforeRouteLeave(async () => await allowedToLeave());
const reportLink = useRoute();
onMounted(async () => {
	if (reportLink?.query?.kind === "RULESET") kind.value = "RULESET";
	await refresh();
	if (typeof reportLink?.query?.resource === "string" && !fatalError.value) await selectResource(reportLink.query.resource);
	window.addEventListener("beforeunload", beforeUnload);
});
onBeforeUnmount(() => {
	disposed = true;
	++listSequence;
	++selectionSequence;
	clearTimeout(searchTimer);
	clearTimeout(pollTimer);
	window.removeEventListener("beforeunload", beforeUnload);
});
</script>

<style src="./rule-modeling.css"></style>
