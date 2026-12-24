// Top-level read-only evaluation assembly: scope, token, quality, task and snapshot data.
import { METRIC_POLICY, SCOPE_SCHEMA, STATS_SCHEMA, RECONCILE_SCHEMA } from './config.js'
import { loadStateIndex, projectGroups, botNameOf } from './state.js'
import { readUsageData, readSlotTotals } from './usage.js'
import { readCoordination } from './coordination.js'
import { readSessionParents } from './session-query.js'
import { collectReviewRecords } from './review.js'
import { buildAttribution, sumTokensForGroup, mergeTokenSummaries, addZeroBotRows, emptyTokenSummary } from './tokens.js'
import { computeStageTasks, computeGroupTasks, computeDelegatedWorks } from './tasks.js'
import { computeReviewGates, computeDefects, recordEligible } from './quality.js'
import { buildSnapshot } from './snapshot.js'
import { allowedBotIds } from './access.js'
import { daysBetween, isObject, round, toIso } from './util.js'
import { buildHostOwnerResolver, compareGroupWindow, compareSourceWindow, makeHourKey, usageGroupsOfState } from './reconcile.js'

function groupScope(group, from, to) {
  const start = group.firstGoalAt
  const effectiveFrom = Math.max(Number.isFinite(from) ? from : start, start ?? -Infinity)
  const effectiveTo = Number.isFinite(to) ? to : Infinity
  return { effectiveFrom, effectiveTo, valid: Number.isFinite(effectiveFrom) && effectiveFrom <= effectiveTo }
}

function reviewDiagnosticsText(diag) {
  return `${diag.groupName ?? diag.groupId ?? 'group'}: ${diag.pattern ?? diag.file ?? ''} ${diag.reason ?? ''}`.trim()
}

export async function loadContext({ home, config, ctx, sessionParents, now = Date.now(), groupIds, from, to }) {
  const stateIndex = await loadStateIndex(home)
  const allGroups = projectGroups(stateIndex, config)
  const selected = allGroups.filter(group => !group.excluded && (Array.isArray(groupIds) && groupIds.length > 0 ? groupIds.includes(group.id) : true))
  const minStart = selected.map(group => group.firstGoalAt).filter(Number.isFinite).sort((a, b) => a - b)[0]
  const queryFrom = Number.isFinite(from) ? from : minStart
  const queryTo = Number.isFinite(to) ? to : now
  const usage = await readUsageData(home, { from: queryFrom, to: queryTo })
  if (usage.blocked) throw new Error(`E11 SQLite 旁文件状态异常，拒绝读取：${usage.error ?? '宿主目录旁文件状态异常'}`)
  const coordination = await readCoordination(home)
  if (coordination.blocked) throw new Error(`E11 SQLite 旁文件状态异常，拒绝读取：${coordination.error ?? '宿主目录旁文件状态异常'}`)
  let parents = sessionParents
  let parentSource = 'provided'
  let parentWarnings = []
  if (!(parents instanceof Map)) {
    const read = await readSessionParents(ctx)
    parents = read.parents
    parentSource = read.source
    parentWarnings = read.warnings
  }
  const review = await collectReviewRecords({ groups: selected, config })
  const attribution = buildAttribution({
    stateIndex,
    usageOwners: usage.owners,
    sessionParents: parents,
    coordination,
    evaluatorBotId: config.evaluatorBotId,
  })
  const recordsByGroup = new Map()
  for (const record of review.records) {
    if (!recordsByGroup.has(record.groupId)) recordsByGroup.set(record.groupId, [])
    recordsByGroup.get(record.groupId).push(record)
  }
  return { stateIndex, allGroups, groups: selected, usage, coordination, parents, parentSource, parentWarnings, review, attribution, recordsByGroup, now }
}

function groupCorpus(context, groups) {
  return groups.map(group => {
    const records = context.recordsByGroup.get(group.id) ?? []
    return { group, records }
  })
}

