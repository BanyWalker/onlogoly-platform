# 日期时间与引用属性

对象属性和关系记录属性共用一套类型。新增、编辑、模型包导入和完整模型导入均使用 `DateTime` 和 `Reference`。旧包中的 `Date` 转换为仅日期，`FieldReference` 转换为带 `fieldReference` 的引用。允许的目标字段类型中的 `Date` 也转换为 `DateTime` 并去重。历史提交和源文件保持原样。

## 日期时间

| dataType | timeZonePolicy | 合法值示例 | 含义 |
| --- | --- | --- | --- |
| DateTime | DATE_ONLY | `2026-12-16` | 仅日历日期，不补零点或转换时区 |
| DateTime | OFFSET_REQUIRED | `2026-12-16T09:30:00+08:00` | 日期时间必须带偏移，新建属性默认采用此项 |
| DateTime | LEGACY | `2026-12-16T09:30:00` | 日期时间也可不带偏移 |

旧版完整模型中未指定时区策略的日期时间仍允许无偏移。服务端按策略逐项检查默认值和实例值。图查询按日历日期或时间点比较，规则中的日期和时间常量仍分别匹配对应精度。已有实例时，切换日期精度或收紧时区要求受引用保护。

## 引用

选择“对象实例”时，使用 `referenceTarget` 指定目标对象类型。对象属性可用 `relationRef` 复用出向关系，关系记录通过 `referenceLinks` 保存实例引用。选择“字段定义”时，改用 `fieldReference` 指定选择范围和目标字段类型，具体值保存在 `propertyValues`。两种配置互斥。

## 枚举

`Enumeration` 的 `allowedValues` 支持两种等价写法：只需要代码时使用字符串；需要业务含义或生命周期标记时使用对象。

```json
"allowedValues": ["OPEN", "CLOSED"]
```

```json
"allowedValues": [
  "OPEN",
  { "code": "CLOSED", "label": "关闭", "deprecated": false }
]
```

两种形式的实例值都只保存枚举代码，例如 `"OPEN"`。服务端导入、实例校验、规则校验和事件状态机按 `code` 统一处理；对象形式的 `label`、`meaning`、`deprecated`、`replacedBy`用于展示和生命周期管理。纯字符串不能表达这些附加元数据，进入属性编辑器后会转换成可编辑的对象形式。

## 字段引用

属性定义示例：

```json
{
  "id": "ATTR-SELECTED-FIELD",
  "name": "所选字段",
  "dataType": "Reference",
  "required": false,
  "nullable": true,
  "cardinality": { "min": 0, "max": 1 },
  "fieldReference": { "scope": "TARGET", "dataTypes": ["Integer", "Decimal"] }
}
```

`scope`支持`ANY`、`SOURCE`、`TARGET`。后两者仅可用于关系记录属性，分别限定所选源端或目标端实例的**直接声明字段**；`ANY`可选择对象或关系记录字段。`dataTypes`限定被选字段类型，选择 `Reference` 只允许指向实例引用属性，禁止引用另一个字段引用属性。实例或关系记录的值是固定版本地址：

```json
{
  "ownerKey": "11111111-1111-4111-8111-111111111111",
  "ownerRevision": 5,
  "memberId": "ATTR-VALUE"
}
```

字段目录由`GET /api/v1/object-model/field-catalog`提供。对象和关系记录的保存与导入验证地址形状、模型修订、属性ID、允许类型及端点范围；引用值保存在普通属性值中，不创建实例Reference链接，也不自动读取目标字段的值。目标定义改名不会改变稳定key；模型修订前会保留缺失的原始版本快照，旧引用继续解析。

当前选择和端点校验只开放直接字段；历史继承链及其冻结尚未完成。字段引用不支持默认值，也不能作为业务标识。引用具体值、计算路径、字段到指标的配置、字段级依赖清单、跨环境身份映射和事实证据地址仍需后续能力。已保存的引用对目标定义删除有保守保护；使用方展示目前不是完整的字段级依赖索引。

`PUT /api/v1/object-model/import`支持包含字段引用的整体模型导入。导入前会校验范围、目标字段类型、默认值和业务标识约束；如果已有事实引用的字段定义被删除或改变，会返回`409 FIELD_REFERENCE_CHANGE_PROTECTED`，避免旧引用失效。普通导出仍可用，但跨空间恢复固定引用需要专门的身份及版本映射，不能仅靠同名字段自动绑定。实例拓扑的整体替换接口仍跳过模型和业务规则校验，不能作为字段引用值的安全导入入口。
