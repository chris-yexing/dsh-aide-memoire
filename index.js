/**
 * dsh-aide-memoire — Host plugin.
 *
 * Personal life-assistant memory: remembers who you are, your preferences and
 * your experiences; keeps one memory set across all your DSH devices via a
 * private Git repository; keeps device-local secrets (scope=local) offline.
 *
 * See LIFE-MEMORY-DESIGN.md for the full design.
 */

import os from 'node:os'
import path from 'node:path'
import { defineTool } from './vendor/dsh-tools/index.js'
import { MemoryStore, SCOPES } from './src/store.js'

export const name = 'dsh-aide-memoire'
export const inject = ['tools', 'systemPrompt']

/** Runtime defaults. The `Config` schema above drives the settings form; these
 * values are the fallback for any field the user leaves unset. */
const DEFAULTS = {
  homeDir: '',
  repoDir: '',
  // Git URL of *your own* private memory repo, e.g. git@github.com:<you>/my-memory-data.git.
  // Empty means local-only: everything works, nothing is pushed anywhere. No
  // repository URL belonging to the plugin author is baked into this package.
  repoUrl: '',
  autoSync: true,
  injectCore: true,
  injectionBudget: 500,
  // Compact the data repo's Git history once it exceeds this many commits
  // (the store is state, not revisions). Set 0 to disable compaction.
  compactAt: 300,
  // Append a one-line warning to the injected section when memories need
  // tidying. Purely advisory: nothing is deleted or changed automatically.
  healthHint: true,
}

import Schema from '@deepseek-ai/schemastery'

/**
 * Declared so the Plugin Manager / Settings renders a real configuration form.
 * Without this export the loader accepts row configs but there is no editable
 * "记忆仓库" field anywhere in the GUI — the user would have to hand-edit YAML.
 * Every field is loose so an older composition still boots; no secret is stored
 * here (the repo URL is a plain address, credentials belong in git's credential
 * helper, not in this plugin's config).
 */
export const Config = Schema.object({
  repoUrl: Schema.string().loose().description(
    '记忆仓库地址（你自己的私有 Git 仓库，如 git@github.com:<你>/my-memory-data.git）。留空 = 纯本地模式，不推送。插件首次启动会自动 clone。'
  ),
  homeDir: Schema.string().loose().description('记忆数据主目录，留空默认 <DSH_HOME>/assist-memory'),
  repoDir: Schema.string().loose().description('记忆仓库本地路径，留空默认 <homeDir>/repo'),
  autoSync: Schema.boolean().loose().description('写入后是否自动 git push（默认开启，无仓库时自动跳过）'),
  injectCore: Schema.boolean().loose().description('是否把常驻记忆注入每次对话（默认开启）'),
  injectionBudget: Schema.number().loose().description('注入记忆的字符预算（默认 500）'),
  healthHint: Schema.boolean().loose().description('记忆需要整理时是否在注入区显示提示（默认开启）'),
}).loose()

// Proactive-recording rule. This is ALWAYS injected (even when there are no
// memories yet) so a fresh device knows to write the first memory. Kept terse
// so it does not crowd out actual memory content within the budget.
const MEMORY_RULES = [
  'Proactively call memory_remember whenever the user reveals anything that may be',
  'useful later — about themselves, their life, surroundings, experiences, decisions,',
  'people, preferences, or circumstances. Judge by lasting usefulness, not by category:',
  'tags are free-form, so record ANY durable fact, not just a fixed set of topics.',
  'Use scope=local for facts that must stay on this device; set importance>=2 for',
  'facts that should stay in context. Skip only transient chatter with no lasting value.',
].join(' ')

