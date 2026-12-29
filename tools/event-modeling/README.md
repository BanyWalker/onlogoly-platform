# 事件与状态

## 独立状态流转

在 `/state-transitions` 中创建方案或从[示例目录](../../ontology/model-packages/flow-examples/)预览。选择「检查并试跑」会校验结构并逐步比较结果、状态、路径和更新字段。保存后在「签认与版本」签认、发布。进入 `/state-transitions?view=ledger` 启动独立活动。活动号独立，参与方和主体为文字，方案版本固定，整个流程不读写实例状态。预览或导入只加载编辑器中的定义，保存才提交。

通用方案使用 `formatVersion: 2`。先声明活动字段与计算、事件或请求，再为每种前态和触发配置路径。同组分支需可证明互斥，无附加条件只可单独使用。其余已知情况仅在所有条件均为假时命中。依据不足或求值失败不应用变更。可引用规则模块已发布、输入为标量且能在本地求值的 Decision 修订。发布快照包含实际采用的规则内容。旧方案可查看、试跑和手动转换，原活动继续按原版本执行。

在 `/inspection-report` 中，工作空间与示例分别展示。已保存的独立方案会重新试跑，正式事件和对象状态机检查草稿结构。规则、函数和场景显示当前版本可用的报告或试运行输入检查结果。未检查项和读取失败的模块单独提示。

下列路径以 `/api/v1/event-model` 为前缀。签认和异常复核使用审阅权限，其他写入使用建模权限。修改已有方案和活动时，`If-Match` 传对应记录最新的 `revision`，活动的 `version` 指启动时选用的发布修订。保存草稿清除签认，发布时重新检查并验证签认摘要。发布快照保留定义、报告、签认和发布人。

| 方法与路径 | 行为 |
| --- | --- |
| `GET /flows` | 返回工作空间方案、独立活动和示例，以及示例加载警告。目前一次返回整个目录和台账 |
| `POST /flows/check` | 传完整定义，只读检查和试跑。通用方案检查逐路径命中、各条件为假和变更断言 |
| `POST /flows/simulate` | 传 `model, state, values, input` 只读试算。返回各分支判定、判定依据、目标状态及拟变更 |
| `POST /flows`、`PUT /flows/{id}`、`DELETE /flows/{id}` | 新建、保存、删除草稿。已有发布记录后禁止删除或改代码 |
| `POST /flows/{id}/reviews`、`POST /flows/{id}/publications` | 签认或发布当前草稿 |
| `POST /flows/runs` | 提交 `id, flowId, version, subject, goal, startedAt`。用 `values` 填写活动初值，旧版按量方案使用 `target` |
| `POST /flows/runs/{id}/preview` | 提交 `trigger, source, eventId, occurredAt, evidence, payload` 和可选的 `knownAt`。用 `intakeOnly: true` 只收件。后续应用时重传原文并附 `receiptSeq`，省略 `intakeOnly` |
| `POST /flows/runs/{id}/entries` | 通用方案原样提交预演输入并带上 `previewToken`。两步均携带当前 If-Match。RECEIVED 保存原文，APPLIED 才推进，应用尝试的 appliesTo 指向原始收件 |
| `POST /flows/runs/{id}/entries/{seq}/resolution` | 提交 `note`，对待复核项追加审阅人、处理时间和依据，原事件与进度保留 |
| `GET /resources/{key}/check` | 提交当前草稿的 `If-Match`，只读检查正式事件或对象状态机的结构 |

工作空间的 `.event-model-store` 使用 `flows` 和 `flowRuns` 保存独立方案与活动。相同来源、相同事件号、相同活动的原报文重发返回 `DUPLICATE`，不追加记录。同号改值、跨活动冲突、迟到等保留原输入供复核。拒绝请求和仅登记均为明确的处理结论。更正另用新号并附原号。时间筛选只影响明细，当前进度不随筛选回退。

示例路径通过 `xiyuan.flow.examples` 配置。只读示例与工作空间的提交相互独立，替换 JSON 后重新打开目录即可。定义导出用于交换，迁移活动及其历史需备份完整存储。

## 既有正式事件与沙盘

依据 `事件与状态_交互原型.html` v0.3，实现已有工程中的 Vue 页面与 Java API；未升级依赖。此版本用于建模和前后端联调，不代表 SRS-EVT-001 全量 M1/R1 验收。

2026-10-27 按现有系统统一界面：页面接入 `ctff-content-page` / `ctff-page-heading`，页签、表单、按钮、状态标签与反馈改用 Element Plus，移除原型独立绿色主题与重复留白。状态图使用系统主题变量，随亮色/暗色主题切换。组件替换后的浏览器检查共11组，包含与术语页的页头/主题对照和取消离开时保留草稿及当前页签。

### 正式建模和运行页面

| 入口 | 功能 |
| --- | --- |
| `/event-modeling` | 业务链路、事件目录、状态机定义、案例与签认、发布快照、检查报告、原始 JSON |
| 对象详情 → 状态机 | 携带 `?objectType=对象类型代码` 打开当前对象的状态机上下文 |
| `/fact-events` | 正式活动、事件登记、累计量和实例状态追溯。联调沙盘独立提供告警与工单演练 |

新工作空间的事件定义目录为空；点击“新建”开始。状态机从当前对象的单值枚举属性选择状态，状态图和转换列表编辑同一份数据。保存草稿不执行完整业务校验；原始 JSON 保留未知字段与不完整结构。离开未保存定义时提示处理，保存失败保留编辑内容。

