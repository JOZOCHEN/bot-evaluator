# Bot Evaluator

`bot-evaluator` 是一个只读统计插件：从 DS Bot 的 `state.json`、`usage.sqlite`、`coordination.sqlite` 和项目文档读取数据，按项目群汇总 Token、质量与三层任务完成情况，并提供配置页和报告查看页。它不修改宿主数据、不创建数据库或快照、不写报告、不折算金额、不启用或依赖 `dsh-cost-meter`。

统计工具只对 Chief（`mainBotIds`）与配置中绑定的 Evaluator Bot ID 可见和可调用；其他 Bot 在执行 guard 与工具可见性两处都被拒绝。界面位于 **设置 → Bot Evaluator**，包含“配置 / 报告”两个视图。

主要交付物：可安装的 DSH 插件包、评审记录模板、报告模板与 JSON schema、README、离线测试。详细口径、隐私边界和限制见包内 `README.md`。