export async function apply(ctx, rowConfig = {}) {
  const config = { ...DEFAULTS, ...(rowConfig || {}) }
  const home = config.homeDir || path.join(process.env.DSH_HOME || path.join(os.homedir(), '.dsh'), 'assist-memory')
  const store = new MemoryStore({
    homeDir: home,
    repoDir: config.repoDir || path.join(home, 'repo'),
    repoUrl: config.repoUrl,
    compactAt: config.compactAt,
    log: ctx.logger || console,
  })
  await store.init()

  // Sync needs a usable git work tree, which store.init() either adopts (existing
  // clone) or creates (clone from `repoUrl`). Without one - a local-only install,
  // or a repoUrl that failed to clone - memory still works; the panel and
  // memory_sync report why sync is off instead of failing on every write.
  const autoSync = config.autoSync !== false && store.syncReady === true
  if (config.autoSync !== false && !store.syncReady) {
    ctx.logger?.warn?.(`[dsh-aide-memoire] Git sync disabled: ${store.syncUnavailableReason()}`)
  }
  if (autoSync) {
    // Pull at startup; a failure surfaces through memory_sync and never blocks the agent.
    await store.pull()
  }

  // NOTE: Phase-one Web panel is informational; no ctx service is published.
  // Publishing a service would require a proper Cordis `provide` declaration;
  // assigning ctx.assistMemory directly is rejected by the loader.

  // --- core profile injection (B3) ----------------------------------------
  if (config.injectCore !== false) {
    const budget = config.injectionBudget || 500
    if (typeof ctx.systemPrompt?.section === 'function') {
      // Prompt-registry contract (@deepseek-ai/dsh-system-prompt): a section is
      // `{ name, order, text }` where `text` is a string or a *synchronous*
      // `(context) => string`. There is no async `render`: assembly reads
      // `section.text` directly and calls `.indexOf` on it, so an unresolved
      // section throws "Cannot read properties of undefined (reading 'indexOf')"
      // and fails every turn of the session.
      ctx.effect(() => {
        const off = ctx.systemPrompt.section({
          name: 'dsh-aide-memoire',
          order: 20,
          // Memory text is user prose: never treat `{{...}}` in it as a prompt
          // variable reference.
          interpolate: false,
          text: () => {
            const lines = store.coreSync({ max: budget })
            // The rule is always present so even a fresh device writes its first
            // memory; actual memories and the health hint are appended below.
            const out = [
              '## Memory (dsh-aide-memoire)',
              MEMORY_RULES,
            ]
            if (lines.length) out.push('', 'Known about you:', ...lines)
            // Cheap synchronous health hint: the store's in-memory view is warm,
            // so this costs no I/O and never changes memory by itself.
            if (config.healthHint !== false) {
              const { issues } = store.collectSync()
              if (issues.length) {
                out.push(`⚠ ${issues.length} memory item(s) need review (expired or duplicate). Say "整理一下记忆" to clean up.`)
              }
            }
            return out.join('\n')
          },
        })
        return () => off?.()
      })
    } else if (typeof ctx.inject === 'function') {
      // Fallback to a one-time context injection for hosts without systemPrompt.
      ctx.inject(await buildCoreMessage(store, config))
    }
  }

  // --- model-facing tools --------------------------------------------------
  ctx.tools.register(defineTool({
    name: 'memory_remember',
    description:
      'Remember a durable fact about the user. Use when the user states something that will matter later. '
      + 'Categories are FREE TAGS (e.g. 健康, 财务, 偏好, 花生) — there is no fixed type list; give a few short tags so it can be found later. '
      + 'Choose scope: synced (default, all devices) or local (this device only, for private/work-machine facts). '
      + 'Set importance>=2 for facts that should be injected into every conversation automatically. '
      + 'Duplicates are merged automatically; you do not need to check first.',
    parameters: {
      content: { type: 'string', required: true, description: 'The fact, written as one concise sentence.' },
      scope: {
        type: 'string', enum: [...SCOPES],
        description: 'synced (default) shares across all devices; local stays only on this device (use for work-computer constraints).',
      },
      tags: { type: 'array', items: { type: 'string' }, description: 'Free-form short tags for categorising and search (e.g. 健康, 财务, 偏好).' },
      expires: { type: 'string', description: 'ISO date/time when this fact stops being relevant. Omit for permanent.' },
      importance: { type: 'integer', description: '0-3; >=2 is auto-injected into every conversation. Default 1.' },
    },
    output: {
      schema: { type: 'object', additionalProperties: false, properties: {
        action: { type: 'string' }, id: { type: 'string' }, content: { type: 'string' },
      } },
      render: (_args, value) => [{ type: 'text', text: `Memory ${value.action}: ${value.content} (${value.id})` }],
    },
    async execute(args) {
      const r = await store.remember({
        content: args.content, scope: args.scope || 'synced',
        tags: args.tags || [], expires: args.expires || null, importance: args.importance ?? 1,
      })
      // push() on every write, not only on create: a duplicate that merges into
      // an existing memory also changes the store (tags, confirmedBy, updated).
      if (autoSync) await store.push(`memory: ${r.action} ${r.record.id}`)
      return { action: r.action, id: r.record.id, content: r.record.content }
    },
  }))

  ctx.tools.register(defineTool({
    name: 'memory_recall',
    description:
      'Search remembered facts about the user. Use whenever past context could matter — '
      + 'for example when the question relates to their home, family, health, bills or earlier plans. '
      + 'Search in the same language the fact was written in. '
      + 'Archived memories are searched as a fallback and marked cold in the results.',
    parameters: {
      query: { type: 'string', required: true, description: 'Keywords to look for (all must appear).' },
      tags: { type: 'array', items: { type: 'string' }, description: 'Only memories carrying all these tags.' },
      scope: { type: 'string', enum: [...SCOPES], description: 'Limit to one scope (local or synced).' },
      limit: { type: 'integer', description: 'Max results (default 10, max 50).' },
    },
    output: {
      schema: { type: 'object', additionalProperties: false, properties: {
        results: { type: 'array', items: { type: 'object', additionalProperties: true } }, count: { type: 'integer' },
      } },
      render: (_args, value) => [{
        type: 'text',
        text: value.count ? value.results.map(r => `- [${(r.tags || []).slice(0, 3).join('/') || '无标签'}]${r.cold ? '[归档] ' : ''} ${r.content} (${r.id})`).join('\n') : 'No memories found.',
      }],
    },
    async execute(args) {
      const rows = await store.recall(args.query || '', {
        tags: args.tags || [], scope: args.scope || null, limit: args.limit || 10,
      })
      return {
        results: rows.map(r => ({ id: r.id, content: r.content, tags: r.tags, scope: r.scope, importance: r.importance, expires: r.expires, cold: r._cold === true })),
        count: rows.length,
      }
    },
  }))

  ctx.tools.register(defineTool({
    name: 'memory_forget',
    description: 'Delete a remembered fact. Ask the user to confirm before calling, because this is destructive.',
    parameters: {
      id: { type: 'string', required: true, description: 'The memory id to delete.' },
      reason: { type: 'string', description: 'Why it is being removed.' },
    },
    output: {
      schema: { type: 'object', additionalProperties: false, properties: { id: { type: 'string' }, status: { type: 'string' } } },
      render: (_args, value) => [{ type: 'text', text: `Memory ${value.id} marked ${value.status}.` }],
    },
    async execute(args) {
      const r = await store.forget(args.id, { reason: args.reason || '' })
      if (autoSync) await store.push(`memory: forget ${args.id}`)
      return { id: r.id, status: r.status }
    },
  }))

  ctx.tools.register(defineTool({
    name: 'memory_archive',
    description:
      'Archive a memory instead of deleting it: it stops being injected or recalled, but stays in history and can be restored. '
      + 'Use for memories that are no longer relevant but you may want back; prefer this over memory_forget when unsure.',
    parameters: {
      id: { type: 'string', required: true, description: 'The memory id to archive.' },
      reason: { type: 'string', description: 'Why it is being archived.' },
    },
    output: {
      schema: { type: 'object', additionalProperties: false, properties: { id: { type: 'string' }, status: { type: 'string' } } },
      render: (_args, value) => [{ type: 'text', text: `Memory ${value.id} archived (reversible).` }],
    },
    async execute(args) {
      const r = await store.archive(args.id, { reason: args.reason || '' })
      if (autoSync) await store.push(`memory: archive ${args.id}`)
      return { id: r.id, status: r.status }
    },
  }))

  ctx.tools.register(defineTool({
    name: 'memory_restore',
    description: 'Restore an archived memory to active. Use when the user wants a previously archived fact back.',
    parameters: {
      id: { type: 'string', required: true, description: 'The memory id to restore.' },
      reason: { type: 'string', description: 'Why it is being restored.' },
    },
    output: {
      schema: { type: 'object', additionalProperties: false, properties: { id: { type: 'string' }, status: { type: 'string' } } },
      render: (_args, value) => [{ type: 'text', text: `Memory ${value.id} restored to ${value.status}.` }],
    },
    async execute(args) {
      const r = await store.restore(args.id, { reason: args.reason || '' })
      if (autoSync) await store.push(`memory: restore ${args.id}`)
      return { id: r.id, status: r.status }
    },
  }))

  ctx.tools.register(defineTool({
    name: 'memory_collect',
    description:
      'Run a memory health check: list expired, stale and possibly duplicated memories for the user to review. '
      + 'Use periodically or when the user asks to tidy up their memory.',
    parameters: {},
    output: {
      schema: { type: 'object', additionalProperties: false, properties: {
        count: { type: 'integer' }, issues: { type: 'array', items: { type: 'object', additionalProperties: true } },
      } },
      render: (_args, value) => [{
        type: 'text',
        text: `${value.count} active memories; ${value.issues.length} issue(s) to review.`,
      }],
    },
    async execute() { return store.collect() },
  }))

  ctx.tools.register(defineTool({
    name: 'memory_sync',
    description: 'Manually pull and push memories to the Git repository. Reports success or failure.',
    parameters: {},
    output: {
      schema: { type: 'object', additionalProperties: false, properties: {
        pulled: { type: 'object', additionalProperties: true }, pushed: { type: 'object', additionalProperties: true },
      } },
      render: (_args, value) => {
        if (value.configured === false) {
          return [{ type: 'text', text: `Sync unavailable: ${value.pulled?.error || 'memory repo not configured'}` }]
        }
        const side = (r) => (!r || r.ok !== false)
          ? (r && r.pushed === false ? 'ok (nothing to push)' : 'ok')
          : `failed: ${r.error || 'unknown error'}`
        return [{ type: 'text', text: `Sync: pull ${side(value.pulled)}, push ${side(value.pushed)}.` }]
      },
    },
    async execute() { return store.sync() },
  }))

  // --- loopback HTTP routes for the sidebar panel --------------------------
  // Same contract shipped community plugins use: exact routes on ctx.webServer,
  // guarded to loopback so LAN/tunneled clients never read personal memories.
  const registerRoutes = (webServer, fiber) => {
    fiber.effect(() => webServer.register({
      kind: 'exact',
      path: '/dsh-aide-memoire/list',
      handler: async (req, res) => {
        if (!guard(req, res)) return
        if (req.method !== 'GET') return sendJson(res, 405, { ok: false, error: 'GET only' })
        try {
          const url = new URL(req.url, 'http://localhost')
          // Top-level split: local vs synced. Default to synced.
          const scope = url.searchParams.get('scope') || 'synced'
          // Free-tag filter: comma-separated, all must match.
          const tagFilter = (url.searchParams.get('tags') || '').split(',').map(t => t.trim()).filter(Boolean)
          const query = url.searchParams.get('q') || ''
          const includeArchived = url.searchParams.get('include') === 'archived'
          let rows
          if (includeArchived) {
            const all = await store.all({ includeArchived: true, force: true })
            const q = query.trim().toLowerCase()
            rows = all.filter(r =>
              r.scope === scope
              && tagFilter.every(t => (r.tags || []).includes(t))
              && (!q || `${r.content} ${(r.tags || []).join(' ')}`.toLowerCase().includes(q))
            )
          } else {
            rows = await store.recall(query, { tags: tagFilter, scope, limit: 200 })
          }
          const status = await store.status()
          // Let the panel explain an empty list when memories exist but are hidden
          // (archived). Deleted items are truly gone, so nothing hides them.
          let hidden = 0
          try {
            const all = await store.all({ includeArchived: true, force: true })
            hidden = all.filter(r => r.status === 'archived').length
          } catch { hidden = 0 }
          sendJson(res, 200, {
            ok: true,
            count: rows.length,
            hidden,
            memories: rows.map(r => ({
              id: r.id, scope: r.scope, content: r.content,
              tags: r.tags || [], importance: r.importance,
              created: r.created, updated: r.updated, expires: r.expires, status: r.status,
            })),
            sync: status,
          })
        } catch (error) {
          sendJson(res, 500, { ok: false, error: String((error && error.message) || error) })
        }
      },
    }))
    // Configuration seat: the sidebar panel reads/writes the memory-repo URL
    // here. dsh-settings only exposes `.volatile()` fields and no shipped client
    // auto-renders a form from Config, so an in-panel form is the reliable way to
    // let an installer point the plugin at *their own* private repo.
    fiber.effect(() => webServer.register({
      kind: 'exact',
      path: '/dsh-aide-memoire/config',
      handler: async (req, res) => {
        if (!guard(req, res)) return
        if (req.method === 'GET') {
          const status = await store.status()
          // Never echo credentials if a URL embeds them; status() already masks.
          return sendJson(res, 200, {
            ok: true,
            config: {
              repoUrl: config.repoUrl || '',
              homeDir: config.homeDir || '',
              repoDir: config.repoDir || '',
              autoSync: config.autoSync !== false,
            },
            status,
          })
        }
        if (req.method === 'POST') {
          let body
          try { body = JSON.parse(await readBody(req)) }
          catch { return sendJson(res, 400, { ok: false, error: 'malformed JSON body' }) }
          const nextUrl = typeof body.repoUrl === 'string' ? body.repoUrl.trim() : null
          if (nextUrl === null) return sendJson(res, 400, { ok: false, error: 'repoUrl must be a string' })
          // Only a real git URL (ssh://, https://, git@host:path) or empty is accepted.
          if (nextUrl && !/^(git@[^\s:]+\:[^\s]+|(https?|ssh|git):\/\/\S+)$/.test(nextUrl)) {
            return sendJson(res, 400, { ok: false, error: 'repoUrl must be a git URL (git@host:path or https://…), or empty' })
          }
          const editor = ctx.get('configEditor')
          const entry = ctx.fiber?.entry
          if (!editor || entry === undefined) {
            return sendJson(res, 503, { ok: false, error: 'Configuration cannot be saved in this profile (no config editor / not a uniquely addressed entry)' })
          }
          try {
            const saved = await editor.edit(entry, current => ({ ...(current || {}), repoUrl: nextUrl }))
            // repoUrl is an ordinary field: Loader restarts the plugin so apply()
            // re-runs store.init() and clones the newly configured repo.
            return sendJson(res, 200, {
              ok: true, repoUrl: (saved && saved.repoUrl) || nextUrl,
              note: 'Saved. The plugin will reload to use the new repository.',
            })
          } catch (error) {
            return sendJson(res, 500, { ok: false, error: `Could not save config: ${String((error && error.message) || error)}` })
          }
        }
        return sendJson(res, 405, { ok: false, error: 'GET or POST only' })
      },
    }))
    fiber.effect(() => webServer.register({
      kind: 'exact',
      path: '/dsh-aide-memoire/health',
      handler: async (req, res) => {
        if (!guard(req, res)) return
        try {
          sendJson(res, 200, { ok: true, ...(await store.collect()) })
        } catch (error) {
          sendJson(res, 500, { ok: false, error: String((error && error.message) || error) })
        }
      },
    }))
    // Single write endpoint shared by all panel mutations. The action is
    // validated against an explicit allowlist; every mutation reuses the exact
    // same store method the model-facing tools call (one operation, two callers).
    fiber.effect(() => webServer.register({
      kind: 'exact',
      path: '/dsh-aide-memoire/write',
      handler: async (req, res) => {
        if (!guard(req, res)) return
        if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: 'POST only' })
        let body = {}
        try {
          body = JSON.parse(await readBody(req))
        } catch {
          return sendJson(res, 400, { ok: false, error: 'malformed JSON body' })
        }
        try {
          let result
          switch (body.action) {
            case 'add': {
              if (!body.content) throw new Error('add requires content')
              result = await store.remember({
                content: body.content, scope: SCOPES.includes(body.scope) ? body.scope : 'synced',
                tags: Array.isArray(body.tags) ? body.tags.slice(0, 12) : [],
                expires: body.expires || null, importance: body.importance ?? 1,
              })
              break
            }
            case 'update': {
              if (!body.id) throw new Error('update requires id')
              // Whitelisted editable fields only; store owns id/status/history.
              const fields = {}
              for (const k of ['content', 'tags', 'scope', 'importance', 'expires']) {
                if (body.fields && Object.prototype.hasOwnProperty.call(body.fields, k)) fields[k] = body.fields[k]
              }
              result = await store.update(body.id, fields)
              break
            }
            case 'archive': result = await store.archive(body.id, { reason: 'panel' }); break
            case 'restore': result = await store.restore(body.id, { reason: 'panel' }); break
            case 'forget': result = await store.forget(body.id, { reason: 'panel' }); break
            case 'sync': result = await store.sync(); break
            default: throw new Error(`unknown action: ${String(body.action)}`)
          }
          // push() reports failure in its return value instead of throwing, so the
          // result has to be forwarded: otherwise the panel renders a successful
          // save for a write that never left this machine.
          const pushed = (autoSync && body.action !== 'sync')
            ? await store.push(`panel: ${body.action}`)
            : null
          sendJson(res, 200, { ok: true, action: body.action, result, pushed })
        } catch (error) {
          // Validation errors are client mistakes (400); storage failures are 500.
          const status = /requires|unknown action|not archived|not found/.test(String(error.message)) ? 400 : 500
          sendJson(res, status, { ok: false, error: String((error && error.message) || error) })
        }
      },
    }))
  }
  const webServer = ctx.get('webServer')
  if (webServer) registerRoutes(webServer, ctx)
  else ctx.inject(['webServer'], (sub) => registerRoutes(sub.webServer, sub))
}

