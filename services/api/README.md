# 硕元本体平台 API

Spring Boot 服务和 Maven 构件均为 `yuan-ontology-api`。部署时使用 `YUAN_ONTOLOGY_*` 环境变量，原有 `XIYUAN_*` 配置仍可使用。

## 独立状态流转

`/api/v1/event-model/flows` 提供方案目录、只读试跑、修订发布和独立活动登记。方案与台账随当前工作空间的 `.event-model-store` 提交，独立活动没有对象或事实写入。示例默认读取仓库的 [flow-examples](../../ontology/model-packages/flow-examples/)，部署时可用 `YUAN_ONTOLOGY_FLOW_EXAMPLES` 指定目录。接口、版本控制和复核方式见[事件与状态说明](../../tools/event-modeling/README.md)。

## 模型包与图谱

创建独立的空白 JSON 工作空间时，将 `YUAN_ONTOLOGY_WORKSPACE_DIR` 指向新的目录，并设 `YUAN_ONTOLOGY_WORKSPACE_EMPTY=true`。该选项只在目录尚未初始化时生效。已有提交链照常加载。未开启时保留原有的示例初始化行为。

| 接口 | 用途 |
| --- | --- |
| `GET /api/v1/object-model/graph` | 获取对象、关系、模型包显示信息、工作空间视图及版本 |
| `POST /api/v1/object-model/package/preview` | 只读检查，返回领域绑定、增改清单、移除项 `removals`、警告和 `previewToken` |
| `PUT /api/v1/object-model/package` | 原样提交预览的模型包，使用 `If-Match` 传入预览令牌。有移除项且已核准时传入 `X-Confirm-Removals: true`。版本冲突时重新预览 |
| `GET /api/v1/object-model/package?id=…` | 导出单个包。省略 id 时仅导出工作空间直属定义 |
| `PUT /api/v1/object-model/presentation` | 传入 `packageId`、`views` 和 `objectOverrides`，使用 `If-Match` 传入图谱的 `modelVersion`。图谱刷新后读取新版本 |

视图的 `emphasis.branches` 保存直接关系，`emphasis.inheritedBranches` 保存按子类型展示的继承关系。两者均使用 `sourceId`、`relationId`、`targetId`，显示的两端都须在 `objectIds` 中。继承关系沿用原关系标识，只替换继承到当前子类型的端点。保存主线不会创建关系定义。

模型包只包含类型及其显示信息。发布时按包标识隔离更新，定义在工作空间内共享标识空间，属性标识按所属元素检查。领域绑定到术语目录。模型由工作空间提交链持久化，术语目录另行存储。运行期发布失败会回滚本次目录新增，两个文件存储之间没有跨进程崩溃事务。

同包发布必须保留已有对象和关系。对属性、分类、关系目标和显示配置等成员的移除，预览按 `kind`、`ownerId`、`id` 和 `name` 列出。未确认时返回 `409 PACKAGE_REMOVAL_CONFIRMATION_REQUIRED`。仅省略整个顶层 `appearance` 或 `views` 会沿用相应旧配置。移除清单不覆盖同标识内所有字段的修改。

新增关系缺省出向 `0..N`、入向 `0..1`，分别限制不同对端的数量。普通关系每对有向端点最多一条。启用 `recordSchema` 后 `recordPolicy.maxRecordsPerPair` 缺省为 `N`。

参见[模型包示例](../../ontology/model-packages/graph-examples/README.md)和 `GraphPackageIntegrationTests`。

对象和关系记录的日期时间（DateTime）、引用（Reference）配置和旧类型兼容说明见[属性类型说明](ATTRIBUTE_TYPES.md)。

对象类型的主领域来自术语管理。领域维护使用 `/api/v1/workspaces/{workspaceId}/terminology/domains`。旧 `/api/v1/domains` 仅保留查询，写方法返回 `409 DOMAIN_MANAGED_BY_TERMINOLOGY`。术语、对象和模型包的显式领域绑定仍受删除保护。

关系定义、关系记录不设所属领域。旧版模型包中的关系 `domainId` 会在预览中提示并忽略，旧的 `crossDomainDeclared` 也不再参与保存和校验。图谱的每个关系分支通过 `branches[].targetType` 与 `branches[].crossDomain` 表示目标及跨域情况，按当前两端主领域计算。修改对象主领域不会生成关系修订。读取旧工作空间时仅归一化当前定义和记录，下一次相应模块提交时写入新格式。旧提交、修订快照和操作流水保持原样。升级前按[工作空间备份说明](../workspace-data/README.md)保留完整目录。

## 实例分类维度

`terms[].linkedTypeRef` 可选，存放已有对象类型的标识。通过 `configure` 提交完整目录，清除字段可解除关联。每个分类项最多指定一个所属类型，新增或改选时可选任一直接适用类型或其子类型。共用目录保留多个适用对象。`configure-and-bind` 在同一次版本检查中提交 `dimension` 和顶层 `objectTypeRefs`，保留现有归属、分支和逐级继承的校验。范围不兼容时关联暂停。导入导出保留该标识，模型删除检查包含暂停中的引用。

