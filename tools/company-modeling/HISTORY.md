# 公司本体模型生成与录入

> 以下仅为历史实施记录。文中51个专用生成、迁移和校验源码已经停用并移除，所列旧命令不可再执行。历史JSON包和验证证据保留；当前维护方式见[仅维护JSON数据](README.md)。

## 当前投资研究模型0.2.8

核查全部原178项本层属性，新增13项、删除12项，最终179项（139项业务标量、10项平台身份、30项关系投影）。仍为13类对象、30条关系、0项关系属性。资料补正文及原件位置；研究报告继承正文并移除重复章节字段；清理重复名称、分类和采集技术字段，补核心财务输入。保留最新“派生”名称，没有新建事实或备份。

```powershell
python tools/company-modeling/build-company-investment-v028.py
python tools/company-modeling/review-company-investment-v028.py --phase verify
python tools/company-modeling/check-company-investment-v02.py --self-test
```

逐字段处置覆盖原178项及新增13项，共191项决策，见[完整结论](../../../公司本体建模/投资研究模型0.2.8_全量属性核查.md)和[运行核验](../../../tool-results/investment-attribute-review-20261206/verification.json)。原件位置不等于已实现文件上传，正文或原件完整性及专业口径目前由离线检查器核对。

## 投资研究模型0.2.7（历史）

当前`investment-v0.2.7`将REL-CI-R017及其引用属性名称由“派生自其他资料”简化为“派生”。保留资料派生方向、业务定义、双端基数、内部元素键及画布位置，只修改2个定义记录并更新模型版本。仍为13类对象、30条关系、178项属性、0项关系属性；不创建事实或备份。

`build-company-investment-v027.py`从0.2.6生成当前包。`RenameDocumentDerivation.java`为本次更名的一次性原子事务工具，要求匹配的旧版本及提交号，不用于重建工作空间。[本轮核验](../../../tool-results/document-derivation-rename-20261206/verification.json)。

## 投资研究模型0.2.6（历史）

当前`investment-v0.2.6`：13类对象、30条关系、178项本层属性、0项关系属性。平台定义和实例边的关系属性配置、录入及校验已移除。删除原有3项关系属性并清理依赖说明，没有新增替代对象或事实模型。端点、方向、基数、继承、布局及其他模块保持不变。

```powershell
python tools/company-modeling/build-company-investment-v026.py
python tools/company-modeling/review-company-investment-v026.py --phase verify
python tools/company-modeling/check-company-investment-v02.py --self-test
```

事务工具验证提交版本、空事实及元素键，隔离演练覆盖升级后重载。完整关系与边界见[0.2.6记录](../../../公司本体建模/投资研究模型0.2.6_移除关系属性.md)，[运行核验](../../../tool-results/relation-properties-removal-20261206/verification.json)。

## 投资研究模型0.2.5（历史）

当前`investment-v0.2.5`：13类对象、30条关系、178项本层属性、3项普通关系属性。画布仅显示关系名称，独立阅读起点与表达能力已移除。0.2.4已把正向顺序统一到实际关系、基数和引用；0.2.5删除泛化事项关联R015，明确R017为“派生自其他资料”，线上不再附“同类型”。

```powershell
python tools/company-modeling/build-company-investment-v025.py
python tools/company-modeling/review-company-investment-v025.py --phase verify
python tools/company-modeling/check-company-investment-v02.py --self-test
```

资料实例自引及派生链成环由离线检查器核对，尚未接入API自动执行。事务升级及隔离夹具验证关系删除、引用清理、稳定键、布局保留与重载；没有复制活动数据或创建备份。[完整关系](../../../公司本体建模/投资研究模型0.2.5_关系与自连接清理.md)、[API与存储验证](../../../tool-results/company-self-type-cleanup-20261206/verification.json)。

## 投资研究模型0.2.3独立阅读层（已移除，历史）

历史版本`investment-v0.2.3`曾配置31条主要对象正向阅读表达，箭头从阅读主语指向关联对象。公司及主要对象优先作为阅读起点，线上显示完整短句；原有13类对象、规范关系名称及端点、双端基数、引用属性、继承及布局不变。15条关系反向阅读时同步反转画布箭头、表达与展示基数，不存第二份关系，不生成推理事实。该独立阅读能力现已移除。

