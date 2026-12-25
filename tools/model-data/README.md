# 平台代码与建模数据分离

平台代码实现编辑、绘图、类型、继承、存储等通用能力；对象、属性、关系、枚举、字段展示设置和业务约束均在数据中定义。新增行业模型不应新增一套平台分支或代码生成器。

| 内容 | 位置 | 权威及边界 |
| --- | --- | --- |
| 运行模型 | `services/workspace-data/workspaces/<workspace>/.store/current.json`所指提交 | 运行权威存储；可读副本不直接修改 |
| 模型交换包 | `ontology/model-packages/<package>/manifest.json`指定的`modelFile` | 对象、属性、关系和继承的纯JSON定义 |
| 设计说明 | manifest的`designFile` | 说明性JSON；不由代码中的字段清单重建模型 |
| 离线业务约束 | manifest的`constraintsFile` | 类型及字段引用、条件、范围、时间顺序和图约束等纯数据 |
| 校验样例 | manifest的`validationCasesFile` | 合成输入及预期结果；不写入运行库 |
| 运维及术语示例 | `ontology/model-packages/ops/fixtures/`、`terminology/fixtures/` | JSON数据；录入工具只读取数据并调用已有接口 |

`model_data.py`只执行固定白名单算子，不执行JSON中的代码或脚本，不按具体模型ID或中文名称分支。当前支持时间顺序、数值范围、依赖字段、任一字段必备、条件必备／禁止、参与对象互斥、自引和环路检查。它是离线业务核查工具，API原有的通用类型校验仍由平台承担，不把离线规则当作已接入平台。

```powershell
python tools/model-data/model_data.py validate --manifest <包目录>/manifest.json
python tools/model-data/model_data.py self-test --manifest <包目录>/manifest.json
python tools/model-data/model_data.py check-facts --manifest <包目录>/manifest.json --facts <事实.json> --complete
python tools/model-data/check_boundary.py
python tools/model-data/test_model_data.py
```

`check_boundary.py`按`boundary-policy.json`检查数据目录没有可执行文件、停用工具目录没有源码、平台及通用工具没有硬编码配置文件中指定模型的具体标识。它是自动化回归检查，不声称能识别所有形式的语义硬编码。业务模型已移出工作目录。当前检查使用测点样例。新模型确定后，将配置中的 `modelFile` 指向新包的定义文件即可检查其标识。

当前JSON目录入口只提供离线清单，不新增平台模型包导入或审批功能。正常编辑继续通过界面及已有API完成，由平台提交到权威存储；交换包按审查结果维护，不反向执行历史生成脚本。
