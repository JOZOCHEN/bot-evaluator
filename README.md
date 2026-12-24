# bot-evaluator

只读统计插件（DSH 插件包），用于按项目群衡量 DS Bot 中 Bot 的累计 Token 消耗与任务质量，并提供配置页和报告查看页。需求依据：`../requirements/requirements.md` v1.5（2026-12-24 生效口径）。

## 1. 功能与边界

- **项目群**：只统计有 `group_goal`（`room.goal` 或 `room.pastGoals`）的群；项目起点为该群最早 `group_goal` 创建时间；可按阶段切片；配置可排除群。
- **Token**：来自 `usage.sqlite.calls` 的 `input`、`output`、`cache_read`、`cache_write` 与 `calls` 次数；总量为四类之和，`calls` 只作附加计数。宿主没有 reasoning 字段，不展示推理、不推算；不折算金额。只输出能归属到项目群的数字；群外 / 未归属不展示。
- **Evaluator 自身**：只统计能归属到项目群的 Token（会话归属链 / 委派 Work），单列，不混入被评估 Bot 合计与占比。
- **群会话 / 非 Bot**：能归属项目群但不属于任何 Bot 的消耗（`room:<id>`、`agent:<id>` 等）单列，不摊给 Bot；项目群合计 = 被评估 Bot + 群会话/非 Bot + Evaluator 自身（可归属部分）。
- **任务**：阶段任务（`goal.stages[].tasks[]`）、群任务（`room.tasks[]`）、委派 Work（仅 `calls.child_work_id = works.work_id` 关联的 delegate_work）。DS Bot 的 room-report 会同时创建 `room-report:*` work 与内部跟踪 calls 行（caller = callee）；这类 work（`work_id` 前缀 `room-report:` 或 `origin_kind='group_report'`）不是委派，必须排除。
  - 阶段任务负责人 = `goal.stages[].tasks[].botId`；阶段本体没有负责人字段，不虚构。完成率 = 已完成 ÷ 全部阶段任务（含未开始 / 进行中），同时列出其他状态；阶段通过时宿主会把任务统一置 done，报告如实标注。阶段耗时 = 阶段开始 → `passedAt` 或评估时刻。
  - 群任务完成率 = `done ÷ (done + cancelled)`，开放任务单列；周期 = 终态 `updatedAt − startedAt`，开放任务截至评估时刻并标注未结束。负责人 = `room.tasks[].botId`。
  - 委派 Work 完成率 = `done ÷ (done + failed + stopped)`，开放 / 未结束单列；周期 = `finished_at − started_at`（缺失按 created/updated 标注来源）。负责人 = `works.bot_id`。
  - 周期聚合展示**均值（按任务数加权）**，不单独展示中位数。
- **质量**：只来自结构化评审记录与宿主任务状态；不推断、不补造。记录级与缺陷级都需双方一致（agreed）或已裁决且裁决计入（arbitrated + upheld/accepted）才计为有效缺陷；未确认 / 争议 / 裁决不计入的条目不进入缺陷数、一次通过率、返工、复评指标，只进入解析诊断 / 未计入清单。
  - 一次通过率：关口 = 项目群 × 阶段 × 评审类型；第一轮结论通过、`firstPass=true` 且无后续驳回 / 需修改的关口数 ÷ 有有效评审记录的关口总数；同时按评审类型分列。
  - 返工次数 = 结论为 `reject` / `changes_requested` 的有效评审轮次数；复评轮次 = 同一关口第 2 轮及以后的有效评审轮次数。
  - 评审关口按 `reviewer → reviewee / revieweeBot / revieweeRole` 展示，不设单一负责人。
- **配置快照**：模型、思考档位、角色、指令（SHA-256 + 截断摘要）、Skill/能力、所在群、快照时间；不含凭据、消息或记忆。更早历史不追溯。
- **只读**：不写 `usage.sqlite` / `state.json` / `coordination.sqlite`；不创建自己的数据库 / 快照；不写报告、不删除报告；唯一写入是用户通过配置页保存本插件的 profile 配置（`configEditor`）。
- **界面**：DSH `settings.section` 内的“配置 / 报告”两个视图；不设独立顶层路由或 iframe。