```powershell
python tools/company-modeling/build-company-investment-v023.py
python tools/company-modeling/review-company-investment-v023.py --phase verify
python tools/company-modeling/check-company-investment-v02.py --self-test
```

`annotation.presentation`通过现有关系注解透传；前端投影按阅读起点交换展示基数，关系编辑器可维护阅读起点及表达。当前全部阅读表达见[0.2.3记录](../../../公司本体建模/投资研究模型0.2.3_正向阅读表达.md)；验证见[API与持久化核验](../../../tool-results/company-subject-presentation-20261206/verification.json)。`RefineCompanyInvestment.java`继续以存储事务应用0.2.2→0.2.3，未新增事实或推理引擎。

## 投资研究模型0.2.2规范语义（历史）

0.2.2形成当前规范语义基线：13类对象、1类抽象、31条关系、179项本层属性。全部31条关系按主谓宾、关系对象的参与者、数据与内容语义复核；17条更名，R003、R005改为关系对象指向控制主体并同步双端基数及引用属性。共同控制方仍至少2个。0.2.3保留该语义，只补画布阅读配置。

```powershell
python tools/company-modeling/build-company-investment-v022.py
python tools/company-modeling/review-company-investment-v022.py --phase verify
python tools/company-modeling/check-company-investment-v02.py --self-test
```

生成器只读取版本化0.2.1包，不读取活动数据。`RefineCompanyInvestment.java`支持0.2.0→0.2.1与0.2.1→0.2.2两段事务升级；应用时停止对应后端、校验提交版本及空事实。`TestCompanyInvestmentRefinement.java`用版本化包生成独立夹具，验证过期预检拒绝、非空事实拒绝、元素键及布局不变、提交后重载；不复制活动库。

完整定义见[全局关系审查](../../../公司本体建模/投资研究模型0.2.2_全局关系审查.md)，验证见[API与持久化核验](../../../tool-results/company-relations-semantic-20261206/verification.json)。本轮没有新增事实、角色平台功能或备份。旧版本核验器只能用于其对应版本，不应对当前模型执行旧重置工具。

## 投资研究模型0.2.1收敛（历史）

0.2.1收敛时为`investment-v0.2.1`：6个领域、13类对象（1类抽象）、31条动词关系、179项对象本层属性及4项关系属性。当时移除“组织、非公司组织”；公司直继主体，保留从组织移来的6项登记属性。3条关系交换方向并同步两端基数及引用属性；其关系表达已由当前0.2.2校正。业务事实为空，未创建备份。

`build-company-investment-v021.py`从版本化0.2.0基线生成当前模型和设计，不读取活动库。`RefineCompanyInvestment.java`在后端停止后通过存储事务应用，校验预检提交版本、空事实及类型结构，保留44个活动对象/关系元素键，删除2个类型并清理布局。没有使用旧版重置或清空工具。

```powershell
python tools/company-modeling/build-company-investment-v021.py
python tools/company-modeling/refine-company-investment-v021.py --phase verify
python tools/company-modeling/check-company-investment-v02.py --self-test
```

该版本的[完整关系及处理记录](../../../公司本体建模/投资研究模型0.2.1_关系与收敛记录.md)、[API与存储验证](../../../tool-results/company-model-verbs-20261205/verification.json)保留作历史。旧初始化/部署脚本仅用于重现原始0.2.0，不应向当前工作空间执行。

## 首次投资研究模型0.2.0落地（历史）

首次应用`investment-v0.2.0`时为6个领域、15类对象（2类抽象）、31条关系、182项对象本层属性及4项关系属性。按用户授权直接清理旧模型、旧领域及模型历史，不创建备份；后经0.2.1收敛并由当前0.2.2校正关系语义。

- [正式模型包及兼容映射说明](../../ontology/model-packages/company-investment/README.md)
- [落地记录](../../../公司本体建模/投资研究模型0.2.0_落地记录.md)
- [活动核验](../../../tool-results/company-investment-install-20261205/verification.json)
- [页面核验](../../../tool-results/company-investment-install-20261205/browser-verification.json)

