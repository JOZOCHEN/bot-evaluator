// Read-only view over DS Bot's state.json. Only the fields needed for evaluation are
// extracted; message bodies, memories, private archives and credentials are discarded.
import { readFile } from 'node:fs/promises'
import { isObject, clone } from './util.js'

function string(value) {
  return typeof value === 'string' && value !== '' ? value : undefined
}

function number(value) {
  return Number.isFinite(value) ? value : undefined
}

function normalizeGoal(goal) {
  if (!isObject(goal)) return undefined
  const stages = Array.isArray(goal.stages) ? goal.stages.filter(isObject).map(stage => ({
    id: string(stage.id),
    title: string(stage.title) ?? '',
    acceptance: typeof stage.acceptance === 'string' ? stage.acceptance : '',
    status: string(stage.status) ?? 'pending',
    passedAt: number(stage.passedAt),
    reworks: number(stage.reworks) ?? 0,
    feedback: typeof stage.feedback === 'string' ? stage.feedback : undefined,
    evidence: typeof stage.evidence === 'string' ? stage.evidence : undefined,
    tasks: Array.isArray(stage.tasks) ? stage.tasks.filter(isObject).map(task => ({
      id: string(task.id),
      botId: string(task.botId),
      task: typeof task.task === 'string' ? task.task : '',
      status: string(task.status) ?? 'pending',
      note: typeof task.note === 'string' ? task.note : undefined,
    })) : [],
  })) : []
  const events = Array.isArray(goal.events) ? goal.events.filter(isObject).map(event => ({
    at: number(event.at),
    kind: string(event.kind),
    by: string(event.by),
    stage: string(event.stage),
    text: typeof event.text === 'string' ? event.text : undefined,
  })) : []
  const createdAt = number(goal.createdAt)
  const startEvent = events.filter(event => event.kind === 'start' && Number.isFinite(event.at)).sort((a, b) => a.at - b.at)[0]
  return {
    id: string(goal.id),
    title: typeof goal.title === 'string' ? goal.title : '',
    status: string(goal.status) ?? '',
    createdAt,
    updatedAt: number(goal.updatedAt),
    startAt: startEvent?.at ?? createdAt,
    by: string(goal.by),
    objective: typeof goal.objective === 'string' ? goal.objective : undefined,
    acceptance: typeof goal.acceptance === 'string' ? goal.acceptance : undefined,
    stages,
    events,
    eventsTruncated: events.length >= 60,
  }
}

function setSession(index, sessionId, entry) {
  if (typeof sessionId !== 'string' || sessionId === '') return
  const existing = index.sessions.get(sessionId)
  // Later entries (group member / room) win over an earlier bot-chat classification.
  if (existing !== undefined && existing.kind !== 'bot_chat' && existing.kind !== 'bot_task' && entry.kind === 'bot_chat') return
  index.sessions.set(sessionId, entry)
  if (entry.botId !== undefined) index.sessionBotId.set(sessionId, entry.botId)
  if (entry.roomId !== undefined) index.sessionRoomId.set(sessionId, entry.roomId)
  if (entry.kind === 'bot_task') index.taskSessions.add(sessionId)
}

