// bot-evaluator Host half: read-only statistics tools (Chief + configured Evaluator
// Bot only) and the same-origin JSON API used by the Settings page.
import { defineTool } from '@deepseek-ai/dsh-tools'
import { resolveConfig, validateConfigPatch, publicDefaults, METRIC_POLICY } from './lib/config.js'
import { Config } from './lib/config-schema.js'
import { createEvaluatorService } from './lib/service.js'
import { resolveDsBotHome, pathCheck } from './lib/paths.js'
import { canAgentUseTools } from './lib/access.js'

export const name = 'bot-evaluator'
export const inject = ['tools']
export { Config }

const TOOL_NAMES = [
  'bot_evaluator_scope',
  'bot_evaluator_stats',
  'bot_evaluator_snapshot',
  'bot_evaluator_reconcile',
]
const ROUTE_PREFIX = '/plugins/bot-evaluator'
const MAX_BODY_BYTES = 512 * 1024

function toolOutput() {
  return {
    schema: { type: 'string' },
    render(_args, value) { return [{ type: 'text', text: String(value ?? '') }] },
  }
}

function safeJson(value) {
  try { return JSON.stringify(value, null, 2) } catch (error) { return JSON.stringify({ ok: false, error: `结果无法序列化：${error?.message ?? String(error)}` }) }
}

function sendJson(res, status, value) {
  if (res.headersSent) return
  const body = JSON.stringify(value)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(body),
  })
  res.end(body)
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    req.on('data', chunk => {
      size += chunk.length
      if (size > MAX_BODY_BYTES) {
        reject(new Error('请求体过大'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      if (chunks.length === 0) { resolve({}); return }
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))) } catch { reject(new Error('请求体不是合法 JSON')) }
    })
    req.on('error', reject)
  })
}

function sameOrigin(req) {
  const origin = req.headers?.origin
  if (typeof origin !== 'string' || origin === '') return true
  try {
    const host = req.headers?.host
    return typeof host === 'string' && new URL(origin).host === host
  } catch { return false }
}

