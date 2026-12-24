// Read-only report index and content access. Reports are written by Evaluator (or by
// an acceptance executor using the template); the plugin never writes or deletes them.
import { existsSync } from 'node:fs'
import { readFile, readdir, realpath, stat } from 'node:fs/promises'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'
import { REPORT_SCHEMA } from './config.js'
import { isObject } from './util.js'

const MAX_REPORT_BYTES = 8 * 1024 * 1024

async function walk(root) {
  const out = []
  const queue = [root]
  while (queue.length > 0) {
    const dir = queue.shift()
    let entries
    try { entries = await readdir(dir, { withFileTypes: true }) } catch { continue }
    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue
      const abs = join(dir, entry.name)
      if (entry.isDirectory()) queue.push(abs)
      else if (entry.isFile() && entry.name.toLowerCase().endsWith('.json')) out.push(abs)
    }
  }
  return out
}

export async function listReports({ reportRoot, groupId, stageId, limit = 200 }) {
  const result = { available: false, root: reportRoot, reports: [], warnings: [] }
  if (typeof reportRoot !== 'string' || reportRoot.trim() === '' || !isAbsolute(reportRoot)) {
    result.warnings.push('报告根目录不是绝对路径')
    return result
  }
  const root = resolve(reportRoot)
  if (!existsSync(root)) {
    result.warnings.push('报告根目录尚不存在（等待 Evaluator 首次生成报告）')
    return result
  }
  result.available = true
  let rootReal
  try { rootReal = await realpath(root) } catch { rootReal = root }
  for (const file of await walk(root)) {
    let info
    try { info = await stat(file) } catch { continue }
    if (info.size > MAX_REPORT_BYTES) { result.warnings.push(`报告过大已跳过：${relative(root, file)}`); continue }
    let json
    try { json = JSON.parse(await readFile(file, 'utf8')) } catch { continue }
    if (!isObject(json) || json.schema !== REPORT_SCHEMA) continue
    const stats = isObject(json.stats) ? json.stats : {}
    const projectGroupValue = isObject(json.projectGroup) ? json.projectGroup
      : (typeof json.projectGroup === 'string' ? { id: '', name: json.projectGroup } : {})
    const group = projectGroupValue.id || projectGroupValue.name ? projectGroupValue
      : (isObject(stats.scope?.groups?.[0]) ? stats.scope.groups[0] : {})
    const stageSlices = Array.isArray(stats.stages) ? stats.stages
      : (Array.isArray(stats.stageSlices) ? stats.stageSlices
        : (Array.isArray(json.stages) ? json.stages : []))
    if (groupId && group.id !== groupId) continue
    if (stageId && !stageSlices.some(slice => slice.stageId === stageId || slice.stageTitle === stageId)) continue
    const mdPath = file.replace(/\.json$/i, '.md')
    result.reports.push({
      path: relative(root, file).replaceAll('\\', '/'),
      markdownPath: existsSync(mdPath) ? relative(root, mdPath).replaceAll('\\', '/') : null,
      reportId: json.reportId ?? null,
      generatedAt: json.generatedAt ?? null,
      generatedBy: json.generatedBy ?? null,
      trigger: json.trigger ?? null,
      title: json.title ?? null,
      projectGroup: { id: group.id ?? '', name: group.name ?? '' },
      stages: stageSlices.map(slice => ({ stageId: slice.stageId, stageTitle: slice.stageTitle, status: slice.status })),
      size: info.size,
      mtimeMs: info.mtimeMs,
      metricsStatus: json.metricsStatus ?? stats.metrics?.status ?? null,
    })
  }
  result.reports.sort((a, b) => String(b.generatedAt ?? '').localeCompare(String(a.generatedAt ?? '')) || b.mtimeMs - a.mtimeMs)
  result.reports = result.reports.slice(0, Math.max(1, Math.min(1000, Number(limit) || 200)))
  return result
}

function resolveReportFile(root, relPath) {
  if (typeof relPath !== 'string' || relPath === '' || isAbsolute(relPath)) return undefined
  const base = resolve(root)
  const target = resolve(base, relPath)
  if (target !== base && !target.startsWith(base.endsWith(sep) ? base : base + sep)) return undefined
  return target
}

export async function readReport({ reportRoot, path }) {
  if (typeof reportRoot !== 'string' || reportRoot.trim() === '' || !isAbsolute(reportRoot)) throw new Error('报告根目录不是绝对路径')
  const root = resolve(reportRoot)
  if (!existsSync(root)) throw new Error('报告根目录不存在')
  let rootReal
  try { rootReal = await realpath(root) } catch { rootReal = root }
  const jsonPath = resolveReportFile(root, path)
  if (jsonPath === undefined) throw new Error('报告路径不在报告根目录内')
  let jsonReal
  try { jsonReal = await realpath(jsonPath) } catch { throw new Error('报告文件不存在') }
  const rootPrefix = (rootReal.endsWith(sep) ? rootReal : rootReal + sep)
  if (jsonReal !== rootReal && !jsonReal.startsWith(rootPrefix)) throw new Error('报告路径越出报告根目录')
  const info = await stat(jsonReal)
  if (!info.isFile()) throw new Error('报告路径不是文件')
  if (info.size > MAX_REPORT_BYTES) throw new Error('报告文件过大')
  let json
  try { json = JSON.parse(await readFile(jsonReal, 'utf8')) } catch (error) { throw new Error(`报告 JSON 解析失败：${error?.message ?? String(error)}`) }
  if (!isObject(json) || json.schema !== REPORT_SCHEMA) throw new Error('不是 bot-evaluator.report/v1 报告')
  let markdown = null
  let markdownPath = null
  const mdTarget = jsonReal.replace(/\.json$/i, '.md')
  if (mdTarget !== jsonReal) {
    try {
      const mdReal = await realpath(mdTarget)
      if (mdReal.startsWith(rootPrefix) || mdReal === rootReal) {
        const mdInfo = await stat(mdReal)
        if (mdInfo.isFile() && mdInfo.size <= MAX_REPORT_BYTES) {
          markdown = await readFile(mdReal, 'utf8')
          markdownPath = relative(rootReal, mdReal).replaceAll('\\', '/')
        }
      }
    } catch { /* markdown is optional */ }
  }
  return {
    path: relative(rootReal, jsonReal).replaceAll('\\', '/'),
    markdownPath,
    json,
    markdown,
  }
}