## 2. 安装与启用

插件包位于本目录（`bot-evaluator`）。在 DSH 插件页通过“添加插件 → 本地目录”安装，或在有权限时用插件管理安装本包目录；安装后：

1. 在 **设置 → Bot Evaluator** 打开配置页；
2. 先点击“保存配置”或按需修改并保存；
3. 在“工具调用权限”里把 Evaluator Bot ID 绑定（创建 Evaluator 之前保持未绑定，此时只有 Chief 可调用统计工具）；
4. 在插件管理页确认 `bot-evaluator` 可见、可启用 / 禁用 / 移除；
5. 报告查看页从配置的报告根目录读取报告；目录不存在时显示空状态，不自动创建。

### DSH 版本

`package.json` 的 `engines.dsh` 为 `^0.3.0-rc.4`（当前运行版本）。宿主侧只依赖 `tools`，可选使用 `webServer`、`configEditor`、`sessionQuery`、`agents` 和 `loader`，不依赖 DS Bot 内部模块。

## 3. 统计工具（只读）

仅 **Chief**（`state.mainBotIds`）与配置中绑定的 **Evaluator Bot ID** 可调用；其他 Bot 既看不到工具，执行也会被 guard 拒绝。工具返回 JSON 字符串，不含建议/结论。

| 工具 | 作用 |
|---|---|
| `bot_evaluator_scope` | 项目群、项目起点、阶段边界、排除配置、数据覆盖与允许名单；不返回 Token 数字 |
| `bot_evaluator_stats` | 选定项目群/时间范围的完整统计（Token、质量、三层任务、阶段切片、配置快照、样本量、覆盖警告）；用于生成报告 |
| `bot_evaluator_snapshot` | 当前全部 Bot 配置快照 |
| `bot_evaluator_reconcile` | 只读对账诊断：L1 源级（`calls` vs 宿主 `call_slots` 同源观测）+ L2 项目群口径自动对账，以及可选的离线/调试 `settingsRows` 比较；只返回通过/不通过、检查维度数、维度键与原因分类，不返回 token 数值 |

### `bot_evaluator_stats` 参数

- `groupIds`（可选数组）：只统计这些项目群 ID；省略 = 全部未排除项目群。
- `from` / `to`（可选 Unix 毫秒）：默认各群首个 `group_goal` 到当前时刻。
- `includePurpose`（可选布尔）：是否返回 `byPurpose`；默认按配置 `showPurpose`。

### 对账（U2）

报告、界面、工具输出与验收证据都不出现群外 / 未归属差额数值。`bot_evaluator_reconcile` 自动执行两层对账（AC-19；方法见 `requirements/ac-19-reconciliation-method.md`）：