export function apply(ctx, config = {}) {
  const cfg = () => resolveConfig(config)
  const service = createEvaluatorService({ getConfig: () => config, ctx })
  const home = () => resolveDsBotHome(cfg(), ctx)

  // ---- Tools (read-only) -------------------------------------------------
  const tools = [
    defineTool({
      name: 'bot_evaluator_scope',
      description: '只读：列出有 group_goal 的项目群、项目起点、阶段边界、排除配置、数据覆盖警告，以及允许调用本插件统计工具的 Bot。用于确定评估范围和阶段切片，不返回 token 数字。',
      parameters: {},
      output: toolOutput(),
      async execute() {
        try { return safeJson({ ok: true, data: await service.scope() }) } catch (error) { return safeJson({ ok: false, error: error?.message ?? String(error) }) }
      },
    }),
    defineTool({
      name: 'bot_evaluator_stats',
      description: '只读：返回选定项目群/时间范围的完整评估数据：Token（总量与分项、按群×Bot、按模型、按类别）、质量（评审关口、缺陷、一次通过率、返工、复评）、三层任务完成率与周期、配置快照、样本量与数据覆盖。金额/推理不展示；Evaluator 自身 Token 单列。由 Evaluator 用本结果按报告模板生成报告，本工具不写文件。',
      parameters: {
        groupIds: { type: 'array', items: { type: 'string' }, description: '可选：只统计这些项目群 ID（省略=全部未排除的项目群）。' },
        from: { type: 'number', description: '可选：起始时间（Unix 毫秒）；省略=各群首个 group_goal 创建时间。' },
        to: { type: 'number', description: '可选：结束时间（Unix 毫秒）；省略=当前时刻。' },
        includePurpose: { type: 'boolean', description: '可选：是否返回按用途（原始 kind）分项；默认按配置。' },
      },
      output: toolOutput(),
      async execute(args) {
        try { return safeJson({ ok: true, data: await service.stats(args ?? {}) }) } catch (error) { return safeJson({ ok: false, error: error?.message ?? String(error) }) }
      },
    }),
    defineTool({
      name: 'bot_evaluator_snapshot',
      description: '只读：返回当前全部 Bot 的配置快照（模型/思考档位、角色、指令哈希+摘要、Skill/能力、所在群），不含凭据、消息或记忆。用于 Bot × 配置快照统计。',
      parameters: {},
      output: toolOutput(),
      async execute() {
        try { return safeJson({ ok: true, data: await service.snapshot() }) } catch (error) { return safeJson({ ok: false, error: error?.message ?? String(error) }) }
      },
    }),
    defineTool({
      name: 'bot_evaluator_reconcile',
      description: '只读对账诊断（AC-19）：L1 自动比较 calls 与宿主 call_slots（Settings → Usage 同源）在 hour×owner×model×kind 上的全量结果；L2 按已确认的项目群归属做项目群口径对账。只返回通过/不通过、检查维度数、维度键与原因分类，不返回任何 token 数值；结果不得写入报告。可选的 settingsRows 仅作离线/调试比较。',
      parameters: {
        from: { type: 'number', description: '可选：起始时间（Unix 毫秒）。' },
        to: { type: 'number', description: '可选：结束时间（Unix 毫秒）。' },
        settingsRows: { type: 'string', description: '可选（仅离线/调试）：Settings → Usage 抄录行的 JSON 数组字符串，字段 owner/botId 或 botName、modelRef 或 provider+model、kind（可选）、input/output/cacheRead/cacheWrite/calls；真实 AC-19 对账不再依赖该参数。' },
      },
      output: toolOutput(),
      async execute(args) {
        try {
          let settingsRows
          if (typeof args?.settingsRows === 'string' && args.settingsRows.trim() !== '') {
            try { settingsRows = JSON.parse(args.settingsRows) } catch { throw new Error('settingsRows 不是合法 JSON 数组') }
            if (!Array.isArray(settingsRows)) throw new Error('settingsRows 必须是 JSON 数组')
          }
          return safeJson({ ok: true, data: await service.reconcile({ from: args?.from, to: args?.to, settingsRows }) })
        } catch (error) { return safeJson({ ok: false, error: error?.message ?? String(error) }) }
      },
    }),
  ]
  ctx.effect(() => {
    const disposers = tools.map(tool => ctx.tools.register(tool))
    return () => { for (const dispose of disposers) { try { dispose?.() } catch { /* ignore */ } } }
  }, 'bot-evaluator: read-only tools')

  // ---- Access control: execution guard + visibility hiding ---------------
  ctx.effect(() => ctx.tools.guard((exec) => {
    if (!TOOL_NAMES.includes(exec?.name)) return undefined
    const agentId = exec?.agent?.id ?? exec?.agent?.session?.id ?? exec?.agent?.sessionId
    const check = canAgentUseTools({ home: home(), config: cfg(), agentId })
    if (check.allowed) return undefined
    return `Tool "${exec.name}" is available only to the Chief Bot and the configured Evaluator Bot.`
  }), 'bot-evaluator: tool access guard')

  const restrictions = new Map()
  function agentIdOf(agent) {
    return agent?.id ?? agent?.session?.id ?? agent?.sessionId
  }
  function syncAgent(agent) {
    const agentId = agentIdOf(agent)
    if (typeof agentId !== 'string' || agentId === '') return
    const check = canAgentUseTools({ home: home(), config: cfg(), agentId })
    const existing = restrictions.get(agentId)
    if (check.allowed) {
      if (existing !== undefined) {
        try { existing() } catch { /* ignore */ }
        restrictions.delete(agentId)
      }
      return
    }
    if (existing !== undefined) return
    try {
      const restrict = agent?.ctx?.tools?.restrict
      if (typeof restrict !== 'function') return
      const dispose = restrict.call(agent.ctx.tools, { deny: [...TOOL_NAMES] })
      if (typeof dispose === 'function') restrictions.set(agentId, dispose)
    } catch { /* guard still enforces execution */ }
  }
  function syncAllAgents() {
    let agents = []
    try {
      const serviceAgents = ctx.get?.('agents') ?? ctx.agents
      agents = Array.isArray(serviceAgents?.list?.()) ? serviceAgents.list() : []
    } catch { agents = [] }
    const live = new Set()
    for (const agent of agents) {
      const agentId = agentIdOf(agent)
      if (typeof agentId === 'string') live.add(agentId)
      syncAgent(agent)
    }
    for (const [agentId, dispose] of [...restrictions]) {
      if (live.has(agentId)) continue
      try { dispose() } catch { /* ignore */ }
      restrictions.delete(agentId)
    }
  }
  if (typeof ctx.on === 'function') {
    ctx.on('agent/created', async ({ agent } = {}) => {
      try { syncAgent(agent) } catch { /* guard still enforces */ }
    })
    ctx.on('agent/pre-step', async (_payload, next) => {
      try { syncAllAgents() } catch { /* ignore */ }
      return typeof next === 'function' ? next() : undefined
    })
    ctx.on('tools/change', () => {
      setTimeout(() => { try { syncAllAgents() } catch { /* ignore */ } }, 0)
    })
  }
  ctx.effect(() => {
    const timer = setTimeout(() => { try { syncAllAgents() } catch { /* ignore */ } }, 50)
    return () => { clearTimeout(timer); for (const dispose of restrictions.values()) { try { dispose() } catch { /* ignore */ } } restrictions.clear() }
  }, 'bot-evaluator: initial tool visibility')

  // ---- Settings/reports same-origin API ----------------------------------
  const handler = async (req, res) => {
    try {
      if (!sameOrigin(req)) { sendJson(res, 403, { ok: false, error: '跨源请求被拒绝' }); return }
      const url = new URL(req.url ?? '/', 'http://localhost')
      const sub = url.pathname.startsWith(ROUTE_PREFIX) ? url.pathname.slice(ROUTE_PREFIX.length) || '/' : url.pathname
      const method = (req.method ?? 'GET').toUpperCase()
      if (method === 'GET' && (sub === '/' || sub === '/overview')) {
        sendJson(res, 200, { ok: true, data: await service.overview() }); return
      }
      if (method === 'GET' && sub === '/config') {
        sendJson(res, 200, { ok: true, data: { config: cfg(), defaults: publicDefaults(), policy: METRIC_POLICY } }); return
      }
      if (method === 'POST' && sub === '/config') {
        const body = await readJsonBody(req)
        const patch = body?.config ?? body
        const current = cfg()
        const validated = validateConfigPatch(patch, current)
        const entry = ctx.fiber?.entry
        const editor = ctx.get?.('configEditor')
        if (entry === undefined || editor === undefined || typeof editor.edit !== 'function') {
          sendJson(res, 503, { ok: false, error: '当前 profile 不支持配置保存（缺少 configEditor 或插件条目）' }); return
        }
        await editor.edit(entry, (raw) => {
          const next = raw !== null && typeof raw === 'object' && !Array.isArray(raw) ? { ...raw } : {}
          for (const [key, value] of Object.entries(validated)) next[key] = value
          return next
        })
        sendJson(res, 200, { ok: true, data: { config: validated } }); return
      }
      if (method === 'POST' && sub === '/path-check') {
        const body = await readJsonBody(req)
        if (typeof body?.path !== 'string' || body.path.trim() === '') { sendJson(res, 400, { ok: false, error: 'path 不能为空' }); return }
        sendJson(res, 200, { ok: true, data: await pathCheck(body.path.trim()) }); return
      }
      if (method === 'GET' && sub === '/reports') {
        sendJson(res, 200, { ok: true, data: await service.reports({ groupId: url.searchParams.get('groupId') ?? undefined, stageId: url.searchParams.get('stageId') ?? undefined, limit: Number(url.searchParams.get('limit') ?? 200) }) }); return
      }
      if (method === 'GET' && sub === '/report') {
        const path = url.searchParams.get('path') ?? ''
        sendJson(res, 200, { ok: true, data: await service.report(path) }); return
      }
      sendJson(res, 404, { ok: false, error: '未知接口' })
    } catch (error) {
      const message = error?.message ?? String(error)
      const status = /不存在|越出|不是|JSON|为空|未知配置|不能|必须|只能是/.test(message) ? 400 : 500
      sendJson(res, status, { ok: false, error: message })
    }
  }
  const webServer = ctx.get?.('webServer')
  if (webServer !== undefined && typeof webServer.register === 'function') {
    ctx.effect(() => webServer.register({ kind: 'prefix', path: ROUTE_PREFIX, handler }), 'bot-evaluator: web api')
  }
}
