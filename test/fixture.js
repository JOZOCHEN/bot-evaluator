import { mkdtemp, mkdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { resolveConfig } from '../lib/config.js'

export const T0 = Date.parse('2026-12-20T00:00:00Z')
export const DAY = 86400000
export const NOW = T0 + 3 * DAY
export const T1 = T0 + DAY

function reviewRecord(overrides) {
  return {
    schema: 'bot-evaluator.review/v1',
    recordId: 'r-default',
    projectGroupId: 'room-1',
    projectGroupName: 'Project A',
    project: 'Project A',
    projectGoal: 'Deliver the evaluator plugin',
    stage: 'Stage 1',
    reviewType: 'requirements',
    round: 1,
    date: '2026-12-20',
    reviewer: 'Engineer',
    reviewee: 'Product',
    revieweeBot: 'product',
    revieweeRole: 'Product',
    conclusion: 'pass',
    firstPass: true,
    confirmation: { reviewer: 'Engineer', reviewee: 'Product', status: 'agreed' },
    defects: [],
    ...overrides,
  }
}

export async function makeFixture() {
  const root = await mkdtemp(join(tmpdir(), 'bot-evaluator-fixture-'))
  const home = join(root, 'bot-home')
  const workspaceA = join(root, 'workspace-a')
  const workspaceB = join(root, 'workspace-b')
  const reportRoot = join(root, 'reports')
  await mkdir(home, { recursive: true })
  await mkdir(join(workspaceA, 'requirements'), { recursive: true })
  await mkdir(join(workspaceB, 'requirements'), { recursive: true })
  await mkdir(reportRoot, { recursive: true })

  const stageOne = {
    id: 's1', title: 'Stage 1', acceptance: 'review', status: 'passed', passedAt: T1, reworks: 1,
    tasks: [
      { id: 'st1', botId: 'chief', task: 'requirements', status: 'done' },
      { id: 'st2', botId: 'worker', task: 'inventory', status: 'done' },
    ],
  }
  const stageTwo = {
    id: 's2', title: 'Stage 2', acceptance: 'implementation', status: 'active', reworks: 0,
    tasks: [
      { id: 'st3', botId: 'engineer', task: 'plugin', status: 'done' },
      { id: 'st4', botId: 'worker', task: 'tests', status: 'working' },
    ],
  }
  const state = {
    version: 1,
    mainBotIds: ['chief'],
    bots: {
      chief: {
        id: 'chief', name: 'Chief', role: 'admin', model: 'p/chief-model', effort: 'high',
        instructions: 'Chief instructions -- ' + 'x'.repeat(220), capabilities: ['skill-chief'], packs: ['pack-a'],
        tasks: [{ id: 'task-chief-1', sessionId: 'task-session-chief', roomId: 'room-1', status: 'done' }],
      },
      evaluator: {
        id: 'evaluator', name: 'Evaluator', role: 'evaluator', model: 'p/eval-model', effort: 'low',
        instructions: 'Read-only evaluator', capabilities: [], packs: [],
      },
      product: { id: 'product', name: 'Product', role: 'product', model: 'p/m1', effort: 'high', instructions: 'Product instructions', capabilities: ['skill-a'], packs: [] },
      engineer: { id: 'engineer', name: 'Engineer', role: 'engineer', model: 'p/m1', effort: 'high', instructions: 'Engineer instructions', capabilities: [], packs: [] },
      worker: { id: 'worker', name: 'Worker', role: 'worker', model: 'p/w-model', effort: 'low', instructions: 'Worker instructions', capabilities: [], packs: [] },
    },
    rooms: {
      'room-1': {
        id: 'room-1', name: 'Project A', members: ['chief', 'product', 'engineer', 'worker', 'evaluator'],
        workDir: workspaceA,
        sessions: { chief: 'group-chief', product: 'group-product', engineer: 'group-engineer', worker: 'group-worker', evaluator: 'group-eval' },
        segments: {}, parts: [], sessionId: 'room-session-1',
        goal: {
          id: 'goal-1', title: 'Goal A', status: 'active', createdAt: T0, updatedAt: T1,
          stages: [stageOne, stageTwo],
          events: [
            { at: T0, kind: 'start', by: 'user' },
            { at: T1, kind: 'pass', by: 'chief', stage: 's1', text: 'done' },
            { at: T1, kind: 'rework', by: 'chief', stage: 's1', text: 'needed changes' },
          ],
        },
        pastGoals: [],
        tasks: {
          g1: { id: 'g1', botId: 'chief', goal: 'write spec', status: 'done', startedAt: T0, updatedAt: T0 + 3600000, result: 'ok' },
          g2: { id: 'g2', botId: 'worker', goal: 'run inventory', status: 'active', startedAt: T0 + 7200000, updatedAt: T0 + 7200000 },
          g3: { id: 'g3', botId: 'product', goal: 'old task', status: 'cancelled', startedAt: T0 + 3600000, updatedAt: T0 + 5400000, reason: 'replaced' },
        },
      },
      'room-2': {
        id: 'room-2', name: 'Project B', members: ['chief', 'product'], workDir: workspaceB,
        sessions: { chief: 'b-group-chief', product: 'b-group-product' }, segments: {}, parts: [], sessionId: 'room-session-2',
        goal: {
          id: 'goal-2', title: 'Goal B', status: 'active', createdAt: T0, updatedAt: T0,
          stages: [{ id: 'b-s1', title: 'Stage 1', acceptance: 'x', status: 'active', reworks: 0, tasks: [{ id: 'b-t1', botId: 'chief', task: 'plan', status: 'pending' }] }],
          events: [{ at: T0, kind: 'start', by: 'user' }],
        },
        pastGoals: [],
        tasks: {},
      },
      'room-3': {
        id: 'room-3', name: 'Not a project', members: ['chief'], workDir: workspaceB,
        sessions: { chief: 'np-chief' }, segments: {}, parts: [], sessionId: 'room-session-3',
        tasks: {},
      },
    },
    agents: {},
    capabilities: { items: { 'skill-a': { kind: 'skill', name: 'skill-a', description: 'A' }, 'skill-chief': { kind: 'skill', name: 'skill-chief' } } },
  }
  await writeFile(join(home, 'state.json'), JSON.stringify(state), 'utf8')

  const calls = [
    { key: 'c1', session: 'group-chief', time: T0 + 1000, provider: 'p', model: 'chief-model', kind: 'turn', live: 0, input: 100, cache_read: 20, cache_write: 5, output: 10, calls: 2 },
    { key: 'c2', session: 'group-eval', time: T0 + 2000, provider: 'p', model: 'eval-model', kind: 'turn', live: 0, input: 50, cache_read: 2, cache_write: 1, output: 5, calls: 1 },
    { key: 'c3', session: 'group-worker', time: T0 + 3000, provider: 'p', model: 'w-model', kind: 'turn', live: 0, input: 30, cache_read: 4, cache_write: 1, output: 3, calls: 1 },
    { key: 'c4', session: 'room-session-1', time: T0 + 4000, provider: 'p', model: 'm1', kind: 'turn', live: 0, input: 7, cache_read: 0, cache_write: 0, output: 1, calls: 1 },
    { key: 'c5', session: 'group-worker', time: T0 + 5000, provider: 'p', model: 'w-model', kind: 'compaction', live: 0, input: 3, cache_read: 1, cache_write: 0, output: 0, calls: 1 },
    { key: 'c6', session: 'sub-worker', time: T0 + 6000, provider: 'p', model: 'w-model', kind: 'turn', live: 0, input: 9, cache_read: 0, cache_write: 0, output: 1, calls: 1 },
    { key: 'c7', session: 'task-session-chief', time: T0 + 7000, provider: 'p', model: 'chief-model', kind: 'turn', live: 0, input: 4, cache_read: 0, cache_write: 0, output: 0, calls: 1 },
    { key: 'c8', session: 'chief', time: T0 + 8000, provider: 'p', model: 'chief-model', kind: 'turn', live: 0, input: 1000, cache_read: 0, cache_write: 0, output: 100, calls: 1 },
    { key: 'c9', session: 'b-group-chief', time: T0 + 9000, provider: 'p', model: 'chief-model', kind: 'turn', live: 0, input: 20, cache_read: 0, cache_write: 0, output: 2, calls: 1 },
    { key: 'c10', session: 'np-chief', time: T0 + 10000, provider: 'p', model: 'chief-model', kind: 'turn', live: 0, input: 50, cache_read: 0, cache_write: 0, output: 5, calls: 1 },
    { key: 'c11', session: 'group-product', time: T1 + 1000, provider: 'p', model: 'm1', kind: 'turn', live: 0, input: 11, cache_read: 0, cache_write: 0, output: 2, calls: 1 },
    { key: 'c12', session: 'group-engineer', time: T1 + 2000, provider: 'p', model: 'm1', kind: 'turn', live: 0, input: 13, cache_read: 0, cache_write: 0, output: 1, calls: 1 },
  ]
  const owners = [
    ['group-chief', 'chief', 'Chief'], ['group-eval', 'evaluator', 'Evaluator'], ['group-worker', 'worker', 'Worker'],
    ['room-session-1', 'room:room-1', 'Project A'], ['sub-worker', 'worker', 'Worker'], ['task-session-chief', 'chief', 'Chief'],
    ['chief', 'chief', 'Chief'], ['b-group-chief', 'chief', 'Chief'], ['np-chief', 'chief', 'Chief'],
    ['group-product', 'product', 'Product'], ['group-engineer', 'engineer', 'Engineer'],
  ]
  const usageDb = new DatabaseSync(join(home, 'usage.sqlite'))
  usageDb.exec(`CREATE TABLE calls (key TEXT PRIMARY KEY, session TEXT NOT NULL, time INTEGER NOT NULL, provider TEXT NOT NULL, model TEXT NOT NULL, kind TEXT NOT NULL, live INTEGER NOT NULL, input INTEGER NOT NULL, cache_read INTEGER NOT NULL, cache_write INTEGER NOT NULL, output INTEGER NOT NULL, calls INTEGER NOT NULL DEFAULT 1);
    CREATE TABLE owners (session TEXT PRIMARY KEY, owner TEXT NOT NULL, name TEXT NOT NULL);
    CREATE TABLE kinds (session TEXT PRIMARY KEY, kind TEXT NOT NULL);
    CREATE TABLE call_slots (session TEXT NOT NULL, provider TEXT NOT NULL, model TEXT NOT NULL, kind TEXT NOT NULL, slot INTEGER NOT NULL, input INTEGER NOT NULL, cache_read INTEGER NOT NULL, cache_write INTEGER NOT NULL, output INTEGER NOT NULL, calls INTEGER NOT NULL, PRIMARY KEY (session, provider, model, kind, slot)) WITHOUT ROWID;`)
  const putCall = usageDb.prepare('INSERT INTO calls (key, session, time, provider, model, kind, live, input, cache_read, cache_write, output, calls) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
  const slotMap = new Map()
  for (const call of calls) {
    putCall.run(call.key, call.session, call.time, call.provider, call.model, call.kind, call.live, call.input, call.cache_read, call.cache_write, call.output, call.calls)
    const slot = Math.floor(call.time / 900000)
    const slotKey = `${call.session}\n${call.provider}\n${call.model}\n${call.kind}\n${slot}`
    const row = slotMap.get(slotKey) ?? { session: call.session, provider: call.provider, model: call.model, kind: call.kind, slot, input: 0, cache_read: 0, cache_write: 0, output: 0, calls: 0 }
    row.input += call.input; row.cache_read += call.cache_read; row.cache_write += call.cache_write; row.output += call.output; row.calls += call.calls
    slotMap.set(slotKey, row)
  }
  const putOwner = usageDb.prepare('INSERT INTO owners (session, owner, name) VALUES (?, ?, ?)')
  for (const owner of owners) putOwner.run(...owner)
  const putSlot = usageDb.prepare('INSERT INTO call_slots (session, provider, model, kind, slot, input, cache_read, cache_write, output, calls) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
  for (const row of slotMap.values()) putSlot.run(row.session, row.provider, row.model, row.kind, row.slot, row.input, row.cache_read, row.cache_write, row.output, row.calls)
  usageDb.close()

  const coord = new DatabaseSync(join(home, 'coordination.sqlite'))
  coord.exec(`CREATE TABLE works (work_id TEXT PRIMARY KEY, work_ref TEXT, bot_id TEXT NOT NULL, kind TEXT NOT NULL, status TEXT NOT NULL, parent_work_id TEXT, room_id TEXT, title TEXT, origin_kind TEXT, session_id TEXT, created_at INTEGER, updated_at INTEGER, started_at INTEGER, finished_at INTEGER, result_summary TEXT);
    CREATE TABLE calls (call_id TEXT PRIMARY KEY, parent_work_id TEXT, child_work_id TEXT, caller_bot_id TEXT, callee_bot_id TEXT, room_id TEXT, status TEXT, created_at INTEGER, updated_at INTEGER, settled_at INTEGER);`)
  const putWork = coord.prepare('INSERT INTO works (work_id, work_ref, bot_id, kind, status, parent_work_id, room_id, title, origin_kind, session_id, created_at, updated_at, started_at, finished_at, result_summary) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
  putWork.run('w1', 'W1', 'worker', 'room_work', 'done', 'w0', 'room-1', 'inventory', 'group', 'group-worker', T0 + 1000, T0 + 5000000, T0 + 2000, T0 + 5000000, 'done')
  putWork.run('w2', 'W2', 'engineer', 'room_work', 'failed', 'w0', 'room-1', 'plugin', 'group', 'group-engineer', T0 + 1000, T0 + 3000000, T0 + 2000, T0 + 3000000, null)
  putWork.run('w3', 'W3', 'worker', 'room_work', 'running', 'w0', 'room-1', 'tests', 'group', 'group-worker', T0 + 1000, T0 + 2000, T0 + 2000, null, null)
  putWork.run('w4', null, 'chief', 'foreground', 'done', null, null, 'own chat', 'bot', 'chief', T0 + 1000, T0 + 2000, T0 + 1000, T0 + 2000, 'ok')
  putWork.run('w5', null, 'worker', 'task', 'done', null, 'room-1', 'api run', 'api', null, T0 + 1000, T0 + 2000, T0 + 1000, T0 + 2000, 'api')
  putWork.run('room-report:done-1', null, 'chief', 'room_work', 'done', 'w0', 'room-1', 'Group report from "Project A"', 'group_report', 'group-chief', T0 + 1000, T0 + 2000, T0 + 1000, T0 + 2000, 'report')
  putWork.run('room-report:legacy-1', null, 'chief', 'room_work', 'waiting', 'w0', 'room-1', 'Group report from "Project A"', 'group', 'group-chief', T0 + 1000, T0 + 2000, T0 + 1000, null, null)
  putWork.run('invite-round-1', null, 'worker', 'room_work', 'done', 'w0', 'room-1', 'plain invite round', 'group', 'group-worker', T0 + 1000, T0 + 2000, T0 + 1000, T0 + 2000, 'ok')
  const putWorkCall = coord.prepare('INSERT INTO calls (call_id, parent_work_id, child_work_id, caller_bot_id, callee_bot_id, room_id, status, created_at, updated_at, settled_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
  putWorkCall.run('wc1', 'w0', 'w1', 'chief', 'worker', 'room-1', 'done', T0 + 1000, T0 + 5000000, T0 + 5000000)
  putWorkCall.run('wc2', 'w0', 'w2', 'chief', 'engineer', 'room-1', 'failed', T0 + 1000, T0 + 3000000, T0 + 3000000)
  putWorkCall.run('wc3', 'w0', 'w3', 'chief', 'worker', 'room-1', 'open', T0 + 1000, T0 + 2000, null)
  putWorkCall.run('wc4', 'w0', 'room-report:done-1', 'chief', 'chief', 'room-1', 'done', T0 + 1000, T0 + 2000, T0 + 2000)
  putWorkCall.run('wc5', 'w0', 'room-report:legacy-1', 'chief', 'chief', 'room-1', 'open', T0 + 1000, T0 + 2000, null)
  coord.close()

  const blocks = [
    reviewRecord({
      recordId: 'r1',
      defects: [
        { id: 'D-1', description: 'blocking gap', severity: 'blocker', attribution: 'requirements', raisedBy: 'Engineer', revieweeOpinion: 'agree', confirmation: { status: 'agreed' } },
        { id: 'D-2', description: 'disputed item', severity: 'normal', attribution: 'implementation', raisedBy: 'Engineer', revieweeOpinion: 'disagree', confirmation: { status: 'disputed' } },
        { id: 'D-3', description: 'arbitrated item', severity: 'suggestion', attribution: 'collaboration', raisedBy: 'Engineer', revieweeOpinion: 'disagree', confirmation: { status: 'arbitrated', arbitration: { by: 'Chief', result: 'upheld', note: 'counts' } } },
      ],
    }),
    reviewRecord({
      recordId: 'r2', round: 2, date: '2026-12-21', conclusion: 'changes_requested', firstPass: false,
      defects: [{ id: 'D-4', description: 'test gap', severity: 'major', attribution: 'testing', raisedBy: 'Engineer', revieweeOpinion: 'agree', confirmation: { status: 'agreed' } }],
    }),
    reviewRecord({
      recordId: 'r3', stage: 'Stage 2', reviewType: 'acceptance', round: 1, date: '2026-12-22', conclusion: 'pass', firstPass: true,
      reviewer: 'Product', reviewee: 'Engineer', revieweeBot: 'engineer', revieweeRole: 'Engineer',
      confirmation: { reviewer: 'Product', reviewee: 'Engineer', status: 'agreed' },
      defects: [],
    }),
    reviewRecord({
      recordId: 'r4', stage: 'Stage 2', reviewType: 'requirements', round: 1, date: '2026-12-22', conclusion: 'pass', firstPass: true,
      confirmation: { reviewer: 'Engineer', reviewee: 'Product', status: 'disputed' },
      defects: [{ id: 'D-5', description: 'record disputed', severity: 'normal', attribution: 'environment', raisedBy: 'Engineer', revieweeOpinion: 'agree', confirmation: { status: 'agreed' } }],
    }),
  ]
  const markdown = `# Project A requirements\n\n## 需求评审记录\n\n${blocks.map(block => `\`\`\`evaluator-review\n${JSON.stringify(block, null, 2)}\n\`\`\``).join('\n\n')}\n`
  await writeFile(join(workspaceA, 'requirements', 'requirements.md'), markdown, 'utf8')
  await writeFile(join(workspaceB, 'requirements', 'requirements.md'), '# Project B\n', 'utf8')

  const config = resolveConfig({
    dsBotHome: home,
    reportRoot,
    reviewGlobs: ['requirements/requirements.md'],
    evaluatorBotId: 'evaluator',
    timeZone: 'UTC',
  })
  const sessionParents = new Map([['sub-worker', 'group-worker']])
  return { root, home, workspaceA, workspaceB, reportRoot, state, usageCalls: calls, coordWorks: ['w1', 'w2', 'w3'], config, sessionParents, now: NOW }
}

export async function writeReportFixture({ reportRoot, stats, projectGroup = { id: 'room-1', name: 'Project A' }, reportId = 'report-1' }) {
  const dir = join(reportRoot, 'Project A', '2026-12-24')
  await mkdir(dir, { recursive: true })
  const json = {
    schema: 'bot-evaluator.report/v1',
    reportId,
    generatedAt: new Date(NOW).toISOString(),
    generatedBy: 'acceptance-sample',
    trigger: 'stage-review',
    projectGroup,
    title: 'Project A evaluation report',
    metricsStatus: stats.metrics?.status ?? 'effective',
    pendingMetricItems: stats.metrics?.pendingMetricItems ?? [],
    stats,
  }
  const jsonPath = join(dir, `${reportId}.json`)
  const mdPath = join(dir, `${reportId}.md`)
  await writeFile(jsonPath, JSON.stringify(json, null, 2), 'utf8')
  await writeFile(mdPath, `# Project A evaluation report\n\nGenerated: ${json.generatedAt}\n`, 'utf8')
  return { jsonPath, mdPath, json }
}
