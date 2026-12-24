// Token attribution and aggregation. Every number here comes from usage.sqlite's
// four token buckets; calls is an auxiliary count and never part of the total.
import { METRIC_POLICY } from './config.js'

const TOKEN_FIELDS = ['input', 'output', 'cacheRead', 'cacheWrite']

export function emptyBucket() {
  return { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, calls: 0, total: 0 }
}

export function addTokens(target, row) {
  target.input += row.input ?? 0
  target.output += row.output ?? 0
  target.cacheRead += row.cacheRead ?? 0
  target.cacheWrite += row.cacheWrite ?? 0
  target.calls += row.calls ?? 0
  target.total = target.input + target.output + target.cacheRead + target.cacheWrite
  return target
}

function rowTokens(row) {
  return {
    input: row.input ?? 0,
    output: row.output ?? 0,
    cacheRead: row.cacheRead ?? 0,
    cacheWrite: row.cacheWrite ?? 0,
    calls: row.calls ?? 0,
    total: (row.input ?? 0) + (row.output ?? 0) + (row.cacheRead ?? 0) + (row.cacheWrite ?? 0),
  }
}

export function buildAttribution({ stateIndex, usageOwners, sessionParents, coordination, evaluatorBotId }) {
  const parents = sessionParents instanceof Map ? sessionParents : new Map()
  const owners = usageOwners instanceof Map ? usageOwners : new Map()
  const workSessionRoom = coordination?.sessionRoom instanceof Map ? coordination.sessionRoom : new Map()

  function stateRoomName(roomId) {
    return stateIndex.rooms.get(roomId)?.name ?? roomId
  }

  function ancestors(sessionId) {
    const chain = []
    const seen = new Set([sessionId])
    let current = parents.get(sessionId)
    for (let depth = 0; depth < 32 && typeof current === 'string' && current !== '' && !seen.has(current); depth += 1) {
      seen.add(current)
      chain.push(current)
      current = parents.get(current)
    }
    return chain
  }

  function parentContext(sessionId) {
    let roomId
    let botId
    let usageOwner
    let isTask = false
    for (const ancestor of ancestors(sessionId)) {
      const entry = stateIndex.sessions.get(ancestor)
      if (entry !== undefined) {
        if (roomId === undefined && typeof entry.roomId === 'string') roomId = entry.roomId
        if (botId === undefined && typeof entry.botId === 'string') botId = entry.botId
        if (entry.kind === 'bot_task') isTask = true
      }
      if (roomId === undefined) {
        const workRoom = workSessionRoom.get(ancestor)
        if (typeof workRoom === 'string') roomId = workRoom
      }
      if (usageOwner === undefined) usageOwner = owners.get(ancestor)
      if (botId === undefined && typeof usageOwner?.owner === 'string' && !usageOwner.owner.startsWith('room:') && !usageOwner.owner.startsWith('agent:') && usageOwner.owner !== 'other') botId = usageOwner.owner
    }
    return { roomId, botId, usageOwner, isTask, hasParent: parents.has(sessionId) }
  }

  function resolve(sessionId) {
    const entry = stateIndex.sessions.get(sessionId)
    const usageOwner = owners.get(sessionId)
    const parent = parentContext(sessionId)
    let roomId = typeof entry?.roomId === 'string' ? entry.roomId : undefined
    if (roomId === undefined) roomId = workSessionRoom.get(sessionId)
    if (roomId === undefined) roomId = parent.roomId
    let botId = typeof entry?.botId === 'string' ? entry.botId : undefined
    if (botId === undefined) botId = parent.botId
    if (botId === undefined && typeof usageOwner?.owner === 'string'
      && !usageOwner.owner.startsWith('room:') && !usageOwner.owner.startsWith('agent:') && usageOwner.owner !== 'other') {
      botId = usageOwner.owner
    }
    let ownerKind = 'other'
    let ownerId = 'other'
    let ownerName = usageOwner?.name ?? ''
    if (entry?.kind === 'room') {
      ownerKind = 'room'
      ownerId = `room:${entry.roomId}`
      roomId = entry.roomId
      ownerName = stateRoomName(entry.roomId)
    } else if (entry?.kind === 'agent') {
      ownerKind = 'agent'
      ownerId = entry.ownerId ?? `agent:${entry.agentId}`
      ownerName = stateIndex.agents.get(entry.agentId)?.name ?? ownerName
    } else if (typeof usageOwner?.owner === 'string' && usageOwner.owner.startsWith('room:')) {
      ownerKind = 'room'
      ownerId = usageOwner.owner
      if (roomId === undefined) roomId = usageOwner.owner.slice('room:'.length)
      if (ownerName === '') ownerName = stateRoomName(roomId)
    } else if (typeof usageOwner?.owner === 'string' && usageOwner.owner.startsWith('agent:')) {
      ownerKind = 'agent'
      ownerId = usageOwner.owner
      if (ownerName === '') ownerName = stateIndex.agents.get(ownerId.slice('agent:'.length))?.name ?? ownerId
    } else if (typeof botId === 'string' && botId !== '') {
      ownerKind = 'bot'
      ownerId = botId
      if (ownerName === '') ownerName = stateIndex.bots.get(botId)?.name ?? botId
    }
    if (roomId !== undefined && ownerKind === 'room' && ownerName === '') ownerName = stateRoomName(roomId)
    const isTask = stateIndex.taskSessions.has(sessionId) || parent.isTask || entry?.kind === 'bot_task'
    const sessionType = entry?.kind === 'bot_chat' ? 'bot_chat'
      : entry?.kind === 'group_member' ? 'bot_group'
        : entry?.kind === 'bot_task' ? 'bot_task'
          : entry?.kind === 'room' ? 'room'
            : entry?.kind === 'agent' ? 'agent'
              : parent.hasParent ? 'subagent' : 'other'
    const isEvaluator = ownerKind === 'bot' && typeof evaluatorBotId === 'string' && evaluatorBotId !== '' && botId === evaluatorBotId
    return {
      sessionId,
      roomId,
      roomName: roomId !== undefined ? stateRoomName(roomId) : undefined,
      botId: ownerKind === 'bot' ? botId : undefined,
      ownerKind,
      ownerId,
      ownerName,
      sessionType,
      isTask,
      isSubagent: sessionType === 'subagent',
      isEvaluator,
    }
  }

  return { resolve, ancestors }
}

