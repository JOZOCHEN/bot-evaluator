// Configuration defaults and validation for bot-evaluator. The DSH-facing Config
// schema lives in config-schema.js so offline tests and data-layer code do not need
// to resolve DSH packages.

export const REPORT_SCHEMA = 'bot-evaluator.report/v1'
export const STATS_SCHEMA = 'bot-evaluator.stats/v1'
export const SNAPSHOT_SCHEMA = 'bot-evaluator.snapshot/v1'
export const REVIEW_SCHEMA = 'bot-evaluator.review/v1'
export const SCOPE_SCHEMA = 'bot-evaluator.scope/v1'
export const RECONCILE_SCHEMA = 'bot-evaluator.reconcile/v1'

export const DEFAULT_REPORT_ROOT = '/mnt/harddisk-1tb/dsh_bots_workspace/Evaluator/reports'
export const DEFAULT_REVIEW_GLOBS = ['requirements/requirements.md', 'requirements/acceptance-*.md']

// The current effective implementation policy. Metric formulas are centralised here
// (and in lib/tasks.js / lib/quality.js) so a later Product ruling can be applied in
// one place; the report records this version and its status.
export const METRIC_POLICY = Object.freeze({
  version: '2026-12-24-effective',
  metricsStatus: 'effective',
  metricsEffectiveSince: '2026-12-24',
  pendingMetricItems: [],
  includeNonBotGroupTokens: true,
  stageTaskDenominator: 'all',
  groupTaskDenominator: 'terminal',
  delegatedWorkDenominator: 'terminal',
  acceptHostAutoDone: true,
  firstPassRule: 'gate',
  cycleStat: 'mean',
  defectRule: 'strict-record-and-defect',
  reviewGateAttribution: 'reviewer-to-reviewee',
})

function unwrap(value) {
  if (value !== null && typeof value === 'object' && typeof value.get === 'function') return value.get()
  return value
}

function clone(value) {
  try { return structuredClone(value) } catch { return value }
}

function stringArray(value, fallback) {
  return Array.isArray(value) ? value.filter(item => typeof item === 'string') : fallback
}

function stringDict(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return {}
  return Object.fromEntries(Object.entries(value).filter(([, v]) => typeof v === 'string'))
}

function arrayDict(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return {}
  const out = {}
  for (const [key, list] of Object.entries(value)) {
    if (typeof key !== 'string') continue
    out[key] = stringArray(list, [])
  }
  return out
}

/** Resolve live Volatile references into a plain, cloned config. Lenient on load. */
export function resolveConfig(raw) {
  const src = raw !== null && typeof raw === 'object' ? raw : {}
  const pick = key => unwrap(src[key])
  const excluded = stringArray(pick('excludedGroupIds'), [])
  const reportRoot = typeof pick('reportRoot') === 'string' && pick('reportRoot').trim() !== ''
    ? pick('reportRoot').trim() : DEFAULT_REPORT_ROOT
  const filePrefix = typeof pick('filePrefix') === 'string' && pick('filePrefix').trim() !== ''
    ? pick('filePrefix').trim() : 'report'
  const timeZone = typeof pick('timeZone') === 'string' && pick('timeZone').trim() !== ''
    ? pick('timeZone').trim() : 'Asia/Shanghai'
  const evaluatorBotId = typeof pick('evaluatorBotId') === 'string' ? pick('evaluatorBotId').trim() : ''
  return {
    dsBotHome: typeof pick('dsBotHome') === 'string' ? pick('dsBotHome').trim() : '',
    excludedGroupIds: [...new Set(excluded)],
    reportRoot,
    archiveLayout: ['group-date', 'group', 'date'].includes(pick('archiveLayout')) ? pick('archiveLayout') : 'group-date',
    filePrefix,
    reviewGlobs: stringArray(pick('reviewGlobs'), [...DEFAULT_REVIEW_GLOBS]),
    reviewGlobsByGroup: arrayDict(pick('reviewGlobsByGroup')),
    fieldAliases: stringDict(pick('fieldAliases')),
    defaultTaskLevel: ['stage', 'group', 'work'].includes(pick('defaultTaskLevel')) ? pick('defaultTaskLevel') : 'stage',
    timeZone,
    numberFormat: ['thousands', 'plain', 'wan', 'km'].includes(pick('numberFormat')) ? pick('numberFormat') : 'thousands',
    showTokenInput: pick('showTokenInput') !== false,
    showTokenOutput: pick('showTokenOutput') !== false,
    showTokenCacheRead: pick('showTokenCacheRead') !== false,
    showTokenCacheWrite: pick('showTokenCacheWrite') !== false,
    showPurpose: pick('showPurpose') === true,
    showSnapshot: pick('showSnapshot') !== false,
    showStageSlices: pick('showStageSlices') !== false,
    showDefects: pick('showDefects') !== false,
    showTaskCompletion: pick('showTaskCompletion') !== false,
    evaluatorBotId,
  }
}

