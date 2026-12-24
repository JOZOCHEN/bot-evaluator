// Read-only view over DS Bot's coordination.sqlite: formal delegate_work detection.
import { existsSync } from 'node:fs'
import { withReadOnlyDb } from './sqlite.js'

function normalizeWork(row) {
  return {
    workId: row.work_id,
    workRef: row.work_ref ?? undefined,
    botId: row.bot_id,
    kind: row.kind,
    status: row.status,
    parentWorkId: row.parent_work_id ?? undefined,
    roomId: row.room_id ?? undefined,
    title: row.title ?? undefined,
    originKind: row.origin_kind ?? undefined,
    sessionId: row.session_id ?? undefined,
    createdAt: Number.isFinite(row.created_at) ? row.created_at : undefined,
    updatedAt: Number.isFinite(row.updated_at) ? row.updated_at : undefined,
    startedAt: Number.isFinite(row.started_at) ? row.started_at : undefined,
    finishedAt: Number.isFinite(row.finished_at) ? row.finished_at : undefined,
    resultSummary: row.result_summary ?? undefined,
  }
}

// DS Bot creates a room-report work together with a calls row (meta.kind=room_report,
// caller=callee=reporting Bot), so E10's call-child relation alone would include it.
// Keep excluding it by its stable markers: work_id prefix (also used by legacy-migrated
// reports whose origin_kind stayed 'group') and origin_kind 'group_report'.
function isRoomReportWork(work) {
  return (typeof work.workId === 'string' && work.workId.startsWith('room-report:')) || work.originKind === 'group_report'
}

export async function readCoordination(home) {
  const dbPath = `${home}/coordination.sqlite`
  const result = {
    available: false,
    works: [],
    calls: [],
    formalWorks: [],
    sessionRoom: new Map(),
    warnings: [],
  }
  if (!existsSync(dbPath)) {
    result.warnings.push('coordination.sqlite 不存在，委派 Work 无法统计')
    return result
  }
  try {
    await withReadOnlyDb(dbPath, db => {
      result.available = true
      const workRows = db.prepare(`SELECT work_id, work_ref, bot_id, kind, status, parent_work_id, room_id, title, origin_kind,
        session_id, created_at, updated_at, started_at, finished_at, result_summary FROM works`).all()
      result.works = workRows.map(normalizeWork)
      const callRows = db.prepare(`SELECT call_id, parent_work_id, child_work_id, caller_bot_id, callee_bot_id, room_id, status,
        created_at, updated_at, settled_at FROM calls`).all()
      result.calls = callRows.map(row => ({
        callId: row.call_id,
        parentWorkId: row.parent_work_id ?? undefined,
        childWorkId: row.child_work_id ?? undefined,
        callerBotId: row.caller_bot_id ?? undefined,
        calleeBotId: row.callee_bot_id ?? undefined,
        roomId: row.room_id ?? undefined,
        status: row.status ?? undefined,
        createdAt: row.created_at ?? undefined,
        updatedAt: row.updated_at ?? undefined,
        settledAt: row.settled_at ?? undefined,
      }))
      // Formal delegated work = a work that appears as the child of a delegation call (E10),
      // excluding room-report works that also carry an internal tracking call row.
      const childIds = new Set(result.calls.map(call => call.childWorkId).filter(id => typeof id === 'string' && id !== ''))
      result.formalWorks = result.works.filter(work => childIds.has(work.workId) && !isRoomReportWork(work))
      for (const work of result.works) {
        if (typeof work.sessionId === 'string' && work.sessionId !== '' && typeof work.roomId === 'string' && work.roomId !== '') {
          result.sessionRoom.set(work.sessionId, work.roomId)
        }
      }
    })
  } catch (error) {
    result.blocked = error?.code === 'E11_SIDECAR_STATE'
    result.error = error?.message ?? String(error)
    result.warnings.push(`coordination.sqlite 只读打开失败：${result.error}`)
  }
  return result
}
