// Read-only SQLite access for DS Bot's usage and coordination ledgers.
//
// E11 ruling (user 2026-12-24, via Chief):
//   * Use a normal SQLite read-only connection; do NOT copy the database.
//   * SQLite's normal reader marks may change -shm (hash allowed to change).
//   * The main database file and -wal must keep their hash/size/mtime unchanged.
//   * No new sidecar files / journals may be created; no schema changes; SELECT only.
//
// Strategy:
//   * No -wal/-journal (cleanly closed): file:...?immutable=1 read-only, creates nothing.
//   * -wal and -shm both present (DS Bot running): new DatabaseSync(path, { readOnly: true })
//     + PRAGMA query_only = ON. SQLite may update -shm reader marks; the main file and
//     -wal are not written by a read-only connection.
//   * -wal without -shm, or a rollback -journal: refuse to open (opening could create a
//     new sidecar or recover a hot journal); report the unexpected state instead.
import { existsSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

export function readOnlyMode(dbPath) {
  const wal = existsSync(`${dbPath}-wal`)
  const shm = existsSync(`${dbPath}-shm`)
  const journal = existsSync(`${dbPath}-journal`)
  if (wal && shm && !journal) return 'active-wal'
  if (!wal && !shm && !journal) return 'immutable'
  return 'unexpected-sidecar'
}

function sidecarError(dbPath) {
  const error = new Error(`E11_SIDECAR_STATE: ${dbPath} 的 SQLite 旁文件状态异常（可能是 -wal 缺少 -shm，或存在 -journal）；打开可能创建新旁文件或恢复日志，已拒绝。`)
  error.code = 'E11_SIDECAR_STATE'
  return error
}

export async function openReadOnly(dbPath) {
  const { DatabaseSync } = await import('node:sqlite')
  const mode = readOnlyMode(dbPath)
  if (mode === 'unexpected-sidecar') throw sidecarError(dbPath)
  const target = mode === 'immutable' ? `${pathToFileURL(dbPath).href}?immutable=1` : dbPath
  const db = new DatabaseSync(target, { readOnly: true })
  try { db.exec('PRAGMA query_only = ON') } catch { /* older SQLite: readOnly still applies */ }
  return { db, mode, target }
}

export async function withReadOnlyDb(dbPath, work) {
  const opened = await openReadOnly(dbPath)
  try {
    return await work(opened.db, opened.mode)
  } finally {
    try { opened.db.close() } catch { /* already closed */ }
  }
}