/** Validate a candidate config patch (values only, no volatile wrappers). */
export function validateConfigPatch(patch, base) {
  if (patch === null || typeof patch !== 'object' || Array.isArray(patch)) throw new Error('配置必须是 JSON 对象')
  const merged = { ...base }
  const allow = new Set(Object.keys(base))
  for (const [key, value] of Object.entries(patch)) {
    if (!allow.has(key)) throw new Error(`未知配置项：${key}`)
    merged[key] = value
  }
  if (typeof merged.dsBotHome !== 'string') throw new Error('dsBotHome 必须是字符串')
  if (!Array.isArray(merged.excludedGroupIds) || merged.excludedGroupIds.some(v => typeof v !== 'string')) throw new Error('excludedGroupIds 必须是字符串数组')
  if (typeof merged.reportRoot !== 'string' || merged.reportRoot.trim() === '') throw new Error('reportRoot 不能为空')
  if (!['group-date', 'group', 'date'].includes(merged.archiveLayout)) throw new Error('archiveLayout 只能是 group-date / group / date')
  if (typeof merged.filePrefix !== 'string' || merged.filePrefix.trim() === '' || /[\\/]/.test(merged.filePrefix)) throw new Error('filePrefix 必须是不含路径分隔符的非空字符串')
  if (!Array.isArray(merged.reviewGlobs) || merged.reviewGlobs.some(v => typeof v !== 'string')) throw new Error('reviewGlobs 必须是字符串数组')
  if (merged.reviewGlobsByGroup === null || typeof merged.reviewGlobsByGroup !== 'object' || Array.isArray(merged.reviewGlobsByGroup)) throw new Error('reviewGlobsByGroup 必须是对象')
  for (const [key, list] of Object.entries(merged.reviewGlobsByGroup)) {
    if (typeof key !== 'string' || !Array.isArray(list) || list.some(v => typeof v !== 'string')) throw new Error('reviewGlobsByGroup 的值必须是字符串数组')
  }
  if (merged.fieldAliases === null || typeof merged.fieldAliases !== 'object' || Array.isArray(merged.fieldAliases)) throw new Error('fieldAliases 必须是对象')
  for (const [key, value] of Object.entries(merged.fieldAliases)) {
    if (typeof key !== 'string' || typeof value !== 'string') throw new Error('fieldAliases 的键和值必须是字符串')
  }
  if (!['stage', 'group', 'work'].includes(merged.defaultTaskLevel)) throw new Error('defaultTaskLevel 只能是 stage / group / work')
  if (typeof merged.timeZone !== 'string' || merged.timeZone.trim() === '') throw new Error('timeZone 不能为空')
  try { new Intl.DateTimeFormat('en-US', { timeZone: merged.timeZone }) } catch { throw new Error('timeZone 不是可识别的 IANA 时区') }
  if (!['thousands', 'plain', 'wan', 'km'].includes(merged.numberFormat)) throw new Error('numberFormat 只能是 thousands / plain / wan / km')
  for (const key of ['showTokenInput', 'showTokenOutput', 'showTokenCacheRead', 'showTokenCacheWrite', 'showPurpose', 'showSnapshot', 'showStageSlices', 'showDefects', 'showTaskCompletion']) {
    if (typeof merged[key] !== 'boolean') throw new Error(`${key} 必须是布尔值`)
  }
  if (typeof merged.evaluatorBotId !== 'string') throw new Error('evaluatorBotId 必须是字符串')
  return resolveConfig(merged)
}

export function publicDefaults() {
  return resolveConfig({})
}
