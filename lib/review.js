// Structured review-record parsing. The host has no built-in quality store; records
// live as fenced `evaluator-review` JSON blocks in project documents (E7).
import { readFile } from 'node:fs/promises'
import { REVIEW_SCHEMA } from './config.js'
import { normalizeEnum, isObject } from './util.js'
import { expandGlobs } from './glob.js'

const SEVERITY = {
  blocker: 'blocker', blocking: 'blocker', block: 'blocker', 阻断: 'blocker', 阻塞: 'blocker',
  major: 'major', serious: 'major', 严重: 'major',
  normal: 'normal', 一般: 'normal', minor: 'normal',
  suggestion: 'suggestion', 建议: 'suggestion', info: 'suggestion',
}
const ATTRIBUTION = {
  requirements: 'requirements', requirement: 'requirements', 需求: 'requirements',
  implementation: 'implementation', impl: 'implementation', 实现: 'implementation',
  testing: 'testing', test: 'testing', 测试: 'testing',
  collaboration: 'collaboration', 协作: 'collaboration',
  environment: 'environment', env: 'environment', 环境: 'environment',
}
const CONCLUSION = {
  pass: 'pass', passed: 'pass', 通过: 'pass',
  reject: 'reject', rejected: 'reject', 驳回: 'reject',
  changes_requested: 'changes_requested', 'changes-requested': 'changes_requested', changes: 'changes_requested',
  needs_change: 'changes_requested', needs_changes: 'changes_requested', 需修改: 'changes_requested', 修改: 'changes_requested',
}
const CONFIRMATION = {
  agreed: 'agreed', agree: 'agreed', consistent: 'agreed', 一致: 'agreed', 双方一致: 'agreed', 已一致: 'agreed',
  disputed: 'disputed', dispute: 'disputed', 异议: 'disputed', 有异议: 'disputed',
  arbitrated: 'arbitrated', arbitration: 'arbitrated', 已裁决: 'arbitrated', 裁决: 'arbitrated',
}
const ARBITRATION = {
  upheld: 'counted', accept: 'counted', accepted: 'counted', count: 'counted', 维持: 'counted', 计入: 'counted', 采纳: 'counted', 支持: 'counted',
  dismissed: 'not_counted', rejected: 'not_counted', reject: 'not_counted', 驳回: 'not_counted', 不计入: 'not_counted', 不支持: 'not_counted',
}
const REVIEW_TYPE = {
  requirements: 'requirements', requirements_review: 'requirements', 需求评审: 'requirements', 需求: 'requirements',
  acceptance: 'acceptance', acceptance_review: 'acceptance', 验收评审: 'acceptance', 验收: 'acceptance',
}

function field(obj, canonical, aliases) {
  if (isObject(obj) && Object.hasOwn(obj, canonical)) return obj[canonical]
  const alias = aliases[canonical]
  if (typeof alias === 'string' && isObject(obj) && Object.hasOwn(obj, alias)) return obj[alias]
  return undefined
}

function text(value) {
  return typeof value === 'string' ? value.trim() : ''
}

function confirmationOf(source, aliases) {
  const raw = field(source, 'confirmation', aliases)
  let status = null
  let reviewer
  let reviewee
  if (typeof raw === 'string') status = normalizeEnum(raw, CONFIRMATION)
  else if (isObject(raw)) {
    status = normalizeEnum(raw.status, CONFIRMATION)
    reviewer = text(raw.reviewer)
    reviewee = text(raw.reviewee)
  }
  const arbitrationRaw = field(source, 'arbitration', aliases) ?? (isObject(raw) ? raw.arbitration : undefined)
  return { status, reviewer: reviewer || undefined, reviewee: reviewee || undefined, arbitration: arbitrationOf(arbitrationRaw) }
}

function arbitrationOf(raw) {
  if (!isObject(raw)) return { by: undefined, result: null, note: undefined }
  return {
    by: text(raw.by) || undefined,
    result: normalizeEnum(raw.result, ARBITRATION),
    note: text(raw.note) || undefined,
  }
}

function normalizeDefect(raw, index, aliases) {
  const obj = isObject(raw) ? raw : {}
  const id = text(field(obj, 'id', aliases)) || `D-${String(index + 1).padStart(3, '0')}`
  const description = text(field(obj, 'description', aliases))
  const severityRaw = field(obj, 'severity', aliases)
  const attributionRaw = field(obj, 'attribution', aliases)
  const severity = normalizeEnum(severityRaw, SEVERITY)
  const attribution = normalizeEnum(attributionRaw, ATTRIBUTION)
  const errors = []
  if (description === '') errors.push('missing_description')
  if (severity === null) errors.push('invalid_severity')
  if (attribution === null) errors.push('invalid_attribution')
  const confirmation = confirmationOf(obj, aliases)
  return {
    id,
    description,
    severity,
    attribution,
    attributionNote: text(field(obj, 'attributionNote', aliases)) || undefined,
    raisedBy: text(field(obj, 'raisedBy', aliases)) || undefined,
    revieweeOpinion: text(field(obj, 'revieweeOpinion', aliases)) || undefined,
    confirmation,
    valid: errors.length === 0,
    validationErrors: errors,
  }
}