`build-company-investment-v02.py`生成定义，不写活动数据。`InitializeCompanyInvestment.java`只接受模型目录为空的环境，使用平台JSON存储初始化及类型编译器校验。`reset-company-investment-v02.ps1`为本次已授权的直接清理工具，必须持有匹配的预检记录、已停后端、核实路径和存储锁，不适用于任意工作空间或重复重置当前新版。

`TestCompanyInvestment.java`只用内存事实验证平台语义，测试样本不进入活动库。只读核验命令在产品目录执行：

```powershell
python tools/company-modeling/deploy-company-investment-v02.py --phase verify --output ../tool-results/company-investment-install-20261205
python tools/company-modeling/check-company-investment-v02.py --self-test
python tools/company-modeling/check-company-investment-v02.py --facts <事实JSON> --complete
```

`--complete`补查分析必需字段、必要关系、日期、比例及金额等基础业务口径；不代表已配置API规则引擎或完整证据流程。不要使用下方旧版本工具恢复旧模型。

## 历史v0.11工具与结果

历史活动版本 **v0.11 收敛包**见[完整方案](../../../公司本体建模/ontology-v0.11-review.md)、[字段目录](../../../公司本体建模/ontology-v0.11-field-catalog.md)、[模型包](../../ontology/model-packages/company/company-abstract.v0.11.json)及[全部关系CSV](../../ontology/model-packages/company/company-abstract.v0.11-relations.csv)。当时包含40类对象（4类抽象、36类具体）、468项本层属性（368项标量、100项关系引用投影）和100条普通业务关系；已由投资研究模型系列替代，当前为0.2.2。

控制、商业往来、协议、担保和资产五组改为可实例化对象，通过控制方式、往来类别、协议类别、担保方式、资产性质和工具形式等普通枚举区分。删除14个分类子类型，保留主体、组织、资本事项和法律事项4类抽象。岗位、任职经历、资产持有和财务摘要等独立身份与事实继续保留。没有恢复专用角色功能，也没有默认启用或生成新版明细包。

当前阶段仅维护抽象的对象模型，即类型、属性、关系和继承定义；事实模型及事实实例暂不建设。36类“具体类型”表示未来允许实例化的类型定义，当前没有创建任何实例或实例关系；任职经历、资产持有也仅定义其通用结构。不能将“只建抽象对象模型”理解为把所有类型都设成不可实例化的抽象父类。

后续调试已按用户要求通过带修订号的删除API移除暂无用途的“其他机构”：无直接业务关系、子类型、事实或下游引用，其他类型和100条关系保持不变，未另建备份。生成器读取设计文件的 `removedUnusedTypes`，在模型包及逐项映射中明确删除该类型和其本层字段，重新生成不会恢复该类型。下方提交370的41类记录是初次收敛时的历史结果。

## v0.11 调试数据收敛

```powershell
python tools/company-modeling/build-company-v11.py
python tools/company-modeling/test-company-v11.py
python tools/company-modeling/upgrade-company-v11.py --phase prepare --output-dir <证据目录>
# 停止当前工作空间后端；一次事务更新定义、引用、布局、元数据和删除标记
python tools/company-modeling/upgrade-company-v11.py --phase apply --output-dir <同一证据目录> --java <Java21路径>
# 重启后端后更新领域说明，核对活动模型及所有有效模式
python tools/company-modeling/upgrade-company-v11.py --phase domains --output-dir <同一证据目录>
python tools/company-modeling/upgrade-company-v11.py --phase verify --output-dir <同一证据目录>
```

本次按用户要求未另建备份，提交370一次应用。保留41个对象键、98条关系键，删除14个分类子类型和4条被合并的关系，新增2条统一关系：控制主体、担保财产。旧55类对象、102条关系和471项属性均有[逐项映射](../../ontology/model-packages/company/company-abstract.v0.11-decisions.json)。事实、规则、事件、场景、服务、术语和词表不变，平台正常提交历史保留。

无条件必需关系继续保留基数，例如控制主体至少1方、被控制公司1家、签约主体至少2方、被担保债务主体至少1方。按分类值适用的条件要求已明确写入关系说明和包元数据，并由 `check-company-v11-business.py` 离线核对；13项内存用例验证人数、适用关系、担保财产和资产分类。此检查器未接入API，不宣称平台已自动执行条件规则。使用实际事实文件只读检查：

```powershell
python tools/company-modeling/check-company-v11-business.py --facts <事实文件.json>
```