- **L1 源级（host-wide）**：从 `usage.sqlite` 的 `calls` 明细按 DS Bot `usageView()` 同一套规则重算，与宿主 `call_slots`（Settings → Usage 页面读取的同一张聚合表）按 `hour × owner × modelRef × kind` 逐项比较 `input/output/cacheRead/cacheWrite/calls`。owner 使用与 `usageView` 相同的 `liveOwners` 规则（Bot 自有会话/群成员会话/群自身 `room:<id>`/Agent/other，含父链继承与 `owners` 表保底）；kind 归一如 `turn → group|chat`、`handoff|steward → compaction`。全部比较在插件内部完成，无需人工抄录 Settings 页面行。
- **L2 项目群口径（group scope）**：用已确认的 `session → 项目群` 归属把同一窗口观测投影到项目群行（被评估 Bot、群会话/非 Bot、Evaluator 可归属部分），与插件同一窗口的 calls 聚合逐键逐字段比较。0 个项目群时 `checkedDimensions=0`，不构成通过。
- **窗口**：调用可传 `from`/`to`（Unix 毫秒）；对账按 `config.timeZone` 的本地小时桶选取与 `[from,to]` 相交的桶。真实 AC-19 验收的窗口为 `[首个 group_goal 创建时间, 固定 T]`（`to` 取距 now 至少 15 分钟的固定时刻；由验收执行方指定），且对账与阶段 A 样例报告共用该窗口。
- **输出**：`sourceConsistency` / `groupProjection` 只含 `performed`、`match`、`checkedDimensions`、`reasonCodes` 和（不匹配时）`mismatches` 的维度键/字段名（`hour/owner/modelRef/kind` 或 `group/ownerBucket/modelRef/kind` + `field`）；不含任何 token 数值。`internalConsistent` 保留为 `calls` 与 `call_slots` 的会话级自洽检查；`settingsComparison`（`settingsRows`）仅保留为离线/调试用途。
- L1 不匹配时按方法重读一次（分类 `usage_changed_between_reads`）；仍不匹配则 L1 失败。观测不可用时 `performed:false`、`reasonCodes` 含 `host_observation_unavailable`，不能以 `internalConsistent:true` 代替。`non_group_or_unattributed_usage_present` 是项目群口径与全量主机口径差异的预期原因；项目群行不得大于观测（`group_row_exceeds_host_observation`），也不得在观测中缺失（`group_row_missing_in_host_observation`）。
- 真实观测路径：`rt.usageView` 不在本插件的运行时服务中；使用 Product 方法允许的**等值路径**：`usage.sqlite` 的 `call_slots` + `owners` + `state.json` 按同一公式重算。全程只读 SQL，不改主库/`-wal`、不新建宿主文件、不复制数据库；只允许既有 `-shm` 变化（E11）。

## 4. 评审记录格式

见 `templates/evaluator-review-template.md`：在评审 / 验收文档中放 ` ```evaluator-review ` JSON 块，`schema` 为 `bot-evaluator.review/v1`。插件按文件路径 / glob 扫描（`reviewGlobs`，可按群覆盖 `reviewGlobsByGroup`），按 `recordId` 去重；`#锚点` 只供人读。字段别名可在配置页以 JSON 映射（canonical → 实际字段名）。非法 JSON / schema / 缺失必填字段进入解析诊断，不进入指标。

默认位置（相对各群 `room.workDir`）：`requirements/requirements.md`、`requirements/acceptance-*.md`。

## 5. 报告模板与查看

报告由 **Evaluator** 按 `templates/report-template.md` 写入配置的报告根目录，Markdown + JSON 成对；JSON 为 `bot-evaluator.report/v1`，核心统计嵌在 `stats`（`bot-evaluator.stats/v1`），并包含 `metricsStatus: "effective"`、`metricsEffectiveSince: "2026-12-24"`、`stages[]`（含 `stageTasks.byOwner`、`reviewGates`、`reviewGateStats`）等。阶段 A（尚未创建 Evaluator）按 U4，可由验收执行方用插件真实统计 + 模板生成“验收样例报告”，并在 `generatedBy` 标明非 Evaluator 产出。

查看器只读扫描报告根目录，列出最新与历史报告，按项目群 / 阶段 / 报告筛选；阶段筛选只切换已保存报告内的切片视图，不改写文件、不重新统计。原始报告标签可切换 Markdown / JSON；复制按钮在非 HTTPS / 非 localhost 环境会使用 `execCommand` fallback。插件不写报告、不删报告。

### 报告 JSON 结构要点

- `schema`: `bot-evaluator.report/v1`
- `projectGroup`: `{ id, name }`
- `metricsStatus`: `effective`；`metricsEffectiveSince`: `2026-12-24`
- `stats`: `bot_evaluator_stats` 的 `data`；`stats.stages[]` 为阶段切片，`stats.tokens.totals` 包含 `evaluatedBots` / `groupOverhead` / `evaluator` / `projectGroup`
- `stages`: 与 `stats.stages` 相同的切片数组（便于外部消费者）
- `notes`: 口径与限制说明；不得包含建议 / 结论 / 金额

