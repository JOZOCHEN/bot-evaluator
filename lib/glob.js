// Small dependency-free glob support for review document locations.
import { readdir, stat } from 'node:fs/promises'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'

const SPECIAL = new Set(['.', '+', '^', '$', '{', '}', '(', ')', '|', '[', ']', '\\'])

export function globToRegExp(pattern) {
  const normalized = String(pattern).replaceAll('\\', '/').replace(/^\.\//, '')
  let source = ''
  for (let i = 0; i < normalized.length; i += 1) {
    const ch = normalized[i]
    if (ch === '*') {
      if (normalized[i + 1] === '*') {
        if (normalized[i + 2] === '/') { source += '(?:.*/)?'; i += 2 } else { source += '.*'; i += 1 }
      } else source += '[^/]*'
    } else if (ch === '?') source += '[^/]'
    else if (SPECIAL.has(ch)) source += `\\${ch}`
    else source += ch
  }
  return new RegExp(`^${source}$`)
}

function hasWildcard(pattern) {
  return /[*?]/.test(pattern)
}

async function walkFiles(root, { maxDepth = 10, maxFiles = 5000 } = {}) {
  const files = []
  const queue = [{ dir: root, depth: 0, prefix: '' }]
  while (queue.length > 0) {
    const { dir, depth, prefix } = queue.shift()
    if (depth > maxDepth) continue
    let entries
    try { entries = await readdir(dir, { withFileTypes: true }) } catch { continue }
    for (const entry of entries) {
      const rel = prefix === '' ? entry.name : `${prefix}/${entry.name}`
      const abs = join(dir, entry.name)
      if (entry.isSymbolicLink()) continue
      if (entry.isDirectory()) {
        if (entry.name === 'node_modules' || entry.name === '.git') continue
        queue.push({ dir: abs, depth: depth + 1, prefix: rel })
      } else if (entry.isFile()) {
        files.push({ abs, rel })
        if (files.length >= maxFiles) return files
      }
    }
  }
  return files
}

/** Expand globs relative to a root workDir (or absolute patterns). */
export async function expandGlobs({ root, patterns }) {
  const files = []
  const seen = new Set()
  const diagnostics = []
  for (const rawPattern of Array.isArray(patterns) ? patterns : []) {
    const pattern = String(rawPattern ?? '').trim()
    if (pattern === '') continue
    const absolutePattern = isAbsolute(pattern) || /^[A-Za-z]:[\\/]/.test(pattern)
    let baseRoot
    let relPattern
    if (absolutePattern) {
      const posix = pattern.replaceAll('\\', '/')
      const wildcardAt = posix.search(/[*?]/)
      if (wildcardAt === -1) {
        try {
          const info = await stat(pattern)
          if (info.isFile()) files.push({ abs: resolve(pattern), rel: resolve(pattern) })
          else diagnostics.push({ pattern, reason: '不是文件' })
        } catch { diagnostics.push({ pattern, reason: '文件不存在' }) }
        continue
      }
      const prefix = posix.slice(0, wildcardAt)
      const slash = prefix.lastIndexOf('/')
      const staticDir = slash <= 0 ? (posix.startsWith('/') ? '/' : dirname(pattern)) : prefix.slice(0, slash)
      baseRoot = resolve(staticDir)
      relPattern = posix.slice(staticDir.replaceAll('\\', '/').length).replace(/^\/+/, '')
    } else {
      if (typeof root !== 'string' || root.trim() === '') {
        diagnostics.push({ pattern, reason: '群没有工作目录，无法解析相对路径' })
        continue
      }
      baseRoot = resolve(root)
      relPattern = pattern.replaceAll('\\', '/').replace(/^\.\//, '')
    }
    if (!relPattern.includes('*') && !relPattern.includes('?')) {
      const target = resolve(baseRoot, relPattern)
      const rootWithSep = baseRoot.endsWith(sep) ? baseRoot : baseRoot + sep
      if (target !== baseRoot && !target.startsWith(rootWithSep)) { diagnostics.push({ pattern, reason: '路径越出工作目录' }); continue }
      try {
        const info = await stat(target)
        if (info.isFile()) {
          const key = resolve(target)
          if (!seen.has(key)) { seen.add(key); files.push({ abs: key, rel: relative(baseRoot, key).replaceAll('\\', '/') }) }
        } else diagnostics.push({ pattern, reason: '不是文件' })
      } catch { diagnostics.push({ pattern, reason: '文件不存在' }) }
      continue
    }
    const regex = globToRegExp(relPattern)
    const walked = await walkFiles(baseRoot)
    let matched = 0
    for (const file of walked) {
      if (!regex.test(file.rel)) continue
      matched += 1
      if (!seen.has(file.abs)) { seen.add(file.abs); files.push(file) }
    }
    if (matched === 0) diagnostics.push({ pattern, reason: '没有匹配的文件' })
  }
  return { files, diagnostics }
}
