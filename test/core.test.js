import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile, readdir, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { makeFixture, writeReportFixture, T0, T1, NOW } from './fixture.js'
import { createEvaluatorService } from '../lib/service.js'
import { resolveConfig, validateConfigPatch, publicDefaults, STATS_SCHEMA, REVIEW_SCHEMA, REPORT_SCHEMA } from '../lib/config.js'
import { normalizeReviewRecord } from '../lib/review.js'
import { computeDefects } from '../lib/quality.js'
import { canAgentUseTools } from '../lib/access.js'
import { readUsageData } from '../lib/usage.js'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { DatabaseSync } from 'node:sqlite'

async function serviceFor(fixture) {
  return createEvaluatorService({
    getConfig: () => fixture.config,
    sessionParents: fixture.sessionParents,
    getNow: () => fixture.now,
  })
}

async function fileState(root) {
  const out = {}
  const walk = async dir => {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const abs = join(dir, entry.name)
      if (entry.isDirectory()) await walk(abs)
      else if (entry.isFile()) {
        const info = await stat(abs)
        const hash = createHash('sha256').update(await readFile(abs)).digest('hex')
        out[abs.slice(root.length + 1)] = { size: info.size, mtimeMs: info.mtimeMs, hash }
      }
    }
  }
  await walk(root)
  return out
}

test('scope lists only project groups and exposes stages', async () => {
  const fx = await makeFixture()
  const service = await serviceFor(fx)
  const scope = await service.scope()
  assert.equal(scope.groups.length, 2)
  assert.deepEqual(scope.groups.map(group => group.id), ['room-1', 'room-2'])
  assert.deepEqual(scope.includedGroupIds, ['room-1', 'room-2'])
  const a = scope.groups.find(group => group.id === 'room-1')
  assert.equal(a.firstGoalAt, T0)
  assert.equal(a.goals[0].stages.length, 2)
  assert.equal(scope.stageRanges.length, 3)
})

