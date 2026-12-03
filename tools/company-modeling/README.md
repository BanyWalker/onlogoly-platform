# 公司本体模型生成与录入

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