发布前至少填写正常、拒绝两类案例，保存后签认，再发布。签认绑定当前完整草稿、案例和对象依赖；修改内容或依赖后须重新签认。成功发布保存不可变快照及依赖，已有发布版本的定义代码不可更改，已发布资源不可删除。图、列表和表单不另外维护状态字典。

## 运行

沿用现有前后端启动方式（Java 21、Node >=20.19、pnpm 10）：

```powershell
# 终端 1：确保 JAVA_HOME 指向 Java 21
Set-Location services/api
.\mvnw.cmd -B -ntp verify
.\mvnw.cmd spring-boot:run

# 终端 2
Set-Location apps/x-yuan-ontology-web
pnpm dev
```

打开 `http://127.0.0.1:5173/event-modeling`。前端 `/api` 沿用 Vite 代理，默认后端 `127.0.0.1:8080`；新增 Java 类后须重启后端。pnpm 尚未安装时，可在已有 `node_modules` 的环境使用 `node_modules/.bin/vite.cmd` 启动。

默认开发模式沿用平台免登录约定，由服务端记为 `modeler-local`，界面明确标记。本模块不接受正文或 `X-Xiyuan-Actor` 伪造审阅主体。启用 `oidc` 后，建模写入要求 `MODELER`，签认要求 `DOMAIN_EXPERT`；此增量未实现生产环境的资源级授权。

## 正式事件与沙盘 API

统一前缀 `/api/v1/event-model`，成功响应为 `{requestId,data}`，失败为 `{requestId,code,message,details,retryable}`。

| 方法与路径 | 用途 |
| --- | --- |
| `GET /capabilities` | 当前服务端身份、建模/签认权限、存储状态和运行边界 |
| `GET /catalog` | 当前模型目录，含对象稳定身份及修订 |
| `GET /resources?kind=&q=` | 查询事件或状态机目录 |
| `POST /resources` | 新建，正文 `{kind,payload}`，需 `Idempotency-Key` |
| `GET /resources/{key}` | 草稿、案例、签认令牌、报告与发布历史 |
| `PUT /resources/{key}/draft` | 保存 `{payload,cases}`，需 `If-Match` |
| `DELETE /resources/{key}` | 删除未发布定义，需 `If-Match` |
| `POST /resources/{key}/reviews` | 签认 `{token}`，需 `If-Match` |
| `POST /resources/{key}/publications` | 发布，需 `If-Match`、`Idempotency-Key` |
| `GET /operations/{key}` | 按原操作键恢复创建/发布结果，仅返回当前主体的记录 |
| `POST /sandboxes` | 创建 `{scenario:"ALERT"或"TICKET"}` 的独立合成基线 |
| `GET /sandboxes/{id}` | 读取当前主体的沙盘及历史 |
| `POST /sandboxes/{id}/commands` | 提交 `{command,...}`，需 `If-Match`、`Idempotency-Key`；`preview:true` 为只读 |

修订号缺失返回 428，过期返回 412，同一操作键绑定不同内容返回 409。发布业务检查失败返回 HTTP 200 + `data.state=REJECTED` 与可定位报告，不产生发布修订。重复发布请求返回原收据，不生成新版本。

## 数据与边界

数据位于配置的 `YUAN_ONTOLOGY_WORKSPACE_DIR` 下 `.event-model-store/`：`commits/<sha256>.json` 保存不可变提交，`current.json` 是唯一提交指针，`writer.lock` 阻止第二个写进程。候选深拷贝后执行回调，回调失败不提交；刷盘后原子替换指针。备份须包含整个目录。

沙盘单独保存于该提交内的 `sandboxes` 集合，不与模型发布、对象实例事实或生产运行绑定混用。浏览器只保存沙盘定位和待恢复操作，定义、事件、时间线与幂等收据在服务端持久化。告警确认、异常恢复、协作关闭分别判断；登记恢复事件不改变观测状态，应用事件不自动关闭告警。工单挂起要求原因，关闭要求本轮验收事实。来源暂停和证据过期不改变最后确认的业务值；停止绑定不可恢复。300 秒仅为合成案例约定。

正式活动按发布修订执行，支持无附加条件、累计低于目标和达到目标三种转换条件。事件登记、去重、进度和实例状态使用同一次事实提交。能力标志 `liveRuntimeAvailable` 取决于事件存储和事实存储的可用性。详见[正式活动接口](../../services/api/README.md#正式活动与事件)与[合成案例](../../services/api/src/test/resources/fix-event-publication.json)。通用规则引用、乱序重排、自动绑定升级和外部动作执行不在当前范围内。

## 验证

```powershell
# 后端，测试全部使用隔离工作空间
Set-Location services/api
.\mvnw.cmd -B -ntp '-Dtest=EventModelIntegrationTests,EventModelStoreTests,OntologyApiApplicationTests' test

# 前端
Set-Location apps/x-yuan-ontology-web
pnpm exec eslint '**/*.{vue,js,jsx,cjs,mjs,ts,tsx,cts,mts}' --max-warnings=0
pnpm type-check
pnpm build-only
node --test tests/*.test.mjs
```

真实浏览器检查使用本机 Chrome 与 Node 内置 WebSocket，无新增测试依赖。先用隔离工作空间启动后端和前端，再从产品根目录执行：

```powershell
$env:EVT_TEST_URL='http://127.0.0.1:15173'
$env:EVT_ALLOW_TEST_WRITES='1'
$env:EVT_TEST_OUTPUT='services/api/target/event-browser'
node tools/event-modeling/browser-check.cjs
```

脚本会创建测试定义和沙盘，不能指向用户真实工作空间。可通过 `CHROME_PATH` 指定浏览器。结果 JSON 与桌面、窄屏截图输出至 `EVT_TEST_OUTPUT`。
