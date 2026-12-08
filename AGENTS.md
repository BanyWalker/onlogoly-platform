# 平台与建模数据的边界

- 用户明确要求：对象模型定义只能是JSON等数据，不能把对象、属性、关系、枚举或业务约束写成代码。
- `apps/`、`services/`及通用工具只实现渲染、编辑、存储、继承、类型／基数检查等通用能力，不绑定具体行业对象或字段标识。
- 模型交换定义位于`ontology/model-packages/`，术语示例位于`terminology/fixtures/`。这些目录只存数据及说明文档，不增加Python、Java、JS、TS等可执行文件。
- 当前包入口为`ontology/model-packages/company-investment/manifest.json`。模型、约束和校验案例各自存JSON。业务规则用受支持的声明式算子表达，不使用eval、动态导入或脚本字符串执行。
- 运行权威数据是工作空间提交链，不直接改可读副本。版本化JSON是交换／审查产物，修改数据不应要求修改或重新编译平台代码。
- `tools/company-modeling/`专用生成、迁移和业务校验源码已停用；历史JSON和证据保留。不得恢复以代码生成行业模型的维护方式。
- 合成样例定义也从JSON读取；测试代码可以操作和断言样例，但不另写一套业务模型定义。

必要检查（在本目录执行）：

```powershell
python tools/model-data/check_boundary.py
python tools/model-data/model_data.py validate --manifest ontology/model-packages/company-investment/manifest.json
python tools/model-data/model_data.py self-test --manifest ontology/model-packages/company-investment/manifest.json
python tools/model-data/test_model_data.py
```

前端其他规范及检查仍遵守其目录内的`AGENTS.md`。
