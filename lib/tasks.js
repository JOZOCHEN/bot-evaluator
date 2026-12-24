// Task completion and cycle statistics for the three formal task levels.
import { METRIC_POLICY } from './config.js'
import { daysBetween, mean, round } from './util.js'

const STAGE_STATUSES = ['pending', 'working', 'reported', 'done']
const GROUP_TASK_OPEN = new Set(['active', 'review', 'blocked'])
const GROUP_TASK_TERMINAL = new Set(['done', 'cancelled'])
const WORK_TERMINAL = new Set(['done', 'failed', 'stopped'])

function rate(done, total) {
  return total > 0 ? done / total : null
}

function countBy(values) {
  const out = {}
  for (const value of values) out[value] = (out[value] ?? 0) + 1
  return out
}

function ownerRows(tasks, botName, mode = 'stage') {
  const map = new Map()
  for (const task of tasks) {
    const botId = task.botId ?? 'unknown'
    if (!map.has(botId)) map.set(botId, { botId, botName: botName(botId), total: 0, done: 0, cancelled: 0, failed: 0, stopped: 0, open: 0 })
    const row = map.get(botId)
    row.total += 1
    if (task.status === 'done') row.done += 1
    else if (task.status === 'cancelled') row.cancelled += 1
    else if (task.status === 'failed') row.failed += 1
    else if (task.status === 'stopped') row.stopped += 1
    else row.open += 1
  }
  return [...map.values()].map(row => {
    const denominator = mode === 'stage' ? row.total
      : mode === 'group' ? row.done + row.cancelled
        : row.done + row.failed + row.stopped
    return { ...row, completionRate: rate(row.done, denominator) }
  }).sort((a, b) => a.botName.localeCompare(b.botName) || a.botId.localeCompare(b.botId))
}

function stageTaskCounts(tasks) {
  const byStatus = countBy(tasks.map(task => task.status || 'unknown'))
  const done = tasks.filter(task => task.status === 'done').length
  const pending = tasks.filter(task => task.status === 'pending').length
  const working = tasks.filter(task => task.status === 'working').length
  const reported = tasks.filter(task => task.status === 'reported').length
  return { total: tasks.length, done, pending, working, reported, byStatus, completionRate: rate(done, tasks.length) }
}

function goalStageRange(goal, stage, index, evalTime) {
  const goalStart = goal.startAt ?? goal.createdAt
  let start = index === 0 ? goalStart : (goal.stages[index - 1]?.passedAt ?? null)
  let end = stage.passedAt ?? null
  let open = false
  if (stage.passedAt === undefined) {
    const passEvent = (goal.events ?? []).filter(event => event.kind === 'pass' && event.stage === stage.id && Number.isFinite(event.at)).sort((a, b) => b.at - a.at)[0]
    if (passEvent !== undefined) end = passEvent.at
  }
  if (end === null && stage.status === 'active') { end = evalTime; open = true }
  if (stage.status === 'pending') { start = null; end = null; open = false }
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) { start = Number.isFinite(start) ? start : null; end = Number.isFinite(end) ? end : null }
  return { from: start, to: end, open, durationDays: daysBetween(start, end) }
}

