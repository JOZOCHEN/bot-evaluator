# 结构化评审记录模板（bot-evaluator.review/v1）

把下面的 fenced JSON 块放进现有评审/验收文档（例如 `requirements/requirements.md`、`requirements/acceptance-*.md`）的评审关口章节。一个文档可以包含多个块；插件按 `recordId` 去重，按文件内 `evaluator-review` JSON 块解析，`#锚点` 只供人读。

- 记录级 `confirmation.status` 与缺陷级 `confirmation.status` 都必须是 `agreed`，或 `arbitrated` 且 `arbitration.result` 为 `upheld` / `accepted`，缺陷才进入有效统计。
- `disputed`、未确认、或裁决为 `dismissed` / `rejected` 的条目不进入缺陷数、一次通过率、返工、复评指标，只进入解析诊断 / 未计入清单。
- 严重度：`blocker`（阻断）、`major`（严重）、`normal`（一般）、`suggestion`（建议），不折算权重。
- 归因：`requirements`（需求）、`implementation`（实现）、`testing`（测试）、`collaboration`（协作）、`environment`（环境）。
- 评审关口按 `reviewer → reviewee` 展示，不设单一“负责人”字段；阶段任务负责人取 `goal.stages[].tasks[].botId`。

```evaluator-review
{
  "schema": "bot-evaluator.review/v1",
  "recordId": "2026-12-24-requirements-r1",
  "projectGroupId": "room-1",
  "projectGroupName": "项目群名称",
  "project": "项目名称",
  "projectGoal": "项目目标",
  "stage": "阶段 1：需求评审",
  "reviewType": "requirements",
  "round": 1,
  "date": "2026-12-24",
  "reviewer": "Engineer",
  "reviewee": "Product",
  "revieweeBot": "product",
  "revieweeRole": "Product",
  "conclusion": "pass",
  "firstPass": true,
  "confirmation": {
    "reviewer": "Engineer",
    "reviewee": "Product",
    "status": "agreed"
  },
  "defects": [
    {
      "id": "D-001",
      "description": "缺陷或问题的具体描述",
      "severity": "major",
      "attribution": "requirements",
      "attributionNote": "可选：归因备注",
      "raisedBy": "Engineer",
      "revieweeOpinion": "被评审方意见",
      "confirmation": {
        "status": "agreed",
        "arbitration": {
          "by": "Chief",
          "result": "upheld",
          "note": "仅在 disputed / arbitrated 时使用"
        }
      }
    }
  ]
}
```

字段说明：

- `reviewType`：当前为 `requirements` / `acceptance`；后续评审阶段沿用同一格式，使用新的标识字符串。
- `conclusion`：`pass` / `reject` / `changes_requested`。
- `firstPass`：该轮是否首次通过（布尔值；一次通过率按“项目群 × 阶段 × 评审类型”关口计算）。
- `round`：评审轮次，从 1 开始；第 2 轮及以后计入复评轮次。
- `confirmation`：记录级双方确认；`arbitration` 可放在记录级或 `confirmation.arbitration`。
- `defects`：可以为空数组（通过的关口也要记录）。
- 如果文档使用自定义键名，在插件配置页的“字段别名映射”中配置 `canonical -> 实际字段名`，例如 `{"reviewer":"评审人","reviewee":"被评审方"}`。嵌套的 `confirmation` / `arbitration` 使用标准键名。