`GET /api/v1/facts/object-types` 与分类写入结果返回 `classificationNodeStats`。每项按 `dimensionId`、`termId` 定位，`owner` 取本项或最近上级的已有类型关联。`total` 汇总生效范围内的归属，`count` 只计入建档类型为目标或其下级的实例，`examples` 最多包含四个匹配的实例标识。多选分支按实例去重，不统计已解绑类型。该结果不写入模型或交换文件。

关联项可通过 `terms[].requirements` 提交专属规则数组，每条为 `{"kind":"attribute","ref":"属性标识"}` 或 `{"kind":"relation","ref":"出向关系标识"}`。标识必须在所属类型上有效，重复项、无效引用和未关联分类项的规则会被拒绝。规则随目录导入导出，校验结果按当前事实重算。`classificationNodeStats[].missingRules` 将缺项实例标识映射到规则数组的零基下标。规则只提示缺项，不改变建档类型、分类归属或写入约束。

同一请求内，相同实例的同一种属性或出向关系只检查一次，命中的分类项分别复用结果。结果不跨请求保存，补齐资料后会重新判断。

分类目录、适用类型和实例归属使用事实集合的版本。写入 `POST /api/v1/facts/classifications` 时携带建模角色和当前事实 `If-Match`。建模包中的 `categoryIds` 独立管理。

- `{"op":"bindings","id":"dimension","objectTypeRefs":["a","b"]}` 一次更新整个维度的直接关联。也可用 `{"op":"link","objectTypeRef":"a","ids":["dimension"],"linked":false}` 仅解绑指定类型，传入 `true` 追加关联。子类型使用 `{"op":"inherit","objectTypeRef":"child","ids":["dimension"],"linked":true}` 逐级启用直接父类型已生效的维度，传入 `false` 可取消。一次提交中的多个维度全部成功才生效。
- `GET /api/v1/facts/object-types` 和拓扑导出的 `classificationDimensions` 每个维度仅一份。`objectTypeRefs` 为直接关联类型，缺省时兼容原有的 `objectTypeRef` 和 `linked`。显式继承使用 `inheritedTypeRefs`，已解绑但仍保留归属的类型使用 `detachedTypeRefs`。每条继承路径以最近的直接关联为起点，解绑只检查该路径的依赖。`terms` 记录分类项及上级，分类项可用 `description` 填写多行说明，留空时省略该字段。`links` 记录实例键与分类项标识数组。新建或修改实例的 `classifications` 按维度提交，省略保留，空数组清空。
- `GET /api/v1/facts/instances` 可组合 `type`、`includeSubtypes`、`dimensionId` 和 `termId`。对可筛选维度使用 `termId=:missing` 仅返回适用且尚未填写的实例。选择上级项包含下级，分页前按实例标识去重。
- 先迁移或清空本级归属，再从最下层逐级取消继承。来源维度有下游继承时不能撤下。原有本级移除操作可保留归属并恢复。切换为单选或仅末级时，冲突会拒绝整次修改。
- 对已关联或继承的维度提交 `{"op":"restrict","id":"dimension","objectTypeRef":"child","roots":["branch"]}`。分支根按分类项标识引用，包含自身和所有后代。多个分支取并集。传入 `roots: []` 恢复默认范围，来源类型使用整棵目录，子类型沿用直接父类型的有效范围。越界的子级配置和已有归属必须先处理。分支与单选、仅末级规则在所有约束模式下都生效。
- 拓扑交换用 `classificationDimensions[].branchRootsByType` 保存各类型显式选定的分支。导入旧文件时，同标识目录保留已有范围。与已有分支配置冲突时须先通过类型设置调整。导入文件的归属统一放在 `classificationDimensions[].links`，键为文件内 `instanceKey`，值为分类项标识数组。单条接口的 `instances[].classifications` 在批量文件中会被忽略，返回 `CLASSIFICATIONS_IGNORED` 和涉及实例数 `ignoredClassificationCount`。实际关联数 `classificationLinkCount` 按本次成功写入的实例、维度、分类项三元组计数。

## 正式活动与事件

先在事件建模中发布事件类型，再在状态机中为同一主体的单值枚举配置初态、终态和转换。事件转换绑定固定发布修订。需要累计的转换选择数值字段 `quantityField`，按本次累计后低于目标（`BELOW_TARGET`）或达到目标（`TARGET_REACHED`）分流。两条路径须引用同一事件修订和增量字段。连续分次上报需声明中间态自环。无累计的事件或操作请求使用 `NONE`。发布本身不会改变实例。

以下写入使用 `X-Xiyuan-Role: MODELER` 和当前事实版本 `If-Match`。操作者由服务端身份确定。