// --- loopback helpers -------------------------------------------------------

function isLoopbackAddress(address) {
  if (typeof address !== 'string' || address.length === 0) return false
  return address === '127.0.0.1' || address === '::1' || address === '::ffff:127.0.0.1' || address.startsWith('127.')
}

function isLocalHostHeader(host) {
  if (typeof host !== 'string' || host.length === 0) return false
  const name = host.split(':')[0].replace(/^\[|\]$/g, '').toLowerCase()
  return name === 'localhost' || name === '127.0.0.1' || name === '::1'
}

/** Read a bounded JSON request body from a loopback write request. */
function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = ''
    req.on('data', (chunk) => {
      data += chunk
      if (data.length > 1e6) req.destroy()
    })
    req.on('end', () => resolve(data))
    req.on('error', reject)
    req.on('aborted', () => reject(new Error('aborted')))
  })
}

function sendJson(res, status, body) {
  const payload = JSON.stringify(body)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(payload),
  })
  res.end(payload)
}

/** Personal memory is local-only data: reject anything not arriving over loopback. */
function guard(req, res) {
  if (!isLoopbackAddress(req.socket && req.socket.remoteAddress)) {
    sendJson(res, 403, { ok: false, error: 'loopback only' })
    return false
  }
  if (!isLocalHostHeader(req.headers.host)) {
    sendJson(res, 403, { ok: false, error: 'unexpected host' })
    return false
  }
  const origin = req.headers.origin
  if (typeof origin === 'string' && origin.length > 0) {
    let originHost = null
    try { originHost = new URL(origin).host } catch { originHost = null }
    if (originHost !== req.headers.host) {
      sendJson(res, 403, { ok: false, error: 'cross-origin request' })
      return false
    }
  }
  return true
}

async function buildCoreMessage(store, config) {
  const lines = await store.core({ max: config.injectionBudget || 500 })
  const out = ['## Memory (dsh-aide-memoire)', MEMORY_RULES]
  if (lines.length) out.push('', 'Known about you:', ...lines)
  return out.join('\n')
}
