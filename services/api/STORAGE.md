# 可替换存储设计与迁移

本次实现把存储依赖收敛到 `modeling.storage.ModelStorage`。当前注册 `JsonModelStorage`，前端、Controller、接口路径和完整 JSON 导出格式保持兼容。PostgreSQL/图数据库适配器仍需实现后才能选择；`postgres` profile 只启用数据源，并不自动替换模型存储。

业务模型只以JSON等数据保存。公司研究等模型的对象、属性、关系、继承、枚举及离线业务约束不定义在Java、TS或Python代码中；平台代码只提供通用操作及校验能力。版本化交换包见`ontology/model-packages/<package>/manifest.json`，运行权威仍是下述工作空间提交链。旧专用生成和迁移脚本已停用，边界检查见[模型数据工具](../../tools/model-data/README.md)。

## 代码边界

```text
Controller / ModelingService
  -> ModelDocument（请求草稿、字段校验、API JSON 组装、变更追踪）
  -> ModelStorage.read / write(workspaceId, session)
     -> objects / relations / domains : DefinitionRepository
     -> layout                       : LayoutRepository
     -> revisions                    : RevisionRepository
     -> audit                        : AuditLog
  -> JsonModelStorage（当前） / PostgreSQL / 图数据库（后续）
```

存储接口没有 Jackson、文件路径、SQL 或图数据库对象。`ModelDefinition` 包含不变的 UUID `elementKey`、元素类别、业务 ID、定义修订号以及不可变的领域字段；对象属性和约束作为对象定义聚合。字段保留嵌套结构、空值、扩展字段和十进制精度。`ModelJsonCodec` 负责与现有 API JSON 转换，新增字段不必逐字段修改仓储接口。

`ModelDocument` 是业务层单次命令的草稿映射，不是存储主文档。按 ID 查询走仓储，按领域查询有独立接口；写入只保存本次发生变化的元素。JSON 适配器在内存中索引 ID；数据库适配器可直接执行查询并按元素写入。图数据库须将关系定义视为具有独立 ID、修订号、基数和多目标声明的元素，不能直接降级为没有身份的普通边。

目前部分校验、改名引用扫描和画布查询仍使用 `findAll()`；数据规模增长后可添加引用查询、分页和图投影接口，数据库切换本身不需要要求整个工作空间作为一个 JSON 文档加载。

## 事务契约

- `read` 给出一致快照，`write` 在一个工作空间内序列化命令。定义、必要的布局变化、修订、审计和复核字段在同一提交中成功或失败。
- 回调或提交失败不改变已提交状态；乐观锁检查也在写事务内。仓储只能在会话回调期间使用，读会话不能写，返回的模型不可变。
- 工作空间提交版本递增；布局有独立修订。纯布局保存不增加定义修订，不产生定义历史；创建对象或对象改名会同步布局并增加布局修订。
- `elementKey` 持久化且不随业务 ID 改变。改名同步更新引用、布局映射及受影响定义历史；删除关系/领域保留内部键墓碑和历史，同名重建使用新键。
- JSON 文件模式使用进程内锁和操作系统文件锁，同一工作空间只允许一个实例；暂只配置一个活动工作空间。
- 数据库实现需要用原生事务和工作空间行锁/等效机制实现相同语义，并共享 `StorageContractTests` 验证。不要在服务中添加数据库专属分支。

## JSON 提交与查看

领域的名称、编码和说明只保存在术语管理 `terminology/current.json` 中。模型事务中的领域条目是ID引用，仅含 `domainId` 与 `terminologyDomainId`；两者使用同一术语目录稳定ID。模型API读取时投影当前目录内容，不能将API导出的领域展示字段当成第二份存储主数据。启动时将旧领域定义转换为引用，并在同一模型提交中迁移对象和关系归属、记录修订；历史快照保留原内容。目录删除与模型写入按“术语目录锁→模型存储锁”顺序协调，避免边删除边新增引用。

默认数据目录为 `services/workspace-data/`，与后端 `services/api/` 平级。`workspaces/ENV-OM-001/` 根下可查看定义、布局、内部键、复核、修订和审计，详见 [数据目录说明](../workspace-data/README.md)。

每次提交先在 `.store/staging-<uuid>/` 写完整定义、布局、内部键、复核数据，以及本次新增修订/审计批次；文件强制刷新后生成带 SHA-256 的清单。目录通过原子重命名进入 `.store/commits/<uuid>/`，最后原子替换 `.store/current.json` 指向新提交，才更新内存并返回成功。文件系统不支持原子重命名时拒绝提交，不回退到非原子覆盖。

启动只沿 `current.json` 指定的父提交链读取，验证版本、工作空间和校验和；指针发布前遗留的 staging/孤立提交不会生效。根目录 JSON 是查看副本，提交成功后生成，副本刷新失败不会把已成功提交报告为失败；启动时重新生成。权威提交损坏则拒绝启动并报告文件，不用种子覆盖。直接编辑查看副本不会修改权威提交。