| 接口 | 用途 |
| --- | --- |
| `POST /api/v1/facts/activities` | 提交 `activityId, instanceId, goal, machineKey, machineRevision, occurredAt`，可选 `participantIds`。有累计条件时须填正数 `target`。主体状态须为空或等于初态。 |
| `POST /api/v1/facts/activities/{activityId}/events` | 提交 `source, eventId, occurredAt, triggerCode, payload`。来源须与固定事件修订一致。操作请求使用 `triggerKind=REQUEST, source=REQUEST` 和空载荷。时间带时区，按发生时间非递减登记。 |
| `GET /api/v1/facts/activities?instanceId=…` | 按主体或参与方查活动，省略筛选可查全量。 |
| `GET /api/v1/facts/activities/{activityId}` | 返回进度、初态及 `steps`。每步记录发生与登记时间、触发来源、标识、载荷、路径、状态前后值和操作者。 |

同一工作空间按来源和事件标识去重。原请求重试返回当前活动和 `duplicate=true`，不提升事实版本。同键不同内容或跨活动复用返回 409。超量、缺字段和非法路径拒绝整次提交。绑定后同一主体属性由该活动独占，含终态。未结束活动阻止删除主体、删除参与方、清空或覆盖事实。活动历史保存在事实权威文件，拓扑导出仅交换实例、关系及分类，迁移历史应备份整个工作空间。

## 类型继承与普通关系

支持 `isAbstract`、单一 `parentTypeId`（最多 8 层）及 `lifecycle`。抽象类型不能实例化，子类型继承属性、业务标识和普通关系；只读 `effective` 返回有效定义及来源。继承族业务标识唯一、循环/属性冲突保护、删除预览、实例查询 `includeSubtypes` 继续有效。

专用关系角色能力已删除：不再提供角色定义、策略、角色基数、互斥组、实例角色录入或角色名称解析。对象/关系写请求携带 `relationRoles`、`rolePolicy`、`roleId`、`roleName` 时返回 `400 FIELD_REMOVED`；事实写请求返回 `400 OF_FIELD_REMOVED`，失败不写数据。

## 工作空间实例约束模式

[实例关系弱约束说明](../../../本体平台需求及设计资料/本体平台SDD开发/01_需求规格/对象事实/02_实例关系弱约束增量说明.md) 包含各项校验及操作示例。

- GET `/api/v1/facts/object-types` 返回 `constraintMode`。PUT `/api/v1/facts/constraint-mode` 提交 `{"mode":"RELAXED"}`。可选 `STRICT`、`RELAXED`（默认）和 `EXPLORE`。模式存于事实元数据，写入时需 MODELER 和事实 If-Match。
- 实例编辑、记录写入与追加导入返回 `warnings`。允许偏离时仍写入待复核标记。原子追加批次遇到硬错误仍整体拒绝。覆盖恢复沿用独立通道，完成后请运行一致性检查。
- 模型外关系在 `relationOps` 的 add 操作、关系记录创建或拓扑关系中提供 `customName`，首次创建省略 `relationTypeRef`，可填 `sourceRef` 和 `note`。同名类型共享稳定标识，导入导出同时保留名称及生成标识。普通关联以有向端点和类型去重。关系组返回 `modelStatus`，可为 STANDARD、DEVIATION 或 CUSTOM。
- POST `/api/v1/facts/relation-records/{id}/promote` 提供目标 `relationTypeRef`，按需附带记录属性和引用。目标必须存在并匹配两端类型，原记录 ID 保留。需要 MODELER 和事实 If-Match。新建正式定义仍走对象建模的关系创建接口。

## 关系属性与关系记录

关系类型可通过 `recordSchema.attributes` 定义关系属性，并通过 `recordPolicy.maxRecordsPerPair` 配置同一对实例允许的记录数。记录不作为普通业务对象类型或画布节点；每条记录具有 `RELI-*` 稳定标识，属性值按属性稳定 ID 保存。相同关系类型、相同有向源实例和目标实例的记录聚合为一条画布线；任一条件不同均分别显示。双端基数与对象 Reference 按不同对端对象计数。普通关系保持原单条连线行为，启用记录结构后支持多记录。

在对象建模画布点击关系，进入“关系属性”定义字段，并设置同一关系下相同两个对象之间允许的记录数；实例画布点击关系线管理关系记录。支持标量、枚举、多值、空值、只读以及指向普通对象实例的 Reference，引用写入 `referenceLinks`。记录创建、更新、删除写入事实事务及操作流水；创建支持 `Idempotency-Key`，写入须提供事实集合 `If-Match`。模型变更触及硬约束时阻止保存。宽松和探索模式允许关系端点、数量和完整性偏差，变更后运行一致性检查。

