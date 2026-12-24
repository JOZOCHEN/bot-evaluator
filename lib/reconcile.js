// Automatic L1/L2 reconciliation helpers for AC-19.
//
// The observation side is derived from usage.sqlite's host-maintained
// call_slots table (the same table Settings -> Usage reads), using the same
// owner/kind normalization as DS Bot's usageView(). The plugin side is built
// from calls. Only booleans, counts, dimension keys and reason codes leave
// this module; no token values are copied into the result.
import { count, safeNumber } from './util.js'

const SLOT_MS = 15 * 60 * 1000
const TOKEN_FIELDS = ['input', 'output', 'cacheRead', 'cacheWrite', 'calls']

function emptyTokenRow() {
  return { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, calls: 0 }
}

function addCall(row, source) {
  row.input += count(safeNumber(source.input))
  row.output += count(safeNumber(source.output))
  row.cacheRead += count(safeNumber(source.cacheRead ?? source.cache_read))
  row.cacheWrite += count(safeNumber(source.cacheWrite ?? source.cache_write))
  row.calls += count(safeNumber(source.calls, 1))
}

export function makeHourKey(timeZone) {
  let formatter
  try {
    formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23',
    })
  } catch {
    formatter = new Intl.DateTimeFormat('en-CA', {
      year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23', timeZone: 'UTC',
    })
  }
  const cache = new Map()
  return ms => {
    if (!Number.isFinite(ms)) return ''
    // Quarter-hour slots share an hour key; cache by slot to keep large reads cheap.
    const slot = Math.floor(ms / SLOT_MS)
    if (cache.has(slot)) return cache.get(slot)
    const parts = Object.fromEntries(formatter.formatToParts(new Date(ms)).map(({ type, value }) => [type, value]))
    const key = `${parts.year}-${parts.month}-${parts.day} ${parts.hour}`
    cache.set(slot, key)
    return key
  }
}

function ownerKeyOfInfo(info) {
  if (info.ownerKind === 'bot' && typeof info.botId === 'string' && info.botId !== '') return info.botId
  if ((info.ownerKind === 'room' || info.ownerKind === 'agent') && typeof info.ownerId === 'string' && info.ownerId !== '') return info.ownerId
  return 'other'
}

function groupOwnerBucket(info) {
  if (info.isEvaluator && typeof info.botId === 'string') return `evaluator:${info.botId}`
  if (info.ownerKind === 'bot' && typeof info.botId === 'string') return `bot:${info.botId}`
  if (info.ownerKind === 'room' && typeof info.ownerId === 'string') return `nonbot:${info.ownerId}`
  if (info.ownerKind === 'agent' && typeof info.ownerId === 'string') return `nonbot:${info.ownerId}`
  return 'nonbot:other'
}

function normalizedKind(session, kind, { inGroup, storedKinds }) {
  const raw = typeof kind === 'string' && kind !== '' ? kind : 'other'
  if (raw === 'turn') return inGroup.has(session) || storedKinds?.get?.(session) === 'group' ? 'group' : 'chat'
  if (raw === 'handoff' || raw === 'steward') return 'compaction'
  return raw
}

/**
 * Owner mapping equivalent to DS Bot's usage.js liveOwners() + stored owners.
 * `usageOwners` is Map(session -> { owner, name }) from usage.sqlite owners.
 */
export function buildHostOwnerResolver({ stateIndex, usageOwners, sessionParents }) {
  const live = new Map()
  const set = (sessionId, owner) => {
    if (typeof sessionId === 'string' && sessionId !== '' && typeof owner === 'string' && owner !== '') live.set(sessionId, owner)
  }
  for (const bot of stateIndex.bots.values()) {
    set(bot.id, bot.id)
    set(bot.sessionId, bot.id)
    for (const segment of bot.segments ?? []) set(segment?.sessionId, bot.id)
    for (const task of bot.tasks ?? []) {
      set(task.sessionId, bot.id)
      for (const segment of Array.isArray(task.segments) ? task.segments : []) set(segment?.sessionId, bot.id)
    }
  }
  for (const room of stateIndex.rooms.values()) {
    set(room.sessionId, `room:${room.id}`)
    for (const part of room.parts ?? []) set(part?.sessionId, `room:${room.id}`)
    for (const [botId, sessionId] of Object.entries(room.sessionsMap ?? {})) set(sessionId, botId)
    for (const [botId, segments] of Object.entries(room.segments ?? {})) {
      if (!Array.isArray(segments)) continue
      for (const segment of segments) set(segment?.sessionId, botId)
    }
  }
  for (const agent of stateIndex.agents.values()) {
    for (const sessionId of agent.sessions ?? []) set(sessionId, `agent:${agent.id}`)
  }
  const parents = sessionParents instanceof Map ? sessionParents : new Map()
  for (const sessionId of parents.keys()) {
    if (live.has(sessionId)) continue
    let root = sessionId
    for (let depth = 0; parents.has(root) && depth < 32; depth += 1) root = parents.get(root)
    const found = live.get(root) ?? usageOwners?.get?.(root)?.owner
    if (typeof found === 'string' && found !== '') live.set(sessionId, found)
  }
  return sessionId => live.get(sessionId) ?? usageOwners?.get?.(sessionId)?.owner ?? 'other'
}

