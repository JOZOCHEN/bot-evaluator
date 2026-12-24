/* Browser half of bot-evaluator. Registers one Settings section with two views:
   configuration and report viewer. All data comes from the same-origin host API
   under /plugins/bot-evaluator; the plugin never writes host data or reports. */
window.__ModuleLoader__.load({
  id: 'bot-evaluator',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useEffect, useMemo, useState } = React
    const API = '/plugins/bot-evaluator'

    const CSS = `
.be-root { color: var(--dsw-alias-label-primary); font-size: 13px; line-height: 1.5; padding: 4px 0 40px; }
.be-head { display:flex; align-items:flex-start; justify-content:space-between; gap:16px; flex-wrap:wrap; margin-bottom:14px; }
.be-title { margin:0; font-size:20px; font-weight:650; }
.be-sub { margin:4px 0 0; color: var(--dsw-alias-label-secondary); }
.be-tabs { display:inline-flex; gap:4px; background: var(--dsw-alias-bg-layer-2); border:1px solid var(--dsw-alias-border-l1); border-radius:10px; padding:3px; }
.be-tab { border:none; background:transparent; color:var(--dsw-alias-label-secondary); border-radius:8px; padding:7px 18px; font:inherit; font-weight:600; cursor:pointer; }
.be-tab.on { background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-brand-primary); box-shadow:0 1px 2px rgba(0,0,0,.06); }
.be-btn { height:32px; border-radius:8px; border:1px solid var(--dsw-alias-border-l2); background:var(--dsw-alias-bg-layer-1); color:var(--dsw-alias-label-primary); padding:0 12px; font:inherit; cursor:pointer; }
.be-btn.primary { background: var(--dsw-alias-brand-primary); border-color: var(--dsw-alias-brand-primary); color:#fff; }
.be-btn:disabled { opacity:.5; cursor:not-allowed; }
.be-card { background:var(--dsw-alias-bg-layer-1); border:1px solid var(--dsw-alias-border-l1); border-radius:12px; padding:16px; margin-bottom:14px; }
.be-card h3 { margin:0 0 4px; font-size:15px; }
.be-desc { color:var(--dsw-alias-label-secondary); font-size:12px; margin:0 0 12px; }
.be-row { display:flex; align-items:center; gap:10px; flex-wrap:wrap; }
.be-between { justify-content:space-between; }
.be-grid2 { display:grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap:12px; }
.be-field { display:flex; flex-direction:column; gap:5px; margin-bottom:10px; min-width:0; }
.be-field span { font-size:12px; color:var(--dsw-alias-label-secondary); }
.be-input, .be-select, .be-textarea { width:100%; box-sizing:border-box; background:var(--dsw-alias-bg-base); color:var(--dsw-alias-label-primary); border:1px solid var(--dsw-alias-border-l2); border-radius:8px; padding:7px 9px; font:inherit; }
.be-textarea { min-height:74px; font-family:ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size:12px; }
.be-chip { display:inline-flex; align-items:center; border:1px solid var(--dsw-alias-border-l1); border-radius:999px; padding:1px 8px; font-size:11px; color:var(--dsw-alias-label-secondary); background:var(--dsw-alias-bg-layer-2); margin:0 4px 4px 0; }
.be-chip.ok { color:var(--dsw-alias-state-success-primary); }
.be-chip.warn { color:var(--dsw-alias-state-warn-primary); }
.be-chip.bad { color:var(--dsw-alias-state-error-primary); }
.be-muted { color:var(--dsw-alias-label-secondary); font-size:12px; }
.be-mono { font-family:ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size:12px; }
.be-pre { background:var(--dsw-alias-bg-base); border:1px solid var(--dsw-alias-border-l1); border-radius:8px; padding:12px; overflow:auto; max-height:520px; white-space:pre-wrap; word-break:break-word; font-family:ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size:12px; }
.be-table-wrap { overflow-x:auto; border:1px solid var(--dsw-alias-border-l1); border-radius:8px; }
.be-table { width:100%; border-collapse:collapse; font-size:12px; }
.be-table th, .be-table td { text-align:left; padding:7px 9px; border-bottom:1px solid var(--dsw-alias-border-l1); vertical-align:top; white-space:nowrap; }
.be-table th { color:var(--dsw-alias-label-secondary); font-weight:600; background:var(--dsw-alias-bg-layer-2); }
.be-table tr:last-child td { border-bottom:none; }
.be-table td.wrap { white-space:normal; min-width:180px; }
.be-table tr.clickable { cursor:pointer; }
.be-table tr.clickable:hover td { background:var(--dsw-alias-bg-layer-2); }
.be-table tr.on td { background:var(--dsw-alias-bg-layer-2); }
.be-kpis { display:grid; grid-template-columns:repeat(auto-fit, minmax(170px, 1fr)); gap:10px; margin-bottom:14px; }
.be-kpi { background:var(--dsw-alias-bg-layer-1); border:1px solid var(--dsw-alias-border-l1); border-radius:12px; padding:12px 14px; }
.be-kpi .k { font-size:12px; color:var(--dsw-alias-label-secondary); }
.be-kpi .v { font-size:22px; font-weight:700; margin-top:4px; }
.be-kpi .s { font-size:11px; color:var(--dsw-alias-label-tertiary); margin-top:4px; }
.be-alert { border:1px solid var(--dsw-alias-state-warn-primary); border-radius:8px; padding:9px 11px; font-size:12px; margin-bottom:10px; }
.be-error { color:var(--dsw-alias-state-error-primary); white-space:pre-wrap; }
.be-split { display:grid; grid-template-columns:minmax(0,1fr) 260px; gap:14px; align-items:start; }
@media (max-width: 980px) { .be-split { grid-template-columns:1fr; } }
.be-history { max-height:560px; overflow:auto; display:flex; flex-direction:column; gap:6px; }
.be-history-item { text-align:left; border:1px solid var(--dsw-alias-border-l1); background:var(--dsw-alias-bg-layer-1); color:var(--dsw-alias-label-primary); border-radius:8px; padding:8px 10px; cursor:pointer; font:inherit; }
.be-history-item.on { border-color:var(--dsw-alias-brand-primary); }
.be-nav { display:flex; flex-direction:column; gap:2px; }
.be-nav a { color:var(--dsw-alias-label-secondary); text-decoration:none; padding:6px 8px; border-radius:6px; font-size:12px; }
.be-nav a:hover { background:var(--dsw-alias-bg-layer-2); color:var(--dsw-alias-label-primary); }
.be-config-layout { display:grid; grid-template-columns:160px minmax(0,1fr); gap:14px; align-items:start; }
@media (max-width: 980px) { .be-config-layout { grid-template-columns:1fr; } .be-nav { flex-direction:row; flex-wrap:wrap; } }
.be-check { display:flex; align-items:center; gap:6px; font-size:12px; margin:4px 0; }
.be-section-head { display:flex; justify-content:space-between; gap:10px; align-items:center; flex-wrap:wrap; }
.be-empty { padding:24px; text-align:center; color:var(--dsw-alias-label-secondary); }
`

    async function api(path, options = {}) {
      const response = await fetch(API + path, { credentials: 'same-origin', ...options })
      let body = null
      try { body = await response.json() } catch { /* not JSON */ }
      if (!response.ok || body?.ok === false) throw new Error(body?.error || `请求失败（HTTP ${response.status}）`)
      return body?.data
    }

    function isNum(value) { return typeof value === 'number' && Number.isFinite(value) }
    function num(value) { return isNum(value) ? value : 0 }
    function fmtNumber(value, format = 'thousands') {
      if (!isNum(value)) return '—'
      if (format === 'plain') return String(value)
      const abs = Math.abs(value)
      if (format === 'wan') {
        if (abs >= 1e8) return (value / 1e8).toFixed(2) + '亿'
        if (abs >= 1e4) return (value / 1e4).toFixed(2) + '万'
        return String(value)
      }
      if (format === 'km') {
        if (abs >= 1e6) return (value / 1e6).toFixed(2) + 'M'
        if (abs >= 1e3) return (value / 1e3).toFixed(2) + 'K'
        return String(value)
      }
      return value.toLocaleString('zh-CN')
    }
    function fmtPct(value) { return isNum(value) ? (value * 100).toFixed(1) + '%' : '—' }
    function fmtDays(value) { return isNum(value) ? value.toFixed(2) + ' 天' : '—' }
    function fmtDate(value, timeZone) {
      if (value === null || value === undefined || value === '') return '—'
      const date = new Date(value)
      if (Number.isNaN(date.getTime())) return String(value)
      try {
        return date.toLocaleString('zh-CN', { timeZone: timeZone || undefined, month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })
      } catch { return date.toLocaleString('zh-CN') }
    }
    function fmtDateOnly(value, timeZone) {
      if (!isNum(value) && typeof value !== 'string') return '—'
      const date = new Date(value)
      if (Number.isNaN(date.getTime())) return '—'
      try { return date.toLocaleString('zh-CN', { timeZone: timeZone || undefined, year: 'numeric', month: '2-digit', day: '2-digit', hour12: false }) } catch { return String(value) }
    }
    function errorText(error) { return error?.message ?? String(error) }
    function clone(value) { try { return structuredClone(value) } catch { return JSON.parse(JSON.stringify(value)) } }

    function Button({ children, onClick, primary, disabled, title }) {
      return h('button', { type: 'button', className: 'be-btn' + (primary ? ' primary' : ''), onClick, disabled, title }, children)
    }
    function Card({ id, title, desc, children, right }) {
      return h('section', { className: 'be-card', id },
        h('div', { className: 'be-section-head' },
          h('div', null, h('h3', null, title), desc ? h('p', { className: 'be-desc' }, desc) : null),
          right ?? null),
        children)
    }
    function Field({ label, hint, children }) {
      return h('label', { className: 'be-field' }, h('span', null, label), children, hint ? h('span', { className: 'be-muted' }, hint) : null)
    }
    function Check({ checked, onChange, label, disabled }) {
      return h('label', { className: 'be-check' }, h('input', { type: 'checkbox', checked: !!checked, disabled: !!disabled, onChange: event => onChange?.(event.target.checked) }), h('span', null, label))
    }
    function Table({ columns, rows, empty, onRowClick, selectedIndex, rowKey }) {
      return h('div', { className: 'be-table-wrap' },
        h('table', { className: 'be-table' },
          h('thead', null, h('tr', null, columns.map(column => h('th', { key: column.key, style: column.width ? { width: column.width } : undefined }, column.label)))),
          h('tbody', null,
            (rows.length === 0
              ? h('tr', null, h('td', { colSpan: columns.length, className: 'be-muted' }, empty ?? '暂无数据'))
              : rows.map((row, index) => h('tr', {
                key: rowKey ? rowKey(row, index) : index,
                className: (onRowClick ? 'clickable ' : '') + (selectedIndex === index ? 'on' : ''),
                onClick: onRowClick ? () => onRowClick(row, index) : undefined,
              }, columns.map(column => h('td', { key: column.key, className: column.wrap ? 'wrap' : undefined }, column.render(row, index)))))))))
    }

    async function copyText(text) {
      try {
        if (navigator.clipboard?.writeText) { await navigator.clipboard.writeText(text); return true }
      } catch { /* fall back */ }
      try {
        const area = document.createElement('textarea')
        area.value = text
        area.style.position = 'fixed'
        area.style.opacity = '0'
        document.body.appendChild(area)
        area.select()
        const ok = document.execCommand?.('copy') === true
        area.remove()
        return ok
      } catch { return false }
    }

    function ConfigPage({ overview, onReloadOverview, onSaved }) {
      const [saved, setSaved] = useState(null)
      const [draft, setDraft] = useState(null)
      const [defaults, setDefaults] = useState(null)
      const [aliasesText, setAliasesText] = useState('{}')
      const [globsText, setGlobsText] = useState('')
      const [status, setStatus] = useState('')
      const [error, setError] = useState('')
      const [busy, setBusy] = useState(false)
      const [pathResult, setPathResult] = useState(null)

      useEffect(() => {
        let live = true
        api('/config').then(data => {
          if (!live) return
          setSaved(clone(data.config))
          setDraft(clone(data.config))
          setDefaults(clone(data.defaults))
          setAliasesText(JSON.stringify(data.config.fieldAliases ?? {}, null, 2))
          setGlobsText((data.config.reviewGlobs ?? []).join('\n'))
        }).catch(error => { if (live) setError(errorText(error)) })
        return () => { live = false }
      }, [])

      if (draft === null) return h('div', { className: 'be-card be-empty' }, error ? h('span', { className: 'be-error' }, error) : '加载配置…')
      const update = patch => { setDraft(current => ({ ...current, ...patch })); setStatus('') }
      const dirty = JSON.stringify(draft) !== JSON.stringify(saved) || aliasesText !== JSON.stringify(saved.fieldAliases ?? {}, null, 2) || globsText !== (saved.reviewGlobs ?? []).join('\n')
      const excluded = new Set(draft.excludedGroupIds ?? [])
      const groups = overview?.projectGroups ?? []
      const bots = overview?.bots ?? []
      const chiefs = bots.filter(bot => bot.isMain)
      const evaluatorCandidates = bots.filter(bot => !bot.isMain)
      const toggleGroup = (id, include) => {
        const next = new Set(excluded)
        if (include) next.delete(id)
        else next.add(id)
        update({ excludedGroupIds: [...next] })
      }
      const setAllIncluded = () => update({ excludedGroupIds: [] })
      const pathCheck = async () => {
        setPathResult(null)
        try { setPathResult(await api('/path-check', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ path: draft.reportRoot }) })) } catch (error) { setPathResult({ valid: false, message: errorText(error) }) }
      }
      const save = async () => {
        setError(''); setStatus('')
        let aliases
        try { aliases = JSON.parse(aliasesText || '{}') } catch { setError('字段别名映射不是合法 JSON'); return }
        const globs = globsText.split(/\r?\n/).map(line => line.trim()).filter(Boolean)
        setBusy(true)
        try {
          const data = await api('/config', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ config: { ...draft, fieldAliases: aliases, reviewGlobs: globs } }) })
          setSaved(clone(data.config))
          setDraft(clone(data.config))
          setAliasesText(JSON.stringify(data.config.fieldAliases ?? {}, null, 2))
          setGlobsText((data.config.reviewGlobs ?? []).join('\n'))
          setStatus('配置已保存；对下一份报告与下一次查看生效。')
          onReloadOverview?.()
          onSaved?.()
        } catch (error) { setError(errorText(error)) } finally { setBusy(false) }
      }
      const undo = () => {
        setDraft(clone(saved)); setAliasesText(JSON.stringify(saved.fieldAliases ?? {}, null, 2)); setGlobsText((saved.reviewGlobs ?? []).join('\n')); setStatus(''); setError('')
      }
      const reset = () => {
        const next = { ...clone(defaults ?? {}), dsBotHome: saved.dsBotHome ?? '', reportRoot: defaults?.reportRoot ?? draft.reportRoot }
        setDraft(next); setAliasesText(JSON.stringify(next.fieldAliases ?? {}, null, 2)); setGlobsText((next.reviewGlobs ?? []).join('\n')); setStatus('已恢复默认值，尚未保存。')
      }
      const archivePreview = () => {
        const prefix = (draft.filePrefix || 'report').replace(/[^a-zA-Z0-9._-]/g, '_')
        const layout = draft.archiveLayout
        if (layout === 'group') return `${(draft.reportRoot || '').replace(/\/+$/, '')}/<项目群>/${prefix}-<YYYY-MM-DD>.json`
        if (layout === 'date') return `${(draft.reportRoot || '').replace(/\/+$/, '')}/<YYYY-MM-DD>/${prefix}.json`
        return `${(draft.reportRoot || '').replace(/\/+$/, '')}/<项目群>/<YYYY-MM-DD>/${prefix}.json`
      }

      return h('div', null,
        h('div', { className: 'be-card' },
          h('div', { className: 'be-row be-between' },
            h('div', null,
              h('strong', null, '配置'),
              status
                ? h('span', { className: 'be-muted', style: { marginLeft: 10 } }, status)
                : h('span', { className: 'be-muted', style: { marginLeft: 10 } }, dirty ? '有未保存更改' : '已保存')),
            h('div', { className: 'be-row' },
              h(Button, { onClick: reset, disabled: busy }, '恢复默认'),
              h(Button, { onClick: undo, disabled: busy || !dirty }, '撤销更改'),
              h(Button, { onClick: save, primary: true, disabled: busy }, busy ? '保存中…' : '保存配置'))),
          error ? h('div', { className: 'be-error', style: { marginTop: 8 } }, error) : null,
          h('p', { className: 'be-muted', style: { marginBottom: 0 } }, '保存只更新本插件配置，不写宿主数据、不改写已有报告。')),
        h('div', { className: 'be-config-layout' },
          h('nav', { className: 'be-nav' },
            h('a', { href: '#be-groups' }, '项目群纳入 / 排除'),
            h('a', { href: '#be-storage' }, '报告保存与归档'),
            h('a', { href: '#be-review' }, '评审记录与字段映射'),
            h('a', { href: '#be-display' }, '显示项与格式'),
            h('a', { href: '#be-access' }, '工具调用权限'),
            h('a', { href: '#be-fixed' }, '固定口径')),
          h('div', null,
            h(Card, { id: 'be-groups', title: '项目群纳入 / 排除', desc: '只列出有 group_goal 的群；默认全部纳入。被排除的群不进入后续统计与报告。', right: h(Button, { onClick: setAllIncluded }, '全部纳入') },
              h(Table, {
                columns: [
                  { key: 'group', label: '项目群', render: row => row.name },
                  { key: 'start', label: '首个 group_goal', render: row => fmtDateOnly(row.firstGoalAt, draft.timeZone) },
                  { key: 'stages', label: '阶段数', render: row => String(row.stages?.length ?? 0) },
                  { key: 'state', label: '状态', render: row => h('label', { className: 'be-check', style: { margin: 0 } }, h('input', { type: 'checkbox', checked: !excluded.has(row.id), onChange: event => toggleGroup(row.id, event.target.checked) }), h('span', null, excluded.has(row.id) ? '已排除' : '纳入')) },
                ],
                rows: groups, empty: '尚未发现带 group_goal 的项目群', rowKey: row => row.id,
              }),
              h('p', { className: 'be-muted', style: { marginBottom: 0 } }, '阶段本体没有负责人字段；阶段任务负责人取 goal.stages[].tasks[].botId。')),

            h(Card, { id: 'be-storage', title: '报告保存与归档', desc: '报告由 Evaluator 按模板写入工作区；本插件只读查看，不写报告、不自动删除。' },
              h('div', { className: 'be-grid2' },
                h(Field, { label: '保存根目录' }, h('input', { className: 'be-input', value: draft.reportRoot ?? '', onChange: event => update({ reportRoot: event.target.value }) })),
                h(Field, { label: '目录结构' }, h('select', { className: 'be-select', value: draft.archiveLayout, onChange: event => update({ archiveLayout: event.target.value }) },
                  h('option', { value: 'group-date' }, '按项目群 / 日期'),
                  h('option', { value: 'group' }, '仅项目群'),
                  h('option', { value: 'date' }, '仅日期'))),
                h(Field, { label: '文件名前缀' }, h('input', { className: 'be-input', value: draft.filePrefix ?? '', onChange: event => update({ filePrefix: event.target.value }) }))),
              h('div', { className: 'be-row' },
                h(Button, { onClick: pathCheck }, '检查路径'),
                h('span', { className: 'be-muted' }, '只读校验，不自动创建目录、不写文件')),
              pathResult ? h('div', { className: 'be-alert', style: pathResult.valid ? undefined : { borderColor: 'var(--dsw-alias-state-error-primary)' } }, pathResult.message || (pathResult.valid ? '路径格式有效' : '路径无效')) : null,
              h('p', { className: 'be-muted' }, '归档预览（仅提示，实际由 Evaluator 生成）：'),
              h('div', { className: 'be-pre' }, archivePreview()),
              h('p', { className: 'be-muted', style: { marginBottom: 0 } }, '保留策略：长期保留、不自动删除。')),

            h(Card, { id: 'be-review', title: '评审记录位置与字段映射', desc: '按文件内 evaluator-review JSON 块解析；#锚点只供人读；按 recordId 去重。' },
              h(Field, { label: '评审文档 glob（每行一条，相对各群工作目录）', hint: '默认读取 requirements/requirements.md 与 requirements/acceptance-*.md；按群覆盖可在插件配置的 reviewGlobsByGroup 中设置' },
                h('textarea', { className: 'be-textarea', value: globsText, onChange: event => { setGlobsText(event.target.value); setStatus('') } })),
              h(Field, { label: '字段别名映射（JSON，canonical → 文档中实际字段名）', hint: '例如 {"reviewer":"评审人","reviewee":"被评审方"}；留空 {} 表示使用标准模板键名。嵌套 confirmation / arbitration 字段使用标准键名。' },
                h('textarea', { className: 'be-textarea', value: aliasesText, onChange: event => { setAliasesText(event.target.value); setStatus('') } })),
              h('p', { className: 'be-muted', style: { marginBottom: 0 } }, '记录级与缺陷级都需 agreed 或 arbitrated + upheld/accepted 才计入；一次通过率按「项目群 × 阶段 × 评审类型」关口计算。')),

            h(Card, { id: 'be-display', title: '显示项与格式', desc: 'Token 分项仅使用宿主可用字段；不展示推理、不折算金额。' },
              h('div', { className: 'be-grid2' },
                h(Field, { label: '数字格式' }, h('select', { className: 'be-select', value: draft.numberFormat, onChange: event => update({ numberFormat: event.target.value }) },
                  h('option', { value: 'thousands' }, '千分位（1,234,567）'),
                  h('option', { value: 'plain' }, '原样'),
                  h('option', { value: 'wan' }, '万 / 亿'),
                  h('option', { value: 'km' }, 'K / M'))),
                h(Field, { label: '时区（IANA）' }, h('input', { className: 'be-input', value: draft.timeZone ?? '', onChange: event => update({ timeZone: event.target.value }) })),
                h(Field, { label: '默认任务层级' }, h('select', { className: 'be-select', value: draft.defaultTaskLevel, onChange: event => update({ defaultTaskLevel: event.target.value }) },
                  h('option', { value: 'stage' }, '阶段任务（默认）'),
                  h('option', { value: 'group' }, '群任务'),
                  h('option', { value: 'work' }, '委派 Work')))),
              h('div', { className: 'be-row' },
                h(Check, { checked: draft.showTokenInput, onChange: value => update({ showTokenInput: value }), label: '输入' }),
                h(Check, { checked: draft.showTokenOutput, onChange: value => update({ showTokenOutput: value }), label: '输出' }),
                h(Check, { checked: draft.showTokenCacheRead, onChange: value => update({ showTokenCacheRead: value }), label: '缓存命中' }),
                h(Check, { checked: draft.showTokenCacheWrite, onChange: value => update({ showTokenCacheWrite: value }), label: '缓存写入' }),
                h('span', { className: 'be-chip' }, '调用次数（附加计数）'),
                h(Check, { checked: draft.showPurpose, onChange: value => update({ showPurpose: value }), label: '用途分项' })),
              h('div', { className: 'be-row' },
                h(Check, { checked: draft.showSnapshot, onChange: value => update({ showSnapshot: value }), label: '配置快照' }),
                h(Check, { checked: draft.showStageSlices, onChange: value => update({ showStageSlices: value }), label: '阶段切片' }),
                h(Check, { checked: draft.showDefects, onChange: value => update({ showDefects: value }), label: '缺陷明细' }),
                h(Check, { checked: draft.showTaskCompletion, onChange: value => update({ showTaskCompletion: value }), label: '任务完成率与周期' })),
              h('p', { className: 'be-muted', style: { marginBottom: 0 } }, '样本量与数据覆盖 / 缺口说明固定显示。配置中的显示项影响后续统计工具输出与报告模板使用。')),

            h(Card, { id: 'be-access', title: '工具调用权限', desc: '统计工具仅 Chief 与绑定的 Evaluator Bot 可调用；其他 Bot 不可见且执行被拒绝。' },
              h('div', { className: 'be-row', style: { marginBottom: 8 } },
                h('span', { className: 'be-muted' }, 'Chief（来自 mainBotIds，只读）：'),
                chiefs.length ? chiefs.map(bot => h('span', { key: bot.id, className: 'be-chip ok' }, `${bot.name} · ${bot.id}`)) : h('span', { className: 'be-chip warn' }, '未发现主 Bot')),
              h(Field, { label: 'Evaluator Bot ID', hint: '从当前宿主 Bot 列表选择；创建 Evaluator 后在此绑定。未绑定时仅 Chief 可调用。' },
                h('select', { className: 'be-select', value: draft.evaluatorBotId ?? '', onChange: event => update({ evaluatorBotId: event.target.value }) },
                  h('option', { value: '' }, '未绑定'),
                  evaluatorCandidates.map(bot => h('option', { key: bot.id, value: bot.id }, `${bot.name} · ${bot.id}`)))),
              h('p', { className: 'be-muted', style: { marginBottom: 0 } }, '当前允许名单：' + (draft.evaluatorBotId ? [...chiefs.map(bot => bot.name), evaluatorCandidates.find(bot => bot.id === draft.evaluatorBotId)?.name ?? draft.evaluatorBotId].join('、') : chiefs.map(bot => bot.name).join('、') || '无') + '。只有用户能在本页保存；Bot 工具不能修改白名单。')),

            h(Card, { id: 'be-fixed', title: '固定口径（只读）', desc: '由需求契约固定；修改需重新确认。' },
              h('ul', { style: { margin: 0, paddingLeft: 18 } }, (overview?.fixedPolicyNotes ?? []).map((note, index) => h('li', { key: index }, note))),
              h('p', { className: 'be-muted', style: { marginBottom: 0, marginTop: 8 } }, '指标状态：' + (overview?.policy?.metricsStatus ?? 'effective') + '；生效日期：' + (overview?.policy?.metricsEffectiveSince ?? '2026-12-24'))))))
    }

    function MiniBar({ value, max }) {
      const pct = max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 0
      return h('div', { style: { width: 70, height: 6, borderRadius: 3, background: 'var(--dsw-alias-bg-layer-2)', overflow: 'hidden' } },
        h('div', { style: { width: pct + '%', height: '100%', background: 'var(--dsw-alias-brand-primary)' } }))
    }

    function TokenTable({ tokens, fmt, showCalls = true, show = {} }) {
      const rows = tokens?.byBot ?? []
      const botsTotal = num(tokens?.totals?.evaluatedBots?.total)
      const columns = [
        { key: 'bot', label: 'Bot', render: row => row.botName || row.botId },
        { key: 'total', label: '总量', render: row => fmt(row.total) },
        ...(show.showTokenInput !== false ? [{ key: 'input', label: '输入', render: row => fmt(row.input) }] : []),
        ...(show.showTokenOutput !== false ? [{ key: 'output', label: '输出', render: row => fmt(row.output) }] : []),
        ...(show.showTokenCacheRead !== false ? [{ key: 'cacheRead', label: '缓存命中', render: row => fmt(row.cacheRead) }] : []),
        ...(show.showTokenCacheWrite !== false ? [{ key: 'cacheWrite', label: '缓存写入', render: row => fmt(row.cacheWrite) }] : []),
        ...(showCalls ? [{ key: 'calls', label: '调用次数', render: row => fmt(row.calls) }] : []),
        { key: 'share', label: '占比', render: row => h('div', { className: 'be-row' }, h(MiniBar, { value: num(row.total), max: botsTotal }), h('span', { className: 'be-muted' }, botsTotal > 0 ? ((num(row.total) / botsTotal) * 100).toFixed(1) + '%' : '—')) },
      ]
      return h(Table, { columns, rows, empty: '暂无 Token 记录' })
    }

    function TokenSummaryCards({ tokens, timeZone, fmt }) {
      const totals = tokens?.totals ?? {}
      const evaluator = totals.evaluator ?? {}
      const overhead = totals.groupOverhead ?? {}
      const groupTotal = totals.projectGroup ?? {}
      return h('div', { className: 'be-kpis' },
        h('div', { className: 'be-kpi' },
          h('div', { className: 'k' }, '被评估 Bot Token 总量'),
          h('div', { className: 'v' }, fmt(num(totals.evaluatedBots?.total))),
          h('div', { className: 's' }, `输入 ${fmt(num(totals.evaluatedBots?.input))} · 输出 ${fmt(num(totals.evaluatedBots?.output))} · 缓存命中 ${fmt(num(totals.evaluatedBots?.cacheRead))} · 缓存写入 ${fmt(num(totals.evaluatedBots?.cacheWrite))} · 调用 ${fmt(num(totals.evaluatedBots?.calls))}`)),
        h('div', { className: 'be-kpi' },
          h('div', { className: 'k' }, 'Evaluator 自身（可归属部分）'),
          h('div', { className: 'v' }, fmt(num(evaluator.total))),
          h('div', { className: 's' }, '单列，不计入被评估 Bot 合计与占比')),
        h('div', { className: 'be-kpi' },
          h('div', { className: 'k' }, '群会话 / 非 Bot'),
          h('div', { className: 'v' }, fmt(num(overhead.total))),
          h('div', { className: 's' }, '单列，不摊给 Bot；不计入 Bot × 模型')),
        h('div', { className: 'be-kpi' },
          h('div', { className: 'k' }, '项目群合计'),
          h('div', { className: 'v' }, fmt(num(groupTotal.total))),
          h('div', { className: 's' }, '= 被评估 Bot + 群会话/非 Bot + Evaluator 自身（可归属部分）')))
    }

    function ConfigSnapshotList({ snapshots }) {
      const bots = snapshots?.bots ?? []
      return h('div', { className: 'be-grid2' }, bots.map(bot => h('div', { key: bot.botId, className: 'be-card', style: { marginBottom: 0 } },
        h('div', { className: 'be-row be-between' },
          h('strong', null, bot.name + (bot.isEvaluator ? '（Evaluator，单列）' : '')),
          h('span', { className: 'be-chip' }, bot.botId)),
        h('div', { className: 'be-muted', style: { marginTop: 6 } }, `模型：${bot.model ?? '继承默认'} / 思考档位：${bot.effort ?? '继承默认'}`),
        h('div', { className: 'be-muted' }, `角色：${bot.role || '—'}${bot.agentPreset ? '；预设：' + bot.agentPreset : ''}`),
        h('div', { className: 'be-muted' }, `指令：${bot.instructions?.method ?? 'sha256+summary'} · ${bot.instructions?.chars ?? 0} 字符 · ${String(bot.instructions?.sha256 ?? '').slice(0, 16)}…`),
        h('div', { className: 'be-muted', style: { marginTop: 4, whiteSpace: 'normal' } }, `摘要：${bot.instructions?.summary || '—'}`),
        h('div', { className: 'be-muted' }, `Skill/能力：${(bot.capabilities ?? []).join('、') || '—'}；Pack：${(bot.packs ?? []).join('、') || '—'}`),
        h('div', { className: 'be-muted' }, `所在群：${(bot.groups ?? []).map(group => group.name).join('、') || '—'}`))))
    }

    function ReviewGatesTable({ gates, fmt, empty }) {
      const rows = gates ?? []
      const columns = [
        { key: 'stage', label: '阶段', render: row => row.stage || '—' },
        { key: 'type', label: '评审类型', render: row => row.reviewType || '—' },
        { key: 'reviewer', label: '评审人 → 被评审方', render: row => `${row.reviewer || '—'} → ${row.reviewee || row.revieweeBot || row.revieweeRole || '—'}` },
        {
          key: 'first',
          label: '首次通过',
          render: row => (row.eligibleRecords ?? 0) === 0
            ? h('span', { className: 'be-chip' }, '未计入')
            : h('span', { className: 'be-chip ' + (row.firstPass ? 'ok' : 'warn') }, row.firstPass ? '是' : '否'),
        },
        { key: 'rounds', label: '轮次', render: row => (row.eligibleRecords ?? 0) === 0 ? '—' : String(row.rounds ?? '—') },
        { key: 'rework', label: '驳回/需修改轮次', render: row => (row.eligibleRecords ?? 0) === 0 ? '—' : String(row.reworkCount ?? 0) },
        { key: 'records', label: '有效记录 / 未计入', render: row => `${row.eligibleRecords ?? 0} / ${row.ineligibleRecords ?? 0}` },
      ]
      return h(Table, { columns, rows, empty: empty ?? '暂无已确认的结构化评审记录（不推断、不补造）' })
    }

    function TaskLayerView({ title, layer, kind, fmt }) {
      if (!layer) return null
      const overall = layer.overall ?? {}
      const owners = layer.byOwner ?? []
      return h('div', { className: 'be-card', style: { marginBottom: 10 } },
        h('h3', null, title),
        h('div', { className: 'be-row', style: { marginBottom: 8 } },
          h('span', { className: 'be-chip' }, `总数 ${overall.total ?? 0}`),
          h('span', { className: 'be-chip ok' }, `完成 ${overall.done ?? 0}`),
          ...(kind === 'work' ? [h('span', { className: 'be-chip bad' }, `失败 ${overall.failed ?? 0}`), h('span', { className: 'be-chip bad' }, `停止 ${overall.stopped ?? 0}`)] : [h('span', { className: 'be-chip' }, `取消 ${overall.cancelled ?? 0}`)]),
          h('span', { className: 'be-chip' }, `开放/未结束 ${overall.open ?? 0}`),
          h('span', { className: 'be-chip' }, `完成率 ${fmtPct(overall.completionRate)}`),
          h('span', { className: 'be-chip' }, `周期均值 ${fmtDays(layer.cycle?.meanDays)}`)),
        h('p', { className: 'be-muted' }, `周期口径：${layer.cycle?.definition || '—'}；${layer.cycle?.weightedBy === 'stage_task_count' ? '按任务数加权；' : ''}开放任务截至评估时刻并标注未结束。`),
        h('div', { className: 'be-muted', style: { marginBottom: 6 } }, '按负责人 Bot'),
        h(Table, {
          columns: [
            { key: 'bot', label: '负责人 Bot', render: row => row.botName || row.botId },
            { key: 'total', label: '总数', render: row => String(row.total) },
            { key: 'done', label: '完成', render: row => String(row.done) },
            ...(kind === 'work'
              ? [{ key: 'failed', label: '失败', render: row => String(row.failed ?? 0) }, { key: 'stopped', label: '停止', render: row => String(row.stopped ?? 0) }]
              : [{ key: 'cancelled', label: '取消', render: row => String(row.cancelled ?? 0) }]),
            { key: 'open', label: '开放', render: row => String(row.open) },
            { key: 'rate', label: '完成率', render: row => fmtPct(row.completionRate) },
          ], rows: owners, empty: '暂无任务', rowKey: row => row.botId,
        }),
        kind === 'stage' && layer.autoDoneNote ? h('p', { className: 'be-muted' }, layer.autoDoneNote) : null)
    }

    function ReportPage({ overview }) {
      const [reportsState, setReportsState] = useState(null)
      const [error, setError] = useState('')
      const [groupId, setGroupId] = useState('all')
      const [reportPath, setReportPath] = useState('')
      const [stageId, setStageId] = useState('all')
      const [report, setReport] = useState(null)
      const [activeTab, setActiveTab] = useState('overview')
      const [rawMode, setRawMode] = useState('markdown')
      const [copyStatus, setCopyStatus] = useState('')
      const [loading, setLoading] = useState(false)

      useEffect(() => {
        let live = true
        api('/reports').then(data => { if (live) setReportsState(data) }).catch(error => { if (live) setError(errorText(error)) })
        return () => { live = false }
      }, [])
      const allReports = reportsState?.reports ?? []
      const groups = useMemo(() => {
        const map = new Map()
        for (const item of allReports) if (item.projectGroup?.id) map.set(item.projectGroup.id, item.projectGroup.name)
        return [...map.entries()].map(([id, name]) => ({ id, name }))
      }, [allReports])
      const filteredByGroup = groupId === 'all' ? allReports : allReports.filter(item => item.projectGroup?.id === groupId)
      useEffect(() => {
        if (reportPath !== '' && filteredByGroup.some(item => item.path === reportPath)) return
        setReportPath(filteredByGroup[0]?.path ?? '')
      }, [groupId, allReports.join('|')])
      useEffect(() => {
        if (!reportPath) { setReport(null); return }
        let live = true
        setLoading(true); setError(''); setStageId('all'); setCopyStatus('')
        api('/report?path=' + encodeURIComponent(reportPath)).then(data => { if (live) setReport(data) }).catch(error => { if (live) setError(errorText(error)) }).finally(() => { if (live) setLoading(false) })
        return () => { live = false }
      }, [reportPath])

      if (error && reportsState === null) return h('div', { className: 'be-card be-empty' }, h('span', { className: 'be-error' }, error))
      const data = report?.json
      const stats = data?.stats
      const json = stats ?? null
      const stages = json?.stages ?? json?.stageSlices ?? []
      const slice = stageId !== 'all' ? stages.find(item => item.stageId === stageId) : null
      const tokens = slice ? slice.tokens : json?.tokens
      const displayConfig = overview?.config ?? json?.configSummary ?? {}
      const fmt = value => fmtNumber(value, displayConfig.numberFormat ?? 'thousands')
      const stageTasksOverall = slice ? slice.stageTasks?.tasks : json?.quality?.taskCompletion?.stageTasks?.overall
      const firstPassRate = slice ? slice.reviewGateStats?.firstPassRate : json?.quality?.reviewGateStats?.firstPassRate
      const defectsCount = slice ? slice.defects?.effectiveCount : json?.quality?.defects?.effectiveCount
      const defects = slice ? slice.defects : json?.quality?.defects
      const reviewGates = slice ? (slice.reviewGates ?? []) : (json?.quality?.reviewGates ?? [])
      const reviewGateStats = slice ? slice.reviewGateStats : json?.quality?.reviewGateStats
      const groupMeta = data?.projectGroup ?? (json?.scope?.groups?.[0] ?? {})
      const timeZone = displayConfig.timeZone ?? json?.scope?.timeZone ?? 'Asia/Shanghai'
      const reportFile = reportsState?.reports?.find(item => item.path === reportPath)
      const copy = async text => { setCopyStatus((await copyText(text)) ? '已复制' : '复制失败（浏览器可能不允许）') }

      const reportOptions = filteredByGroup
      const stageOptions = stages.map(item => ({ id: item.stageId, label: `${item.stageTitle}${item.status ? ' · ' + item.status : ''}` }))
      const histItem = item => h('button', { key: item.path, type: 'button', className: 'be-history-item' + (item.path === reportPath ? ' on' : ''), onClick: () => setReportPath(item.path) },
        h('div', null, h('strong', null, fmtDate(item.generatedAt, timeZone))),
        h('div', { className: 'be-muted' }, item.projectGroup?.name || '未知项目群'),
        h('div', { className: 'be-muted' }, item.trigger || '—'),
        h('div', { className: 'be-muted be-mono', style: { whiteSpace: 'normal', wordBreak: 'break-all' } }, item.path))

      const overviewTab = () => h('div', null,
        h(Card, { title: '项目群 × Bot Token', desc: '仅展示可归属本群的消耗；Evaluator 自身与群会话/非 Bot 单列，项目群合计包含三者。' },
          h(TokenTable, { tokens, fmt, show: displayConfig }),
          h('div', { style: { marginTop: 10 } },
            h('div', { className: 'be-muted' }, 'Evaluator 自身（单列，仅可归属部分）'),
            h(Table, { columns: [
              { key: 'bot', label: 'Evaluator', render: row => row.botName || row.botId },
              { key: 'total', label: '总量', render: row => fmt(row.total) },
              { key: 'input', label: '输入', render: row => fmt(row.input) },
              { key: 'output', label: '输出', render: row => fmt(row.output) },
              { key: 'cacheRead', label: '缓存命中', render: row => fmt(row.cacheRead) },
              { key: 'cacheWrite', label: '缓存写入', render: row => fmt(row.cacheWrite) },
              { key: 'calls', label: '调用次数', render: row => fmt(row.calls) },
            ], rows: tokens?.evaluator ?? [], empty: '本范围内无 Evaluator 自身消耗' }),
            h('div', { className: 'be-muted', style: { marginTop: 10 } }, '群会话 / 非 Bot（单列，不摊给任何 Bot）'),
            h(Table, { columns: [
              { key: 'kind', label: '类别', render: row => row.ownerKind },
              { key: 'name', label: '来源', render: row => row.name || row.ownerId },
              { key: 'total', label: '总量', render: row => fmt(row.total) },
              { key: 'calls', label: '调用次数', render: row => fmt(row.calls) },
            ], rows: tokens?.groupOverhead ?? [], empty: '无群会话 / 非 Bot 消耗' }))),
        h(Card, { title: '阶段 / 评审关口切片', desc: '阶段任务完成率同时给出整体（阶段合计）与按任务负责人 Bot 的完成率；评审关口按评审人 → 被评审方展示。点击行切换阶段视图。' },
          h(Table, {
            columns: [
              { key: 'stage', label: '阶段', render: row => `${row.stageTitle}${row.status ? ' · ' + row.status : ''}` },
              { key: 'range', label: '时间范围', render: row => `${fmtDate(row.from, timeZone)} → ${fmtDate(row.to, timeZone)}` },
              { key: 'tokens', label: '被评估 Bot Token', render: row => fmt(num(row.tokens?.totals?.evaluatedBots?.total)) },
              { key: 'rate', label: '阶段任务完成率（整体 / 按负责人 Bot）', wrap: true, render: row => h('div', null,
                h('div', null, `整体：${fmtPct(row.stageTasks?.tasks?.completionRate)}（${row.stageTasks?.tasks?.done ?? 0}/${row.stageTasks?.tasks?.total ?? 0}）`),
                ...(row.stageTasks?.byOwner ?? []).map(owner => h('div', { key: owner.botId, className: 'be-muted' }, `${owner.botName || owner.botId}：${fmtPct(owner.completionRate)}（${owner.done ?? 0}/${owner.total ?? 0}）`))) },
              { key: 'pass', label: '一次通过率（评审人 → 被评审方）', wrap: true, render: row => h('div', null,
                h('div', null, fmtPct(row.reviewGateStats?.firstPassRate)),
                ...(row.reviewGates ?? []).slice(0, 4).map((gate, index) => h('div', { key: index, className: 'be-muted' },
                  (gate.eligibleRecords ?? 0) === 0
                    ? `${gate.reviewer || '—'} → ${gate.reviewee || gate.revieweeBot || gate.revieweeRole || '—'}：未计入（${gate.ineligibleRecords ?? 0} 条未确认）`
                    : `${gate.reviewer || '—'} → ${gate.reviewee || gate.revieweeBot || gate.revieweeRole || '—'}：${gate.firstPass ? '一次通过' : '未一次通过'}（${gate.rounds} 轮）`))) },
              { key: 'defects', label: '有效缺陷', render: row => String(row.defects?.effectiveCount ?? 0) },
            ],
            rows: stages, selectedIndex: stageId === 'all' ? -1 : stages.findIndex(item => item.stageId === stageId),
            onRowClick: row => setStageId(row.stageId), rowKey: row => `${row.groupId}-${row.goalId}-${row.stageId}`,
          })))

      const tokenTab = () => h('div', null,
        h(Card, { title: '项目群 × Bot Token 分项', desc: '宿主只提供输入、输出、缓存命中、缓存写入与调用次数；不展示推理、不折算金额。' },
          h(TokenTable, { tokens, fmt, show: displayConfig })),
        h(Card, { title: 'Bot × 模型', desc: '按调用时实际 provider/model 汇总；Evaluator 自身与群会话/非 Bot 不在本表。' },
          h(Table, { columns: [
            { key: 'bot', label: 'Bot', render: row => row.botName || row.botId },
            { key: 'model', label: '模型', render: row => row.modelRef || row.model },
            { key: 'total', label: '总量', render: row => fmt(row.total) },
            { key: 'input', label: '输入', render: row => fmt(row.input) },
            { key: 'output', label: '输出', render: row => fmt(row.output) },
            { key: 'cacheRead', label: '缓存命中', render: row => fmt(row.cacheRead) },
            { key: 'cacheWrite', label: '缓存写入', render: row => fmt(row.cacheWrite) },
            { key: 'calls', label: '调用次数', render: row => fmt(row.calls) },
          ], rows: tokens?.byBotModel ?? [], empty: '暂无数据' })),
        (tokens?.byPurpose?.length ?? 0) > 0 ? h(Card, { title: '用途分项（可选）', desc: '用途类别只并入总量；此表按配置显示。' },
          h(Table, { columns: [{ key: 'kind', label: '用途 kind', render: row => row.kind }, { key: 'total', label: '总量', render: row => fmt(row.total) }, { key: 'calls', label: '调用次数', render: row => fmt(row.calls) }], rows: tokens.byPurpose })) : null,
        h(Card, { title: '群会话 / 非 Bot', desc: '能归属项目群但不属于任何 Bot；不摊给 Bot、不计入 Bot 合计与 Bot × 模型。' },
          h(Table, { columns: [
            { key: 'kind', label: '类别', render: row => row.ownerKind },
            { key: 'name', label: '来源', render: row => row.name || row.ownerId },
            { key: 'total', label: '总量', render: row => fmt(row.total) },
            { key: 'calls', label: '调用次数', render: row => fmt(row.calls) },
          ], rows: tokens?.groupOverhead ?? [], empty: '无' })))

      const qualityTab = () => {
        const q = json?.quality
        if (!q) return h('div', { className: 'be-card be-empty' }, '报告未包含质量数据')
        const taskCompletion = q.taskCompletion
        return h('div', null,
          h('div', { className: 'be-alert' }, '指标口径已生效（2026-12-24）：阶段任务完成率 = 已完成 ÷ 全部阶段任务；群任务 = done ÷ (done + cancelled)，开放单列；委派 Work = done ÷ (done + failed + stopped)，开放单列；周期均值为按任务数加权均值；一次通过率按关口制；有效缺陷需记录级与缺陷级均一致或已裁决计入。'),
          h(Card, { title: '缺陷统计', desc: '只计记录级与缺陷级均一致或已裁决计入的条目；按严重度分级、按五类归因统计，不折算权重。' },
            h('div', { className: 'be-row' },
              h('span', { className: 'be-chip ok' }, `有效缺陷 ${defects?.effectiveCount ?? 0}`),
              ...Object.entries(defects?.bySeverity ?? {}).map(([key, value]) => h('span', { key, className: 'be-chip' }, `${({ blocker: '阻断', major: '严重', normal: '一般', suggestion: '建议' })[key] ?? key} ${value}`)),
              ...Object.entries(defects?.byAttribution ?? {}).map(([key, value]) => h('span', { key, className: 'be-chip' }, `${({ requirements: '需求', implementation: '实现', testing: '测试', collaboration: '协作', environment: '环境' })[key] ?? key} ${value}`)))),
          h(Card, { title: '评审关口', desc: '关口 = 项目群 × 阶段 × 评审类型；按评审人 → 被评审方展示，不设单一负责人。' },
            h('div', { className: 'be-row' },
              h('span', { className: 'be-chip' }, `有效关口 ${reviewGateStats?.totalGates ?? 0}`),
              h('span', { className: 'be-chip ok' }, `一次通过 ${reviewGateStats?.firstPassGates ?? 0}`),
              h('span', { className: 'be-chip' }, `一次通过率 ${fmtPct(reviewGateStats?.firstPassRate)}`),
              h('span', { className: 'be-chip' }, `返工 ${reviewGateStats?.reworkCount ?? 0}`),
              h('span', { className: 'be-chip' }, `复评轮次 ${reviewGateStats?.reReviewRounds ?? 0}`)),
            h(ReviewGatesTable, { gates: reviewGates, fmt, empty: '暂无已确认的结构化评审记录' })),
          h(Card, { title: '缺陷明细', desc: '未计入条目只作诊断，不进入指标。' },
            h(Table, { columns: [
              { key: 'id', label: 'ID', render: row => row.id },
              { key: 'stage', label: '阶段', render: row => row.stage },
              { key: 'desc', label: '描述', wrap: true, render: row => row.description },
              { key: 'sev', label: '严重度', render: row => ({ blocker: '阻断', major: '严重', normal: '一般', suggestion: '建议' })[row.severity] ?? row.severity },
              { key: 'attr', label: '归因', render: row => ({ requirements: '需求', implementation: '实现', testing: '测试', collaboration: '协作', environment: '环境' })[row.attribution] ?? row.attribution },
              { key: 'by', label: '提出人', render: row => row.raisedBy || '—' },
              { key: 'opinion', label: '被评审方意见', wrap: true, render: row => row.revieweeOpinion || '—' },
              { key: 'confirm', label: '确认 / 裁决', render: row => row.confirmation + (row.arbitration?.result ? ' / ' + row.arbitration.result : '') },
            ], rows: defects?.items ?? [], empty: '无有效缺陷' }),
            (defects?.unconfirmed?.length ?? 0) > 0 ? h('div', { style: { marginTop: 10 } },
              h('div', { className: 'be-muted' }, `未计入缺陷（${defects.unconfirmed.length}，不进入指标）`),
              h(Table, { columns: [
                { key: 'id', label: 'ID', render: row => row.id },
                { key: 'desc', label: '描述', wrap: true, render: row => row.description },
                { key: 'reason', label: '原因', render: row => row.eligibilityReason || '—' },
              ], rows: defects.unconfirmed })) : null),
          slice ? h('div', { className: 'be-alert' }, '当前为阶段切片视图：阶段任务按该阶段展示；群任务与委派 Work 不按阶段切分，请切回“全部阶段”查看。') : null,
          h('div', { className: 'be-card', style: { marginBottom: 10 } },
            h('h3', null, '任务完成率与周期'),
            h('p', { className: 'be-muted' }, '三层均统计；默认按阶段任务汇总。阶段本体没有负责人字段；阶段任务负责人取 goal.stages[].tasks[].botId。'),
            slice ? h('div', { className: 'be-row' },
              h('span', { className: 'be-chip' }, `阶段任务：${slice.stageTitle}`),
              h('span', { className: 'be-chip' }, `完成率（整体）${fmtPct(slice.stageTasks?.tasks?.completionRate)}（${slice.stageTasks?.tasks?.done ?? 0}/${slice.stageTasks?.tasks?.total ?? 0}）`),
              ...(slice.stageTasks?.byOwner ?? []).map(owner => h('span', { key: owner.botId, className: 'be-chip' }, `${owner.botName || owner.botId} ${fmtPct(owner.completionRate)}（${owner.done ?? 0}/${owner.total ?? 0}）`)),
              h('span', { className: 'be-chip' }, `阶段耗时 ${fmtDays(slice.durationDays)}`)) : null),
          !slice ? h(TaskLayerView, { title: '阶段任务（默认）', layer: taskCompletion?.stageTasks, kind: 'stage', fmt }) : null,
          !slice ? h(TaskLayerView, { title: '群任务', layer: taskCompletion?.groupTasks, kind: 'group', fmt }) : null,
          !slice ? h(TaskLayerView, { title: '委派 Work', layer: taskCompletion?.delegatedWorks, kind: 'work', fmt }) : null,
          !slice ? h('p', { className: 'be-muted' }, taskCompletion?.delegatedWorks?.note || '') : null)
      }

      const rawTab = () => h('div', null,
        h(Card, { title: '原始报告', desc: '原始报告始终显示保存的完整文件，不受上方阶段筛选影响。' },
          h('div', { className: 'be-row', style: { marginBottom: 10 } },
            h(Button, { onClick: () => setRawMode('markdown'), primary: rawMode === 'markdown' }, 'Markdown'),
            h(Button, { onClick: () => setRawMode('json'), primary: rawMode === 'json' }, 'JSON'),
            h(Button, { onClick: () => copy(rawMode === 'json' ? JSON.stringify(report?.json ?? {}, null, 2) : (report?.markdown ?? '')) }, '复制当前内容'),
            h(Button, { onClick: () => copy(reportPath) }, '复制文件路径'),
            copyStatus ? h('span', { className: 'be-muted' }, copyStatus) : null),
          h('div', { className: 'be-muted be-mono', style: { marginBottom: 6, wordBreak: 'break-all' } }, `JSON: ${reportPath}${report?.markdownPath ? ' · Markdown: ' + report.markdownPath : ''}`),
          h('pre', { className: 'be-pre' }, rawMode === 'json' ? JSON.stringify(report?.json ?? {}, null, 2) : (report?.markdown ?? '（此报告没有配对 Markdown 文件）'))))

      return h('div', null,
        h('div', { className: 'be-card' },
          h('div', { className: 'be-row be-between' },
            h('div', { className: 'be-row' },
              h('label', { className: 'be-row' }, h('span', { className: 'be-muted' }, '项目群'), h('select', { className: 'be-select', style: { width: 220 }, value: groupId, onChange: event => { setGroupId(event.target.value); setStageId('all') } },
                h('option', { value: 'all' }, '全部项目群'),
                groups.map(group => h('option', { key: group.id, value: group.id }, group.name)))),
              h('label', { className: 'be-row' }, h('span', { className: 'be-muted' }, '阶段'), h('select', { className: 'be-select', style: { width: 200 }, value: stageId, onChange: event => setStageId(event.target.value), disabled: stageOptions.length === 0 },
                h('option', { value: 'all' }, '全部阶段'),
                stageOptions.map(option => h('option', { key: option.id, value: option.id }, option.label)))),
              h('label', { className: 'be-row' }, h('span', { className: 'be-muted' }, '报告'), h('select', { className: 'be-select', style: { width: 260 }, value: reportPath, onChange: event => setReportPath(event.target.value), disabled: reportOptions.length === 0 },
                reportOptions.map(item => h('option', { key: item.path, value: item.path }, `${fmtDate(item.generatedAt, timeZone)} · ${item.path}`))))),
            h('div', { className: 'be-row' }, h(Button, { onClick: () => { setReportPath(''); api('/reports').then(setReportsState).catch(error => setError(errorText(error))) } }, '刷新报告列表')))),
        h('div', { className: 'be-split' },
          h('div', { style: { minWidth: 0 } },
            error ? h('div', { className: 'be-error' }, error) : null,
            loading ? h('div', { className: 'be-card be-empty' }, '加载报告…') : null,
            !loading && !json ? h('div', { className: 'be-card be-empty' }, reportsState?.warnings?.[0] || '暂无评估报告。报告由 Evaluator 按模板写入工作区后在此只读展示。') : null,
            json ? h('div', null,
              h('div', { className: 'be-card' },
                h('div', { className: 'be-row be-between' },
                  h('div', null,
                    h('h2', { className: 'be-title' }, `${groupMeta.name || '项目群'} · 评估报告`),
                    h('div', { className: 'be-muted', style: { marginTop: 4 } }, `统计时刻 ${fmtDate(data.generatedAt ?? json.generatedAt, timeZone)} · 触发 ${data.trigger || '—'} · 报告 ${data.reportId || '—'} · ${data.generatedBy || '—'}`)),
                  h('div', { className: 'be-row' },
                    h('span', { className: 'be-chip' }, '只读'),
                    h('span', { className: 'be-chip ok' }, '口径 ' + (data.metricsStatus || json.metrics?.status || 'effective')),
                    stageId !== 'all' ? h('span', { className: 'be-chip' }, '阶段切片视图') : null)),
                h('div', { className: 'be-row', style: { marginTop: 8 } },
                  h('span', { className: 'be-chip' }, `报告范围 ${fmtDate(json.scope?.from, timeZone)} → ${fmtDate(json.scope?.to, timeZone)}`),
                  h('span', { className: 'be-chip' }, `阶段数 ${json.samples?.stages ?? 0}`),
                  h('span', { className: 'be-chip' }, `阶段任务 ${json.samples?.stageTasks ?? 0}`),
                  h('span', { className: 'be-chip' }, `覆盖天数 ${json.samples?.coveredDays ?? '—'}`),
                  h('span', { className: 'be-chip' }, `证据等级 ${json.metrics?.status || 'effective'}`)),
                (json.coverage?.warnings?.length ?? 0) > 0 ? h('div', { className: 'be-alert', style: { marginTop: 10 } },
                  h('strong', null, '数据覆盖与缺口说明'),
                  h('ul', { style: { margin: '6px 0 0', paddingLeft: 18 } }, json.coverage.warnings.map((warning, index) => h('li', { key: index }, warning)))) : null),
              h('div', { className: 'be-kpis' },
                h('div', { className: 'be-kpi' },
                  h('div', { className: 'k' }, '被评估 Bot Token 总量'),
                  h('div', { className: 'v' }, fmt(num(tokens?.totals?.evaluatedBots?.total))),
                  h('div', { className: 's' }, `输入 ${fmt(num(tokens?.totals?.evaluatedBots?.input))} · 输出 ${fmt(num(tokens?.totals?.evaluatedBots?.output))} · 缓存命中 ${fmt(num(tokens?.totals?.evaluatedBots?.cacheRead))} · 缓存写入 ${fmt(num(tokens?.totals?.evaluatedBots?.cacheWrite))} · 调用 ${fmt(num(tokens?.totals?.evaluatedBots?.calls))}；群会话/非 Bot ${fmt(num(tokens?.totals?.groupOverhead?.total))}；项目群合计 ${fmt(num(tokens?.totals?.projectGroup?.total))}`)),
                h('div', { className: 'be-kpi' },
                  h('div', { className: 'k' }, 'Evaluator 自身（单列）'),
                  h('div', { className: 'v' }, fmt(num(tokens?.totals?.evaluator?.total))),
                  h('div', { className: 's' }, '仅可归属项目群的部分；不计入 Bot 合计')),
                h('div', { className: 'be-kpi' },
                  h('div', { className: 'k' }, '任务完成率（阶段任务 · 全部负责人合计）'),
                  h('div', { className: 'v' }, fmtPct(stageTasksOverall?.completionRate)),
                  h('div', { className: 's' }, `完成 ${stageTasksOverall?.done ?? 0} / 全部 ${stageTasksOverall?.total ?? 0}`)),
                h('div', { className: 'be-kpi' },
                  h('div', { className: 'k' }, '一次通过率（评审关口）'),
                  h('div', { className: 'v' }, fmtPct(firstPassRate)),
                  h('div', { className: 's' }, `一次通过 ${reviewGateStats?.firstPassGates ?? 0} / 有效关口 ${reviewGateStats?.totalGates ?? 0}`)),
                h('div', { className: 'be-kpi' },
                  h('div', { className: 'k' }, '有效缺陷数'),
                  h('div', { className: 'v' }, String(defectsCount ?? 0)),
                  h('div', { className: 's' }, '记录级与缺陷级均一致或已裁决计入'))),
              h('div', { className: 'be-card' },
                h('div', { className: 'be-tabs' },
                  [['overview', '总览'], ['tokens', 'Token'], ['quality', '质量'], ['snapshots', '配置快照'], ['raw', '原始报告']].map(([id, label]) => h('button', { key: id, type: 'button', className: 'be-tab' + (activeTab === id ? ' on' : ''), onClick: () => setActiveTab(id) }, label))),
                h('div', { style: { marginTop: 12 } },
                  activeTab === 'overview' ? overviewTab() : activeTab === 'tokens' ? tokenTab() : activeTab === 'quality' ? qualityTab() : activeTab === 'snapshots' ? h('div', null,
                    h('p', { className: 'be-muted' }, '配置快照随评估保存；指令为 SHA-256 + 摘要；不含凭据；更早历史不追溯。'),
                    h(ConfigSnapshotList, { snapshots: json.snapshots })) : rawTab()))) : null),
          h('aside', { className: 'be-card' },
            h('div', { className: 'be-section-head' }, h('div', null, h('h3', null, '历史报告'), h('p', { className: 'be-desc' }, '长期保留、不自动删除')), h('span', { className: 'be-chip' }, String(allReports.length))),
            reportOptions.length === 0 ? h('div', { className: 'be-muted' }, '暂无报告') : h('div', { className: 'be-history' }, reportOptions.map(histItem)))))
    }

    function App() {
      const [tab, setTab] = useState('config')
      const [reportReload, setReportReload] = useState(0)
      const [overview, setOverview] = useState(null)
      const [overviewError, setOverviewError] = useState('')
      const loadOverview = () => api('/overview').then(setOverview).catch(error => setOverviewError(errorText(error)))
      useEffect(() => { loadOverview() }, [])
      const showTab = next => {
        setTab(next)
        if (next === 'reports') setReportReload(value => value + 1)
      }
      return h('div', { className: 'be-root' },
        h('style', null, CSS),
        h('div', { className: 'be-head' },
          h('div', null,
            h('h1', { className: 'be-title' }, 'Bot Evaluator'),
            h('p', { className: 'be-sub' }, '按项目群只读统计 Token、质量与任务完成情况；配置与报告在同一入口切换。')),
          h('div', { className: 'be-tabs' },
            h('button', { type: 'button', className: 'be-tab' + (tab === 'config' ? ' on' : ''), onClick: () => showTab('config') }, '配置'),
            h('button', { type: 'button', className: 'be-tab' + (tab === 'reports' ? ' on' : ''), onClick: () => showTab('reports') }, '报告'))),
        overviewError ? h('div', { className: 'be-alert' }, h('span', { className: 'be-error' }, overviewError)) : null,
        tab === 'config' ? h(ConfigPage, { overview, onReloadOverview: loadOverview, onSaved: () => setReportReload(value => value + 1) }) : h(ReportPage, { overview, key: reportReload }))
    }

    function SettingsIcon() {
      return h('svg', { width: 16, height: 16, viewBox: '0 0 64 64', fill: 'none', 'aria-hidden': true },
        h('rect', { x: 4, y: 4, width: 56, height: 56, rx: 14, fill: 'var(--dsw-alias-brand-primary)' }),
        h('rect', { x: 16, y: 34, width: 7, height: 16, rx: 2, fill: '#fff', fillOpacity: .92 }),
        h('rect', { x: 28, y: 24, width: 7, height: 26, rx: 2, fill: '#fff', fillOpacity: .92 }),
        h('rect', { x: 40, y: 16, width: 7, height: 34, rx: 2, fill: '#fff', fillOpacity: .92 }))
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        ctx.slots.inject('settings.section', () => ctx.slots.register({
          name: 'settings.section', id: 'bot-evaluator', order: 900, label: 'Bot Evaluator', inject: () => ({}),
        }, App))
        ctx.slots.inject('settings.section.icon', () => ctx.slots.register({
          name: 'settings.section.icon', id: 'bot-evaluator', order: 900, inject: () => ({}),
        }, SettingsIcon))
      },
    }
  },
})