`TestCompanyModelV11.java` 使用版本化定义创建测试夹具，验证版本冲突、已有事实保护、循环继承回滚、写锁、原子重载、稳定键、删除标记与新布局，不复制活动数据。v0.10及更旧生成器和扩展包仅作历史资料，不能恢复到当前收敛模型。

## 历史 v0.10

v0.10包含55类对象（9类抽象、46类具体）、471项本层属性和102条普通业务关系，已被v0.11收敛方案替代。

岗位独立于任职经历，任职经历通过人员、岗位、任期表达；公司通过设立岗位关联岗位。内部组织单元与经营设施分开，规范资产与直接持有事实分开；保证、质押、抵押继承共同担保定义。公司提供产品服务、公司包含板块、产品服务归属板块分别维护。不恢复专用角色能力。

另生成[按需扩展包](../../ontology/model-packages/company/company-abstract.v0.10-extended.json)，增加7类明细和22条关系，完整包为62类对象、124条关系；当前工作空间没有导入这些可选明细。摘要和逐项对应不能混算，明细完整后相应披露范围须从明细汇总，禁止双写。17种业务视图与28组规则以说明保存，未声称已有自动派生或跨字段执行引擎。

## v0.10 调试数据整理

```powershell
python tools/company-modeling/build-company-v10.py
python tools/company-modeling/test-company-v10.py
python tools/company-modeling/upgrade-company-v10.py --phase prepare --output-dir <证据目录>
# 停止当前工作空间的后端后，原子替换定义、布局、元数据及删除标记
python tools/company-modeling/upgrade-company-v10.py --phase apply --output-dir <同一证据目录> --java <Java21路径>
# 重启后端，更新领域说明并检查所有有效模式
python tools/company-modeling/upgrade-company-v10.py --phase domains --output-dir <同一证据目录>
python tools/company-modeling/upgrade-company-v10.py --phase verify --output-dir <同一证据目录>
```

本次按用户要求没有另建备份。提交369一次替换为55类对象、102条关系；保留32个业务含义延续的对象键及34条保留关系键，移除12个旧混合/旧范围对象及50条被替代关系，新增对象与关系使用新键。布局覆盖全部55个活动对象。原44类对象、84条关系和328项属性均有[处理映射](../../ontology/model-packages/company/company-abstract.v0.10-decisions.json)。事实、规则、事件、场景、服务、术语与词表不变；平台正常提交历史保留。

`TestCompanyModelV10.java` 用版本化定义创建隔离测试夹具，验证版本冲突、已有保留记录、循环继承回滚、写锁、原子替换重载、稳定身份、删除标记及布局。它不复制活动数据。迁移程序只接受已核对且事实和下游依赖为空的v0.9工作空间；旧版本脚本不用于恢复当前数据。

## 历史 v0.9

v0.9包含44类对象（6类抽象、38类具体）、328项本层属性和84条普通业务关系，继承成员只存声明处。

专用角色能力已删除。旧58项声明中，54项改为必要的普通关系，2项共用1条父类型关系，2项沿证券关系推导；移除9条旧泛化关系。推导仅声明读取路径，不声称已配置自动推理引擎。没有新增股东、客户或原告等主体子类型。

## v0.9 调试工作空间整理

```powershell
python tools/company-modeling/build-company-v09.py
# 服务运行时核对空实例和空下游依赖，解析领域ID；不备份旧数据
python tools/company-modeling/upgrade-company-v09.py --phase prepare --output-dir <证据目录>
# 停止对应后端后，执行一次离线模型事务；--java 可指定 Java 21 可执行文件
python tools/company-modeling/upgrade-company-v09.py --phase apply --output-dir <同一证据目录>
# 重启对应后端后，通过术语目录API更新领域说明，再只读核验
python tools/company-modeling/upgrade-company-v09.py --phase domains --output-dir <同一证据目录>
python tools/company-modeling/upgrade-company-v09.py --phase verify --output-dir <同一证据目录>
```

`ReplaceCompanyModel.java` 是工具目录中的一次性迁移程序，不是平台入口。使用已构建API的类和依赖，沿用JSON存储写锁、原子提交、修订和墓碑机制。原44个对象键及29条保留关系的稳定键不变，定义、引用和元数据一次提交，布局原样保留。事实或保留记录非空、下游依赖非空、版本与预检不一致时拒绝覆盖。领域说明通过独立目录API更新，失败可重跑该阶段。