export function usageGroupsOfState(stateIndex) {
  const inGroup = new Set()
  for (const room of stateIndex.rooms.values()) {
    for (const sessionId of Object.values(room.sessionsMap ?? {})) if (typeof sessionId === 'string') inGroup.add(sessionId)
    for (const segments of Object.values(room.segments ?? {})) {
      if (!Array.isArray(segments)) continue
      for (const segment of segments) if (typeof segment?.sessionId === 'string') inGroup.add(segment.sessionId)
    }
  }
  return inGroup
}

function addRow(map, key, source) {
  if (!map.has(key)) map.set(key, emptyTokenRow())
  addCall(map.get(key), source)
}

function rowKeyOf(row, fields) {
  return fields.map(field => row[field]).join('\u0000')
}

function compareRowMaps(pluginRows, observedRows, { dimension, keyFields, labelKey }) {
  const keys = new Set([...pluginRows.keys(), ...observedRows.keys()])
  const mismatches = []
  let missingInObservation = 0
  let exceedsObservation = 0
  for (const key of keys) {
    const plugin = pluginRows.get(key)
    const observed = observedRows.get(key)
    if (plugin !== undefined && observed === undefined) {
      missingInObservation += 1
      mismatches.push({ dimension, field: 'row', ...labelKey(key), reason: 'row_missing_in_host_observation' })
      continue
    }
    if (plugin === undefined && observed !== undefined) {
      mismatches.push({ dimension, field: 'row', ...labelKey(key), reason: 'row_missing_in_plugin' })
      continue
    }
    if (plugin === undefined || observed === undefined) continue
    for (const field of TOKEN_FIELDS) {
      if (plugin[field] !== observed[field]) {
        if (plugin[field] > observed[field]) exceedsObservation += 1
        mismatches.push({ dimension, field, ...labelKey(key) })
      }
    }
  }
  return { keys, mismatches, missingInObservation, exceedsObservation }
}

/**
 * L1 source-level reconciliation: calls (plugin owner normalization) vs
 * call_slots (host owner normalization) at hour x owner x model x kind.
 */