export function computeStageTasks(groups, evalTime, botName, policy = METRIC_POLICY) {
  const stages = []
  for (const group of groups) {
    for (const goal of group.goals) {
      goal.stages.forEach((stage, index) => {
        const range = goalStageRange(goal, stage, index, evalTime)
        const counts = stageTaskCounts(stage.tasks)
        const byOwner = ownerRows(stage.tasks.map(task => ({ botId: task.botId, status: task.status, task })), botName, 'stage')
        stages.push({
          groupId: group.id,
          groupName: group.name,
          goalId: goal.id,
          goalTitle: goal.title,
          stageId: stage.id,
          stageTitle: stage.title,
          stageIndex: index,
          status: stage.status,
          from: range.from,
          to: range.to,
          open: range.open,
          durationDays: range.durationDays === null ? null : round(range.durationDays, 4),
          reworks: stage.reworks ?? 0,
          passedAt: stage.passedAt ?? null,
          autoDoneByHost: stage.status === 'passed' && policy.acceptHostAutoDone === true,
          tasks: counts,
          byOwner,
        })
      })
    }
  }
  const totals = {
    total: stages.reduce((sum, stage) => sum + stage.tasks.total, 0),
    done: stages.reduce((sum, stage) => sum + stage.tasks.done, 0),
    pending: stages.reduce((sum, stage) => sum + stage.tasks.pending, 0),
    working: stages.reduce((sum, stage) => sum + stage.tasks.working, 0),
    reported: stages.reduce((sum, stage) => sum + stage.tasks.reported, 0),
  }
  totals.completionRate = rate(totals.done, totals.total)
  const ownerMap = new Map()
  for (const stage of stages) {
    for (const row of stage.byOwner) {
      if (!ownerMap.has(row.botId)) ownerMap.set(row.botId, { botId: row.botId, botName: row.botName, total: 0, done: 0 })
      const target = ownerMap.get(row.botId)
      target.total += row.total
      target.done += row.done
    }
  }
  const byOwner = [...ownerMap.values()].map(row => ({ ...row, completionRate: rate(row.done, row.total) }))
  // v1.5 §11.2: cycle mean is weighted by task count.
  let cycleSum = 0
  let cycleWeight = 0
  for (const stage of stages) {
    if (!Number.isFinite(stage.durationDays) || stage.tasks.total <= 0) continue
    cycleSum += stage.durationDays * stage.tasks.total
    cycleWeight += stage.tasks.total
  }
  return {
    overall: { ...totals, byStatus: { pending: totals.pending, working: totals.working, reported: totals.reported, done: totals.done }, byOwner },
    cycle: {
      stat: policy.cycleStat,
      meanDays: cycleWeight > 0 ? round(cycleSum / cycleWeight, 4) : null,
      weightedBy: 'stage_task_count',
      count: stages.filter(stage => Number.isFinite(stage.durationDays)).length,
      definition: 'stage_start_to_passedAt_or_eval_time',
    },
    byStage: stages,
    autoDoneNote: '阶段通过时宿主会把该阶段任务统一置为 done；当前策略接受并标注该宿主行为。',
  }
}

export function computeGroupTasks(groups, evalTime, botName, policy = METRIC_POLICY) {
  const tasks = []
  for (const group of groups) {
    const room = group.tasks ?? {}
    for (const raw of Object.values(room)) {
      if (raw === null || typeof raw !== 'object') continue
      const status = typeof raw.status === 'string' ? raw.status : 'unknown'
      const open = GROUP_TASK_OPEN.has(status) || (!GROUP_TASK_TERMINAL.has(status) && !GROUP_TASK_OPEN.has(status) && status !== 'done')
      const start = Number.isFinite(raw.startedAt) ? raw.startedAt : undefined
      const terminal = GROUP_TASK_TERMINAL.has(status)
      const end = terminal ? (Number.isFinite(raw.updatedAt) ? raw.updatedAt : evalTime) : evalTime
      const durationDays = daysBetween(start, end)
      tasks.push({
        groupId: group.id,
        groupName: group.name,
        id: raw.id ?? '',
        botId: raw.botId ?? 'unknown',
        botName: botName(raw.botId ?? 'unknown'),
        goal: typeof raw.goal === 'string' ? raw.goal : '',
        status,
        open: !terminal,
        startedAt: start ?? null,
        endedAt: Number.isFinite(end) ? end : null,
        updatedAt: Number.isFinite(raw.updatedAt) ? raw.updatedAt : null,
        durationDays: durationDays === null ? null : round(durationDays, 4),
        durationSource: start === undefined ? 'missing_start' : (terminal ? 'updatedAt' : 'evalTime_open'),
        result: typeof raw.result === 'string' ? raw.result : undefined,
        reason: typeof raw.reason === 'string' ? raw.reason : undefined,
      })
    }
  }
  const total = tasks.length
  const done = tasks.filter(task => task.status === 'done').length
  const cancelled = tasks.filter(task => task.status === 'cancelled').length
  const open = tasks.filter(task => task.open).length
  const durations = tasks.map(task => task.durationDays).filter(Number.isFinite)
  const byOwner = ownerRows(tasks, botName, 'group')
  return {
    overall: {
      total, done, cancelled, open,
      statusCounts: countBy(tasks.map(task => task.status)),
      completionRate: policy.groupTaskDenominator === 'all' ? rate(done, total)
        : rate(done, done + cancelled),
      denominator: policy.groupTaskDenominator,
    },
    byOwner,
    cycle: {
      stat: policy.cycleStat,
      meanDays: round(mean(durations), 4),
      count: durations.length,
      openIncluded: tasks.filter(task => task.open && Number.isFinite(task.durationDays)).length,
      definition: 'startedAt_to_updatedAt_or_eval_time',
    },
    tasks,
  }
}