test('stats aggregate token categories, group overhead, evaluator separately and exclude non-project/private', async () => {
  const fx = await makeFixture()
  const service = await serviceFor(fx)
  const stats = await service.stats()
  assert.equal(stats.schema, STATS_SCHEMA)
  assert.equal(stats.metrics.status, 'effective')
  assert.equal(stats.tokens.totals.evaluatedBots.total, 240)
  assert.equal(stats.tokens.totals.groupOverhead.total, 8)
  assert.equal(stats.tokens.totals.projectGroup.total, 306)
  assert.equal(stats.tokens.totals.evaluator.total, 58)
  assert.equal(stats.tokens.totals.allAttributable.total, 306)
  const chief = stats.tokens.byBot.find(row => row.groupId === 'room-1' && row.botId === 'chief')
  assert.equal(chief.total, 139)
  const worker = stats.tokens.byBot.find(row => row.groupId === 'room-1' && row.botId === 'worker')
  assert.equal(worker.total, 52)
  assert.equal(stats.tokens.byBot.some(row => row.botId === 'evaluator'), false)
  assert.equal(stats.tokens.evaluator.find(row => row.groupId === 'room-1').total, 58)
  const category = Object.fromEntries(stats.tokens.byCategory.map(row => [row.category, row.total]))
  assert.equal(category.subagent_delegation, 10)
  assert.equal(category.scheduled_background, 4)
  assert.equal(category.memory_compaction_title, 4)
  assert.equal(category.evaluator, 58)
  assert.equal(stats.tokens.byPurpose.length, 0)
  // Private chief chat (1000+100) and the non-project room (50+5) are not present in any row.
  const allText = JSON.stringify(stats)
  assert.equal(allText.includes('reasoning'), false)
  assert.equal(allText.includes('"cost"'), false)
  assert.equal(stats.quality.reviewGateStats.totalGates, 2)
  assert.equal(stats.quality.reviewGateStats.firstPassGates, 1)
  assert.equal(stats.quality.reviewGateStats.firstPassRate, 0.5)
  assert.equal(stats.quality.reviewGateStats.reworkCount, 1)
  assert.equal(stats.quality.reviewGateStats.reReviewRounds, 1)
  assert.equal(stats.quality.defects.effectiveCount, 3)
  assert.equal(stats.quality.defects.bySeverity.blocker, 1)
  assert.equal(stats.quality.defects.bySeverity.major, 1)
  assert.equal(stats.quality.defects.bySeverity.suggestion, 1)
  assert.equal(stats.quality.defects.bySeverity.normal, 0)
  assert.equal(stats.quality.defects.byAttribution.requirements, 1)
  assert.equal(stats.quality.defects.byAttribution.implementation, 0)
  assert.equal(stats.quality.defects.unconfirmed.length, 2)
  assert.equal(stats.quality.taskCompletion.stageTasks.overall.total, 5)
  assert.equal(stats.quality.taskCompletion.stageTasks.overall.done, 3)
  assert.equal(stats.quality.taskCompletion.stageTasks.overall.completionRate, 0.6)
  const stage1 = stats.quality.taskCompletion.stageTasks.byStage.find(stage => stage.stageId === 's1')
  assert.equal(stage1.autoDoneByHost, true)
  assert.equal(stage1.tasks.completionRate, 1)
  const stage2 = stats.quality.taskCompletion.stageTasks.byStage.find(stage => stage.stageId === 's2')
  assert.equal(stage2.tasks.completionRate, 0.5)
  assert.deepEqual(stage2.byOwner.map(row => [row.botId, row.done, row.total]), [['engineer', 1, 1], ['worker', 0, 1]])
  assert.equal(stats.quality.taskCompletion.stageTasks.cycle.meanDays, 1.8)
  assert.equal(stats.quality.taskCompletion.groupTasks.overall.total, 3)
  assert.equal(stats.quality.taskCompletion.groupTasks.overall.done, 1)
  assert.equal(stats.quality.taskCompletion.groupTasks.overall.cancelled, 1)
  assert.equal(stats.quality.taskCompletion.groupTasks.overall.completionRate, 0.5)
  assert.equal(stats.quality.taskCompletion.groupTasks.byOwner.find(row => row.botId === 'chief').completionRate, 1)
  assert.equal(stats.quality.taskCompletion.groupTasks.byOwner.find(row => row.botId === 'product').completionRate, 0)
  assert.equal(stats.quality.taskCompletion.delegatedWorks.overall.total, 3)
  assert.equal(stats.quality.taskCompletion.delegatedWorks.overall.done, 1)
  assert.equal(stats.quality.taskCompletion.delegatedWorks.overall.failed, 1)
  assert.equal(stats.quality.taskCompletion.delegatedWorks.overall.open, 1)
  assert.equal(stats.quality.taskCompletion.delegatedWorks.overall.completionRate, 0.5)
  assert.equal(stats.quality.taskCompletion.delegatedWorks.byOwner.find(row => row.botId === 'worker').completionRate, 1)
  assert.equal(stats.quality.taskCompletion.delegatedWorks.byOwner.find(row => row.botId === 'engineer').completionRate, 0)
  assert.equal(stats.quality.taskCompletion.delegatedWorks.works.some(work => ['w4', 'w5', 'invite-round-1', 'room-report:done-1', 'room-report:legacy-1'].includes(work.workId)), false)
  assert.equal(stats.samples.stageTasks, 5)
  assert.equal(stats.stages.length, 3)
  const slice1 = stats.stages.find(slice => slice.groupId === 'room-1' && slice.stageId === 's1')
  assert.equal(slice1.tokens.totals.evaluatedBots.total, 191)
  assert.equal(slice1.tokens.totals.groupOverhead.total, 8)
  assert.equal(slice1.tokens.totals.evaluator.total, 58)
  assert.equal(slice1.stageTasks.tasks.completionRate, 1)
  assert.equal(slice1.reviewGateStats.firstPassRate, 0)
  const slice2 = stats.stages.find(slice => slice.groupId === 'room-1' && slice.stageId === 's2')
  assert.equal(slice2.tokens.totals.evaluatedBots.total, 27)
  assert.equal(slice2.reviewGateStats.firstPassGates, 1)
  assert.equal(slice2.defects.effectiveCount, 0)
  assert.equal(stats.snapshots.schema, 'bot-evaluator.snapshot/v1')
  const evaluatorSnapshot = stats.snapshots.bots.find(bot => bot.botId === 'evaluator')
  assert.equal(evaluatorSnapshot.isEvaluator, true)
  assert.equal(evaluatorSnapshot.instructions.method, 'sha256+summary')
  assert.equal(evaluatorSnapshot.instructions.summary.length <= 160, true)
  assert.equal(stats.snapshots.bots.some(bot => bot.name === 'Secret' || bot.apiKey !== undefined), false)
  assert.equal(stats.coverage.warnings.some(warning => warning.includes('usage.sqlite 可见记录晚于项目起点')), true)
  assert.equal(stats.coverage.reviewFiles, 2)
})

