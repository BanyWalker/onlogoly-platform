# 图谱交换包示例

两份示例均为 `ontology-graph-package` 的 `2.0-draft` 格式。可直接在“对象建模 → 编辑模型 → 导入”中选择 JSON。

| 文件 | 对象 | 关系定义 | 展开连线 | 覆盖能力 |
| --- | ---: | ---: | ---: | --- |
| [with-views.json](with-views.json) | 9 | 10 | 11 | 领域样式、对象图标、分类、继承、关系属性、重点和已保存路径 |
| [minimal.json](minimal.json) | 9 | 10 | 11 | 默认外观、自环、多目标、带前导零的字符串标识 |

- `model.domains` 声明领域，导入时可新建或绑定术语目录中的条目。导入前核对预览中的目标名称与编码。
- `model.categories` 允许单父级。对象可通过 `categoryIds` 加入多个分类。主领域与父类型分别使用 `domainId` 和 `parentId`。
- `model.relationTypes` 中每个 `sourceId` 对应一个非空 `targetIds` 数组。每个目标计一条连线。对象和关系均使用 `attributes` 声明本层属性。
- `appearance` 可指定领域默认样式及对象覆盖。未知图标与颜色键会保留，页面使用默认值。
- 每个共享视图用 `emphasis.objectIds` 保存主线节点，用 `emphasis.branches` 逐条保存有向分支。每项的 `sourceId`、`relationId`、`targetId` 必须匹配实际关系，且两端须在主线节点中。分支不能重复。只选节点不会自动加入关系，空数组表示不选任何关系。
- `paths` 用于路径探索。每一步指定关系和目标，前一步目标必须为下一步来源。旧视图缺少 `branches` 时，兼容与所选节点完全匹配的预设路径或显式的 `relationIds`。如未提供 `objectIds`，从这些路径或关系读取节点。手动保存主线后以 `branches` 为准，清空关系也不会恢复旧路径。
- 再次发布时保持 `model.id` 稳定。现有包中省略的对象或关系会触发检查错误。移除定义请先在编辑器检查引用。省略 `appearance` 或 `views` 会保留已有值。
- 交换包的类型引用限定在同一模型包内。已存在的其他包或工作空间直属定义占用的标识不可覆盖。工作空间直属定义的导出包可用于在新环境中创建模型。
- 普通关系省略 `attributes` 和 `identitySpec`。即使显式传入空的 `attributes: []`，也会启用记录结构，此时同端点记录数缺省为 `N`。出向和入向默认分别为 `0..N` 和 `0..1`，独立限制不同对端的数量。
- 更新前导出原包，逐项核对属性、分类、关系目标和视图等移除项。若为意外遗漏，请取消并补全文件。接口发布须携带本次 `previewToken` 作为 `If-Match`。有移除项时，另需确认后传入 `X-Confirm-Removals: true`。

交换包不包含实例、事实记录、个人视口及历史修订。原有项目清单 `manifest.json` 与整库备份各有独立用途。
