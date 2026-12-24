// Read-only queries over DS Bot's usage.sqlite.
import { existsSync } from 'node:fs'
import { withReadOnlyDb } from './sqlite.js'
import { count, safeNumber } from './util.js'

export async function readUsageData(home, { from, to } = {}) {
  const dbPath = `${home}/usage.sqlite`
  const result = {
    available: false,
    calls: [],
    owners: new Map(),
    kinds: new Map(),
    range: { from: null, to: null, count: 0 },
    mode: null,
    warnings: [],
  }
  if (!existsSync(dbPath)) {
    result.warnings.push('usage.sqlite 不存在，Token 无法统计')
    return result
  }
  try {
    await withReadOnlyDb(dbPath, (db, mode) => {
      result.available = true
      result.mode = mode
      try {
        const meta = db.prepare('SELECT MIN(time) AS min, MAX(time) AS max, COUNT(*) AS count FROM calls').get()
        result.range = { from: Number.isFinite(meta?.min) ? meta.min : null, to: Number.isFinite(meta?.max) ? meta.max : null, count: Number.isFinite(meta?.count) ? meta.count : 0 }
      } catch (error) {
        result.warnings.push(`usage.sqlite 无法读取 calls 元数据：${error?.message ?? String(error)}`)
      }
      try {
        const ownerRows = db.prepare('SELECT session, owner, name FROM owners').all()
        for (const row of ownerRows) {
          if (typeof row?.session === 'string') {
            result.owners.set(row.session, { owner: typeof row.owner === 'string' ? row.owner : 'other', name: typeof row.name === 'string' ? row.name : '' })
          }
        }
      } catch (error) {
        result.warnings.push(`usage.sqlite 无法读取 owners：${error?.message ?? String(error)}`)
      }
      try {
        for (const row of db.prepare('SELECT session, kind FROM kinds').all()) {
          if (typeof row?.session === 'string') result.kinds.set(row.session, row.kind)
        }
      } catch { /* kinds is optional */ }
      const where = []
      const params = []
      if (Number.isFinite(from)) { where.push('time >= ?'); params.push(from) }
      if (Number.isFinite(to)) { where.push('time <= ?'); params.push(to) }
      const sql = `SELECT key, session, time, provider, model, kind, live, input, cache_read, cache_write, output, calls FROM calls${where.length ? ` WHERE ${where.join(' AND ')}` : ''}`
      let rows
      try {
        rows = db.prepare(sql).all(...params)
      } catch (error) {
        if (/no such column:\s*calls/i.test(String(error?.message))) {
          const fallbackSql = sql.replace(', calls FROM calls', ' FROM calls')
          rows = db.prepare(fallbackSql).all(...params).map(row => ({ ...row, calls: 1 }))
        } else throw error
      }
      result.calls = rows.map(row => ({
        key: typeof row.key === 'string' ? row.key : undefined,
        session: typeof row.session === 'string' ? row.session : '',
        time: Number.isFinite(row.time) ? row.time : 0,
        provider: typeof row.provider === 'string' ? row.provider : '',
        model: typeof row.model === 'string' ? row.model : '',
        kind: typeof row.kind === 'string' ? row.kind : 'other',
        live: row.live === 1 || row.live === true,
        input: count(safeNumber(row.input)),
        cacheRead: count(safeNumber(row.cache_read)),
        cacheWrite: count(safeNumber(row.cache_write)),
        output: count(safeNumber(row.output)),
        calls: count(safeNumber(row.calls, 1)),
      }))
    })
  } catch (error) {
    result.blocked = error?.code === 'E11_SIDECAR_STATE'
    result.error = error?.message ?? String(error)
    result.warnings.push(`usage.sqlite 只读打开失败：${result.error}`)
  }
  return result
}

/** Internal reconciliation check: aggregate calls and call_slots by hour. */
export async function readSlotTotals(home, { from, to, timeZone } = {}) {
  const dbPath = `${home}/usage.sqlite`
  if (!existsSync(dbPath)) return { available: false, slots: [], warnings: ['usage.sqlite 不存在'] }
  const warnings = []
  const slots = []
  try {
    await withReadOnlyDb(dbPath, db => {
      const where = []
      const params = []
      if (Number.isFinite(from)) { where.push('slot * 900000 >= ?'); params.push(from) }
      if (Number.isFinite(to)) { where.push('slot * 900000 <= ?'); params.push(to) }
      const sql = `SELECT session, provider, model, kind, slot, input, cache_read, cache_write, output, calls FROM call_slots${where.length ? ` WHERE ${where.join(' AND ')}` : ''}`
      for (const row of db.prepare(sql).all(...params)) {
        slots.push({ session: row.session, provider: row.provider, model: row.model, kind: row.kind, slot: row.slot, time: row.slot * 900000, input: count(row.input), cacheRead: count(row.cache_read), cacheWrite: count(row.cache_write), output: count(row.output), calls: count(row.calls), timeZone })
      }
    })
  } catch (error) {
    warnings.push(`call_slots 只读读取失败：${error?.message ?? String(error)}`)
  }
  return { available: warnings.length === 0, slots, warnings }
}