test('formal delegated works exclude room-report calls and other non-delegation works', async () => {
  const fx = await makeFixture()
  const service = await serviceFor(fx)
  const stats = await service.stats()
  const delegated = stats.quality.taskCompletion.delegatedWorks
  assert.equal(delegated.overall.total, 3)
  assert.deepEqual(delegated.works.map(work => work.workId).sort(), ['w1', 'w2', 'w3'])
  assert.equal(delegated.works.some(work => work.workId.startsWith('room-report:')), false)
  assert.equal(delegated.works.some(work => work.workId === 'w4' || work.workId === 'w5' || work.workId === 'invite-round-1'), false)
  assert.deepEqual(delegated.byOwner.map(row => [row.botId, row.total, row.done, row.failed, row.open, row.completionRate]).sort(), [
    ['worker', 2, 1, 0, 1, 1],
    ['engineer', 1, 0, 1, 0, 0],
  ].sort())
})

test('reconcile reports pass/fail without token numbers', async () => {
  const fx = await makeFixture()
  const service = await serviceFor(fx)
  const result = await service.reconcile({})
  assert.equal(result.internalConsistent, true)
  const text = JSON.stringify(result)
  assert.equal(text.includes('input'), false)
  assert.equal(text.includes('output'), false)
  assert.equal(result.reasonCodes.includes('non_group_or_unattributed_usage_present'), true)
  const settingsRows = [
    { botId: 'chief', modelRef: 'p/chief-model', input: 100 + 4 + 1000 + 20 + 50, cacheRead: 20, cacheWrite: 5, output: 10 + 100 + 2 + 5, calls: 2 + 1 + 1 + 1 + 1 },
  ]
  const checked = await service.reconcile({ settingsRows })
  assert.equal(checked.settingsComparison.performed, true)
  assert.equal(checked.settingsComparison.match, true)
  assert.equal(checked.settingsComparison.mismatches.length, 0)
})

test('AC-19 L1/L2 match automatically on the same-source call_slots observation', async () => {
  const fx = await makeFixture()
  const service = await serviceFor(fx)
  const result = await service.reconcile({})
  assert.equal(result.sourceConsistency.performed, true)
  assert.equal(result.sourceConsistency.match, true)
  assert.equal(result.sourceConsistency.checkedDimensions > 0, true)
  assert.equal(result.sourceConsistency.ownerMappingMismatchCount, 0)
  assert.equal(result.sourceConsistency.mismatches.length, 0)
  assert.equal(result.groupProjection.performed, true)
  assert.equal(result.groupProjection.match, true)
  assert.equal(result.groupProjection.checkedDimensions > 0, true)
  assert.equal(result.groupProjection.mismatches.length, 0)
  assert.equal(result.reasonCodes.includes('non_group_or_unattributed_usage_present'), true)
})

test('AC-19 L1 reports a single-field source mismatch without token values', async () => {
  const fx = await makeFixture()
  const db = new DatabaseSync(join(fx.home, 'usage.sqlite'))
  db.prepare('UPDATE call_slots SET input = input + 1 WHERE session = ? AND model = ?').run('chief', 'chief-model')
  db.close()
  const service = await serviceFor(fx)
  const result = await service.reconcile({})
  assert.equal(result.sourceConsistency.match, false)
  assert.equal(result.sourceConsistency.retried, true)
  assert.equal(result.sourceConsistency.reasonCodes.includes('usage_changed_between_reads'), true)
  const mismatch = result.sourceConsistency.mismatches.find(item => item.dimension === 'source' && item.field === 'input')
  assert.ok(mismatch)
  assert.equal(mismatch.owner, 'chief')
  assert.equal(mismatch.modelRef, 'p/chief-model')
  assert.equal(mismatch.kind, 'chat')
  for (const hidden of ['value', 'actual', 'expected', 'plugin', 'observed', 'delta']) {
    assert.equal(Object.hasOwn(mismatch, hidden), false)
  }
  // The private chief-chat row is outside the project groups, so L2 is unaffected.
  assert.equal(result.groupProjection.match, true)
})