v0.9 已应用至模型提交368，按用户要求没有创建备份。原存储提交链作为平台历史保留。业务总览默认收起业务子类型，展开与视图切换不产生模型写入。迁移演练覆盖版本冲突、已有关系实例、循环继承回滚和正常提交后重载；44个有效模型、当前定义、稳定键、布局及其他模块文件均已核验。

v0.8包、生成器和设计文档作为历史保留，`upgrade-company-v08.py --apply` 已停用。禁止用旧包恢复已经移除的角色能力。

## 历史 v0.7 工具说明

以下旧导入器默认处理v0.7，不能导入v0.8或v0.9的继承包；当前整理使用上方v0.9工具。以下记录仅用于历史追溯。

默认模型为[公司本体v0.7](../../ontology/model-packages/company/company-abstract.v0.7.json)，包含10个领域、18类对象、286项属性和45条正向关系。业务定义及全部关系见[方案](../../../公司本体建模/ontology-v0.7-review.md)，属性及枚举见[字段目录](../../../公司本体建模/ontology-v0.7-field-catalog.md)。

公司是独立主体类型，非公司组织使用其他机构。对象名称使用业务概念。公司提供产品服务，公司包含业务板块，产品服务归属业务板块；经营责任与业务分类分别维护。持股、控制、往来、融资、资本交易及法律事项按必要角色建立关系，不另建反向同义数据。

同一类型对允许含义不同的必要多关系。校验器检查联合目标展开后相同源、目标和谓词的重复，不允许换一个ID绕过。近义关系是否应合并仍由业务评审。旧包保留历史约束，不作为当前v0.7限制。

## 生成与本地验证

使用Python 3标准库，在onlogoly-platform目录执行，无需安装依赖：

```powershell
python tools/company-modeling/build-company-v07.py
python tools/company-modeling/test-company-v07.py
python tools/company-modeling/test-abstract-model.py
```

生成器从历史v0.6标量字段生成新版方案、字段目录和模型包；方案SHA-256与包绑定。生成步骤不写平台。既有对象保留创建时的source追溯，v0.7修改依据由修订原因、版本方案和包校验和明确。

## 更新已有v0.6工作空间

```powershell
# 只核对当前定义和事实为空，打印迁移计划
python tools/company-modeling/upgrade-company-v07.py

# 先在隔离工作空间副本演练，再对活动工作空间执行
python tools/company-modeling/upgrade-company-v07.py --apply --output-dir <新的证据目录>
```

可用--base-url和--workspace-dir指定隔离副本。工作空间ID保持ENV-OM-001，端口及物理目录与活动平台隔离。迁移要求精确匹配已知v0.6且没有业务实例；已完成v0.7时重跑不写。遇到未知模型变更或事实数据时拒绝自动覆盖。

应用前备份权威模型提交链、术语目录及保护文件哈希，通过API和修订号解绑旧引用、更新对象标量及边界、替换关系并重新绑定引用属性。对象内部键保留，不物理清空工作空间。领域只更新本版过时的业务说明，保留目录ID、名称和编码，术语及词表不变。

整包迁移不是一个事务；失败记录已写请求及诊断，不自动重置其他模块。恢复需要停止对应后端后使用已验证模型及术语备份。完成后核验API与持久化提交链一致，逐项比较模型字段、引用、基数、术语及保护文件。

## 空白环境导入与只读核验

```powershell
python tools/company-modeling/import-company-model.py --dry-run
python tools/company-modeling/import-company-model.py
python tools/company-modeling/import-company-model.py --verify-only
```

新增式导入器拒绝覆盖不同的既有定义，匹配项跳过；只在显式指定--model时选择旧包。导入顺序为领域稳定ID解析、对象标量骨架、关系及完整引用；匹配的部分导入可重跑。

## 约束范围

平台自动校验类型、枚举、必填、业务编码唯一、关系端点和基数。日期先后、比例范围、真实业务去重、角色互斥、按事项类型适用的角色和跨关系一致性已声明为业务核对要求，没有伪装为已运行的自动规则。当前定义保持草稿，本轮没有创建业务事实或运行示例。