## 6. 配置项

配置保存在插件 profile 配置行；所有字段均为 `.volatile()`，保存时通过 `configEditor.edit()` 写入，不写宿主数据。

| 字段 | 默认值 | 说明 |
|---|---|---|
| `dsBotHome` | `''` | 空 = 自动（loader 的 `ds-bot` 条目 `home` 或 `$DSH_HOME/bot`）；离线测试可显式指定 |
| `excludedGroupIds` | `[]` | 排除的项目群 ID |
| `reportRoot` | `/mnt/harddisk-1tb/dsh_bots_workspace/Evaluator/reports` | 报告根目录；只读校验，不自动创建 |
| `archiveLayout` | `group-date` | `group-date` / `group` / `date`；由 Evaluator 按约定命名 |
| `filePrefix` | `report` | 报告文件名前缀 |
| `reviewGlobs` | `["requirements/requirements.md","requirements/acceptance-*.md"]` | 相对各群工作目录的评审文档 glob |
| `reviewGlobsByGroup` | `{}` | 按群覆盖 glob |
| `fieldAliases` | `{}` | canonical → 文档实际字段名 |
| `defaultTaskLevel` | `stage` | 报告默认任务层级（`stage` / `group` / `work`） |
| `timeZone` | `Asia/Shanghai` | 显示时区（IANA） |
| `numberFormat` | `thousands` | `thousands` / `plain` / `wan` / `km` |
| `showTokenInput` / `showTokenOutput` / `showTokenCacheRead` / `showTokenCacheWrite` | `true` | Token 分项显示 |
| `showPurpose` | `false` | 是否展示按用途（原始 kind）分项 |
| `showSnapshot` / `showStageSlices` / `showDefects` / `showTaskCompletion` | `true` | 报告内容项 |
| `evaluatorBotId` | `''` | 绑定的 Evaluator Bot ID（配置页从宿主 Bot 列表选择） |

## 7. 只读与 E11 策略（2026-12-24 用户裁决）

用户 E11 裁决（经 Chief 转达）：**允许使用 SQLite 正常只读连接，不复制数据库；允许 SQLite 正常工作导致的 `-shm` 变化；主库（`usage.sqlite`、`coordination.sqlite` 等）与 `-wal` 必须保持 hash / 大小 / mtime 不变；不得新建旁文件；不得改宿主 schema；只做只读 SQL。**

实现（`lib/sqlite.js`）：

1. 无 `-wal`/`-shm`/`-journal`（干净关闭）：使用 `file:...?immutable=1` 只读 URI，不创建任何旁文件。
2. `-wal` 与 `-shm` 均存在（DS Bot 运行中）：使用 `new DatabaseSync(path, { readOnly: true })` + `PRAGMA query_only = ON` 直接读取；SQLite 可更新 `-shm` 的 reader marks（hash 允许变化），主库与 `-wal` 不被写。
3. 异常旁文件状态（`-wal` 缺少 `-shm`，或存在 `-journal`）：拒绝打开并报 `E11_SIDECAR_STATE`（打开可能新建旁文件或触发日志恢复）；不自动处理。

不在 DS Bot home 创建或修改文件；不复制宿主数据库到任何位置；不建自建库/缓存库；连接用完即关。离线测试校验：无旁文件时目录零改动；活动 WAL 时 `-shm` 可变化、主库与 `-wal` 的 hash/大小/mtime 不变、目录文件清单不变；若真实环境出现主库/`-wal` 变化、新建文件或必须偏离口径，立即停止并报 Product/Chief。

## 8. 隐私与权限