test('AC-19 L2 reports a group projection mismatch when the group observation differs', async () => {
  const fx = await makeFixture()
  const db = new DatabaseSync(join(fx.home, 'usage.sqlite'))
  db.prepare('UPDATE call_slots SET input = input - 1 WHERE session = ? AND model = ?').run('group-chief', 'chief-model')
  db.close()
  const service = await serviceFor(fx)
  const result = await service.reconcile({})
  assert.equal(result.sourceConsistency.match, false)
  assert.equal(result.groupProjection.match, false)
  assert.equal(result.groupProjection.checkedDimensions > 0, true)
  assert.equal(result.groupProjection.reasonCodes.includes('group_row_exceeds_host_observation'), true)
  const mismatch = result.groupProjection.mismatches.find(item => item.dimension === 'group_projection' && item.field === 'input')
  assert.ok(mismatch)
  assert.equal(mismatch.group, 'room-1')
  assert.equal(mismatch.ownerBucket, 'bot:chief')
  assert.equal(mismatch.modelRef, 'p/chief-model')
  assert.equal(mismatch.kind, 'group')
  for (const hidden of ['value', 'actual', 'expected', 'plugin', 'observed', 'delta']) {
    assert.equal(Object.hasOwn(mismatch, hidden), false)
  }
})

test('snapshot is read-only, excludes credentials, and reports tool access', async () => {
  const fx = await makeFixture()
  const service = await serviceFor(fx)
  const snapshot = await service.snapshot()
  assert.equal(snapshot.bots.length, 5)
  assert.deepEqual(snapshot.access.chiefBotIds, ['chief'])
  assert.equal(snapshot.access.evaluatorBotId, 'evaluator')
  assert.equal(snapshot.access.allowedBotIds.sort().join(','), 'chief,evaluator')
  const chief = snapshot.bots.find(bot => bot.botId === 'chief')
  assert.equal(chief.instructions.chars, ('Chief instructions -- ' + 'x'.repeat(220)).length)
  assert.equal(chief.instructions.summary.length, 160)
  assert.equal(chief.model, 'p/chief-model')
  assert.equal('apiKey' in chief, false)
})

test('read-only calls leave state, usage and coordination files and directory untouched', async () => {
  const fx = await makeFixture()
  const before = await fileState(fx.home)
  const service = await serviceFor(fx)
  await service.overview()
  await service.scope()
  await service.stats()
  await service.snapshot()
  await service.reconcile({})
  await service.reports()
  const after = await fileState(fx.home)
  assert.deepEqual(after, before)
  assert.deepEqual(Object.keys(after).sort(), Object.keys(before).sort())
  assert.equal(Object.keys(after).includes('usage.sqlite-wal'), false)
  assert.equal(Object.keys(after).includes('usage.sqlite-shm'), false)
})

test('review parser validates schema, enums and aliases', () => {
  const record = normalizeReviewRecord({
    schema: REVIEW_SCHEMA,
    recordId: 'x',
    reviewer: 'E',
    reviewee: 'P',
    stage: 'S',
    reviewType: 'requirements',
    conclusion: 'pass',
    firstPass: true,
    defects: [{ id: 'D', description: 'bad severity', severity: 'unknown', attribution: 'implementation', confirmation: { status: 'agreed' } }],
  }, { groupId: 'g' })
  assert.equal(record.record.valid, true)
  assert.equal(record.record.defects[0].valid, false)
  assert.equal(record.record.defects[0].severity, null)
  assert.equal(record.record.defects[0].attribution, 'implementation')
  const aliased = normalizeReviewRecord({
    schema: REVIEW_SCHEMA,
    评审人: 'E',
    reviewee: 'P',
    stage: 'S',
    reviewType: '需求评审',
    conclusion: '通过',
    firstPass: true,
    confirmation: '一致',
    defects: [],
  }, { groupId: 'g', aliases: { reviewer: '评审人' } })
  assert.equal(aliased.record.valid, true)
  assert.equal(aliased.record.reviewer, 'E')
  assert.equal(aliased.record.reviewType, 'requirements')
  assert.equal(aliased.record.conclusion, 'pass')
  assert.equal(aliased.record.confirmation.status, 'agreed')
})

