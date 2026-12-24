// Tool access control. Allowed callers: main Bots (Chief) plus the Bot ID configured
// as Evaluator. Names are never used for enforcement because a Bot can rename itself.
import { readFileSync, statSync } from 'node:fs'
import { buildStateIndex } from './state.js'

let cache = { path: null, stamp: null, index: null }

export function resetAccessCache() {
  cache = { path: null, stamp: null, index: null }
}

export function readAccessIndexSync(home) {
  if (typeof home !== 'string' || home === '') return buildStateIndex({})
  const path = `${home}/state.json`
  let info
  try { info = statSync(path) } catch { return buildStateIndex({}) }
  const stamp = `${info.mtimeMs}:${info.size}:${info.ctimeMs}`
  if (cache.path === path && cache.stamp === stamp && cache.index !== null) return cache.index
  let index
  try { index = buildStateIndex(JSON.parse(readFileSync(path, 'utf8'))) } catch { index = buildStateIndex({}) }
  cache = { path, stamp, index }
  return index
}

export function allowedBotIds(index, config) {
  const allowed = new Set(index.mainBotIds ?? [])
  const evaluatorBotId = typeof config?.evaluatorBotId === 'string' ? config.evaluatorBotId.trim() : ''
  if (evaluatorBotId !== '' && (index.bots.has(evaluatorBotId) || [...index.sessionBotId.values()].includes(evaluatorBotId))) allowed.add(evaluatorBotId)
  return allowed
}

export function agentBotId(index, agentId) {
  if (typeof agentId !== 'string' || agentId === '') return undefined
  return index.sessionBotId.get(agentId) ?? (index.bots.has(agentId) ? agentId : undefined)
}

export function canAgentUseTools({ home, config, agentId }) {
  const index = readAccessIndexSync(home)
  const botId = agentBotId(index, agentId)
  if (botId === undefined) return { allowed: false, reason: 'not_a_bot_session', agentId, botId: undefined }
  const allowed = allowedBotIds(index, config)
  return { allowed: allowed.has(botId), reason: allowed.has(botId) ? 'allowed' : 'bot_not_allowed', agentId, botId }
}