接口包括 `POST /api/v1/facts/relation-records`、`GET/PATCH/DELETE /api/v1/facts/relation-records/{id}`、`GET /api/v1/facts/relation-records/{id}/history`、`GET /api/v1/facts/relation-groups/{id}/records`。`GET /api/v1/facts/export` 导出 2.0 拓扑，保留记录、属性、引用及实例和记录标识；`POST /api/v1/facts/import` 追加导入并校验，`PUT /api/v1/facts/import` 原子覆盖全部实例和关系、保留有效稳定 ID、跳过模型及业务规则校验并仍要求 `If-Match`。图查询 `relationFilters` 对同一条记录匹配全部条件，路径按关系组去重。时间条件由调用方明确提供，平台不自动推断当前有效性。

旧版 `properties` 字段及专用关系角色保持移除，历史字段不会自动启用或迁移；原始模型导出保留归档内容。记录级规则执行、有效期重叠自动约束、RDF/Neo4j 交换及权限细化尚未接入；记录变更前后留痕覆盖新记录专用写接口。详见 OpenAPI 及 `RelationRecordsIntegrationTests`。

String属性支持`textFormat=singleline/multiline`和`displayAsName`。文本格式只改变输入方式，正文仍作为纯文本存储；每个有效类型含继承成员最多配置一个单值文本作为完整业务名称来源，摘要查询据此提供只读`fullName`。原件位置只保存URI，没有新增上传或OCR。

实例顶层固定字段`displayName`是平台展示名称，独立于`propertyValues`、业务标识及完整名称。新建和拓扑导入必填非空字符串，最多80个字符，首尾空白会去除；PATCH可单独修改，省略则保留。名称由数据提供，平台不内置公司简称或资料缩写规则。列表、画布、引用、详情统一返回该字段，搜索同时匹配展示名称和完整名称；历史缺字段的只读查询暂回退原名称，一致性检查会提示补齐。格式见[实例JSON Schema](src/main/resources/schemas/instance-topology.schema.json)，以及OpenAPI的`FactCreate`、`TopologyInstance`、`FactPatch`。

整体保存对象属性时，按属性稳定ID合并现有定义，保留请求中未携带的扩展元数据；`logicalType`、`businessRequirement`和`valueFormat`支持保存往返。引用属性名称可独立于关系动词配置，改名不修改对应关系及其方向，继承成员同步采用父类型中的名称。`TypeInheritanceIntegrationTests`覆盖该保存及继承行为。

2026-12-07对象模型重建时，按用户要求清空旧64个实例、142条关系及旧实例操作记录，移除旧实例JSON包，不备份、不迁移为当前关系。当前只保留对象类型模型，实例与规则处理后续另行建设。

## 平台 API 文档与在线调试

已接入 `springdoc-openapi 3.2.1` / Swagger UI。前端菜单 **API 文档**（`http://127.0.0.1:5174/api-docs`）内可查看，或直接打开 `http://127.0.0.1:8080/swagger-ui/index.html`。页面右上角可选择全部接口或单个模块，展开接口查看中文说明、参数、请求 Schema、示例和响应格式，点击 **Try it out → Execute** 调用当前服务。

| 分组 | 模块 | OpenAPI JSON |
| --- | --- | --- |
| `00-all` | 全部模块 | `/v3/api-docs/00-all` |
| `01-modeling` | 对象、属性、关系、模型领域与画布 | `/v3/api-docs/01-modeling` |
| `02-rules` | 规则与规则集 | `/v3/api-docs/02-rules` |
| `03-events` | 事件、状态机与联调沙盘 | `/v3/api-docs/03-events` |
| `04-terminology` | 术语、词表与术语领域 | `/v3/api-docs/04-terminology` |
| `05-integrations` | API 与 MCP 服务接入 | `/v3/api-docs/05-integrations` |
| `06-functions` | 函数草稿、候选与用例 | `/v3/api-docs/06-functions` |
| `07-facts` | 对象实例、事实图与导入 | `/v3/api-docs/07-facts` |
| `08-scenarios` | 场景定义、发布与试运行 | `/v3/api-docs/08-scenarios` |

调用前先选择工作空间，默认 `ENV-OM-001`。推荐顺序：创建模型领域 → 创建对象与属性 → 定义关系 → 创建或导入实例。示例中的资源 ID、签认令牌和发布令牌需要替换为实际查询结果。空工作空间不会因为打开文档而填入业务数据。

