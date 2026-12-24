# 评估报告模板（bot-evaluator.report/v1）

报告由 Evaluator 生成（阶段 A 可由验收执行方用插件真实统计 + 本模板生成“验收样例报告”，并明确标注非 Evaluator 产出）。**插件不写报告文件**；报告保存到配置的报告根目录，Markdown 与 JSON 成对。

## JSON 结构

JSON 至少包含以下字段。完整统计对象来自 `bot_evaluator_stats` 工具的 `data`；可以直接嵌入 `stats`。

```json
{
  "schema": "bot-evaluator.report/v1",
  "reportId": "2026-12-24-stage-review",
  "generatedAt": "2026-12-24T12:00:00.000Z",
  "generatedBy": "Evaluator",
  "trigger": "stage-review | project-end | user-request | acceptance-sample",
  "projectGroup": { "id": "room-1", "name": "项目群名称" },
  "title": "项目群名称 · 评估报告",
  "metricsStatus": "effective",
  "metricsEffectiveSince": "2026-12-24",
  "pendingMetricItems": [],
  "notes": [
    "只统计可归属到本群的消耗；群外/未归属不展示。",
    "宿主未提供 reasoning token，报告不展示推理、不推算；不折算金额。"
  ],
  "stats": {
    "schema": "bot-evaluator.stats/v1",
    "scope": {},
    "coverage": {},
    "samples": {},
    "metrics": {},
    "ownerDefinitions": {},
    "tokens": {},
    "quality": {},
    "stages": [],
    "snapshots": {}
  },
  "stages": []
}
```

说明：

- `stats.stages[]`（或顶层 `stages[]`）每个阶段切片必须包含 `stageTasks.tasks`（总数/完成/状态计数/完成率）、`stageTasks.byOwner`（按任务负责人 `goal.stages[].tasks[].botId`）、`reviewGates`（含 `reviewer`、`reviewee`/`revieweeBot`/`revieweeRole`、`firstPass`、`rounds`）、`reviewGateStats`、`defects`、`tokens`。查看器只读已保存 JSON 做阶段切换，不重新计算。
- `stats.tokens.totals`：`evaluatedBots`（被评估 Bot 合计）、`groupOverhead`（群会话 / 非 Bot）、`evaluator`（Evaluator 自身可归属部分）、`projectGroup`（项目群合计 = 前三者之和）。`amount`/`cost` 字段不得出现。
- `metricsStatus` 固定为 `effective`，`metricsEffectiveSince` 为 `2026-12-24`；`pendingMetricItems` 为空数组。
- 报告不得包含改进建议、结论、用户显式评价或金额；只给数据和事实。

## Markdown 结构

```markdown
# {{项目群名称}} · 评估报告

- 报告 ID：{{reportId}}
- 生成时间：{{generatedAt}}（时区：{{timeZone}}）
- 生成方：{{Evaluator / 验收执行方（验收样例报告）}}
- 触发方式：{{trigger}}
- 报告范围：{{from}} → {{to}}
- 项目群：{{projectGroup.name}}（{{projectGroup.id}}）
- 项目：{{project}}
- 阶段切片：{{stage 或 全部阶段}}
- 统计时刻：{{generatedAt}}
- 样本量：阶段 {{stages}} / 阶段任务 {{stageTasks}} / 覆盖 {{coveredDays}} 天
- 数据覆盖与缺口：{{coverage.warnings}}
- 指标状态：effective（2026-12-24 生效）

## 1. Token 总览

| 指标 | 输入 | 输出 | 缓存命中 | 缓存写入 | 调用次数 | 总量 |
|---|---:|---:|---:|---:|---:|---:|
| 被评估 Bot 合计 | | | | | | |
| 群会话 / 非 Bot（单列） | | | | | | |
| Evaluator 自身（单列，可归属部分） | | | | | | |
| 项目群合计 | | | | | | |

> 项目群合计 = 被评估 Bot + 群会话 / 非 Bot + Evaluator 自身；被评估 Bot 合计不含后两者；不展示推理、不折算金额。

## 2. 项目群 × Bot Token

| Bot | 角色 | 输入 | 输出 | 缓存命中 | 缓存写入 | 调用次数 | 总量 |
|---|---|---:|---:|---:|---:|---:|---:|

## 3. Bot × 模型 / 配置快照

| Bot | 模型 | 思考档位 | 角色 | 指令（哈希+摘要） | Skill / 能力 | 所在群 | 快照时间 |
|---|---|---|---|---|---|---|---|

## 4. 阶段 / 评审关口切片

| 阶段 | 时间范围 | 被评估 Bot Token | 阶段任务完成率（整体） | 阶段任务完成率（按负责人 Bot） | 一次通过率（评审人 → 被评审方） | 有效缺陷 |
|---|---|---:|---|---|---:|---:|

### 4.1 阶段任务完成率（按任务负责人 Bot）

| 阶段 | 负责人 Bot | 完成 / 总数 | 完成率 |
|---|---|---:|---:|

> 阶段本体没有负责人字段；负责人 = `goal.stages[].tasks[].botId`。阶段通过时宿主会把该阶段任务统一置为 done，报告如实标注。

### 4.2 评审关口记录（评审人 → 被评审方）

| 阶段 | 评审类型 | 轮次 | 评审人 → 被评审方 | 结论 | 首次通过 | 确认状态 |
|---|---|---|---|---|---|---|

## 5. 质量

### 5.1 有效缺陷（记录级与缺陷级均一致或已裁决计入）

| ID | 阶段 | 描述 | 严重度 | 归因 | 提出人 | 被评审方意见 | 确认 / 裁决 |
|---|---|---|---|---|---|---|---|

### 5.2 缺陷矩阵（严重度 × 归因）

| 严重度 \\ 归因 | 需求 | 实现 | 测试 | 协作 | 环境 | 合计 |
|---|---:|---:|---:|---:|---:|---:|

### 5.3 未计入条目（仅诊断，不进入指标）

| ID | 描述 | 原因 |
|---|---|---|

## 6. 任务完成率与周期

### 6.1 阶段任务（默认）

- 完成率 = 已完成 ÷ 全部阶段任务（含未开始 / 进行中）；其他状态：{{counts}}
- 阶段耗时均值（按任务数加权）：{{cycle.meanDays}} 天
- 按负责人 Bot：...

### 6.2 群任务

- 完成率 = done ÷ (done + cancelled)；开放任务单列；周期均值：{{...}} 天
- 按负责人 Bot（`room.tasks[].botId`）：...

### 6.3 委派 Work

- 仅统计 `calls.child_work_id = works.work_id` 的 delegate_work；完成率 = done ÷ (done + failed + stopped)；开放 / 未结束单列
- 周期 = `finished_at - started_at`（缺失标注来源）；按执行 Bot（`works.bot_id`）：...

## 7. 配置快照

| Bot | 模型 / 思考档位 | 角色 | 指令（哈希+摘要） | Skill / 能力 | 所在群 | 快照时间 |
|---|---|---|---|---|---|---|

> 指令采用 SHA-256 + 截断摘要；不含凭据；更早历史不追溯。

## 8. 口径与限制

- 只统计有 `group_goal` 的项目群；群外 / 未归属不展示；历史项目不纳入。
- 阶段任务无逐任务时间戳；阶段通过时任务统一置 done 如实说明。
- 指标口径按 2026-12-24 生效版本；本报告不含建议或结论。
- 数据覆盖缺口：{{coverage.warnings}}
```
