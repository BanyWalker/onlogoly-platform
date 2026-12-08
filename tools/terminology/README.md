# 术语管理示例数据

包含4个领域、5个词表、30条合成业务术语，适用于本地页面演示。定义为本示例的业务解释，不声称是标准原文。数据覆盖别名、中英文检索、同名不同义“服务”、多领域、多词表及空词表归属。

在 `onlogoly-platform` 目录执行：

```powershell
node tools/terminology/seed-demo.mjs --dry-run
node tools/terminology/seed-demo.mjs
# 可选：--base-url http://127.0.0.1:8080
```

脚本读取当前工作空间并通过API写入，逐次携带目录版本，不直接改写存储文件。领域按编码、词表按规范化名称复用；术语按规范化名称和定义组合判重，同名不同定义可同时创建，不更新已有内容。并发冲突会停止，已创建内容保留。写前/写后快照保存在 `onlogoly-platform/.tmp/terminology-seed/`。

源数据位于 `onlogoly-platform/terminology/fixtures/demo.json`，不再以JS模块维护术语。执行后刷新[术语管理](http://127.0.0.1:5173/terminology)即可浏览。