- `If-Match` 的版本来源在各接口中单独说明：对象/关系用各自 `revision`，画布用 `layoutRevision`，实例用事实集合 `revision`，术语用目录 `revision`，规则用 `generation`，事件和函数用对应资源 `revision`，场景用 `generation`；案例、依据和沙盘有各自版本。
- `Idempotency-Key` 每个新业务请求生成一个新值，网络重试复用原值。规则发布返回 `202` 后须查询回执；事件发布、实例导入和外部调试返回 `200` 时仍需检查 `data.state` / `data.result` / `data.outcome`。
- 对象事实写接口还要求 `X-Xiyuan-Role: MODELER`，Swagger 已显示该必填请求头；此约定与 JWT 身份校验是不同层面的检查。
- 默认开发模式沿用当前权限约定；`oidc` 模式通过 Swagger 的 **Authorize** 填入 Bearer 访问令牌。文档资源可查看，业务接口继续要求有效 JWT 及原有模块权限。
- 函数执行与发布接口当前返回 `501`，事件沙盘仅操作合成数据。这些能力边界在接口说明中明确标注。

接口路径和参数由实际 MVC 路由生成；`src/main/resources/openapi/catalog.json` 补充动态 JSON 的业务结构和调用说明，键为 `Controller.方法.HTTP方法`。新增或调整接口时同步更新目录；`ApiDocumentationTests` 核对实时路由覆盖、Schema 引用、分组及示例调用，`ApiDocumentationOidcTests` 核对登录模式访问。

文档由当前服务提供，相对服务地址 `/` 同时支持后端直连和前端同源代理。部署前端时，除 `/api` 外须转发 `/swagger-ui*` 与 `/v3/api-docs*` 至后端。可通过 Spring 配置 `springdoc.swagger-ui.enabled=false`、`springdoc.api-docs.enabled=false` 关闭文档。

`eventmodel` 提供定义草稿、案例签认、发布快照和独立联调沙盘，接口前缀 `/api/v1/event-model`。正式活动通过对象事实接口运行，沙盘不写入对象事实。详见[事件与状态说明](../../tools/event-modeling/README.md)。

独立活动通过 `/api/v1/event-model/flows` 管理。通用定义支持活动字段、声明式计算、组合条件和固定修订的决策规则。试算、预演、登记共享判定逻辑。提交前校验版本和预演凭据。可先收件再按原文处理。格式与覆盖要求见[通用流转示例](../../ontology/model-packages/flow-examples/README.md)。

当前对象建模使用可替换的存储接口与 JSON 适配器，实际数据位于后端平级的 [workspace-data](../workspace-data/README.md)。存储契约、配置、事务恢复和迁移步骤见 [STORAGE.md](./STORAGE.md)。