export function compareSourceWindow({
  calls, slots, timeZone, fromKey, toKey, attribution, hostOwnerOf, inGroup, storedKinds,
}) {
  const hourOf = makeHourKey(timeZone)
  const pluginRows = new Map()
  const observedRows = new Map()
  const sessions = new Set()
  const inWindow = ms => {
    if (!Number.isFinite(ms)) return false
    const key = hourOf(ms)
    return key !== '' && key >= fromKey && key <= toKey
  }
  for (const call of calls) {
    if (!inWindow(call.time)) continue
    const session = call.session ?? ''
    const info = attribution.resolve(session)
    const owner = ownerKeyOfInfo(info)
    const kind = normalizedKind(session, call.kind, { inGroup, storedKinds })
    const modelRef = `${call.provider || ''}/${call.model || ''}`
    const key = `${hourOf(call.time)}\u0000${owner}\u0000${modelRef}\u0000${kind}`
    addRow(pluginRows, key, call)
    if (session !== '') sessions.add(session)
  }
  for (const slot of slots) {
    if (!inWindow(slot.time)) continue
    const session = slot.session ?? ''
    const owner = hostOwnerOf(session)
    const kind = normalizedKind(session, slot.kind, { inGroup, storedKinds })
    const modelRef = `${slot.provider || ''}/${slot.model || ''}`
    const key = `${hourOf(slot.time)}\u0000${owner}\u0000${modelRef}\u0000${kind}`
    addRow(observedRows, key, slot)
    if (session !== '') sessions.add(session)
  }
  const ownerMismatches = []
  let ownerMappingMismatchCount = 0
  for (const session of sessions) {
    const pluginOwner = ownerKeyOfInfo(attribution.resolve(session))
    const hostOwner = hostOwnerOf(session)
    if (pluginOwner !== hostOwner) {
      ownerMappingMismatchCount += 1
      if (ownerMismatches.length < 100) ownerMismatches.push({ dimension: 'owner_mapping', session, pluginOwner, hostOwner })
    }
  }
  const compared = compareRowMaps(pluginRows, observedRows, {
    dimension: 'source',
    keyFields: ['hour', 'owner', 'modelRef', 'kind'],
    labelKey: key => {
      const [hour, owner, modelRef, kind] = key.split('\u0000')
      return { hour, owner, modelRef, kind }
    },
  })
  const mismatches = [...compared.mismatches, ...ownerMismatches]
  const checkedDimensions = compared.keys.size
  const match = mismatches.length === 0
  const reasonCodes = []
  if (ownerMappingMismatchCount > 0) reasonCodes.push('owner_mapping_mismatch')
  return {
    performed: true,
    match,
    checkedDimensions,
    ownerMappingMismatchCount,
    mismatches: mismatches.slice(0, 200),
    mismatchesTruncated: mismatches.length > 200,
    reasonCodes,
  }
}

/**
 * L2 group projection: project the same selection onto project groups by the
 * already-verified session -> project-group attribution, comparing plugin
 * calls and host call_slots per group x owner bucket x model x kind.
 */
export function compareGroupWindow({
  calls, slots, timeZone, fromKey, toKey, attribution, groups, inGroup, storedKinds,
}) {
  const hourOf = makeHourKey(timeZone)
  const groupIds = new Set(groups.map(group => group.id))
  const pluginRows = new Map()
  const observedRows = new Map()
  const inWindow = ms => {
    if (!Number.isFinite(ms)) return false
    const key = hourOf(ms)
    return key !== '' && key >= fromKey && key <= toKey
  }
  const add = (map, session, provider, model, kind, source) => {
    const info = attribution.resolve(session)
    if (typeof info.roomId !== 'string' || !groupIds.has(info.roomId)) return false
    const bucket = groupOwnerBucket(info)
    const kindKey = normalizedKind(session, kind, { inGroup, storedKinds })
    const key = `${info.roomId}\u0000${bucket}\u0000${provider || ''}/${model || ''}\u0000${kindKey}`
    addRow(map, key, source)
    return true
  }
  for (const call of calls) {
    if (!inWindow(call.time)) continue
    add(pluginRows, call.session ?? '', call.provider, call.model, call.kind, call)
  }
  for (const slot of slots) {
    if (!inWindow(slot.time)) continue
    add(observedRows, slot.session ?? '', slot.provider, slot.model, slot.kind, slot)
  }
  const compared = compareRowMaps(pluginRows, observedRows, {
    dimension: 'group_projection',
    keyFields: ['group', 'ownerBucket', 'modelRef', 'kind'],
    labelKey: key => {
      const [group, ownerBucket, modelRef, kind] = key.split('\u0000')
      return { group, ownerBucket, modelRef, kind }
    },
  })
  const reasonCodes = []
  if (groups.length === 0) reasonCodes.push('no_project_group_scope')
  if (compared.missingInObservation > 0) reasonCodes.push('group_row_missing_in_host_observation')
  if (compared.exceedsObservation > 0) reasonCodes.push('group_row_exceeds_host_observation')
  if (compared.mismatches.length > 0 && reasonCodes.length === 0) reasonCodes.push('group_projection_mismatch')
  const observedOnly = [...compared.keys].some(key => !pluginRows.has(key) && observedRows.has(key))
  if (observedOnly && !reasonCodes.includes('group_projection_mismatch')) reasonCodes.push('group_projection_mismatch')
  return {
    performed: true,
    match: compared.mismatches.length === 0,
    checkedDimensions: compared.keys.size,
    mismatches: compared.mismatches.slice(0, 200),
    mismatchesTruncated: compared.mismatches.length > 200,
    reasonCodes,
  }
}