export async function collectStats(options) {
  const { home, config, ctx, sessionParents, now = Date.now(), groupIds, from, to, includePurpose = false } = options
  const context = await loadContext({ home, config, ctx, sessionParents, now, groupIds, from, to })
  const { stateIndex, groups, usage, coordination, review, attribution, recordsByGroup } = context
  const policy = METRIC_POLICY
  const botName = id => botNameOf(stateIndex, id, id)
  const warnings = []
  warnings.push(...usage.warnings.map(text => `usage: ${text}`))
  warnings.push(...coordination.warnings.map(text => `coordination: ${text}`))
  warnings.push(...context.parentWarnings.map(text => `session-lineage: ${text}`))
  if (context.parentSource === 'none') warnings.push('session-lineage: 父会话关系不可用，子会话可能无法归入项目群')
  for (const diag of review.diagnostics) warnings.push(`review: ${reviewDiagnosticsText(diag)}`)
  for (const group of groups) {
    if (group.issues.includes('past_goals_limit_reached')) warnings.push(`coverage: ${group.name} 的 pastGoals 已达宿主上限 5，更早 goal 可能被截断，项目起点不能确认完整`)
    if (group.issues.includes('goal_events_truncated')) warnings.push(`coverage: ${group.name} 的 goal events 可能被截断，阶段事件不完整`)
  }
  const minStart = groups.map(group => group.firstGoalAt).filter(Number.isFinite).sort((a, b) => a - b)[0]
  if (!usage.available) warnings.push('coverage: usage.sqlite 不可用，Token 无法统计')
  else if (Number.isFinite(usage.range?.from) && Number.isFinite(minStart) && usage.range.from > minStart) {
    warnings.push('coverage: usage.sqlite 可见记录晚于项目起点，早期 Token 可能缺失')
  }
  if (!coordination.available) warnings.push('coverage: coordination.sqlite 不可用，委派 Work 无法统计')
  const evaluatorBotId = config.evaluatorBotId
  const evaluatorExists = evaluatorBotId !== '' && stateIndex.bots.has(evaluatorBotId)
  if (evaluatorBotId === '') {
    const named = [...stateIndex.bots.values()].find(bot => bot.name === 'Evaluator')
    if (named !== undefined) warnings.push('access: 检测到名为 Evaluator 的 Bot，但配置里尚未绑定 Evaluator Bot ID；其 Token 未单列')
  } else if (!evaluatorExists) warnings.push('access: 配置的 Evaluator Bot ID 不在当前 Bot 列表中')
  const scopeFrom = groups.map(group => groupScope(group, from, to).effectiveFrom).filter(Number.isFinite).sort((a, b) => a - b)[0]
  const scopeTo = Number.isFinite(to) ? to : now
  const scope = {
    groupIds: groups.map(group => group.id),
    groups: groups.map(group => {
      const range = groupScope(group, from, to)
      return { id: group.id, name: group.name, firstGoalAt: group.firstGoalAt, from: range.effectiveFrom, to: range.effectiveTo, startComplete: group.startComplete, issues: group.issues }
    }),
    from: Number.isFinite(scopeFrom) ? scopeFrom : null,
    to: scopeTo,
    timeZone: config.timeZone,
    numberFormat: config.numberFormat,
    defaultTaskLevel: config.defaultTaskLevel,
    excludedGroupIds: config.excludedGroupIds,
    includePurpose: includePurpose === true || config.showPurpose === true,
  }

  const groupSummaries = []
  for (const group of groups) {
    const range = groupScope(group, from, to)
    const summary = range.valid
      ? sumTokensForGroup({ calls: usage.calls, attribution, group, from: range.effectiveFrom, to: range.effectiveTo, evaluatorBotId, includePurpose: scope.includePurpose, policy })
      : emptyTokenSummary()
    const members = group.members.map(id => stateIndex.bots.get(id)).filter(bot => bot !== undefined && bot.id !== evaluatorBotId)
    addZeroBotRows(summary, members, group)
    if (evaluatorExists && group.members.includes(evaluatorBotId) && !summary.evaluator.some(row => row.groupId === group.id)) {
      summary.evaluator.push({ groupId: group.id, groupName: group.name, botId: evaluatorBotId, botName: botName(evaluatorBotId), input: 0, output: 0, cacheRead: 0, cacheWrite: 0, calls: 0, total: 0 })
    }
    groupSummaries.push(summary)
  }
  const tokens = mergeTokenSummaries(groupSummaries)
  if (!scope.includePurpose) tokens.byPurpose = []

  const stageTasks = computeStageTasks(groups, now, botName, policy)
  const groupTasks = computeGroupTasks(groups, now, botName, policy)
  const delegatedWorks = computeDelegatedWorks(groups, coordination, now, botName, policy)

  const stageSlices = stageTasks.byStage.map(stage => {
    const group = groups.find(item => item.id === stage.groupId)
    const range = group !== undefined ? groupScope(group, from, to) : { valid: false, effectiveFrom: -Infinity, effectiveTo: Infinity }
    let sliceFrom = stage.from
    let sliceTo = stage.to
    if (Number.isFinite(sliceFrom)) sliceFrom = Math.max(sliceFrom, range.effectiveFrom)
    if (Number.isFinite(sliceTo)) sliceTo = Math.min(sliceTo, range.effectiveTo)
    if (!Number.isFinite(sliceFrom) || !Number.isFinite(sliceTo) || sliceFrom > sliceTo || group === undefined || !range.valid) {
      sliceFrom = null
      sliceTo = null
    }
    const sliceTokens = sliceFrom !== null && group !== undefined
      ? sumTokensForGroup({ calls: usage.calls, attribution, group, from: sliceFrom, to: sliceTo, evaluatorBotId, includePurpose: scope.includePurpose, policy })
      : emptyTokenSummary()
    if (!scope.includePurpose) sliceTokens.byPurpose = []
    const records = recordsByGroup.get(stage.groupId) ?? []
    const stageRef = { id: stage.stageId, title: stage.stageTitle }
    const gates = computeReviewGates(records, { stage: stageRef })
    const defects = computeDefects(records, { stage: stageRef })
    return {
      groupId: stage.groupId,
      groupName: stage.groupName,
      goalId: stage.goalId,
      goalTitle: stage.goalTitle,
      stageId: stage.stageId,
      stageTitle: stage.stageTitle,
      stageIndex: stage.stageIndex,
      status: stage.status,
      from: stage.from,
      to: stage.to,
      sliceFrom,
      sliceTo,
      open: stage.open,
      durationDays: stage.durationDays,
      reworks: stage.reworks,
      autoDoneByHost: stage.autoDoneByHost,
      stageTasks: {
        tasks: stage.tasks,
        byOwner: stage.byOwner,
      },
      tokens: sliceTokens,
      reviewGates: gates.gates,
      reviewGateStats: gates.stats,
      defects,
    }
  })

  const selectedRecords = groups.flatMap(group => recordsByGroup.get(group.id) ?? [])
  const gates = computeReviewGates(selectedRecords)
  const defects = computeDefects(selectedRecords)
  const eligibleRecords = selectedRecords.filter(record => recordEligible(record).eligible)
  const unconfirmedRecords = gates.ineligibleRecords.map(record => ({
    groupId: record.groupId,
    recordId: record.recordId,
    stage: record.stage,
    reviewType: record.reviewType,
    round: record.round,
    reviewer: record.reviewer,
    reviewee: record.reviewee,
    conclusion: record.conclusion,
    firstPass: record.firstPass,
    valid: record.valid,
    eligibilityReason: recordEligible(record).reason,
    validationErrors: record.validationErrors,
  }))

  const snapshots = buildSnapshot({ stateIndex, evaluatorBotId, generatedAt: now })
  const stageTaskTotal = stageTasks.overall.total
  const samples = {
    groups: groups.length,
    goals: groups.reduce((sum, group) => sum + group.goals.length, 0),
    stages: stageTasks.byStage.length,
    stageTasks: stageTaskTotal,
    groupTasks: groupTasks.overall.total,
    delegatedWorks: delegatedWorks.overall.total,
    reviewRecords: selectedRecords.length,
    eligibleReviewRecords: eligibleRecords.length,
    unconfirmedReviewRecords: unconfirmedRecords.length,
    effectiveDefects: defects.effectiveCount,
    unconfirmedDefects: defects.unconfirmed.length,
    coveredDays: round(daysBetween(minStart, now), 2),
  }

  const coverage = {
    usageRange: { from: usage.range?.from ?? null, to: usage.range?.to ?? null, count: usage.range?.count ?? 0, mode: usage.mode },
    projectStartMin: Number.isFinite(minStart) ? minStart : null,
    sessionParentSource: context.parentSource,
    groups: groups.map(group => ({ id: group.id, name: group.name, firstGoalAt: group.firstGoalAt, startComplete: group.startComplete, issues: group.issues, workDir: group.workDir ?? null })),
    reviewFiles: review.files.length,
    reviewDiagnostics: review.diagnostics,
    warnings,
  }

  return {
    schema: STATS_SCHEMA,
    generatedAt: toIso(now),
    generatedAtMs: now,
    scope,
    coverage,
    samples,
    metrics: {
      status: policy.metricsStatus,
      effectiveSince: policy.metricsEffectiveSince,
      policyVersion: policy.version,
      pendingMetricItems: [...policy.pendingMetricItems],
      policy: {
        includeNonBotGroupTokens: policy.includeNonBotGroupTokens,
        stageTaskDenominator: policy.stageTaskDenominator,
        groupTaskDenominator: policy.groupTaskDenominator,
        delegatedWorkDenominator: policy.delegatedWorkDenominator,
        acceptHostAutoDone: policy.acceptHostAutoDone,
        firstPassRule: policy.firstPassRule,
        cycleStat: policy.cycleStat,
        defectRule: policy.defectRule,
      },
    },
    ownerDefinitions: {
      stageTask: 'goal.stages[].tasks[].botId',
      groupTask: 'room.tasks[].botId',
      delegatedWork: 'works.bot_id (calls.callee_bot_id)',
      reviewGate: 'reviewer -> reviewee / revieweeBot / revieweeRole',
      note: '阶段本体没有负责人字段；阶段任务完成率同时给出整体与按任务负责人 Bot 的结果。',
    },
    tokens,
    quality: {
      defects,
      reviewGates: gates.gates,
      reviewGateStats: gates.stats,
      unconfirmedRecords,
      unconfirmedDefects: defects.unconfirmed,
      taskCompletion: {
        stageTasks,
        groupTasks,
        delegatedWorks,
      },
    },
    stages: stageSlices,
    snapshots,
    configSummary: {
      reportRoot: config.reportRoot,
      archiveLayout: config.archiveLayout,
      filePrefix: config.filePrefix,
      timeZone: config.timeZone,
      numberFormat: config.numberFormat,
      defaultTaskLevel: config.defaultTaskLevel,
      showPurpose: scope.includePurpose,
      showTokenInput: config.showTokenInput,
      showTokenOutput: config.showTokenOutput,
      showTokenCacheRead: config.showTokenCacheRead,
      showTokenCacheWrite: config.showTokenCacheWrite,
      showSnapshot: config.showSnapshot,
      showStageSlices: config.showStageSlices,
      showDefects: config.showDefects,
      showTaskCompletion: config.showTaskCompletion,
      evaluatorBotId: evaluatorBotId || null,
      allowedBotIds: [...allowedBotIds(stateIndex, config)],
      excludedGroupIds: config.excludedGroupIds,
    },
  }
}