export function tokenCategory(info, kind) {
  if (info.isEvaluator) return 'evaluator'
  const k = String(kind ?? 'other').toLowerCase()
  if (k !== 'turn') {
    if (['compaction', 'title', 'memory', 'memory_review', 'memory-review', 'summary', 'summarize'].includes(k)) return 'memory_compaction_title'
    return 'other_purpose'
  }
  if (info.isTask) return 'scheduled_background'
  if (info.isSubagent) return 'subagent_delegation'
  if (info.sessionType === 'room' || info.sessionType === 'bot_group' || info.sessionType === 'bot_chat' || info.sessionType === 'agent') return 'main_group_chat'
  return 'other'
}

function ensure(map, key, init) {
  if (!map.has(key)) map.set(key, init())
  return map.get(key)
}

function blankRow() {
  return { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, calls: 0, total: 0 }
}

function emptySummary() {
  return {
    totals: {
      evaluatedBots: blankRow(),
      groupOverhead: blankRow(),
      projectGroup: blankRow(),
      evaluator: blankRow(),
      allAttributable: blankRow(),
    },
    byBot: [],
    byBotModel: [],
    groupOverhead: [],
    evaluator: [],
    byCategory: [],
    byPurpose: [],
    groups: [],
  }
}

export function sumTokensForGroup({ calls, attribution, group, from, to, evaluatorBotId, includePurpose = false, policy = METRIC_POLICY }) {
  const summary = emptySummary()
  const byBot = new Map()
  const byBotModel = new Map()
  const overhead = new Map()
  const evaluator = new Map()
  const byCategory = new Map()
  const byPurpose = new Map()
  const effectiveFrom = Math.max(Number.isFinite(from) ? from : -Infinity, group.firstGoalAt ?? -Infinity)
  const effectiveTo = Number.isFinite(to) ? to : Infinity
  if (effectiveFrom > effectiveTo) return summary

  for (const call of calls) {
    if (call.time < effectiveFrom || call.time > effectiveTo) continue
    const info = attribution.resolve(call.session)
    if (info.roomId !== group.id) continue
    const tokens = rowTokens(call)
    const category = tokenCategory(info, call.kind)
    const modelKey = `${call.provider || ''}/${call.model || ''}`
    addTokens(ensure(byCategory, category, () => ({ category, ...blankRow() })), tokens)
    if (includePurpose) addTokens(ensure(byPurpose, call.kind, () => ({ kind: call.kind, ...blankRow() })), tokens)

    if (info.ownerKind === 'bot' && !info.isEvaluator) {
      addTokens(summary.totals.evaluatedBots, tokens)
      const bot = ensure(byBot, info.botId, () => ({ groupId: group.id, groupName: group.name, botId: info.botId, botName: info.ownerName, ...blankRow() }))
      addTokens(bot, tokens)
      const model = ensure(byBotModel, `${info.botId}\n${modelKey}`, () => ({ botId: info.botId, botName: info.ownerName, provider: call.provider || '', model: call.model || '', modelRef: modelKey, ...blankRow() }))
      addTokens(model, tokens)
    } else if (info.isEvaluator) {
      addTokens(summary.totals.evaluator, tokens)
      const row = ensure(evaluator, `${info.botId}`, () => ({ groupId: group.id, groupName: group.name, botId: info.botId, botName: info.ownerName, ...blankRow() }))
      addTokens(row, tokens)
    } else {
      if (!policy.includeNonBotGroupTokens) continue
      addTokens(summary.totals.groupOverhead, tokens)
      const row = ensure(overhead, `${info.ownerKind}\n${info.ownerId}\n${info.ownerName}`, () => ({ groupId: group.id, groupName: group.name, ownerKind: info.ownerKind, ownerId: info.ownerId, name: info.ownerName, ...blankRow() }))
      addTokens(row, tokens)
    }
  }
  // U1 (effective): 项目群合计 = 被评估 Bot + 群会话/非 Bot + Evaluator 自身（可归属部分）。
  summary.totals.projectGroup = {
    input: summary.totals.evaluatedBots.input + summary.totals.groupOverhead.input + summary.totals.evaluator.input,
    output: summary.totals.evaluatedBots.output + summary.totals.groupOverhead.output + summary.totals.evaluator.output,
    cacheRead: summary.totals.evaluatedBots.cacheRead + summary.totals.groupOverhead.cacheRead + summary.totals.evaluator.cacheRead,
    cacheWrite: summary.totals.evaluatedBots.cacheWrite + summary.totals.groupOverhead.cacheWrite + summary.totals.evaluator.cacheWrite,
    calls: summary.totals.evaluatedBots.calls + summary.totals.groupOverhead.calls + summary.totals.evaluator.calls,
  }
  summary.totals.projectGroup.total = summary.totals.projectGroup.input + summary.totals.projectGroup.output + summary.totals.projectGroup.cacheRead + summary.totals.projectGroup.cacheWrite
  summary.totals.allAttributable = { ...summary.totals.projectGroup }
  summary.byBot = [...byBot.values()]
  summary.byBotModel = [...byBotModel.values()]
  summary.groupOverhead = [...overhead.values()]
  summary.evaluator = [...evaluator.values()]
  summary.byCategory = [...byCategory.values()]
  summary.byPurpose = [...byPurpose.values()]
  summary.groups = [{ groupId: group.id, groupName: group.name, totals: structuredClone(summary.totals) }]
  return summary
}

