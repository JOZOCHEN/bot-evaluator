// Review-gate and defect statistics. Formulas follow the current effective policy
// (METRIC_POLICY in config.js); they are centralised here so a later Product ruling
// can be applied in one place.
import { METRIC_POLICY } from './config.js'

const REJECT_CONCLUSIONS = new Set(['reject', 'changes_requested'])
const SEVERITIES = ['blocker', 'major', 'normal', 'suggestion']
const ATTRIBUTIONS = ['requirements', 'implementation', 'testing', 'collaboration', 'environment']

export function recordEligible(record) {
  if (record?.valid === false) return { eligible: false, reason: 'invalid_record' }
  const status = record?.confirmation?.status
  if (status === 'agreed') return { eligible: true, reason: 'agreed' }
  if (status === 'arbitrated' && record?.confirmation?.arbitration?.result === 'counted') return { eligible: true, reason: 'arbitrated_counted' }
  if (status === 'arbitrated') return { eligible: false, reason: record?.confirmation?.arbitration?.result === 'not_counted' ? 'arbitration_not_counted' : 'arbitration_missing_or_pending' }
  if (status === 'disputed') return { eligible: false, reason: 'disputed' }
  return { eligible: false, reason: 'confirmation_missing_or_unknown' }
}

export function defectEligible(record, defect) {
  const recordCheck = recordEligible(record)
  if (!recordCheck.eligible && METRIC_POLICY.defectRule === 'strict-record-and-defect') {
    return { eligible: false, reason: `record_${recordCheck.reason}` }
  }
  if (defect?.valid !== true) return { eligible: false, reason: (defect?.validationErrors ?? ['invalid_defect']).join(',') }
  const status = defect?.confirmation?.status
  if (status === 'agreed') return { eligible: true, reason: 'agreed' }
  if (status === 'arbitrated' && defect?.confirmation?.arbitration?.result === 'counted') return { eligible: true, reason: 'arbitrated_counted' }
  if (status === 'arbitrated') return { eligible: false, reason: defect?.confirmation?.arbitration?.result === 'not_counted' ? 'arbitration_not_counted' : 'arbitration_missing_or_pending' }
  if (status === 'disputed') return { eligible: false, reason: 'disputed' }
  return { eligible: false, reason: 'confirmation_missing_or_unknown' }
}

function stageMatches(record, stage) {
  if (stage === undefined || stage === null) return true
  const value = String(record.stage ?? '').trim()
  return value === String(stage.id ?? '') || value === String(stage.title ?? '')
}

export function computeReviewGates(records, { stage } = {}) {
  const scoped = records.filter(record => stageMatches(record, stage))
  const gates = new Map()
  for (const record of scoped) {
    const key = `${record.groupId ?? ''}\u0000${record.stage}\u0000${record.reviewType}`
    if (!gates.has(key)) gates.set(key, { groupId: record.groupId ?? '', stage: record.stage, reviewType: record.reviewType, records: [] })
    gates.get(key).records.push(record)
  }
  const gateRows = []
  const byType = new Map()
  for (const gate of gates.values()) {
    const eligible = gate.records.filter(record => recordEligible(record).eligible)
    const ineligible = gate.records.filter(record => !recordEligible(record).eligible)
    const rounds = eligible.length > 0 ? Math.max(...eligible.map(record => record.round ?? 1)) : Math.max(...gate.records.map(record => record.round ?? 1))
    const roundOne = eligible.filter(record => (record.round ?? 1) === 1)
    const onePass = roundOne.length > 0
      && roundOne.every(record => record.conclusion === 'pass' && record.firstPass === true)
      && eligible.every(record => record.conclusion === 'pass')
    const reworkCount = eligible.filter(record => REJECT_CONCLUSIONS.has(record.conclusion)).length
    const reReviewRounds = eligible.filter(record => (record.round ?? 1) >= 2).length
    const latest = eligible.at(-1) ?? gate.records.at(-1)
    const row = {
      groupId: gate.groupId,
      stage: gate.stage,
      reviewType: gate.reviewType,
      reviewer: latest?.reviewer ?? '',
      reviewee: latest?.reviewee ?? '',
      revieweeBot: latest?.revieweeBot ?? undefined,
      revieweeRole: latest?.revieweeRole ?? undefined,
      firstPass: onePass,
      rounds,
      eligibleRecords: eligible.length,
      ineligibleRecords: ineligible.length,
      reworkCount,
      reReviewRounds,
      records: gate.records.map(record => ({
        recordId: record.recordId,
        round: record.round,
        date: record.date,
        reviewer: record.reviewer,
        reviewee: record.reviewee,
        revieweeBot: record.revieweeBot,
        revieweeRole: record.revieweeRole,
        conclusion: record.conclusion,
        firstPass: record.firstPass,
        confirmation: record.confirmation?.status ?? null,
        eligible: recordEligible(record).eligible,
        eligibilityReason: recordEligible(record).reason,
      })),
    }
    gateRows.push(row)
    const key = row.reviewType
    if (!byType.has(key)) byType.set(key, { reviewType: key, gates: 0, firstPassGates: 0, reworkCount: 0, reReviewRounds: 0 })
    const stat = byType.get(key)
    if (eligible.length > 0) stat.gates += 1
    if (onePass) stat.firstPassGates += 1
    stat.reworkCount += reworkCount
    stat.reReviewRounds += reReviewRounds
  }
  const effectiveGates = gateRows.filter(row => row.eligibleRecords > 0)
  const firstPassGates = effectiveGates.filter(row => row.firstPass).length
  const stats = {
    totalGates: effectiveGates.length,
    firstPassGates,
    firstPassRate: effectiveGates.length > 0 ? firstPassGates / effectiveGates.length : null,
    reworkCount: gateRows.reduce((sum, row) => sum + row.reworkCount, 0),
    reReviewRounds: gateRows.reduce((sum, row) => sum + row.reReviewRounds, 0),
    byReviewType: [...byType.values()].map(stat => ({
      ...stat,
      firstPassRate: stat.gates > 0 ? stat.firstPassGates / stat.gates : null,
    })),
  }
  return { gates: gateRows, stats, ineligibleRecords: scoped.filter(record => !recordEligible(record).eligible) }
}