export async function collectScope({ home, config, ctx, sessionParents, now = Date.now() }) {
  const stateIndex = await loadStateIndex(home)
  const allGroups = projectGroups(stateIndex, config)
  const included = allGroups.filter(group => !group.excluded)
  const stageTasks = computeStageTasks(included, now, id => botNameOf(stateIndex, id, id), METRIC_POLICY)
  let usageMeta = { available: false, range: { from: null, to: null, count: 0 }, warnings: [] }
  try {
    const usage = await readUsageData(home, { from: 0, to: -1 })
    usageMeta = { available: usage.available, range: usage.range, warnings: usage.warnings, mode: usage.mode }
  } catch (error) { usageMeta = { available: false, range: { from: null, to: null, count: 0 }, warnings: [String(error?.message ?? error)] } }
  return {
    schema: SCOPE_SCHEMA,
    generatedAt: toIso(now),
    policy: METRIC_POLICY,
    groups: allGroups.map(group => ({
      id: group.id,
      name: group.name,
      workDir: group.workDir ?? null,
      firstGoalAt: group.firstGoalAt,
      startComplete: group.startComplete,
      issues: group.issues,
      excluded: group.excluded,
      goals: group.goals.map(goal => ({
        id: goal.id,
        title: goal.title,
        status: goal.status,
        createdAt: goal.createdAt,
        startAt: goal.startAt,
        stages: goal.stages.map(stage => ({ id: stage.id, title: stage.title, status: stage.status, passedAt: stage.passedAt ?? null, tasks: stage.tasks.length, reworks: stage.reworks ?? 0 })),
      })),
    })),
    includedGroupIds: included.map(group => group.id),
    excludedGroupIds: allGroups.filter(group => group.excluded).map(group => group.id),
    stageRanges: stageTasks.byStage.map(stage => ({
      groupId: stage.groupId, groupName: stage.groupName, goalId: stage.goalId, goalTitle: stage.goalTitle,
      stageId: stage.stageId, stageTitle: stage.stageTitle, status: stage.status, from: stage.from, to: stage.to, open: stage.open,
    })),
    usage: usageMeta,
    configSummary: {
      reportRoot: config.reportRoot,
      reviewGlobs: config.reviewGlobs,
      reviewGlobsByGroup: config.reviewGlobsByGroup,
      fieldAliases: config.fieldAliases,
      defaultTaskLevel: config.defaultTaskLevel,
      timeZone: config.timeZone,
      evaluatorBotId: config.evaluatorBotId || null,
      allowedBotIds: [...allowedBotIds(stateIndex, config)],
      chiefBotIds: [...stateIndex.mainBotIds],
    },
    bots: [...stateIndex.bots.values()].map(bot => ({ id: bot.id, name: bot.name, role: bot.role, isMain: stateIndex.mainBotIds.includes(bot.id), isEvaluator: bot.id === config.evaluatorBotId })),
  }
}