export function computeDelegatedWorks(groups, coordination, evalTime, botName, policy = METRIC_POLICY) {
  const groupIds = new Set(groups.map(group => group.id))
  const works = []
  for (const work of coordination?.formalWorks ?? []) {
    if (typeof work.roomId !== 'string' || !groupIds.has(work.roomId)) continue
    const status = typeof work.status === 'string' ? work.status : 'unknown'
    const terminal = WORK_TERMINAL.has(status)
    const start = Number.isFinite(work.startedAt) ? work.startedAt : (Number.isFinite(work.createdAt) ? work.createdAt : undefined)
    const end = terminal ? (Number.isFinite(work.finishedAt) ? work.finishedAt : (Number.isFinite(work.updatedAt) ? work.updatedAt : evalTime)) : evalTime
    const durationDays = daysBetween(start, end)
    const group = groups.find(item => item.id === work.roomId)
    works.push({
      groupId: work.roomId,
      groupName: group?.name ?? work.roomId,
      workId: work.workId,
      workRef: work.workRef,
      botId: work.botId ?? 'unknown',
      botName: botName(work.botId ?? 'unknown'),
      title: work.title,
      status,
      open: !terminal,
      startedAt: start ?? null,
      finishedAt: Number.isFinite(end) ? end : null,
      durationDays: durationDays === null ? null : round(durationDays, 4),
      durationSource: Number.isFinite(work.startedAt) ? 'started_at' : (Number.isFinite(work.createdAt) ? 'created_at' : 'missing_start'),
      kind: work.kind,
      resultSummary: work.resultSummary,
    })
  }
  const total = works.length
  const done = works.filter(work => work.status === 'done').length
  const failed = works.filter(work => work.status === 'failed').length
  const stopped = works.filter(work => work.status === 'stopped').length
  const open = works.filter(work => work.open).length
  const durations = works.map(work => work.durationDays).filter(Number.isFinite)
  const byOwner = ownerRows(works, botName, 'work')
  return {
    overall: {
      total, done, failed, stopped, open,
      statusCounts: countBy(works.map(work => work.status)),
      completionRate: policy.delegatedWorkDenominator === 'all' ? rate(done, total) : rate(done, done + failed + stopped),
      denominator: policy.delegatedWorkDenominator,
    },
    byOwner,
    cycle: {
      stat: policy.cycleStat,
      meanDays: round(mean(durations), 4),
      count: durations.length,
      openIncluded: works.filter(work => work.open && Number.isFinite(work.durationDays)).length,
      definition: 'started_at_or_created_at_to_finished_at_or_eval_time',
    },
    works,
    note: '仅统计有委派 call 关联的 delegate_work（E10）；foreground、外部 API run、room report 等 work 不在任务质量内。',
  }
}