export function computeDefects(records, { stage } = {}) {
  const scoped = records.filter(record => stageMatches(record, stage))
  const items = []
  const unconfirmed = []
  const bySeverity = Object.fromEntries(SEVERITIES.map(key => [key, 0]))
  const byAttribution = Object.fromEntries(ATTRIBUTIONS.map(key => [key, 0]))
  const byReviewType = {}
  const byStage = {}
  const byReviewee = {}
  const matrix = new Map()
  for (const record of scoped) {
    const recordCheck = recordEligible(record)
    for (const defect of record.defects ?? []) {
      const check = defectEligible(record, defect)
      const base = {
        groupId: record.groupId ?? '',
        recordId: record.recordId,
        stage: record.stage,
        reviewType: record.reviewType,
        round: record.round,
        date: record.date,
        reviewer: record.reviewer,
        reviewee: record.reviewee,
        revieweeBot: record.revieweeBot,
        revieweeRole: record.revieweeRole,
        id: defect.id,
        description: defect.description,
        severity: defect.severity,
        attribution: defect.attribution,
        attributionNote: defect.attributionNote,
        raisedBy: defect.raisedBy,
        revieweeOpinion: defect.revieweeOpinion,
        confirmation: defect.confirmation?.status ?? null,
        arbitration: defect.confirmation?.arbitration,
        eligible: check.eligible,
        eligibilityReason: check.eligible ? undefined : check.reason,
      }
      if (!record.valid || !check.eligible) {
        unconfirmed.push({ ...base, recordEligibility: recordCheck.eligible ? undefined : recordCheck.reason })
        continue
      }
      items.push(base)
      if (defect.severity) bySeverity[defect.severity] = (bySeverity[defect.severity] ?? 0) + 1
      if (defect.attribution) byAttribution[defect.attribution] = (byAttribution[defect.attribution] ?? 0) + 1
      byReviewType[record.reviewType] = (byReviewType[record.reviewType] ?? 0) + 1
      byStage[record.stage] = (byStage[record.stage] ?? 0) + 1
      const revieweeKey = record.revieweeBot || record.revieweeRole || record.reviewee || 'unknown'
      if (!byReviewee[revieweeKey]) byReviewee[revieweeKey] = { reviewee: record.reviewee, revieweeBot: record.revieweeBot, revieweeRole: record.revieweeRole, count: 0 }
      byReviewee[revieweeKey].count += 1
      const matrixKey = `${defect.severity}\u0000${defect.attribution}`
      matrix.set(matrixKey, (matrix.get(matrixKey) ?? 0) + 1)
    }
  }
  return {
    effectiveCount: items.length,
    bySeverity,
    byAttribution,
    byReviewType,
    byStage,
    byReviewee: Object.values(byReviewee),
    matrix: [...matrix.entries()].map(([key, count]) => {
      const [severity, attribution] = key.split('\u0000')
      return { severity, attribution, count }
    }),
    items,
    unconfirmed,
    totalSeen: items.length + unconfirmed.length,
  }
}
