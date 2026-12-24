// Read-only session lineage through DSH's sessionQuery (or sessionController when a
// host exposes only that). Only IDs and parent links are read; message bodies are not.
export async function readSessionParents(ctx) {
  const warnings = []
  const parents = new Map()
  const query = ctx?.get?.('sessionQuery')
  if (query !== undefined && typeof query.listSessions === 'function') {
    try {
      const records = await query.listSessions()
      for (const record of Array.isArray(records) ? records : []) {
        const header = record?.header ?? record
        const id = typeof header?.id === 'string' ? header.id : (typeof record?.sessionId === 'string' ? record.sessionId : undefined)
        if (typeof id !== 'string' || id === '') continue
        const parent = typeof header?.parentSession === 'string' ? header.parentSession
          : (typeof header?.parentSessionId === 'string' ? header.parentSessionId
            : (typeof record?.parentSessionId === 'string' ? record.parentSessionId : undefined))
        if (parent !== undefined && parent !== '') parents.set(id, parent)
      }
      return { parents, source: 'sessionQuery', warnings }
    } catch (error) {
      warnings.push(`sessionQuery.listSessions 失败：${error?.message ?? String(error)}`)
    }
  }
  const controller = ctx?.get?.('sessionController')
  if (controller !== undefined && typeof controller.list === 'function') {
    try {
      const result = await controller.list({})
      const items = Array.isArray(result) ? result : (Array.isArray(result?.items) ? result.items : [])
      for (const item of items) {
        const id = typeof item?.sessionId === 'string' ? item.sessionId : (typeof item?.id === 'string' ? item.id : undefined)
        const parent = typeof item?.parentSessionId === 'string' ? item.parentSessionId : undefined
        if (typeof id === 'string' && id !== '' && parent !== undefined && parent !== '') parents.set(id, parent)
      }
      return { parents, source: 'sessionController', warnings }
    } catch (error) {
      warnings.push(`sessionController.list 失败：${error?.message ?? String(error)}`)
    }
  }
  warnings.push('sessionQuery/sessionController 不可用，子会话只能按已知归属或父链缓存推断')
  return { parents, source: 'none', warnings }
}

export async function readSessionParentsFromProviders(ctx) {
  return readSessionParents(ctx)
}