- 只读项目群相关数据：`state.json` 只提取 bots/rooms/goals/tasks/capabilities/mainBotIds/agents 等所需字段；不读取消息正文、Bot 记忆、用户私聊、凭据、密钥。`usage.sqlite` 只读 `calls`/`owners`/`kinds`/`call_slots`；`coordination.sqlite` 只读 `works`/`calls`。
- 不读取/输出其他 Bot 记忆、用户私聊、凭据；配置快照不含凭据。
- 统计工具仅 Chief + 绑定 Evaluator Bot ID 可调用；在 `agent/created` 与 `agent/pre-step` 对非白名单 agent 应用 `tools.restrict` 隐藏，同时 `tools.guard` 拒绝执行。
- 报告与配置页是对已认证用户显示的 DSH 设置页；其他 Bot 不通过 UI 获取报告。
- 配置保存只写插件 profile 配置；不写宿主数据；不修改/启用 `dsh-cost-meter`。

## 9. 已知限制与假设

- 阶段任务没有逐任务时间戳；阶段任务周期只能按阶段耗时（按任务数加权均值）给出。
- `room.pastGoals` 宿主上限 5、goal events 上限 50；发生截断时 `scope.startComplete=false`、`coverage.warnings` 标注，不虚构起点、不把缺失当 0。
- `usage.sqlite` 可能被宿主清理；覆盖区间与缺口会标注。`usage.sqlite` 的增量同步依赖 DS Bot 运行；插件不触发宿主扫描。
- 子会话归属依赖 DSH `sessionQuery`（或 `sessionController`）父链；不可用时在覆盖说明标注，子会话可能无法归入项目群。
- 阶段任务完成率接受宿主“阶段通过时统一置 done”的行为并如实标注（§11.2）。
- `import { defineTool }` / `schemastery` 等 DSH 包在插件安装到 profile 后由宿主解析；离线测试只跑数据层，不依赖 DSH 运行时。
- 客户端 UI 以中文为主，未实现中英双语切换；原型 v1.0 已确认该范围（i18n 为未实现项）。
- 阶段 A 报告是“验收样例报告”（`generatedBy` 标注非 Evaluator 产出）；阶段 B 才由 Evaluator 生成正式报告。

## 10. 离线测试

在插件目录运行：

```bash
node --test test/*.test.js
```

测试使用临时目录合成 `state.json`、`usage.sqlite`、`coordination.sqlite` 与评审文档，不读取真实宿主数据、不改真实文件。当前 17 项通过，覆盖：项目群范围与阶段、Token 归属与分类/非 Bot/Evaluator 单列、评审记录解析与有效性、阶段/群/委派任务、room-report 委派识别回归（带 calls 行的 room-report 不计入、`rw_call` 委派计入、foreground/外部 API/普通 invite 不计入）、配置快照、报告索引/路径越界、AC-19 L1/L2 全匹配（含 turn→group/chat 与父链 owner 归一）、单字段源级不匹配、项目群口径不匹配且输出不含 token 数值、`settingsRows` 离线对账、工具权限白名单、只读文件与目录不变。测试的 fixture 中显式写入 `sub-worker` 父链以验证子会话归属；`usage.sqlite` 与 `coordination.sqlite` 为关闭状态，因此走 `immutable=1` 只读路径；真实环境活动 WAL 路径需在验收时另行验证。

## 11. 文件

- `index.js`：host 插件（工具、权限、Web API、配置保存）
- `client.js`：DSH `settings.section` 配置 / 报告界面
- `lib/`：数据层、统计、模板解析、报告索引
- `templates/`：评审记录模板、报告模板、报告 JSON schema
- `locale/`、`icon.svg`、`docs/DETAIL.md`：DSH 插件展示资源
- `test/`：离线测试与合成 fixture

## 12. 与 `dsh-cost-meter` 的关系

不依赖、不启用、不修改 `dsh-cost-meter`。Token 直接来自 DS Bot 的 `usage.sqlite`，质量数据只来自结构化评审记录与宿主任务状态。