export function normalizeReviewRecord(raw, { groupId, groupName, file, blockIndex, aliases = {} } = {}) {
  const obj = isObject(raw) ? raw : {}
  const schema = field(obj, 'schema', aliases)
  if (schema !== REVIEW_SCHEMA) return { error: 'invalid_schema', schema: typeof schema === 'string' ? schema : undefined }
  const reviewer = text(field(obj, 'reviewer', aliases))
  const reviewee = text(field(obj, 'reviewee', aliases)) || text(field(obj, 'revieweeBot', aliases)) || text(field(obj, 'revieweeRole', aliases))
  const revieweeBot = text(field(obj, 'revieweeBot', aliases)) || undefined
  const revieweeRole = text(field(obj, 'revieweeRole', aliases)) || undefined
  const conclusionRaw = field(obj, 'conclusion', aliases)
  const conclusion = normalizeEnum(conclusionRaw, CONCLUSION)
  const reviewTypeRaw = field(obj, 'reviewType', aliases)
  const reviewType = normalizeEnum(reviewTypeRaw, REVIEW_TYPE) ?? text(reviewTypeRaw)
  const stage = text(field(obj, 'stage', aliases))
  const roundRaw = field(obj, 'round', aliases)
  const round = Number.isInteger(roundRaw) && roundRaw > 0 ? roundRaw : 1
  const firstPassRaw = field(obj, 'firstPass', aliases)
  const firstPass = typeof firstPassRaw === 'boolean' ? firstPassRaw : null
  const date = text(field(obj, 'date', aliases)) || undefined
  const recordId = text(field(obj, 'recordId', aliases)) || `${file ?? 'document'}#${blockIndex ?? round}`
  const errors = []
  if (reviewer === '') errors.push('missing_reviewer')
  if (reviewee === '') errors.push('missing_reviewee')
  if (conclusion === null) errors.push('invalid_conclusion')
  if (reviewType === '') errors.push('missing_reviewType')
  if (stage === '') errors.push('missing_stage')
  if (firstPass === null) errors.push('missing_firstPass')
  const confirmation = confirmationOf(obj, aliases)
  const defectsRaw = field(obj, 'defects', aliases)
  const defects = Array.isArray(defectsRaw) ? defectsRaw.map((defect, index) => normalizeDefect(defect, index, aliases)) : []
  const record = {
    schema,
    recordId,
    groupId: text(field(obj, 'projectGroupId', aliases)) || groupId || '',
    groupName: text(field(obj, 'projectGroupName', aliases)) || groupName || '',
    project: text(field(obj, 'project', aliases)) || undefined,
    projectGoal: text(field(obj, 'projectGoal', aliases)) || text(field(obj, 'project', aliases)) || undefined,
    stage,
    reviewType,
    round,
    date,
    reviewer,
    reviewee,
    revieweeBot,
    revieweeRole,
    conclusion,
    firstPass,
    confirmation,
    defects,
    valid: errors.length === 0,
    validationErrors: errors,
    source: file ? { file } : undefined,
  }
  return { record }
}

export function parseReviewBlocks(markdown) {
  const blocks = []
  const pattern = /```evaluator-review[ \t]*\r?\n([\s\S]*?)```/g
  const tilde = /~~~evaluator-review[ \t]*\r?\n([\s\S]*?)~~~/g
  for (const regex of [pattern, tilde]) {
    regex.lastIndex = 0
    let match
    while ((match = regex.exec(String(markdown ?? ''))) !== null) blocks.push({ index: blocks.length, body: match[1] })
  }
  return blocks.sort((a, b) => a.index - b.index)
}

export async function collectReviewRecords({ groups, config, read = readFile }) {
  const records = []
  const byGroupRecord = new Map()
  const diagnostics = []
  const files = []
  const aliases = config?.fieldAliases ?? {}
  const seenFiles = new Set()
  for (const group of groups) {
    const patterns = Array.isArray(config?.reviewGlobsByGroup?.[group.id]) ? config.reviewGlobsByGroup[group.id] : (config?.reviewGlobs ?? [])
    const expanded = await expandGlobs({ root: group.workDir, patterns })
    for (const diag of expanded.diagnostics) diagnostics.push({ groupId: group.id, groupName: group.name, ...diag })
    for (const file of expanded.files) {
      const key = `${group.id}\n${file.abs}`
      if (seenFiles.has(key)) continue
      seenFiles.add(key)
      files.push({ groupId: group.id, path: file.abs })
      let markdown
      try { markdown = await read(file.abs, 'utf8') } catch (error) {
        diagnostics.push({ groupId: group.id, groupName: group.name, pattern: file.abs, reason: `无法读取：${error?.message ?? String(error)}` })
        continue
      }
      const blocks = parseReviewBlocks(markdown)
      for (const block of blocks) {
        let raw
        try { raw = JSON.parse(block.body) } catch (error) {
          diagnostics.push({ groupId: group.id, groupName: group.name, file: file.abs, block: block.index, reason: `JSON 解析失败：${error?.message ?? String(error)}` })
          continue
        }
        const normalized = normalizeReviewRecord(raw, { groupId: group.id, groupName: group.name, file: file.abs, blockIndex: block.index, aliases })
        if (normalized.error !== undefined) {
          diagnostics.push({ groupId: group.id, groupName: group.name, file: file.abs, block: block.index, reason: normalized.error })
          continue
        }
        const record = normalized.record
        if (record.groupId !== group.id) {
          // A record may name its group explicitly; only keep it when it names this scanned group
          // or when the scanned folder is the one that owns it.
          const explicit = record.groupId !== group.id
          if (explicit) record.groupId = group.id
        }
        const id = record.recordId
        if (!byGroupRecord.has(record.groupId)) byGroupRecord.set(record.groupId, new Map())
        const bucket = byGroupRecord.get(record.groupId)
        if (bucket.has(id)) {
          diagnostics.push({ groupId: record.groupId, groupName: record.groupName || group.name, file: file.abs, reason: `重复的 recordId：${id}（保留先出现的记录）` })
          continue
        }
        bucket.set(id, record)
        records.push(record)
      }
    }
  }
  return { records, diagnostics, files }
}