test('tool access allows only main Bots and configured Evaluator, and denies unknown sessions', async () => {
  const fx = await makeFixture()
  const allowed = id => canAgentUseTools({ home: fx.home, config: fx.config, agentId: id }).allowed
  assert.equal(allowed('group-chief'), true)
  assert.equal(allowed('group-eval'), true)
  assert.equal(allowed('group-worker'), false)
  assert.equal(allowed('group-product'), false)
  assert.equal(allowed('sub-worker'), false)
  assert.equal(allowed('unknown-session'), false)
  const noEvaluator = { ...fx.config, evaluatorBotId: '' }
  assert.equal(canAgentUseTools({ home: fx.home, config: noEvaluator, agentId: 'group-eval' }).allowed, false)
  assert.equal(canAgentUseTools({ home: fx.home, config: noEvaluator, agentId: 'group-chief' }).allowed, true)
})

test('config validation and defaults', () => {
  const defaults = publicDefaults()
  assert.equal(defaults.reportRoot.includes('/Evaluator/reports'), true)
  assert.equal(defaults.showPurpose, false)
  const next = validateConfigPatch({ showPurpose: true, excludedGroupIds: ['room-2'] }, defaults)
  assert.equal(next.showPurpose, true)
  assert.deepEqual(next.excludedGroupIds, ['room-2'])
  assert.throws(() => validateConfigPatch({ reportRoot: '' }, defaults))
  assert.throws(() => validateConfigPatch({ unknown: true }, defaults))
  assert.throws(() => validateConfigPatch({ timeZone: 'No/SuchZone' }, defaults))
})

test('report index and reader filter by group/stage and reject traversal', async () => {
  const fx = await makeFixture()
  const service = await serviceFor(fx)
  const stats = await service.stats({ groupIds: ['room-1'] })
  const written = await writeReportFixture({ reportRoot: fx.reportRoot, stats })
  const indexed = await service.reports()
  assert.equal(indexed.available, true)
  assert.equal(indexed.reports.length, 1)
  assert.equal(indexed.reports[0].projectGroup.id, 'room-1')
  assert.equal(indexed.reports[0].markdownPath.endsWith('.md'), true)
  assert.equal((await service.reports({ groupId: 'room-2' })).reports.length, 0)
  assert.equal((await service.reports({ stageId: 's1' })).reports.length, 1)
  const report = await service.report(indexed.reports[0].path)
  assert.equal(report.json.schema, REPORT_SCHEMA)
  assert.equal(report.markdown.includes('Project A evaluation report'), true)
  await assert.rejects(() => service.report('../outside.json'))
  await writeFile(join(fx.reportRoot, 'secret.json'), '{}', 'utf8')
  await assert.rejects(() => service.report('secret.json'))
})

test('overview exposes UI data but no usage totals', async () => {
  const fx = await makeFixture()
  const service = await serviceFor(fx)
  const overview = await service.overview()
  assert.equal(overview.projectGroups.length, 2)
  assert.equal(overview.bots.length, 5)
  assert.equal(overview.reportRootCheck.valid, true)
  assert.equal(overview.config.reportRoot, fx.reportRoot)
  const text = JSON.stringify(overview)
  assert.equal(text.includes('"total"'), false)
  assert.equal(text.includes('"input"'), false)
  assert.equal(overview.policy.metricsStatus, 'effective')
})