此目录从 [Spring Initializr](https://start.spring.io/) 下载并适配，当前包含对象建模 `modeling`、服务接入 `integration` 和对象事实 `objectfact` 业务模块。术语、规则及审批治理能力按各自后续增量推进。

对象实例建模端点统一位于 `/api/v1/facts`，包含 `/object-types`、`/instances`、`/instances/{id}/references`、`/graph`、`/export`、`/import`、`/check`、`/data`、`/batches`。写操作携带 `X-Xiyuan-Role: MODELER`；缺省为查看者。PATCH/DELETE 实例以及清除、覆盖数据必须携带从查询取得的 `If-Match` 修订号。失败为统一错误信封，追加导入校验拒绝为 HTTP 200 + `data.result=REJECTED`，结构非法为 400，单实例校验失败为 422，引用保护/并发冲突为 409。

对象模型通过 `GET /api/v1/object-model/export` 导出完整 JSON，`PUT /api/v1/object-model/import` 按文件中的 `objects[]`、`relations[]` 原子替换全部对象、属性和关系定义。覆盖入口需用导出 `meta.modelVersion` 作为 `If-Match`，检查受支持的属性类型、日期时间策略、字段引用配置及在用引用保护，不执行完整的类型引用、字段组合、继承或基数规则校验；平台仍维护存储所需的元素 ID 与布局索引一致性。领域目录由术语模块管理，模型包中的领域 ID 作为引用保留，不会在该接口中创建或替换领域。元素历史和审计流水追加保留，布局坐标从包中的对象 `graph` 恢复。

实例工作台通过 `GET /api/v1/facts/graph/index` 获取同一版本下全部节点摘要与有向关系组。该接口返回组标识、端点、关系类型、记录标识和条数，省略记录属性预览。每组的原始记录仍按需分页读取。工作台用修订号校验目录与拓扑的一致性。

`GET /api/v1/facts/graph` 支持 `types`、`domains`、`q`、`mark`、`focus`、`hops`、`limit`；`q`（业务标识 / 名称）与 `mark`（一致性标记）和实例查询共用筛选逻辑。筛选发生在节点数量截断之前，返回 `total` 为匹配节点数，边仅保留两端都在返回节点内的关系。

`POST /api/v1/facts/graph/query` 提供独立的只读图查询，查看者可以调用，不要求写入角色或 `If-Match`，不产生事实修订或操作流水。请求和结果的完整 Schema 已加入 Swagger。旧 GET 图接口的筛选、0～3跳和截断语义继续保留。

| 字段 | 含义 |
| --- | --- |
| `mode` | `NEIGHBORS`邻居、`REACHABLE`可达节点、`PATHS`简单路径、`SHORTEST_PATH`一条边数最短的简单路径；默认`REACHABLE` |
| `source` / `target` | 稳定实例ID；路径和最短路径模式必须提供`target`，不存在返回404 |
| `direction` / `relationTypes` | `OUT`、`IN`、`BOTH`，默认出向；关系类型ID白名单，空集合表示不限 |
| `resultTypes` | 仅筛选路径终点，不排除路径经过的中间类型；精确匹配类型ID，不自动展开继承 |
| `pattern` | 步骤数组，每步声明`relationTypes`、`direction`、到达节点的`nodeTypes`；循环重复整个模式，只有完整模式边界可以成为结果 |
| `nodeFilters` | 属性条件数组：`nodeTypes`限定适用类型，`property`为业务属性名称，`operator`为`EQ/LT/LTE/GT/GTE/EXISTS`，其余算子还需标量`value`；条件按AND组合 |
| `minDepth` / `maxDepth` | 物理边数，默认1～6，最大32；邻居模式最大深度固定1；允许最小深度0，源等于目标时可以返回零长度路径 |
| `maxNodes` / `maxPaths` / `maxExpansions` | 返回节点上限1～500；PATHS路径上限1～100；检查邻接边预算1～100000；默认500/100/10000 |

查询按请求声明的属性条件处理日期、数值等信息，不识别特定行业字段。数值按十进制比较；字符串按字典序比较，日期范围需使用同格式的ISO日期。缺失、null及带`nullReason`的对象值不会当成0或空字符串参与比较。`nodeFilters`会应用于源节点和沿途所有适用类型；未指定`nodeTypes`时适用于全部节点。支持标量属性，不支持嵌套属性路径、脚本或自动业务推理。

例如，下面的通用请求将两个关系步骤作为一组，重复搜索最多4条边，并限制中间观测对象的日期。对象和关系标识、属性名称均由请求数据提供，调用时须替换为工作空间中的实际值。

```json
{
  "mode": "PATHS",
  "source": "INST-000001",
  "target": "INST-000005",
  "maxDepth": 4,
  "pattern": [
    {"relationTypes": ["REL-HAS"], "direction": "OUT", "nodeTypes": ["OBJ-OBSERVATION"]},
    {"relationTypes": ["REL-TO"], "direction": "OUT", "nodeTypes": ["OBJ-ENTITY"]}
  ],
  "nodeFilters": [
    {"nodeTypes": ["OBJ-OBSERVATION"], "property": "observedOn", "operator": "EQ", "value": "2024-12-31"}
  ]
}
```

响应包含`revision`、`modelVersion`、`nodes`、`edges`、`paths`及`found`。路径中的`nodeIds`和`relationIds`按经过顺序排列；不重复节点，避免循环导致无限搜索。邻居和可达查询为每个匹配终点返回一条见证路径，结果图是这些路径的并集，不是完整诱导子图，也不枚举平行边的全部变体。PATHS则按关系ID区分平行路径。`resultTypes`不匹配的中间节点仍在结果图中用于解释路径。

达到节点、路径或扩展预算时，返回`truncated=true`和`stopReason=MAX_NODES/MAX_PATHS/MAX_EXPANSIONS`。截断结果中的`found=false`不能证明不可达。最大深度是查询范围，范围内没有路径且没有预算截断时返回`truncated=false`。路径模式或最小深度要求保留不同到达路径时，搜索可能较快触及扩展预算，应优先缩小关系、类型和属性条件。

图核心位于`objectfact.graph`，`GraphQuery`、`GraphSnapshot`及`IndexedGraphQuery`不依赖Spring、Jackson或具体持久化。JSON适配器为每个事实修订缓存一个`FactReadSnapshot`，复用实例、关系、类型计数和入出边索引。详情、引用、列表、画布、流水及新图查询均按需复制返回项，不再每次深拷贝整个事实和流水；查询使用当前模型快照组装类型/领域信息，不仅按事实修订缓存展示元数据。

专项验证：`mvn -B -ntp "-Dtest=GraphQueryTests,FactStorageTests,ObjectFactIntegrationTests,FactModuleIsolationTests,ApiDocumentationTests" test`。所有测试均使用隔离数据。

事实存储采用 `.facts-store/current.json` 同时提交当前数据与只增流水，根目录 `object-facts.json`、`fact-batches.jsonl` 为查看副本；备份须包含 `.facts-store`。实例事实与模型定义隔离，模型通过公开 `ModelingReadFacade` 快照读取。详细实施契约与案例映射见 [PLAN-OF-001](../../../本体平台需求及设计资料/本体平台SDD开发/03_任务与实施/PLAN-OF-001_对象实例建模实施记录.md)。新增或修改后端代码后须重启进程。

对象事实专项验证可执行 `mvnw.cmd -B -ntp "-Dtest=ObjectFactIntegrationTests,FactStorageTests,FactModuleIsolationTests,ObjectFactHttpSmokeTests" test`。测试使用隔离工作空间与 `src/test/resources/fix-of-001/` 模型/拓扑，不修改开发工作空间。

## 技术基线

| 能力 | 版本/组件 | 当前用途 |
| --- | --- | --- |
| Java | 21 LTS | 与本机已安装 JDK 一致 |
| Spring Boot | 4.1.1，官方稳定发行版 | 启动、依赖管理、REST、配置与健康检查 |
| Spring Modulith | 2.1.1，Initializr 配套版本 | 模块边界及后续模块测试 |
| 构建 | Maven Wrapper 3.3.4 / Maven 3.9.16 | Windows、Linux、macOS 使用同一构建版本 |
| Web | Spring MVC、Bean Validation | REST API 和入参校验基础 |
| 安全 | Spring Security、OAuth2 Resource Server | OIDC/JWT 身份集成基础 |
| 数据访问 | jOOQ、PostgreSQL Driver | 显式启用 PostgreSQL 配置后使用 |
| 数据迁移 | Flyway、PostgreSQL 适配 | 已纳入依赖；按现有约定由部署显式执行 |
| 运维 | Actuator | 最小健康检查 |

依赖版本由 Spring Boot parent 与 Spring Modulith BOM 管理，详见 [pom.xml](./pom.xml)。不导入另一套前端工程，不内置用户表、租户表或演示业务。

## 快速开始

Windows PowerShell：

```powershell
Set-Location 'D:\code\本体平台\onlogoly-platform\services\api'
.\mvnw.cmd -B -ntp verify
.\mvnw.cmd spring-boot:run
```

Linux / macOS：

```bash
sh mvnw -B -ntp verify
sh mvnw spring-boot:run
```

默认监听 `127.0.0.1:8080`，无需安装数据库或配置身份平台即可启动基础工程。检查：

```powershell
curl.exe --fail http://127.0.0.1:8080/actuator/health
```

预期返回 `{"status":"UP"}`。当前 MVP 默认放行健康检查和 `/api/**`，无需登录；显式启用 `oidc` profile 后，业务 API 需要有效 JWT。前端位于 `../../apps/x-yuan-ontology-web/`，Vite 默认把 `/api` 代理至 `http://127.0.0.1:8080`。

API 服务和 MCP 服务的列表接口分别是 `/api/v1/integrations/api-services` 和 `/api/v1/integrations/mcp-servers`。当前未配置 Java 热更新；新增或修改后端代码后，需停止并重新执行 `spring-boot:run`，否则原进程不会加载新接口。未知 API 路径应返回 404，内部错误分派保留原始错误状态。

API 调试接口 `POST /api/v1/integrations/api-services/{id}/endpoints/{endpointId}/test` 支持可选的 `draft` 对象，临时使用其中的 `method`、`path`、`timeoutMs`、`contract` 等配置发送请求，适用于尚未保存的新 API 或编辑内容。临时调试只追加调用记录，不创建 API、不改变已保存的定义、修订号或其测试结果；省略 `draft` 时沿用已保存配置的连接测试行为。编辑与调试切换不触发保存，保存仍由用户明确点击完成。

## 配置与启用方式

| 配置 | 作用 |
| --- | --- |
| `application.properties` | 基础模式：关闭数据源自动创建、关闭自动迁移、仅暴露健康端点 |
| `application-postgres.properties` | `postgres` profile：读取数据库环境变量，启用 PostgreSQL/jOOQ |
| `application-oidc.properties` | `oidc` profile：读取真实身份平台 issuer 和 audience，启用 JWT 校验 |
| `.env.example` | 环境变量参考；Spring 不会自动加载 `.env` 文件 |

启用数据库与身份平台前，在 IDE 运行配置或当前 PowerShell 会话中设置 `DB_URL`、`DB_USERNAME`、`DB_PASSWORD`、`OIDC_ISSUER_URI`、`OIDC_AUDIENCE`，然后运行：

```powershell
.\mvnw.cmd spring-boot:run '-Dspring-boot.run.profiles=postgres,oidc'
```

身份校验仍需在业务开发时补齐工作空间隔离、角色/资源授权；认证成功不等于具备模型编辑权限。Flyway 已作为依赖准备，但不会随应用启动执行。业务迁移仍归 `../../database/migrations/`，后续实施时再接入可追溯的部署迁移步骤。

## 模块组织

```text
api/
├── pom.xml
├── mvnw / mvnw.cmd / .mvn/wrapper/
├── modules/                  # 已有领域边界占位，见 modules/README.md
├── src/main/java/com/xiyuan/ontology/
│   ├── OntologyApiApplication.java
│   └── configuration/        # 基础及 OIDC 安全配置
├── src/main/resources/
│   └── application*.properties
└── src/test/java/com/xiyuan/ontology/
    └── OntologyApiApplicationTests.java
```

当前需求基线为 SRS-OM-001 v1.7.0（Approved），技术设计以 [TDD-OM-002 v1.2.4](../../../本体平台需求及设计资料/本体平台SDD开发/02_技术设计/TDD-OM-002_对象建模工作台详细设计.md)（Draft）为唯一事实源（TDD-OM-001 主稿文件已不存在、其结论已被吸收），ADR-OM-001/002 v0.5.0 仍待批准。对象建模期模块边界按 TDD-OM-002 §10.6：modeling.object（图命令、完整 JSON 组装、布局 Repository、文件存储）+ modeling.domaincontext（领域 API 完整实现，DEV-1）+ workspace.commonquery，Spring Modulith 构建期校验，禁止跨模块 Repository 访问。定义、领域和布局原子提交，纯布局独立修订（layout.json 唯一坐标源）；数据写入权、存储五文件布局与完整 JSON 结构见 TDD-OM-002 §10/§5。本轮对象优先，规则/术语原设计保留，领域专门管理及检查/报告/核查暂缓。

## 验证与打包

```powershell
.\mvnw.cmd -B -ntp verify
java -jar .\target\yuan-ontology-api-0.0.1-SNAPSHOT.jar
```

基础验证检查无数据库模式的健康状态、MVP API 的匿名访问、未知 API 路径的 404 响应、非公开路径的拒绝行为，以及 Spring Modulith 模块边界。服务接入访问回归可单独运行 `./mvnw.cmd -B -ntp -Dtest=IntegrationAccessTests test`。数据库连通性、真实 OIDC 集成、业务授权和业务场景验收应在后续环境与需求就绪后单独验证。

2026-10-09 已完成当前工程的离线 `verify` 和可执行 JAR 的真实 HTTP 启动检查，详见 [验证记录](../../tools/backend-bootstrap/verification.md)。

首次构建需要下载 Maven 及依赖，此次落地已准备当前用户的 Maven Wrapper 缓存。若 Windows Wrapper 下载受网络影响，可运行 [prepare-maven.ps1](../../tools/backend-bootstrap/prepare-maven.ps1)，利用本地经过校验的 Maven ZIP 准备缓存；脚本不修改全局 Maven 配置。完成一次在线构建不代表所有未来新增依赖都能离线使用。

## 来源与设计关系

下载日期：2026-10-09。原始 ZIP、请求参数、SHA-256 和 Maven 原包位于 [backend-bootstrap](../../tools/backend-bootstrap/README.md)。框架、Modulith 与 Maven 使用 Apache-2.0，原始许可证和组件说明也保存在该目录。

工程声明 Spring Boot 4.1.1 / Spring Modulith 2.1.1 / Java 21，TDD v1.3.0 §1.5 引用的是工程事实，兼容性仍须实施验证。拟新增本地预置账号、会话 Cookie/CSRF 和 Spring Session JDBC，与 bootstrap/OIDC 互斥；当前代码尚未提供 local 模式，启动示例不代表本地账号已实现。现已提供 OpenAPI/Swagger 文档；迁移和授权仍需按批准设计实施。

## 术语管理

`terminology` 模块提供 `GET /api/v1/terminology/session` 和 `/api/v1/workspaces/{workspaceId}/terminology` 目录 API。GET 返回术语、词表、领域的一致快照及 ETag；POST 子目录、PUT/DELETE 条目均要求 `If-Match` 目录版本。缺少版本428，冲突409，字段校验422，存储不可用503。词表删除保留术语，领域被使用时拒绝删除。默认模式沿用平台开放建模约定；JWT 按 `workspaces` 声明和 MODELER/VIEWER/DOMAIN_EXPERT 权限检查。

数据权威文件为 `${xiyuan.workspace.dir}/terminology/current.json`，空工作空间不自动填充示例。通过独占锁、原子替换和保存后更新内存保证目录与归属一致，损坏文件保留并关闭该模块读写。此目录不向对象/规则模块提供固定修订来源，也不自动导入浏览器原型数据。

专项测试：`mvnw.cmd -B -ntp "-Dtest=TerminologyIntegrationTests,TerminologyStoreTests" test`。实现、并发和备份边界的设计资料归档到[本体平台 SDD 技术设计目录](../../../本体平台需求及设计资料/本体平台SDD开发/02_技术设计/)。

2026-10-23 按用户要求共享领域选择：`GET /api/v1/terminology/domains` 返回当前工作空间的只读领域目录（`data.items`），沿用术语查看权限。`TerminologyReadFacade` 是其他业务模块的公开读取边界。对象保存选择的新领域时，在同一模型事务内选入领域快照并保留 `terminologyDomainId`；已有模型领域身份不迁移。规则目录补充尚未进入模型的当前领域，使新领域可通过归属检查。共享领域目录不改变规则端术语固定修订来源的可用性。
