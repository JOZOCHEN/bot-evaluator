import { resolveConfig, publicDefaults, METRIC_POLICY, SCOPE_SCHEMA } from './config.js'
import { resolveDsBotHome, pathCheck } from './paths.js'
import { loadStateIndex, projectGroups } from './state.js'
import { collectStats, collectScope, collectSnapshot, collectReconcile } from './stats.js'
import { listReports, readReport } from './reports.js'
import { allowedBotIds } from './access.js'
import { listReports as listReportFiles } from './reports.js'

export function createEvaluatorService({ getConfig, ctx, sessionParents, getNow = () => Date.now() } = {}) {
  const config = () => resolveConfig(getConfig?.() ?? {})
  const home = () => resolveDsBotHome(config(), ctx)

  async function overview() {
    const cfg = config()
    const dsBotHome = home()
    let stateIndex = null
    let stateError = null
    try { stateIndex = await loadStateIndex(dsBotHome) } catch (error) { stateError = error?.message ?? String(error) }
    const groups = stateIndex !== null ? projectGroups(stateIndex, cfg) : []
    const bots = stateIndex !== null ? [...stateIndex.bots.values()].map(bot => ({
      id: bot.id,
      name: bot.name,
      role: bot.role,
      isMain: stateIndex.mainBotIds.includes(bot.id),
      isEvaluator: bot.id === cfg.evaluatorBotId,
    })) : []
    const reportRootCheck = await pathCheck(cfg.reportRoot)
    const reports = await listReportFiles({ reportRoot: cfg.reportRoot, limit: 200 })
    return {
      schema: 'bot-evaluator.overview/v1',
      generatedAt: new Date(getNow()).toISOString(),
      config: cfg,
      defaults: publicDefaults(),
      dataSource: {
        dsBotHome,
        stateAvailable: stateIndex !== null,
        stateError,
      },
      projectGroups: groups.map(group => ({
        id: group.id,
        name: group.name,
        workDir: group.workDir ?? null,
        firstGoalAt: group.firstGoalAt,
        startComplete: group.startComplete,
        issues: group.issues,
        excluded: group.excluded,
        stages: group.goals.flatMap(goal => goal.stages.map(stage => ({ goalId: goal.id, goalTitle: goal.title, id: stage.id, title: stage.title, status: stage.status, passedAt: stage.passedAt ?? null, taskCount: stage.tasks.length }))),
      })),
      bots,
      access: stateIndex !== null ? {
        chiefBotIds: [...stateIndex.mainBotIds],
        allowedBotIds: [...allowedBotIds(stateIndex, cfg)],
        evaluatorBotId: cfg.evaluatorBotId || null,
      } : { chiefBotIds: [], allowedBotIds: [], evaluatorBotId: cfg.evaluatorBotId || null },
      reportRootCheck,
      reportsAvailable: reports.available,
      reportsCount: reports.reports.length,
      reportWarnings: reports.warnings,
      policy: METRIC_POLICY,
      fixedPolicyNotes: [
        '只统计有 group_goal 的项目群；群外、未归属、私聊不展示。',
        'Token 仅使用 input/output/cache_read/cache_write 与 calls；不展示 reasoning、不折算金额。',
        'Evaluator 自身 token 只统计可归属项目群的部分并单列。',
        '阶段任务负责人 = goal.stages[].tasks[].botId；阶段本体没有负责人字段。',
        '评审关口按 reviewer → reviewee 展示，不设单一负责人。',
        '插件不写报告、不删除报告；报告由 Evaluator 写入工作区。',
      ],
    }
  }

  async function scope() {
    return collectScope({ home: home(), config: config(), ctx, sessionParents, now: getNow() })
  }

  async function stats(args = {}) {
    return collectStats({
      home: home(),
      config: config(),
      ctx,
      sessionParents,
      now: getNow(),
      groupIds: Array.isArray(args.groupIds) ? args.groupIds.filter(value => typeof value === 'string') : undefined,
      from: Number.isFinite(args.from) ? args.from : undefined,
      to: Number.isFinite(args.to) ? args.to : undefined,
      includePurpose: args.includePurpose === true,
    })
  }

  async function snapshot() {
    return collectSnapshot({ home: home(), config: config(), now: getNow() })
  }

  async function reconcile(args = {}) {
    return collectReconcile({
      home: home(),
      config: config(),
      ctx,
      sessionParents,
      now: getNow(),
      from: Number.isFinite(args.from) ? args.from : undefined,
      to: Number.isFinite(args.to) ? args.to : undefined,
      settingsRows: Array.isArray(args.settingsRows) ? args.settingsRows : undefined,
    })
  }

  async function reports(args = {}) {
    return listReports({ reportRoot: config().reportRoot, groupId: args.groupId, stageId: args.stageId, limit: args.limit })
  }

  async function report(path) {
    return readReport({ reportRoot: config().reportRoot, path })
  }

  return { overview, scope, stats, snapshot, reconcile, reports, report, config, home }
}