定义文件不存布局，API 导出仍组装 `graph`。备份/迁移必须包含 `.store`，不能只取查看副本。当前保留所有不可变提交并在启动时验证历史链；工作空间很大或历史增长后需增加受控归档/压缩，当前未自动清理已提交历史。保证正常进程异常后的提交恢复；整机断电和存储设备缓存失效还需部署环境与备份策略保障。

对象事实读取使用`FactStorage.snapshot()`返回每个已提交修订复用的`FactReadSnapshot`。快照保留该次提交的私有状态及节点/关系/入出边索引，访问JSON数据时只复制请求的条目；外部无法修改已提交状态。首次读取某个修订构建索引，后续读取复用；事实写入原子发布成功后才失效，失败保留旧快照。旧快照可在后续写入后继续读取同一版本。操作流水不在每次普通查询中全量复制，流水分页仅复制当前页。

兼容的`read(Function<ObjectNode,...>)`仍返回完整脱离副本，但只在锁内取得已提交状态引用，复制和回调在锁外执行。写回调及返回结果与发布状态再次隔离，避免回调保留的可变JSON绕过提交协议修改内存。查询层继续持有模型引用协调读锁以读取一致的模型和事实。此优化不改变事实JSON格式、原子提交、失败回滚、修订检查或流水语义，也未改变写入时全量JSON持久化的方式。

## 配置与旧数据移动

从项目内的开发环境或构建产物启动时，默认读取 `services/workspace-data/workspaces/ENV-OM-001/`，与启动命令所在目录无关。独立部署的 JAR 默认读取 JAR 同目录下的 `workspace-data`。需要覆盖数据目录时，可指定绝对路径：

```powershell
$env:YUAN_ONTOLOGY_DATA_DIR = 'D:\code\本体平台\onlogoly-platform\services\workspace-data'
$env:YUAN_ONTOLOGY_STORAGE_BACKEND = 'json'
.\mvnw.cmd spring-boot:run
```

`YUAN_ONTOLOGY_WORKSPACE_ID` 指定活动工作空间；保留 `YUAN_ONTOLOGY_WORKSPACE_DIR` 作为完整路径覆盖项。Spring 不自动加载 `.env`。

旧目录迁移应先停止后端写入，从 `onlogoly-platform/` 运行：

```powershell
.\tools\storage\move-workspace-data.ps1
```

脚本复制原工作空间到平级目录，同时生成 `migration-backups/`，逐文件 SHA-256 校验并拒绝覆盖已有目标。源文件保留到新后端验收完成。首次加载旧 JSON 时，适配器保留模型字段、定义修订、独立布局修订、复核、历史和审计，为元素生成并持久化内部键，然后一次性提交。历史中已不在当前模型的元素也保留墓碑。旧格式没有改名映射时，无法自动证明两个旧 ID 属于同一元素，不猜测合并历史。

## 时序配置与记录

- `GET /api/v1/facts/temporal` 读取当前工作空间的时间字段、方案、关联和修订号。指定 `ownerId` 只附加该实例或关系明细的取值和时序记录。`audit=true` 读取时序操作日志。
- 配置通过同路径的 `POST` 维护，使用现有建模权限及 `If-Match` 实例集合修订号。配置落在实例存储的 `temporal` 节点。首次读取使用 `seed/temporal.json` 的空关联模板，首次保存配置才持久化。新增关联不会扫描原数据生成历史。
- 实例或关系记录写入时，`temporalChanges` 与原写入共同校验并提交。属性以定义位置和实际所属编号定位。直接变更当前值时，首次被替换的原值按时间未知保留。追加记录使用 `append`，手动选为当前值使用 `select`，原记录补时间使用 `times`。时间留空不推断日期，日期不补零点。关系明细本身只有一组时间，多笔关系分别使用各自编号。
- 同一实例属性可在一次 `temporalChanges` 中按顺序提交多条操作。若需用 `capture` 补录原值时间，放在该属性首条。使用 `append` 的 `makeCurrent` 或 `select` 切换当前值时，省略 `propertyValues` 中对应的属性。任一操作失败，整次实例保存回滚。
- `temporalEntries` 引用固定的方案版本，方案引用固定的字段版本。变更方案后，旧记录仍按旧字段解释。修改及删除操作检查引用，显式移除所属实例或明细时将相关记录归档到操作日志。
- 已配置指标时序的工作空间在完整拓扑导出中附带 `temporal`、`temporalEntries` 和所属方的 `recordRefs`。覆盖导入校验已有配置和历史版本，缺失或变动时拒绝覆盖。增量拓扑导入不接受带时序配置的整包。完整操作流水仍由工作空间保管。

### 指标时序与记录版本

