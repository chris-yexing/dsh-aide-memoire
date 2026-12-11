/**
 * Client half of dsh-aide-memoire.
 *
 * Registers a sidebar entry through the public slot contract:
 *   - `sidebar.panellist` — the row in the sidebar list
 *   - `main`              — the panel body
 *
 * Visual direction: Notion-like — a quiet personal notebook. Content is the
 * first thing on screen; decoration is restrained (see docs/DESIGN-REFERENCE.md).
 * The panel is organised by two top-level scopes (云端 / 本机) with a tag cloud.
 *
 * Tag interactions are deliberately split:
 *   - browse mode: clicking a tag toggles a FILTER (click again to clear it)
 *   - edit mode:   a tag chip's × REMOVES it from that memory; type in the box to add
 *
 * All writes go through the loopback /write route, reusing the agent tools'
 * store methods.
 */
window.__ModuleLoader__.load({
  id: 'dsh-aide-memoire',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useState, useEffect, useCallback, useMemo } = React

    const PANEL_ID = 'dsh-aide-memoire'
    const BASE = '/dsh-aide-memoire'
    const SCOPES = [
      { key: 'synced', label: '云端同步' },
      { key: 'local', label: '仅本机' },
    ]

    const CSS = `
      /* The host mounts main-slot panels inside a flex column with overflow:hidden
         (AppFrame .centerColumn/.mainPanel), so a plugin panel must own its
         scroll. Without height/min-height and overflow-y here, long lists are
         clipped and the mouse wheel does nothing. */
      /* Colours come from DSH alias tokens so the panel follows light/dark theme.
         Literal colours here broke dark mode (deep text on dark bg, white hover). */
      .dsam-panel { --dsam-brand:var(--dsw-alias-brand-primary-new-colorprimary-new-color, #416ee6); display:flex; flex-direction:column; flex:1; height:100%; min-height:0; overflow-y:auto; overscroll-behavior:contain; box-sizing:border-box; padding:20px 22px 28px; font-size:14px; line-height:1.6; color:var(--dsw-alias-label-primary, inherit); background:var(--dsw-alias-bg-base, transparent); font-family:inherit; }
      .dsam-panel > * { flex-shrink:0; }
      /* Sidebar glyph CSS is injected globally in apply() below: the sidebar slot
         renders even when this panel is closed, so a <style> inside MemoryPanel is
         not present in the DOM and never affects the icon. */
      .dsam-cfg { border:1px solid var(--dsw-alias-border-l2, rgba(127,127,127,.2)); border-radius:8px; padding:10px 12px; margin-top:12px; }
      .dsam-cfg-head { display:flex; align-items:center; justify-content:space-between; gap:10px; }
      .dsam-cfg-label { font-size:13px; font-weight:600; color:var(--dsw-alias-label-primary, inherit); }
      .dsam-cfg-state { font-size:11px; color:var(--dsw-alias-label-tertiary, #999); }
      .dsam-cfg-state.on { color:var(--dsw-alias-state-success-label, #3a9e5a); }
      .dsam-cfg-row { display:flex; gap:8px; align-items:center; margin-top:8px; }
      .dsam-cfg-url { flex:1; min-width:0; }
      .dsam-cfg-hint { font-size:11px; color:var(--dsw-alias-label-tertiary, #999); margin-top:6px; line-height:1.5; }
      .dsam-head { display:flex; align-items:baseline; justify-content:space-between; gap:12px; }
      .dsam-title { margin:0; font-size:17px; font-weight:700; letter-spacing:-.01em; color:var(--dsw-alias-label-primary, inherit); }
      .dsam-sub { margin:0; color:var(--dsw-alias-label-tertiary, #888); font-size:12px; white-space:nowrap; }
      .dsam-tabs { display:flex; gap:20px; border-bottom:1px solid var(--dsw-alias-border-l2, rgba(127,127,127,.2)); margin-top:14px; }
      .dsam-tab { padding:0 0 8px; color:var(--dsw-alias-label-secondary, #888); font-size:13px; background:none; border:none; cursor:pointer; font-family:inherit; }
      .dsam-tab.on { color:var(--dsw-alias-label-primary, inherit); font-weight:600; border-bottom:2px solid var(--dsw-alias-label-primary, currentColor); }
      .dsam-search { width:100%; background:var(--dsw-alias-bg-base, transparent); border:1px solid var(--dsw-alias-border-l2, rgba(127,127,127,.2)); border-radius:6px; padding:8px 10px; color:var(--dsw-alias-label-primary, inherit); font-size:13px; margin-top:14px; outline:none; font-family:inherit; box-sizing:border-box; }
      .dsam-search::placeholder { color:var(--dsw-alias-label-tertiary, #999); }
      .dsam-tagbar { display:flex; flex-wrap:wrap; align-items:center; gap:6px; margin-top:10px; }
      .dsam-tagbar-label { font-size:11px; color:var(--dsw-alias-label-tertiary, #999); margin-right:2px; }
      .dsam-tag { font-size:12px; padding:2px 9px; border-radius:4px; background:var(--dsw-alias-interactive-bg-hover, rgba(127,127,127,.08)); color:var(--dsw-alias-label-secondary, #888); border:none; cursor:pointer; font-family:inherit; }
      .dsam-tag:hover { background:var(--dsw-alias-interactive-bg-active, rgba(127,127,127,.14)); }
      .dsam-tag.on { background:var(--dsam-brand); color:var(--dsw-alias-label-on-color, #fff); }
      .dsam-tag-clear { font-size:11px; color:var(--dsam-brand); background:none; border:none; cursor:pointer; padding:2px 4px; font-family:inherit; }
      .dsam-list { margin-top:16px; }
      .dsam-item { padding:9px 2px; border-bottom:1px solid var(--dsw-alias-border-l1, rgba(127,127,127,.12)); }
      .dsam-item:hover { background:var(--dsw-alias-interactive-bg-hover, rgba(127,127,127,.06)); }
      .dsam-row1 { display:flex; align-items:center; gap:7px; flex-wrap:wrap; margin-bottom:3px; }
      .dsam-mini { font-size:11px; color:var(--dsw-alias-label-secondary, #888); background:var(--dsw-alias-interactive-bg-hover, rgba(127,127,127,.08)); padding:1px 7px; border-radius:4px; }
      .dsam-core { font-size:11px; color:var(--dsw-alias-state-warn-label, #d9a441); }
      .dsam-archived { font-size:11px; color:var(--dsw-alias-label-tertiary, #999); }
      .dsam-txt { font-size:14px; color:var(--dsw-alias-label-primary, inherit); word-break:break-word; }
      .dsam-meta { font-size:11px; color:var(--dsw-alias-label-tertiary, #999); margin-top:3px; }
      .dsam-ops { font-size:11.5px; color:var(--dsw-alias-label-secondary, #888); margin-top:6px; display:flex; gap:14px; }
      .dsam-op { background:none; border:none; padding:0; color:var(--dsw-alias-label-secondary, #888); font-size:11.5px; cursor:pointer; font-family:inherit; }
      .dsam-op:hover { color:var(--dsw-alias-label-primary, inherit); }
      .dsam-op.danger:hover { color:var(--dsw-alias-label-error, #e5484d); }
      .dsam-op:disabled { opacity:.5; cursor:default; }
      .dsam-empty { opacity:.7; padding:24px 0; color:var(--dsw-alias-label-tertiary, #999); font-size:13px; text-align:center; }
      .dsam-err { color:var(--dsw-alias-label-error, #e5484d); font-size:12px; padding:10px 0; }
      /* Sync outcome. The store reports pull/push failures in return values
         instead of throwing, so this line is the only place they surface. */
      .dsam-note { font-size:12px; color:var(--dsw-alias-label-secondary, #888); background:var(--dsw-alias-interactive-bg-hover, rgba(127,127,127,.08)); border-radius:6px; padding:7px 10px; margin-top:10px; }
      .dsam-note.bad { color:var(--dsw-alias-label-error, #e5484d); background:var(--dsw-alias-interactive-bg-hover-danger, rgba(229,72,77,.08)); }
      .dsam-add { margin-top:14px; border-top:1px solid var(--dsw-alias-border-l1, rgba(127,127,127,.12)); padding-top:12px; }
      .dsam-add-btn { color:var(--dsw-alias-label-secondary, #888); font-size:13px; background:none; border:none; cursor:pointer; padding:0; font-family:inherit; }
      .dsam-add-btn:hover { color:var(--dsw-alias-label-primary, inherit); }
      .dsam-add-btn.on { color:var(--dsw-alias-label-primary, inherit); font-weight:600; }
      .dsam-form { display:flex; flex-direction:column; gap:8px; margin-top:10px; }
      .dsam-input { width:100%; background:var(--dsw-alias-bg-base, transparent); border:1px solid var(--dsw-alias-border-l2, rgba(127,127,127,.2)); border-radius:6px; padding:8px 10px; color:var(--dsw-alias-label-primary, inherit); font-size:13px; outline:none; font-family:inherit; box-sizing:border-box; }
      .dsam-input:focus { border-color:var(--dsam-brand); }
      .dsam-input::placeholder { color:var(--dsw-alias-label-tertiary, #999); }
      .dsam-form-row { display:flex; flex-wrap:wrap; align-items:center; gap:8px; }
      .dsam-primary { background:var(--dsam-brand); color:var(--dsw-alias-label-on-color, #fff); border:none; border-radius:6px; padding:6px 14px; font-size:13px; cursor:pointer; font-family:inherit; }
      .dsam-primary:disabled { opacity:.5; cursor:default; }
      .dsam-ghost { background:none; color:var(--dsw-alias-label-secondary, #888); border:none; padding:4px 8px; font-size:13px; cursor:pointer; font-family:inherit; }
      .dsam-core-toggle { font-size:12px; color:var(--dsw-alias-label-secondary, #888); background:var(--dsw-alias-interactive-bg-hover, rgba(127,127,127,.08)); border:1px solid var(--dsw-alias-border-l2, rgba(127,127,127,.2)); border-radius:6px; padding:5px 10px; cursor:pointer; font-family:inherit; }
      .dsam-core-toggle.on { color:var(--dsw-alias-state-warn-label, #d9a441); border-color:var(--dsw-alias-state-warn-label, #d9a441); }
      .dsam-edit-tags { display:flex; flex-wrap:wrap; gap:6px; align-items:center; margin:4px 0; }
      .dsam-edit-tag { display:inline-flex; align-items:center; gap:5px; font-size:12px; padding:2px 6px 2px 9px; border-radius:4px; background:var(--dsw-alias-interactive-bg-hover, rgba(127,127,127,.08)); color:var(--dsw-alias-label-secondary, #888); }
      .dsam-edit-tag button { background:none; border:none; color:var(--dsw-alias-label-tertiary, #999); cursor:pointer; font-size:13px; line-height:1; padding:0; font-family:inherit; }
      .dsam-edit-tag button:hover { color:var(--dsw-alias-label-error, #e5484d); }
    `

    // Sidebar glyph: Phosphor "book-bookmark" in both weights (MIT, see
    // docs/THIRD-PARTY.md). The host's own icon set ships Outline and Fill as
    // separate weights, so a two-state glyph is inside its design language; only
    // Duotone is not. Unselected draws the outline path and selected swaps to the
    // fill path (see the .dsam-glyph rules above), staying monochrome instead of
    // turning brand blue.
    //
    // Deliberate deviations from upstream:
    // 1. Outline weight: corner radius 8 -> 16 on all eight small arcs
    //    (coordinates untouched, only rx/ry). Radius 8 on the 256 grid lands at
    //    0.5 CSS px in a 16px slot and reads as a sharp corner; 16 is ~1px. This
    //    flattens each corner toward a chamfer rather than redrawing a true
    //    fillet - at this size the effect is "less pointy", not "more rounded".
    // 2. Both weights: ink is x:40-216 / y:24-232 of the 256 box; rendered raw it
    //    is ~11x13px inside the 16px slot the host allocates (.panelGlyph, size 16
    //    wide / 18 in the rail) and looked smaller than the neighbours. Host icons
    //    measure 12-15 CSS px of ink, so the box is cropped to ~11.8x13.9px.
    // 3. The fill path is upstream verbatim - its small rounded corners are baked
    //    into the arc flags, and at 16px inside a solid shape the difference from
    //    the outline's widened radii is not visible.
    const ICON_OUTLINE = 'M208,24H72A32,32,0,0,0,40,56V224a16,16,0,0,0,8,8H192a16,16,0,0,0,0-16H56a16,16,0,0,1,16-16H208a16,16,0,0,0,8-8V32A16,16,0,0,0,208,24ZM120,40h48v72L148.79,97.6a16,16,0,0,0-9.6,0L120,112Zm80,144H72a31.82,31.82,0,0,0-16,4.29V56A16,16,0,0,1,72,40h32v88a16,16,0,0,0,12.8,6.4L144,114l27.21,20.4A16,16,0,0,0,176,136a16,16,0,0,0,8-8V40h16Z'
    const ICON_SOLID = 'M208,24H72A32,32,0,0,0,40,56V224a8,8,0,0,0,8,8H192a8,8,0,0,0,0-16H56a16,16,0,0,1,16-16H208a8,8,0,0,0,8-8V32A8,8,0,0,0,208,24Zm-24,96-25.61-19.2a4,4,0,0,0-4.8,0L128,120V40h56Z'
    const ICON_VIEWBOX = '8.5 8.5 239 239'

    // Two weights in one glyph: outline (unselected) and solid (selected).
    // The host passes `active` straight through as a prop (PanelIcon.tsx:
    // renderSlot('sidebar.panellist', { size, active })), so we switch the path
    // in React (via the `active` prop) instead of a CSS selector on the row.
    // Colour uses DSH's own alias token: --dsw-alias-menu-icon is the exact
    // colour the host uses for every other sidebar icon, so it is guaranteed
    // legible in both light (dark grey) and dark (light grey) themes — unlike
    // a literal white, which disappears on the light sidebar in day mode.
    function MemoryIcon(props) {
      const size = (props && props.size) || 16
      const active = !!(props && props.active)
      return h('svg', {
        width: size, height: size, viewBox: ICON_VIEWBOX,
        fill: 'currentColor',
        style: { display: 'block', color: 'var(--dsw-alias-menu-icon, #5c6570)' },
        'aria-hidden': true,
      }, h('path', { d: active ? ICON_SOLID : ICON_OUTLINE }))
    }

    function fmtDate(iso) {
      if (!iso) return ''
      try { return new Date(iso).toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' }) } catch { return iso }
    }

    function parseTags(text) {
      return [...new Set(String(text || '').split(/[,，\s]+/).map(t => t.trim()).filter(Boolean))].slice(0, 12)
    }

    function MemoryPanel() {
      const [scope, setScope] = useState('synced')
      const [rows, setRows] = useState([])
      const [sync, setSync] = useState(null)
      const [loading, setLoading] = useState(true)
      const [error, setError] = useState(null)
      const [notice, setNotice] = useState(null)
      const [busy, setBusy] = useState(false)
      const [q, setQ] = useState('')
      const [activeTags, setActiveTags] = useState([])
      const [showArchived, setShowArchived] = useState(false)
      const [hidden, setHidden] = useState(0)
      const [showAdd, setShowAdd] = useState(false)
      // Memory-repo configuration (the whole point of "user-configurable repo").
      const [cfg, setCfg] = useState(null)
      const [cfgOpen, setCfgOpen] = useState(false)
      const [cfgDraft, setCfgDraft] = useState('')
      const [cfgBusy, setCfgBusy] = useState(false)
      const [cfgMsg, setCfgMsg] = useState(null)
      const [draft, setDraft] = useState('')
      const [draftTags, setDraftTags] = useState('')
      const [draftImportant, setDraftImportant] = useState(false)
      const [editingId, setEditingId] = useState(null)
      const [editDraft, setEditDraft] = useState({ content: '', tags: [], important: false, tagInput: '' })

      const load = useCallback(async () => {
        setLoading(true); setError(null)
        try {
          const params = new URLSearchParams()
          params.set('scope', scope)
          if (q.trim()) params.set('q', q.trim())
          if (activeTags.length) params.set('tags', activeTags.join(','))
          if (showArchived) params.set('include', 'archived')
          const res = await fetch(`${BASE}/list?${params.toString()}`)
          const data = await res.json()
          if (!data.ok) throw new Error(data.error || 'load failed')
          setRows(data.memories || [])
          setSync(data.sync || null)
          setHidden(data.hidden || 0)
        } catch (e) {
          setError(String(e.message || e))
        } finally {
          setLoading(false)
        }
      }, [scope, q, activeTags, showArchived])

      useEffect(() => { load() }, [load])

      const loadCfg = useCallback(async () => {
        try {
          const res = await fetch(`${BASE}/config`)
          const data = await res.json()
          if (!data.ok) return
          setCfg(data)
          setCfgDraft((data.config && data.config.repoUrl) || '')
        } catch {}
      }, [])
      useEffect(() => { loadCfg() }, [loadCfg])

      const saveCfg = useCallback(async () => {
        setCfgBusy(true); setCfgMsg(null)
        try {
          const res = await fetch(`${BASE}/config`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ repoUrl: cfgDraft }),
          })
          const data = await res.json()
          if (!data.ok) {
            setCfgMsg({ bad: true, text: data.error || '保存失败' })
          } else {
            setCfgMsg({ bad: false, text: data.note || '已保存' })
            await loadCfg()
          }
        } catch (e) {
          setCfgMsg({ bad: true, text: String(e.message || e) })
        } finally {
          setCfgBusy(false)
        }
      }, [cfgDraft, loadCfg])

      const write = useCallback(async (action, extra = {}) => {
        setBusy(true); setError(null)
        try {
          const res = await fetch(`${BASE}/write`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ action, ...extra }),
          })
          const data = await res.json()
          if (!data.ok) throw new Error(data.error || 'write failed')
          // push() never throws; it returns { ok:false, error }. Surface that here
          // or a write that stayed on this machine looks fully synced.
          if (data.pushed && data.pushed.ok === false) {
            setNotice({ bad: true, text: `已保存到本机，但推送失败：${data.pushed.error || '未知原因'}` })
          } else {
            setNotice(null)
          }
          await load()
          return data
        } catch (e) {
          setError(String(e.message || e))
          return null
        } finally {
          setBusy(false)
        }
      }, [load])

      // Manual sync reports both legs separately: "pull ok, push failed" (or the
      // reverse) is exactly the state a user needs to see, and the old button
      // showed nothing either way.
      const runSync = useCallback(async () => {
        const data = await write('sync')
        if (!data) return
        const legs = data.result || {}
        const bad = []
        for (const [name, r] of [['拉取', legs.pulled], ['推送', legs.pushed]]) {
          if (r && r.ok === false) bad.push(`${name}失败：${r.error || '未知原因'}`)
        }
        if (bad.length) setNotice({ bad: true, text: bad.join('；') })
        else if (legs.pushed && legs.pushed.pushed === false) setNotice({ bad: false, text: '同步完成：本机已是远端最新，无需推送' })
        else setNotice({ bad: false, text: '同步完成：拉取与推送均成功' })
      }, [write])

      const submit = useCallback(async () => {
        if (!draft.trim()) return
        const ok = await write('add', {
          content: draft.trim(), scope,
          tags: parseTags(draftTags),
          importance: draftImportant ? 2 : 1,
        })
        if (ok) { setDraft(''); setDraftTags(''); setDraftImportant(false); setShowAdd(false) }
      }, [draft, draftTags, draftImportant, scope, write])

      const confirmForget = useCallback((r) => {
        if (!window.confirm(`删除「${r.content}」？这是真删除，不可恢复（归档可恢复）。`)) return
        write('forget', { id: r.id })
      }, [write])

      const startEdit = useCallback((r) => {
        setEditingId(r.id)
        setEditDraft({ content: r.content, tags: [...(r.tags || [])], important: (r.importance || 0) >= 2, tagInput: '' })
      }, [])

      // Edit mode: add/remove tags on THIS memory (not filtering).
      const addEditTag = useCallback(() => {
        const parts = parseTags(editDraft.tagInput)
        if (!parts.length) return
        setEditDraft(d => ({ ...d, tags: [...new Set([...d.tags, ...parts])].slice(0, 12), tagInput: '' }))
      }, [editDraft.tagInput])
      const removeEditTag = useCallback((tag) => {
        setEditDraft(d => ({ ...d, tags: d.tags.filter(t => t !== tag) }))
      }, [])

      const saveEdit = useCallback(async (r) => {
        if (!editDraft.content.trim()) return
        const ok = await write('update', {
          id: r.id,
          fields: {
            content: editDraft.content.trim(),
            tags: editDraft.tags,
            importance: editDraft.important ? 2 : 1,
          },
        })
        if (ok) setEditingId(null)
      }, [editDraft, write])

      const toggleFilter = useCallback((tag) => {
        setActiveTags(prev => prev.includes(tag) ? prev.filter(t => t !== tag) : [...prev, tag])
      }, [])

      const [allRows, setAllRows] = useState([])
      useEffect(() => {
        let cancelled = false
        ;(async () => {
          try {
            const res = await fetch(`${BASE}/list?scope=${scope}`)
            const data = await res.json()
            if (!cancelled && data.ok) setAllRows(data.memories || [])
          } catch {}
        })()
        return () => { cancelled = true }
      }, [scope, rows])
      const tagCloud = useMemo(() => {
        const counts = new Map()
        for (const r of allRows) for (const t of (r.tags || [])) counts.set(t, (counts.get(t) || 0) + 1)
        return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'zh'))
      }, [allRows])

      const tabs = h('div', { className: 'dsam-tabs' },
        ...SCOPES.map(s => h('button', {
          key: s.key, className: 'dsam-tab' + (scope === s.key ? ' on' : ''),
          onClick: () => { setScope(s.key); setActiveTags([]) },
        }, s.label)),
      )

      const tagBar = tagCloud.length
        ? h('div', { className: 'dsam-tagbar' },
            h('span', { className: 'dsam-tagbar-label' }, '标签'),
            ...tagCloud.map(([tag, count]) => h('button', {
              key: tag, className: 'dsam-tag' + (activeTags.includes(tag) ? ' on' : ''),
              onClick: () => toggleFilter(tag),
            }, `${tag} ${count}`)),
            activeTags.length ? h('button', { className: 'dsam-tag-clear', onClick: () => setActiveTags([]) }, '清除筛选') : null,
          )
        : null

      const searchBar = h('div', {},
        h('input', {
          className: 'dsam-search', placeholder: '搜索记忆…', value: q,
          onChange: (e) => setQ(e.target.value),
          onKeyDown: (e) => { if (e.key === 'Enter') load() },
        }),
        h('div', { className: 'dsam-form-row', style: { marginTop: 8 } },
          h('button', { className: 'dsam-add-btn', onClick: load }, '刷新'),
          h('button', {
            className: 'dsam-add-btn' + (showArchived ? ' on' : ''),
            onClick: () => setShowArchived(v => !v),
          }, showArchived ? '✓ 只看归档' : '显示归档'),
          h('button', { className: 'dsam-add-btn', disabled: busy, onClick: runSync }, '同步'),
        ),
      )

      const addForm = h('div', { className: 'dsam-add' },
        h('button', { className: 'dsam-add-btn', onClick: () => setShowAdd(v => !v) },
          showAdd ? '− 收起' : '+ 新增记忆' ),
        showAdd ? h('div', { className: 'dsam-form' },
          h('input', {
            className: 'dsam-input', placeholder: '要记住的事，一句话…', value: draft,
            onChange: (e) => setDraft(e.target.value),
            onKeyDown: (e) => { if (e.key === 'Enter') submit() },
          }),
          h('div', { className: 'dsam-form-row' },
            h('input', {
              className: 'dsam-input', style: { flex: '1 1 200px' }, placeholder: '标签，逗号分隔（如：健康, 饮食）', value: draftTags,
              onChange: (e) => setDraftTags(e.target.value),
            }),
            h('button', {
              className: 'dsam-core-toggle' + (draftImportant ? ' on' : ''),
              onClick: () => setDraftImportant(v => !v), title: '重要记忆会自动进入每次对话',
            }, '★ 常驻'),
            h('button', { className: 'dsam-primary', disabled: busy || !draft.trim(), onClick: submit }, '记住'),
          ),
        ) : null,
      )

      const list = loading
        ? h('div', { className: 'dsam-empty' }, '加载中…')
        : error
          ? h('div', { className: 'dsam-err' }, `操作失败：${error}`)
          : rows.length === 0
            ? h('div', { className: 'dsam-empty' },
                showArchived ? '没有归档的记忆。'
                  : hidden > 0 ? `暂无活跃记忆。另有 ${hidden} 条已归档（点「显示归档」查看）。`
                  : '还没有记忆。在对话里说「记住……」即可自动记录。'
              )
            : h('div', { className: 'dsam-list' },
              ...rows.map((r) => {
                const editing = editingId === r.id
                return h('div', { className: 'dsam-item', key: r.id },
                  h('div', { className: 'dsam-row1' },
                    (r.importance || 0) >= 2 ? h('span', { className: 'dsam-core' }, '★ 常驻') : null,
                    r.status === 'archived' ? h('span', { className: 'dsam-archived' }, '已归档') : null,
                    !editing ? (r.tags || []).map(t => h('button', {
                      key: t, className: 'dsam-tag',
                      onClick: () => toggleFilter(t), title: '点击筛选',
                    }, t)) : null,
                  ),
                  editing
                    ? h('div', { className: 'dsam-form' },
                        h('input', {
                          className: 'dsam-input', value: editDraft.content,
                          onChange: (e) => setEditDraft(d => ({ ...d, content: e.target.value })),
                          onKeyDown: (e) => { if (e.key === 'Enter') saveEdit(r) },
                        }),
                        h('div', { className: 'dsam-edit-tags' },
                          ...editDraft.tags.map(t => h('span', { key: t, className: 'dsam-edit-tag' },
                            t,
                            h('button', { onClick: () => removeEditTag(t), title: '移除标签', type: 'button' }, '×'),
                          )),
                        ),
                        h('input', {
                          className: 'dsam-input', placeholder: '输入标签后回车添加', value: editDraft.tagInput,
                          onChange: (e) => setEditDraft(d => ({ ...d, tagInput: e.target.value })),
                          onKeyDown: (e) => { if (e.key === 'Enter') { e.preventDefault(); addEditTag() } },
                        }),
                        h('div', { className: 'dsam-form-row' },
                          h('button', {
                            className: 'dsam-core-toggle' + (editDraft.important ? ' on' : ''),
                            onClick: () => setEditDraft(d => ({ ...d, important: !d.important })),
                          }, '★ 常驻'),
                          h('button', { className: 'dsam-primary', disabled: busy || !editDraft.content.trim(), onClick: () => saveEdit(r) }, '保存'),
                          h('button', { className: 'dsam-ghost', onClick: () => setEditingId(null) }, '取消'),
                        ),
                      )
                    : h('div', { className: 'dsam-txt' }, r.content),
                  !editing ? h('div', { className: 'dsam-meta' }, `更新于 ${fmtDate(r.updated)}${r.expires ? ` · 到期 ${fmtDate(r.expires)}` : ''}`) : null,
                  h('div', { className: 'dsam-ops' },
                    r.status !== 'archived' && !editing
                      ? h('button', { className: 'dsam-op', disabled: busy, onClick: () => startEdit(r) }, '修订') : null,
                    r.status === 'archived'
                      ? h('button', { className: 'dsam-op', disabled: busy, onClick: () => write('restore', { id: r.id }) }, '恢复')
                      : h('button', { className: 'dsam-op', disabled: busy || editing, onClick: () => write('archive', { id: r.id }) }, '归档'),
                    h('button', { className: 'dsam-op danger', disabled: busy, onClick: () => confirmForget(r) }, '删除'),
                  ),
                )
              }),
            )

      const repoReady = cfg && cfg.status && cfg.status.ready === true
      const repoBlock = h('div', { className: 'dsam-cfg' },
        h('div', { className: 'dsam-cfg-head' },
          h('span', { className: 'dsam-cfg-label' }, '记忆仓库'),
          h('div', {},
            h('span', { className: 'dsam-cfg-state' + (repoReady ? ' on' : '') },
              repoReady ? '● 已连接' : '○ 仅本机'),
            h('button', {
              className: 'dsam-add-btn', style: { marginLeft: 10 },
              onClick: () => setCfgOpen(v => !v),
            }, cfgOpen ? '收起' : '配置'),
          ),
        ),
        cfgOpen ? h('div', {},
          h('div', { className: 'dsam-cfg-row' },
            h('input', {
              className: 'dsam-input dsam-cfg-url',
              placeholder: 'git@github.com:你的账号/你的私有记忆仓库.git（留空 = 仅本机）',
              value: cfgDraft,
              onChange: (e) => setCfgDraft(e.target.value),
            }),
            h('button', {
              className: 'dsam-primary', disabled: cfgBusy,
              onClick: saveCfg,
            }, cfgBusy ? '保存中…' : '保存并重载'),
          ),
          h('div', { className: 'dsam-cfg-hint' },
            '填你自己的私有 Git 仓库地址；留空则纯本地运行、不推送任何数据。',
            cfg && cfg.status && cfg.status.remote ? ` 当前仓库：${cfg.status.remote}` : '',
            cfgMsg ? h('div', { style: { color: cfgMsg.bad ? 'var(--dsw-alias-label-error, #e5484d)' : 'var(--dsw-alias-state-success-label, #3a9e5a)' } }, cfgMsg.text) : null,
          ),
        ) : null,
      )

      return h('div', { className: 'dsam-panel' },
        h('style', null, CSS),
        h('div', { className: 'dsam-head' },
          h('h3', { className: 'dsam-title' }, '记忆管家'),
          h('p', { className: 'dsam-sub' },
            sync ? `${rows.length} 条 · ${sync.branch || '本地'}${sync.remote ? ' · 已连接' : ''}` : ''
          ),
        ),
        repoBlock,
        tabs,
        tagBar,
        searchBar,
        notice ? h('div', { className: 'dsam-note' + (notice.bad ? ' bad' : '') }, notice.text) : null,
        addForm,
        list,
      )
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        const slots = ctx.slots
        slots.inject('sidebar.panellist', () => slots.register({
          name: 'sidebar.panellist', id: PANEL_ID, order: 2,
          label: () => '记忆管家',
        }, MemoryIcon))
        slots.inject('main', () => slots.register({
          name: 'main', key: PANEL_ID,
        }, MemoryPanel))
      },
    }
  },
})
