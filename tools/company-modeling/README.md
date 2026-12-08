# 公司模型：仅维护JSON数据

当前模型入口为[manifest.json](../../ontology/model-packages/company-investment/manifest.json)。0.3.0包含9类对象、21条关系、136项属性以及12条离线业务约束，全部由JSON承载。22个校验案例也在JSON中。运行工作空间已按直接关系方案重建，旧实例已清空；该目录不参与生成或迁移。

旧的51个专用生成、迁移、业务校验及回归脚本已移除，旧命令不再执行。当前company-investment包内旧版本及旧实例JSON已按用户要求移除。[历史工具说明](HISTORY.md)仅为历史记录。

通用校验入口：

```powershell
python tools/model-data/model_data.py validate --manifest ontology/model-packages/company-investment/manifest.json
python tools/model-data/model_data.py self-test --manifest ontology/model-packages/company-investment/manifest.json
python tools/model-data/model_data.py check-facts --manifest ontology/model-packages/company-investment/manifest.json --facts <事实JSON路径> --complete
python tools/model-data/check_boundary.py
```

通用工具不内置公司模型的对象、字段、名称、枚举或业务规则。修改模型数据不需要更改工具代码。`check-facts`仍为离线业务检查，不是新增的实例导入器、完整实例验证器或平台规则执行引擎；平台API继续执行通用类型及基数校验。当前仍无业务实例。

模型数据、交换包和权威运行提交的边界见[通用工具说明](../model-data/README.md)。
