# 独立流转示例

平台优先从 [v2](v2/) 读取 JSON 示例，未设此子目录时按所配置目录的文件名顺序读取。每个文件是一套独立方案。预览和试跑不写工作空间，另存为草稿后才形成副本。示例不会随对象模型包导入。

## 通用流转

当前示例有 [委托成交与撤余](v2/01-order.json)、[分期义务履行](v2/02-obligation.json)、[融资批次到账](v2/03-finance.json)、[交收与补交](v2/04-settlement.json)、[权益分配与派发](v2/05-distribution.json)、[资金收付核验](v2/06-cash.json)、[工单验收与关闭](v2/07-ticket.json) 和 [文稿审核](v2/08-document.json)。最后两项可用于核对没有计量字段的流程。

- 新定义声明 `formatVersion: 2` 和状态维度 `dimension`。在 `variables` 定义活动字段和初值，在 `calculations` 定义计算值。数值比较及加减需单位一致。事件可声明 `recordOnly`。
- 路径以 `id` 标识。`when` 可用 ALWAYS、COMPARE、LOGICAL、RULE 或 ELSE。取值用 VAR、LITERAL 和 ADD、SUBTRACT。字段来源包括 event、activity、time 和 calc。规则需提供固定发布修订和输入映射。
- `result` 为 APPLIED 才能更新状态、执行 `assign` 或记录 `emit`。RECORDED 只保存事实，REVIEW 交复核，DENIED 拒绝请求。条件不明时不执行兜底。示例业务含义由这些定义表达。
- 案例可用 `values` 指定初值，每步校验 `expected`、`state` 及命中时的 `pathId`。变更字段须在 `expectedValues` 断言。发布前要覆盖所有路径，每条有条件的路径还要实测至少一次为假。

## 旧版兼容样本

根目录六套旧定义仅保留作兼容回归。可在平台导入后转换为未保存的通用草稿，需自行复核语义和覆盖率。以下为旧版约定。

| 定义 | 用途 |
| --- | --- |
| [委托成交与撤余](01-order.json) | 数量分支、重发、冲突、迟到、超量、终态保护 |
| [分期义务履行](02-obligation.json) | 到期证据、币种限制、逾期后结清 |
| [融资批次到账](03-finance.json) | 申请、审批、到账分步确认 |
| [交收与补交](04-settlement.json) | 无需数量的失败与补救路径 |
| [权益分配与派发](05-distribution.json) | 登记确权、部分派发与派完 |
| [资金收付核验](06-cash.json) | 应付与实付分离、流水去重 |

### 旧格式约定

- `name`、`code`、`scope`、`owner`、`goal` 说明方案身份、范围、负责人和目标。方案、状态、触发代码和字段名使用字母开头的标识，最长 64 位。名称和说明可用中文。
- `states` 包含 2 到 50 个状态，每项有 `code` 和 `label`。用 `initial` 标记唯一初态，用 `final` 标记至少一个不同的终态。所有状态均须从初态可达并有通往终态的路径。终态没有出边。
- `triggers` 以 `code`、`name`、`source` 和 `kind` 定义触发。`EVENT` 表示发生事实，`REQUEST` 表示请求。每项声明 `fields` 数组，字段类型限 `String`、`Number`、`Boolean`、`DateTime`。用 `required` 标必填，文本与布尔可通过字符串 `equals` 限定准入值。
- 需要累计时，在来源事件的 `quantityField` 指定一个必填数值字段，在方案的 `unit` 给出统一单位。活动目标和每次增量均须为正数，至多 15 位有效数字、8 位小数。
- `transitions` 的每项记录 `from`、`trigger`、`guard`、`to`、`effect`。同一来源状态和触发下，无增量只设一条 `NONE`，有增量同时配置 `BELOW_TARGET` 和 `TARGET_REACHED`。超量由平台拒绝。效果为文字说明。
- `cases` 的各案例从初态独立运行，给出 `name`、`steps` 和有累计时的 `target`。步骤填写触发、来源事件号、带时区的发生时间、依据、载荷，可另填可知时间。省略来源时试跑沿用触发的来源。每步断言 `expected`、`state` 和有累计时的 `completed`。整套案例须同时出现生效和拒绝。重复报文不计入拒绝覆盖。

更改后在「状态流转」选择相应示例，点击「检查并试跑」。也可将整个文件提交至 `POST /api/v1/event-model/flows/check`，核对 `data.passed`、`issues` 和每一步实测结果。详见[事件与状态说明](../../../tools/event-modeling/README.md)。