test('excluded project group is removed from stats and scope', async () => {
  const fx = await makeFixture()
  const config = resolveConfig({ ...fx.config, excludedGroupIds: ['room-2'] })
  const service = createEvaluatorService({ getConfig: () => config, sessionParents: fx.sessionParents, getNow: () => fx.now })
  const scope = await service.scope()
  assert.deepEqual(scope.includedGroupIds, ['room-1'])
  const stats = await service.stats()
  assert.deepEqual(stats.scope.groupIds, ['room-1'])
  assert.equal(stats.tokens.totals.evaluatedBots.total, 218)
  assert.equal(stats.tokens.totals.evaluator.total, 58)
  assert.equal(stats.tokens.totals.groupOverhead.total, 8)
  assert.equal(stats.tokens.totals.projectGroup.total, 284)
})

test('a defect with invalid severity is never counted as effective', () => {
  const normalized = normalizeReviewRecord({
    schema: REVIEW_SCHEMA,
    recordId: 'invalid-defect',
    stage: 'Stage 1', reviewType: 'requirements', conclusion: 'pass', firstPass: true,
    reviewer: 'Engineer', reviewee: 'Product', confirmation: { status: 'agreed' },
    defects: [{ id: 'D-X', description: 'x', severity: 'critical', attribution: 'implementation', confirmation: { status: 'agreed' } }],
  }, { groupId: 'room-1' })
  const result = computeDefects([normalized.record])
  assert.equal(result.effectiveCount, 0)
  assert.equal(result.unconfirmed.length, 1)
  assert.equal(result.unconfirmed[0].eligibilityReason.includes('invalid_severity'), true)
})

test('active WAL is read with readOnly; -shm may change but main/-wal and the file list stay unchanged', async () => {
  const home = await mkdtemp(join(tmpdir(), 'bot-evaluator-wal-'))
  const dbPath = join(home, 'usage.sqlite')
  const db = new DatabaseSync(dbPath)
  try {
    db.exec(`PRAGMA journal_mode=WAL; PRAGMA wal_autocheckpoint=0;
      CREATE TABLE calls (key TEXT PRIMARY KEY, session TEXT NOT NULL, time INTEGER NOT NULL, provider TEXT NOT NULL, model TEXT NOT NULL, kind TEXT NOT NULL, live INTEGER NOT NULL, input INTEGER NOT NULL, cache_read INTEGER NOT NULL, cache_write INTEGER NOT NULL, output INTEGER NOT NULL, calls INTEGER NOT NULL DEFAULT 1);
      CREATE TABLE owners (session TEXT PRIMARY KEY, owner TEXT NOT NULL, name TEXT NOT NULL);
      CREATE TABLE kinds (session TEXT PRIMARY KEY, kind TEXT NOT NULL);
      CREATE TABLE call_slots (session TEXT NOT NULL, provider TEXT NOT NULL, model TEXT NOT NULL, kind TEXT NOT NULL, slot INTEGER NOT NULL, input INTEGER NOT NULL, cache_read INTEGER NOT NULL, cache_write INTEGER NOT NULL, output INTEGER NOT NULL, calls INTEGER NOT NULL, PRIMARY KEY (session, provider, model, kind, slot)) WITHOUT ROWID;
      INSERT INTO calls VALUES ('k1','s1',1000,'p','m','turn',0,10,2,1,3,1);
      INSERT INTO owners VALUES ('s1','chief','Chief');`)
    const before = await fileState(home)
    const result = await readUsageData(home, {})
    assert.equal(result.available, true)
    assert.equal(result.mode, 'active-wal')
    assert.equal(result.calls.length, 1)
    assert.equal(result.calls[0].input, 10)
    const after = await fileState(home)
    assert.deepEqual(Object.keys(after).sort(), Object.keys(before).sort())
    assert.deepEqual(after['usage.sqlite'], before['usage.sqlite'])
    assert.deepEqual(after['usage.sqlite-wal'], before['usage.sqlite-wal'])
    // -shm hash may change (allowed by E11 ruling); size/mtime must stay stable.
    assert.equal(after['usage.sqlite-shm'].size, before['usage.sqlite-shm'].size)
    assert.equal(after['usage.sqlite-shm'].mtimeMs, before['usage.sqlite-shm'].mtimeMs)
  } finally {
    db.close()
    await rm(home, { recursive: true, force: true })
  }
})