export function buildStateIndex(state) {
  const raw = isObject(state) ? state : {}
  const bots = new Map()
  const rooms = new Map()
  const agents = new Map()
  const sessions = new Map()
  const sessionBotId = new Map()
  const sessionRoomId = new Map()
  const taskSessions = new Set()
  const index = { raw, bots, rooms, agents, sessions, sessionBotId, sessionRoomId, taskSessions }

  for (const [key, bot] of Object.entries(isObject(raw.bots) ? raw.bots : {})) {
    if (!isObject(bot)) continue
    const id = string(bot.id) ?? key
    const segments = Array.isArray(bot.segments) ? bot.segments.filter(isObject) : []
    const tasks = Array.isArray(bot.tasks) ? bot.tasks.filter(isObject) : []
    const entry = {
      id,
      name: string(bot.name) ?? id,
      role: string(bot.role) ?? '',
      model: string(bot.model),
      effort: string(bot.effort),
      agentPreset: string(bot.agentPreset),
      instructions: typeof bot.instructions === 'string' ? bot.instructions : '',
      capabilities: Array.isArray(bot.capabilities) ? bot.capabilities.filter(v => typeof v === 'string') : [],
      packs: Array.isArray(bot.packs) ? bot.packs.filter(v => typeof v === 'string') : [],
      workDir: string(bot.workDir),
      private: bot.private === true,
      createdAt: number(bot.createdAt),
      sessionId: string(bot.sessionId),
      segments,
      tasks,
    }
    bots.set(id, entry)
    for (const sid of [id, bot.sessionId, ...segments.map(segment => segment?.sessionId)]) {
      setSession(index, sid, { kind: 'bot_chat', botId: id })
    }
    for (const task of tasks) {
      const taskRoomId = string(task.roomId)
      for (const sid of [task.sessionId, ...(Array.isArray(task.segments) ? task.segments.map(segment => segment?.sessionId) : [])]) {
        setSession(index, sid, { kind: 'bot_task', botId: id, ...(taskRoomId !== undefined ? { roomId: taskRoomId } : {}) })
      }
    }
  }

  for (const [key, room] of Object.entries(isObject(raw.rooms) ? raw.rooms : {})) {
    if (!isObject(room)) continue
    const id = string(room.id) ?? key
    const members = Array.isArray(room.members) ? room.members.filter(v => typeof v === 'string') : []
    const goals = []
    for (const goal of Array.isArray(room.pastGoals) ? room.pastGoals : []) {
      const normalized = normalizeGoal(goal)
      if (normalized !== undefined) goals.push(normalized)
    }
    const current = normalizeGoal(room.goal)
    if (current !== undefined) goals.push(current)
    goals.sort((a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0))
    const entry = {
      id,
      name: string(room.name) ?? id,
      workDir: string(room.workDir),
      members,
      mode: string(room.mode),
      admin: string(room.admin),
      sessionId: string(room.sessionId),
      goals,
      pastGoalCount: Array.isArray(room.pastGoals) ? room.pastGoals.length : 0,
      tasks: isObject(room.tasks) ? room.tasks : {},
      parts: Array.isArray(room.parts) ? room.parts.filter(isObject) : [],
      segments: isObject(room.segments) ? room.segments : {},
      sessionsMap: isObject(room.sessions) ? room.sessions : {},
    }
    rooms.set(id, entry)
    for (const sid of [id, room.sessionId, ...entry.parts.map(part => part.sessionId)]) {
      setSession(index, sid, { kind: 'room', roomId: id })
    }
    for (const [botId, sid] of Object.entries(entry.sessionsMap)) {
      setSession(index, sid, { kind: 'group_member', botId, roomId: id })
    }
    for (const [botId, segments] of Object.entries(entry.segments)) {
      if (!Array.isArray(segments)) continue
      for (const segment of segments) setSession(index, segment?.sessionId, { kind: 'group_member', botId, roomId: id })
    }
  }

  for (const [key, agent] of Object.entries(isObject(raw.agents) ? raw.agents : {})) {
    if (!isObject(agent)) continue
    const id = string(agent.id) ?? key
    agents.set(id, { id, name: string(agent.name) ?? id, sessions: Array.isArray(agent.sessions) ? agent.sessions.filter(v => typeof v === 'string') : [] })
    for (const sid of agents.get(id).sessions) {
      setSession(index, sid, { kind: 'agent', agentId: id, ownerId: `agent:${id}` })
    }
  }

  index.mainBotIds = Array.isArray(raw.mainBotIds) ? raw.mainBotIds.filter(v => typeof v === 'string') : []
  index.capabilities = isObject(raw.capabilities) && isObject(raw.capabilities.items) ? raw.capabilities.items : {}
  return index
}

export async function loadStateIndex(home) {
  const statePath = `${home}/state.json`
  const text = await readFile(statePath, 'utf8')
  return buildStateIndex(JSON.parse(text))
}

/** Project groups: rooms with at least one group_goal (current or archived). */
export function projectGroups(index, config) {
  const excluded = new Set(Array.isArray(config?.excludedGroupIds) ? config.excludedGroupIds : [])
  const groups = []
  for (const room of index.rooms.values()) {
    if (room.goals.length === 0) continue
    const firstGoal = room.goals[0]
    const firstGoalAt = firstGoal.createdAt
    const issues = []
    if (room.pastGoalCount >= 5) issues.push('past_goals_limit_reached')
    if (room.goals.some(goal => goal.eventsTruncated)) issues.push('goal_events_truncated')
    groups.push({
      id: room.id,
      name: room.name,
      workDir: room.workDir,
      members: room.members,
      goals: room.goals,
      tasks: room.tasks,
      firstGoalAt,
      startComplete: issues.length === 0,
      issues,
      excluded: excluded.has(room.id),
    })
  }
  groups.sort((a, b) => (a.firstGoalAt ?? 0) - (b.firstGoalAt ?? 0) || a.name.localeCompare(b.name))
  return groups
}

export function botNameOf(index, botId, fallback = '') {
  if (typeof botId !== 'string' || botId === '') return fallback
  return index.bots.get(botId)?.name ?? fallback
}

export function roomsOfBot(index, botId) {
  const out = []
  for (const room of index.rooms.values()) {
    if (room.members.includes(botId) || Object.hasOwn(room.sessionsMap, botId)) out.push(room)
  }
  return out
}

export function cloneRoom(room) {
  return clone({
    id: room.id,
    name: room.name,
    workDir: room.workDir,
    members: room.members,
    goals: room.goals,
  })
}
