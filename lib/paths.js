import { homedir } from 'node:os'
import { join, resolve, sep } from 'node:path'
import { access, stat } from 'node:fs/promises'

export function defaultDshHome() {
  if (typeof process.env.DSH_HOME === 'string' && process.env.DSH_HOME.trim() !== '') return process.env.DSH_HOME
  return join(homedir(), '.dsh')
}

/** Resolve DS Bot's home directory without reading host data. */
export function resolveDsBotHome(config, ctx) {
  if (typeof config?.dsBotHome === 'string' && config.dsBotHome.trim() !== '') return resolve(config.dsBotHome.trim())
  try {
    const entries = ctx?.get?.('loader')?.entries?.() ?? []
    for (const entry of entries) {
      if (entry?.options?.name !== 'ds-bot' && entry?.fiber?.runtime?.name !== 'ds-bot') continue
      const configured = entry?.fiber?.config?.home ?? entry?.options?.config?.home
      if (!entry.disabled && typeof configured === 'string' && configured.trim() !== '') return resolve(configured)
    }
  } catch { /* fall through to the default */ }
  return join(defaultDshHome(), 'bot')
}

export function isAbsolutePath(value) {
  return typeof value === 'string' && (value.startsWith('/') || /^[A-Za-z]:[\\/]/.test(value))
}

/** Resolve a relative path inside a root; return undefined when it escapes. */
export function resolveUnderRoot(root, relative) {
  if (typeof root !== 'string' || root === '' || typeof relative !== 'string') return undefined
  const base = resolve(root)
  const target = resolve(base, relative)
  if (target === base) return target
  return target.startsWith(base.endsWith(sep) ? base : base + sep) ? target : undefined
}

export async function pathCheck(target, { mustBeDirectory = true } = {}) {
  const result = { path: target, absolute: isAbsolutePath(target), valid: false, exists: false, isDirectory: false, parentExists: false, writable: false, message: '' }
  if (!result.absolute) {
    result.message = '请填写绝对路径'
    return result
  }
  result.valid = true
  try {
    const info = await stat(target)
    result.exists = true
    result.isDirectory = info.isDirectory()
    if (mustBeDirectory && !result.isDirectory) {
      result.message = '路径存在但不是目录'
      return result
    }
    try { await access(target) ; result.writable = true } catch { result.writable = false }
    result.message = result.writable ? '路径存在且可访问' : '路径存在但不可访问'
    return result
  } catch {
    result.exists = false
    let cursor = resolve(target, '..')
    for (let depth = 0; depth < 64; depth += 1) {
      try {
        const info = await stat(cursor)
        result.parentExists = info.isDirectory()
        break
      } catch {
        const next = resolve(cursor, '..')
        if (next === cursor) break
        cursor = next
      }
    }
    result.message = result.parentExists
      ? '路径尚不存在；将由 Evaluator 首次生成报告时创建（插件不会自动建目录）'
      : '路径尚不存在且找不到已存在的上级目录'
    return result
  }
}