export function mergeTokenSummaries(summaries) {
  const out = emptySummary()
  const maps = {
    byBot: new Map(), byBotModel: new Map(), groupOverhead: new Map(), evaluator: new Map(), byCategory: new Map(), byPurpose: new Map(),
  }
  const keyOf = {
    byBot: row => `${row.groupId}\n${row.botId}`,
    byBotModel: row => `${row.botId}\n${row.modelRef ?? row.model}`,
    groupOverhead: row => `${row.groupId}\n${row.ownerKind}\n${row.ownerId}\n${row.name}`,
    evaluator: row => `${row.groupId}\n${row.botId}`,
    byCategory: row => row.category,
    byPurpose: row => row.kind,
  }
  for (const summary of summaries) {
    for (const key of Object.keys(out.totals)) addTokens(out.totals[key], summary.totals[key])
    for (const field of Object.keys(maps)) {
      for (const row of summary[field]) {
        const key = keyOf[field](row)
        const target = maps[field].get(key)
        if (target === undefined) maps[field].set(key, { ...row })
        else addTokens(target, row)
      }
    }
    out.groups.push(...(summary.groups ?? []))
  }
  for (const field of Object.keys(maps)) out[field] = [...maps[field].values()]
  return out
}

export function emptyTokenSummary() {
  return emptySummary()
}

export function addZeroBotRows(summary, bots, group) {
  // Keep group members visible with zero tokens (D04: all Bots are in scope).
  const existing = new Set(summary.byBot.filter(row => row.groupId === group.id).map(row => row.botId))
  for (const bot of bots) {
    if (existing.has(bot.id)) continue
    summary.byBot.push({ groupId: group.id, groupName: group.name, botId: bot.id, botName: bot.name, ...blankRow() })
  }
  summary.byBot.sort((a, b) => a.groupId.localeCompare(b.groupId) || (b.total - a.total) || a.botName.localeCompare(b.botName))
}

export { TOKEN_FIELDS }