- `temporal.seriesBindings` 由工作空间数据提供，以所属类型、指标定义及版本、单位和方案定位。业务字段、允许的引用位置、日期映射及计算参数分别保存在 `seriesRules`、`recordFields`、`dateMappings` 和对应挂接配置中。
- 指标取值保存在 `temporalEntries`。数值使用精确十进制字符串。对象取值使用自己的 `times`。关系取值通过 `timeRef` 共用所属明细的整笔时间，禁止单独改期。原文、来源版本、限定范围、分类行号及计算输入都随版本保存。原有的对象属性及整笔时间使用原来的 `bindings`。
- `GET /api/v1/facts/temporal?series=true` 返回当前工作空间的指标取值、所属方及版本引用。按旧实例号或记录版本号传入 `ownerId` 可直接解析到原版本。操作日志中的 `TEMPORAL_MIGRATION` 保存迁移映射与边的来源信息。
- 使用现有时序 POST 接口，`kind` 设为 `series`，`action` 支持 `append`、`revise`、`reference`。提交需带建模角色及最新事实修订。更正追加版本并固定前版，既有判断和计算仍引用当初采用的版本。公式结果按配置检查输入、期间和精确数值，禁止人工覆盖。
- 事实启动及写入提交前统一校验指标定义、单位、版本、业务时间、引用目标、同一序列重复值和公式依赖。时间兼容字段必须与整笔时间一致。

## 后续数据库适配

1. 实现 `ModelStorage` 及会话仓储，用数据库事务、索引和工作空间锁保证契约。通过 `@ConditionalOnProperty(name="xiyuan.storage.backend", havingValue="postgres")` 或具体图数据库名称选择适配器。
2. `StorageSnapshots.capture` 已提供同一读会话的迁移快照，包含内部键、定义/布局修订、复核、墓碑、全部历史和审计。`SnapshotJsonCodec` 编解码 `xiyuan-storage-snapshot` 格式（formatVersion=1）；后续实现目标数据库导入器。前端业务导出不包含完整存储元数据，不能直接作为数据库迁移包。
3. 暂停写入，导入新存储，校验数量、内部键、引用、历史、修订、布局和导出结果，再切换配置。切换前保留旧目录备份。
4. 继承 `StorageContractTests` 验证事务回滚、并发修订、历史身份和布局语义，并增加数据库特有集成测试。

PostgreSQL 可用元素主表与 JSONB 定义载荷、引用索引、布局/历史/审计表；图数据库可用对象/关系定义节点和引用边保留同样的身份与语义。切换所需改动集中在适配器、建表/索引和迁移器，不承诺只改几行配置即可完成新的数据库实现。

## 验证

```powershell
.\mvnw.cmd -B -ntp verify
```

测试使用临时工作空间，不写真实数据。公共契约测试覆盖跨仓储事务、失败回滚、乐观锁、并发、改名、删除同名重建和会话隔离；JSON 测试额外覆盖发布故障注入、副本恢复、文件锁、校验和、旧格式导入、扩展字段与布局分离。

## 来源资料与事实依据

`.facts-store/current.json` 在同一修订内提交业务记录、核验流水和独立的 `evidence` 索引。`documents` 以稳定的内部标识为键，每项仅保存名称和外链。`links` 按业务记录标识分组，关联直接依据、补充依据或核验信息。关系的数量约束保存在 `requirements`。公开时间由具体业务记录或其共享时钟维护。日常查询只使用业务字段。查询某条记录的依据时使用 `GET /api/v1/facts/provenance/trace?target=...`，登记、核实时按需使用 `GET /api/v1/facts/provenance/sources`。

### 旧工作空间离线迁移

[迁移参数示例](../../ontology/model-packages/fact-management/detach-sources.json) 绑定迁移前的工作空间、模型版本、事实修订和资料数。仅适用于仍包含旧资料映射配置、尚未产生本地线索操作历史的工作空间。程序遇到不匹配的版本、不明确的资料引用、已有核验记录或无法保留的业务键会中止。请保留原始历史，先在副本上核对差异。

1. 留存工作空间和旧应用的完整快照，另取一份可丢弃的离线副本，在副本根目录放置空标记文件 `.offline-copy`。保留副本中的旧 `fact-provenance.json`。
2. 在后端运行类路径中执行 `com.xiyuan.ontology.objectfact.service.EvidenceMigration`，参数依次为副本目录与迁移参数 JSON 文件。工具通过模型提交链和事实存储写入新版本，另输出 `source-mapping.json` 用于核对。中断时丢弃该副本并从快照重新开始。
3. 用新后端加载副本，核对来源资料、线索、业务键、关系端点、时序取值、时间、计算输入和资料引用。写入演练需使用额外副本，避免带入测试记录。
4. 发布前停止工作空间写入，重新核对原模型指针、事实修订和旧配置。将新模型提交目录、模型指针、事实权威文件和展示配置配套发布。保留历史提交链，启动时自动刷新查看副本。迁移标记与映射文件仅供离线核对。
5. 回退需在停写期间同时恢复原指针、事实存储、配置与配套应用。如切换后已有新提交，先备份并核对这些变更，避免覆盖。