export async function collectSnapshot({ home, config, now = Date.now() }) {
  const stateIndex = await loadStateIndex(home)
  const snapshot = buildSnapshot({ stateIndex, evaluatorBotId: config.evaluatorBotId, generatedAt: now })
  return {
    ...snapshot,
    access: {
      chiefBotIds: [...stateIndex.mainBotIds],
      allowedBotIds: [...allowedBotIds(stateIndex, config)],
      evaluatorBotId: config.evaluatorBotId || null,
    },
  }
}

export async function collectReconcile({ home, config, ctx, sessionParents, now = Date.now(), from, to, settingsRows }) {
  const stateIndex = await loadStateIndex(home)
  const allGroups = projectGroups(stateIndex, config)
  const includedGroups = allGroups.filter(group => !group.excluded)
  const usage = await readUsageData(home, { from, to })
  if (usage.blocked) throw new Error(`E11 SQLite 旁文件状态异常，拒绝读取：${usage.error ?? '宿主目录旁文件状态异常'}`)
  const coordination = await readCoordination(home)
  if (coordination.blocked) throw new Error(`E11 SQLite 旁文件状态异常，拒绝读取：${coordination.error ?? '宿主目录旁文件状态异常'}`)
  let parents = sessionParents
  if (!(parents instanceof Map)) {
    const read = await readSessionParents(ctx)
    parents = read.parents
  }
  const attribution = buildAttribution({ stateIndex, usageOwners: usage.owners, sessionParents: parents, coordination, evaluatorBotId: config.evaluatorBotId })
  const groupIdSet = new Set(includedGroups.map(group => group.id))
  const reasonCodes = []
  const mirror = new Map()
  let hasNonGroupUsage = false
  for (const call of usage.calls) {
    const info = attribution.resolve(call.session)
    const owner = info.ownerKind === 'bot' ? info.botId : (info.ownerKind === 'room' || info.ownerKind === 'agent' ? info.ownerId : 'other')
    const modelRef = `${call.provider || ''}/${call.model || ''}`
    const key = `${owner}\u0000${modelRef}\u0000${call.kind}`
    if (!mirror.has(key)) mirror.set(key, { owner, modelRef, kind: call.kind, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, calls: 0 })
    const row = mirror.get(key)
    row.input += call.input
    row.output += call.output
    row.cacheRead += call.cacheRead
    row.cacheWrite += call.cacheWrite
    row.calls += call.calls
    if (info.roomId === undefined || !groupIdSet.has(info.roomId)) hasNonGroupUsage = true
  }
  const slots = await readSlotTotals(home, { from, to })
  let internalConsistent = true
  if (slots.available) {
    const callsMap = new Map()
    for (const call of usage.calls) {
      const key = `${call.session}\u0000${call.provider}\u0000${call.model}\u0000${call.kind}`
      if (!callsMap.has(key)) callsMap.set(key, { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, calls: 0 })
      const row = callsMap.get(key)
      row.input += call.input; row.output += call.output; row.cacheRead += call.cacheRead; row.cacheWrite += call.cacheWrite; row.calls += call.calls
    }
    const slotsMap = new Map()
    for (const slot of slots.slots) {
      const key = `${slot.session}\u0000${slot.provider}\u0000${slot.model}\u0000${slot.kind}`
      if (!slotsMap.has(key)) slotsMap.set(key, { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, calls: 0 })
      const row = slotsMap.get(key)
      row.input += slot.input; row.output += slot.output; row.cacheRead += slot.cacheRead; row.cacheWrite += slot.cacheWrite; row.calls += slot.calls
    }
    for (const [key, row] of callsMap) {
      const other = slotsMap.get(key)
      if (other === undefined || ['input', 'output', 'cacheRead', 'cacheWrite', 'calls'].some(field => row[field] !== other[field])) { internalConsistent = false; break }
    }
  } else {
    internalConsistent = null
  }
  let settingsComparison = { performed: false, match: null, checkedDimensions: 0, mismatches: [] }
  if (Array.isArray(settingsRows) && settingsRows.length > 0) {
    const expected = new Map()
    const nameToId = new Map([...stateIndex.bots.values()].map(bot => [bot.name, bot.id]))
    for (const raw of settingsRows) {
      if (!isObject(raw)) continue
      let owner = raw.botId ?? raw.owner ?? raw.botName ?? raw.name
      if (typeof owner !== 'string' || owner === '') continue
      if (!owner.startsWith('room:') && !owner.startsWith('agent:') && nameToId.has(owner)) owner = nameToId.get(owner)
      const provider = typeof raw.provider === 'string' ? raw.provider : ''
      const model = typeof raw.model === 'string' ? raw.model : (typeof raw.modelRef === 'string' ? raw.modelRef : '')
      const modelRef = typeof raw.modelRef === 'string' ? raw.modelRef : (provider !== '' && model !== '' && !model.includes('/') ? `${provider}/${model}` : model)
      const kind = typeof raw.kind === 'string' ? raw.kind : '*'
      const key = `${owner}\u0000${modelRef}\u0000${kind}`
      const row = expected.get(key) ?? { owner, modelRef, kind, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, calls: 0 }
      for (const field of ['input', 'output', 'cacheRead', 'cacheWrite', 'calls']) row[field] += Number.isFinite(raw[field]) ? raw[field] : 0
      expected.set(key, row)
    }
    const mismatches = []
    for (const row of expected.values()) {
      let actual
      if (row.kind === '*') {
        actual = { owner: row.owner, modelRef: row.modelRef, kind: '*', input: 0, output: 0, cacheRead: 0, cacheWrite: 0, calls: 0 }
        for (const candidate of mirror.values()) {
          if (candidate.owner !== row.owner || candidate.modelRef !== row.modelRef) continue
          for (const field of ['input', 'output', 'cacheRead', 'cacheWrite', 'calls']) actual[field] += candidate[field]
        }
      } else {
        actual = mirror.get(`${row.owner}\u0000${row.modelRef}\u0000${row.kind}`) ?? { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, calls: 0 }
      }
      for (const field of ['input', 'output', 'cacheRead', 'cacheWrite', 'calls']) {
        if ((actual[field] ?? 0) !== row[field]) {
          mismatches.push({ dimension: 'usage', owner: row.owner, modelRef: row.modelRef, kind: row.kind, field })
        }
      }
    }
    settingsComparison = { performed: true, match: mismatches.length === 0, checkedDimensions: expected.size, mismatches }
  }

  // AC-19 L1/L2: automatic same-source reconciliation against host call_slots.
  // The observation side is read from the same usage.sqlite call_slots table that
  // Settings -> Usage reads; no token values are returned (U2).
  const timeZone = config.timeZone || 'Asia/Shanghai'
  const hourOf = makeHourKey(timeZone)
  const allUsage = (Number.isFinite(from) || Number.isFinite(to)) ? await readUsageData(home, {}) : usage
  if (allUsage.blocked) throw new Error(`E11 SQLite 旁文件状态异常，拒绝读取：${allUsage.error ?? '宿主目录旁文件状态异常'}`)
  const allSlots = (Number.isFinite(from) || Number.isFinite(to)) ? await readSlotTotals(home, {}) : slots
  const allTimes = [...allUsage.calls.map(call => call.time), ...allSlots.slots.map(slot => slot.time)].filter(Number.isFinite)
  const minTime = allTimes.length > 0 ? Math.min(...allTimes) : NaN
  const windowFrom = Number.isFinite(from) ? from : (Number.isFinite(minTime) ? minTime : now)
  const windowTo = Number.isFinite(to) ? to : now
  const windowEnd = Math.max(windowFrom, windowTo - 1)
  const fromKey = hourOf(windowFrom)
  const toKey = hourOf(windowEnd)

  const evaluateObservation = (sourceUsage, sourceSlots) => {
    if (!sourceUsage.available || !sourceSlots.available) {
      const unavailable = { performed: false, match: false, checkedDimensions: 0, reasonCodes: ['host_observation_unavailable'] }
      return { sourceConsistency: unavailable, groupProjection: { ...unavailable } }
    }
    const observationAttribution = buildAttribution({
      stateIndex,
      usageOwners: sourceUsage.owners,
      sessionParents: parents,
      coordination,
      evaluatorBotId: config.evaluatorBotId,
    })
    const hostOwnerOf = buildHostOwnerResolver({ stateIndex, usageOwners: sourceUsage.owners, sessionParents: parents })
    const inGroup = usageGroupsOfState(stateIndex)
    const storedKinds = sourceUsage.kinds
    return {
      sourceConsistency: compareSourceWindow({
        calls: sourceUsage.calls,
        slots: sourceSlots.slots,
        timeZone,
        fromKey,
        toKey,
        attribution: observationAttribution,
        hostOwnerOf,
        inGroup,
        storedKinds,
      }),
      groupProjection: compareGroupWindow({
        calls: sourceUsage.calls,
        slots: sourceSlots.slots,
        timeZone,
        fromKey,
        toKey,
        attribution: observationAttribution,
        groups: includedGroups,
        inGroup,
        storedKinds,
      }),
    }
  }

  let evaluation = evaluateObservation(allUsage, allSlots)
  let sourceConsistency = { ...evaluation.sourceConsistency }
  let groupProjection = { ...evaluation.groupProjection }
  if (sourceConsistency.performed && sourceConsistency.match === false && !(sourceConsistency.reasonCodes ?? []).includes('owner_mapping_mismatch')) {
    // Product AC-19 method: a mismatch may be a read-boundary race. Re-read once;
    // a still-mismatching result is an L1 failure with dimension keys only.
    const retryUsage = await readUsageData(home, {})
    if (retryUsage.blocked) throw new Error(`E11 SQLite 旁文件状态异常，拒绝读取：${retryUsage.error ?? '宿主目录旁文件状态异常'}`)
    const retrySlots = await readSlotTotals(home, {})
    const retryEvaluation = evaluateObservation(retryUsage, retrySlots)
    if (retryEvaluation.sourceConsistency.performed && retryEvaluation.sourceConsistency.match) {
      sourceConsistency = { ...retryEvaluation.sourceConsistency, retried: true }
      groupProjection = { ...retryEvaluation.groupProjection, retried: true }
    } else {
      sourceConsistency = {
        ...retryEvaluation.sourceConsistency,
        retried: true,
        reasonCodes: [...new Set([...(retryEvaluation.sourceConsistency.reasonCodes ?? []), 'usage_changed_between_reads'])],
      }
      groupProjection = { ...retryEvaluation.groupProjection, retried: true }
    }
  }

  // Recompute internal consistency over the same local-hour buckets as L1.
  // Comparing raw call times with slot starts at arbitrary from/to boundaries
  // creates false mismatches for the partial first/last 15-minute slot.
  if (allSlots.available) {
    const inHourWindow = ms => {
      if (!Number.isFinite(ms)) return false
      const key = hourOf(ms)
      return key !== '' && key >= fromKey && key <= toKey
    }
    const callsMap = new Map()
    for (const call of allUsage.calls) {
      if (!inHourWindow(call.time)) continue
      const key = `${call.session}\u0000${call.provider}\u0000${call.model}\u0000${call.kind}`
      if (!callsMap.has(key)) callsMap.set(key, { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, calls: 0 })
      const row = callsMap.get(key)
      row.input += call.input; row.output += call.output; row.cacheRead += call.cacheRead; row.cacheWrite += call.cacheWrite; row.calls += call.calls
    }
    const slotsMap = new Map()
    for (const slot of allSlots.slots) {
      if (!inHourWindow(slot.time)) continue
      const key = `${slot.session}\u0000${slot.provider}\u0000${slot.model}\u0000${slot.kind}`
      if (!slotsMap.has(key)) slotsMap.set(key, { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, calls: 0 })
      const row = slotsMap.get(key)
      row.input += slot.input; row.output += slot.output; row.cacheRead += slot.cacheRead; row.cacheWrite += slot.cacheWrite; row.calls += slot.calls
    }
    internalConsistent = true
    for (const key of new Set([...callsMap.keys(), ...slotsMap.keys()])) {
      const a = callsMap.get(key)
      const b = slotsMap.get(key)
      if (a === undefined || b === undefined || ['input', 'output', 'cacheRead', 'cacheWrite', 'calls'].some(field => a[field] !== b[field])) {
        internalConsistent = false
        break
      }
    }
  } else {
    internalConsistent = null
  }

  if (hasNonGroupUsage) reasonCodes.push('non_group_or_unattributed_usage_present')
  if (!usage.available) reasonCodes.push('usage_unavailable')
  if (internalConsistent === false) reasonCodes.push('calls_call_slots_mismatch')
  if (usage.warnings.length > 0) reasonCodes.push('usage_read_warnings')
  for (const code of [...(sourceConsistency.reasonCodes ?? []), ...(groupProjection.reasonCodes ?? [])]) {
    if (!reasonCodes.includes(code)) reasonCodes.push(code)
  }
  if (sourceConsistency.performed === false && !reasonCodes.includes('host_observation_unavailable')) reasonCodes.push('host_observation_unavailable')
  return {
    schema: RECONCILE_SCHEMA,
    generatedAt: toIso(now),
    window: { from: windowFrom, to: windowTo, timeZone },
    internalConsistent,
    sourceConsistency,
    groupProjection,
    settingsComparison,
    reasonCodes,
    note: '本诊断只返回通过/不通过、检查维度数、维度键与原因分类，不输出任何 token 数值或群外/未归属/差额（U2）。sourceConsistency 为 calls 与宿主 call_slots 的 L1 同源自动对账；groupProjection 为项目群口径 L2 对账；settingsRows 仅保留为离线/调试用途。',
  }
}

export function isMetricPolicyEffective() {
  return METRIC_POLICY.metricsStatus === 'effective'
}
