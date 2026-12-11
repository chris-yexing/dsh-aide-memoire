/**
 * Memory store for dsh-aide-memoire.
 *
 * Storage model:
 *  - Two scopes, each ONE file:
 *      <repoDir>/memories/memories.json   (scope=synced, in Git, all devices)
 *      <homeDir>/local/memories.json      (scope=local, never leaves this device)
 *  - A mutation reads the file, edits the array, atomically writes it back.
 *    No per-memory files, no history versions: the store does not grow with
 *    revisions or deletes.
 *  - Delete is REAL (item removed, no tombstone). Revise is in place (same id).
 *    Archive is the only reversible hide (status: archived).
 *  - Classification is by FREE TAGS, not a fixed type enum. `scope` is the
 *    top-level local/synced split. Memories with importance >= 2 are injected
 *    into the prompt; expires defaults to null (permanent).
 *  - Sync conflict: last writer wins, local (current device) is the last writer.
 */

import { promises as fs } from 'node:fs'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import crypto from 'node:crypto'

const execFileAsync = promisify(execFile)

/** Only two top-level categories: local vs synced. */
export const SCOPES = ['local', 'synced']
export const STATUSES = ['active', 'archived']

/** Legacy fixed types are mapped to tags when old records are read. */
const LEGACY_TYPE_TAGS = {
  profile: '画像', health: '健康', finance: '财务',
  asset: '物品', schedule: '日程', event: '事件',
}

const DATA_FILE = 'memories.json'

function shortId(now = new Date()) {
  const ts = now.toISOString().replace(/[-:.TZ]/g, '').slice(0, 14)
  const rand = crypto.randomBytes(3).toString('hex')
  return `m${ts}-${rand}`
}

function safeDeviceId() {
  return process.env.HOSTNAME || process.env.COMPUTERNAME || 'unknown-device'
}

function emptyData() {
  return { items: [] }
}

/**
 * Normalise a stored record: fold a legacy `type` into tags and drop the field.
 * This lets existing `m<ts>-<rand>.json` data and old memories.json records keep
 * working after the model change, without any migration step.
 */
function normalise(rec, scope) {
  if (!rec || !rec.id) return null
  const tags = Array.isArray(rec.tags) ? [...rec.tags] : []
  if (rec.type && LEGACY_TYPE_TAGS[rec.type] && !tags.includes(LEGACY_TYPE_TAGS[rec.type])) {
    tags.push(LEGACY_TYPE_TAGS[rec.type])
  }
  const out = { ...rec }
  delete out.type
  delete out.supersedes
  delete out.seq
  delete out.status_deleted_legacy
  out.scope = scope
  out.tags = tags
  out.importance = rec.importance == null ? 1 : Math.max(0, Math.min(3, Number(rec.importance) || 0))
  out.expires = rec.expires ?? null
  out.status = rec.status === 'deleted' ? 'active' : (rec.status === 'archived' ? 'archived' : 'active')
  // A record deleted under the old soft-delete model is revived on read.
  // New deletes are real removes, so nothing is lost by this legacy mapping.
  if (rec.status === 'deleted') {
    delete out.deletedAt
    delete out.deleteReason
  }
  return out
}

export class MemoryStore {
  constructor(opts) {
    this.homeDir = path.resolve(opts.homeDir)
    this.repoDir = path.resolve(opts.repoDir || path.join(this.homeDir, 'repo'))
    // Optional Git URL of *the user's own* private memory repo. Nothing about a
    // particular person's repo is baked into this package: whoever installs the
    // plugin points it at their own repo, or leaves it empty and runs local-only.
    this.repoUrl = String(opts.repoUrl || '').trim()
    this.syncDir = path.join(this.repoDir, 'memories')
    this.localDir = path.join(this.homeDir, 'local')
    this.stateFile = path.join(this.homeDir, 'state.json')
    this.log = opts.log || console
    this.syncReady = false
    this.syncError = null
    this._cache = null
    this._view = null
  }

  async init() {
    // Run before creating repoDir/memories: `git clone` refuses a non-empty target.
    await this._ensureRepo()
    await fs.mkdir(this.syncDir, { recursive: true })
    await fs.mkdir(this.localDir, { recursive: true })
    try { await fs.access(this.stateFile) } catch { await fs.writeFile(this.stateFile, '{}', 'utf8') }
    for (const scope of SCOPES) {
      const file = this._fileFor(scope)
      try { await fs.access(file) } catch { await this._writeFile(scope, emptyData()) }
    }
    await this.all()
  }

  _fileFor(scope) {
    return path.join(scope === 'local' ? this.localDir : this.syncDir, DATA_FILE)
  }

  async _readFile(scope) {
    try {
      const raw = await fs.readFile(this._fileFor(scope), 'utf8')
      const data = JSON.parse(raw.replace(/^\uFEFF/, ''))
      if (!data || !Array.isArray(data.items)) return emptyData()
      return { items: data.items.map(r => normalise(r, scope)).filter(Boolean) }
    } catch {
      return emptyData()
    }
  }

  async _writeFile(scope, data) {
    const file = this._fileFor(scope)
    const tmp = `${file}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`
    await fs.writeFile(tmp, JSON.stringify(data, null, 2) + '\n', 'utf8')
    await fs.rename(tmp, file)
    this._cache = null
    this._view = null
    await this.all()
  }

  async _mutate(scope, fn) {
    const data = await this._readFile(scope)
    const result = fn(data.items)
    await this._writeFile(scope, data)
    return result
  }

  async all({ includeArchived = false, force = false } = {}) {
    if (this._cache && !includeArchived && !force) return this._cache
    const view = []
    for (const scope of SCOPES) {
      for (const rec of (await this._readFile(scope)).items) {
        if (!includeArchived && rec.status === 'archived') continue
        view.push(rec)
      }
    }
    if (!includeArchived) {
      this._cache = view
      this._view = view
    }
    return view
  }

  async get(id) {
    for (const scope of SCOPES) {
      const found = (await this._readFile(scope)).items.find(r => r.id === id)
      if (found) return found
    }
    return null
  }

  /**
   * Duplicate = exact content match, or high token overlap, within the SAME
   * scope. Scope is part of the key so private facts never merge into synced.
   */
  async findDuplicate(content, tags, scope) {
    const norm = s => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ')
    const target = norm(content)
    const tokens = new Set(target.split(/[\s，。！？,!?]+/).filter(Boolean))
    let best = null
    let bestScore = 0
    for (const rec of await this.all()) {
      if (rec.status !== 'active') continue
      if (scope && rec.scope !== scope) continue
      const text = norm(rec.content)
      if (text === target) return { record: rec, exact: true }
      const t2 = new Set(text.split(/[\s，。！？,!?]+/).filter(Boolean))
      const overlap = [...tokens].filter(t => t2.has(t)).length
      const score = overlap / Math.max(1, Math.min(tokens.size, t2.size))
      if (score > bestScore) { bestScore = score; best = rec }
    }
    return bestScore >= 0.8 ? { record: best, exact: false } : null
  }

  async remember({ content, scope = 'synced', tags = [], expires = null, importance = 1, source = null }) {
    if (!SCOPES.includes(scope)) throw new Error(`invalid scope: ${scope}`)
    if (!content || !String(content).trim()) throw new Error('content must not be empty')
    const cleanTags = Array.isArray(tags) ? tags.slice(0, 12).map(t => String(t).trim()).filter(Boolean) : []

    const dup = await this.findDuplicate(content, cleanTags, scope)
    const now = new Date()
    const device = source || safeDeviceId()

    if (dup) {
      const base = dup.record
      const confirmed = new Set(base.confirmedBy || [])
      confirmed.add(device)
      const mergedTags = [...new Set([...(base.tags || []), ...cleanTags])]
      const updated = await this._mutate(base.scope, items => {
        const rec = items.find(r => r.id === base.id)
        if (!rec) return null
        rec.content = String(content).trim()
        rec.tags = mergedTags
        rec.confirmedBy = [...confirmed]
        rec.updated = now.toISOString()
        return rec
      })
      return { action: 'updated', record: updated, previousId: base.id }
    }

    const rec = {
      id: shortId(now),
      scope,
      content: String(content).trim(),
      tags: cleanTags,
      importance: Math.max(0, Math.min(3, Number(importance) || 0)),
      created: now.toISOString(),
      updated: now.toISOString(),
      expires: expires || null,
      status: 'active',
      source: device,
      confirmedBy: [device],
    }
    await this._mutate(scope, items => { items.push(rec); return rec })
    return { action: 'created', record: rec }
  }

  /** Revise in place: same id, no new version file. */
  async update(id, fields = {}) {
    const base = await this.get(id)
    if (!base) throw new Error(`memory not found: ${id}`)
    const next = { ...base }
    if (fields.content !== undefined) {
      if (!String(fields.content).trim()) throw new Error('content must not be empty')
      next.content = String(fields.content).trim()
    }
    if (fields.tags !== undefined) {
      next.tags = Array.isArray(fields.tags) ? fields.tags.slice(0, 12).map(t => String(t).trim()).filter(Boolean) : []
    }
    if (fields.scope !== undefined) {
      if (!SCOPES.includes(fields.scope)) throw new Error(`invalid scope: ${fields.scope}`)
      next.scope = fields.scope
    }
    if (fields.importance !== undefined) next.importance = Math.max(0, Math.min(3, Number(fields.importance) || 0))
    if (fields.expires !== undefined) next.expires = fields.expires || null
    next.updated = new Date().toISOString()
    next.revisedBy = safeDeviceId()

    if (base.scope !== next.scope) {
      await this._mutate(base.scope, items => {
        const i = items.findIndex(r => r.id === id)
        if (i >= 0) items.splice(i, 1)
      })
    }
    await this._mutate(next.scope, items => {
      const i = items.findIndex(r => r.id === id)
      if (i >= 0) items[i] = next
      else items.push(next)
    })
    return { action: 'revised', record: next, previousId: base.id }
  }

  /** REAL delete: remove from its file. Not recoverable. */
  async forget(id, { reason = '' } = {}) {
    const rec = await this.get(id)
    if (!rec) throw new Error(`memory not found: ${id}`)
    await this._mutate(rec.scope, items => {
      const i = items.findIndex(r => r.id === id)
      if (i >= 0) items.splice(i, 1)
    })
    return { id, status: 'deleted', deletedAt: new Date().toISOString(), deleteReason: reason }
  }

  async archive(id, { reason = '' } = {}) {
    const rec = await this.get(id)
    if (!rec) throw new Error(`memory not found: ${id}`)
    return this._mutate(rec.scope, items => {
      const item = items.find(r => r.id === id)
      if (!item) return null
      item.status = 'archived'
      item.archivedAt = new Date().toISOString()
      item.archiveReason = reason
      return item
    })
  }

  async restore(id, { reason = '' } = {}) {
    const rec = await this.get(id)
    if (!rec) throw new Error(`memory not found: ${id}`)
    if (rec.status !== 'archived') throw new Error(`memory ${id} is not archived (status: ${rec.status})`)
    return this._mutate(rec.scope, items => {
      const item = items.find(r => r.id === id)
      if (!item) return null
      item.status = 'active'
      item.restoredAt = new Date().toISOString()
      item.restoreReason = reason
      delete item.archivedAt
      delete item.archiveReason
      return item
    })
  }

  /** Literal search across content/tags. `tags` requires all named tags. */
  async recall(query = '', { tags = [], limit = 10, scope = null } = {}) {
    const q = String(query || '').trim().toLowerCase()
    const qTokens = q.split(/[\s，。！？,!?]+/).filter(Boolean)
    let rows = (await this.all({ force: true })).filter(r => {
      if (scope && r.scope !== scope) return false
      if (tags.length && !tags.every(t => (r.tags || []).includes(t))) return false
      if (!q) return true
      const hay = `${r.content} ${(r.tags || []).join(' ')}`.toLowerCase()
      return qTokens.every(t => hay.includes(t))
    })
    rows.sort((a, b) => {
      const ia = (b.importance || 1) - (a.importance || 1)
      if (ia) return ia
      return (b.updated || '').localeCompare(a.updated || '')
    })
    return rows.slice(0, Math.max(1, Math.min(50, limit)))
  }

  async core({ max = 500 } = {}) {
    if (!this._view) await this.all()
    return this._coreLines(max)
  }

  coreSync({ max = 500 } = {}) {
    return this._coreLines(max)
  }

  /** Auto-inject memories with importance >= 2 that are not expired. */
  _coreLines(max) {
    const now = Date.now()
    const rows = (this._view || []).filter(r =>
      r.status === 'active'
      && (r.importance || 0) >= 2
      && !(r.expires && new Date(r.expires).getTime() < now)
    )
    rows.sort((a, b) => (b.importance || 0) - (a.importance || 0))
    const lines = []
    let used = 0
    for (const r of rows) {
      const label = (r.tags || []).length ? `[${r.tags.slice(0, 3).join('/')}]` : ''
      const line = `- ${label ? label + ' ' : ''}${r.content}`
      if (used + line.length > max) break
      lines.push(line)
      used += line.length
    }
    return lines
  }

  _collectIssues(rows, now = Date.now()) {
    const issues = []
    for (const r of rows) {
      if (r.expires && new Date(r.expires).getTime() < now) {
        issues.push({ kind: 'expired', id: r.id, content: r.content, expires: r.expires })
      }
    }
    // Crude duplicate detection by identical tag sets.
    const seen = new Map()
    for (const r of rows) {
      const key = (r.tags || []).slice().sort().join(',')
      if (seen.has(key)) issues.push({ kind: 'possible-duplicate', id: r.id, of: seen.get(key), content: r.content })
      else seen.set(key, r.id)
    }
    return issues
  }

  async collect() {
    const rows = await this.all({ force: true })
    return { count: rows.length, issues: this._collectIssues(rows) }
  }

  collectSync() {
    const rows = this._view || []
    return { count: rows.length, issues: this._collectIssues(rows) }
  }

  // ---- Git sync -----------------------------------------------------------

  /** Run git in an arbitrary directory (needed for clone, before repoDir exists). */
  async _gitAt(cwd, args, { allowFail = false } = {}) {
    try {
      const { stdout } = await execFileAsync('git', ['-C', cwd, ...args], {
        encoding: 'utf8', maxBuffer: 8 * 1024 * 1024, env: process.env,
        timeout: 30_000,  // clone/ls-remote/push hit the network; never hang the agent's startup
      })
      return stdout.trim()
    } catch (err) {
      if (allowFail) return ''
      throw err
    }
  }

  async _git(args, opts) {
    return this._gitAt(this.repoDir, args, opts)
  }

  /**
   * Make repoDir a usable work tree without requiring a manual clone:
   *  - already a repo -> adopt it (its own `origin` decides where it syncs);
   *  - `repoUrl` configured, nothing there -> clone it;
   *  - `repoUrl` configured, repoDir occupied WITHOUT .git (a local-only era
   *    created repo/memories before the URL was set) -> move it aside, clone,
   *    merge the legacy memories back into the clone, push them up;
   *  - no repoUrl and no repo -> local-only: sync reports itself unavailable
   *    instead of failing on every write.
   * A failed clone must not stop the agent from starting, so the reason is kept in
   * `syncError` and reported through status()/sync() rather than thrown.
   */
  async _ensureRepo() {
    const hasGit = await fs.access(path.join(this.repoDir, '.git')).then(() => true, () => false)
    if (hasGit) {
      this.syncReady = true
      await this._ensureUpstream()
      return
    }
    if (!this.repoUrl) {
      this.syncReady = false
      return
    }
    // Does repoDir already hold data? An empty directory is fine for clone;
    // a populated one (left by an earlier local-only run) is not.
    const entries = await fs.readdir(this.repoDir).then(e => e, () => null)
    if (entries === null || entries.length === 0) {
      try {
        await fs.mkdir(path.dirname(this.repoDir), { recursive: true })
        await this._gitAt(path.dirname(this.repoDir), ['clone', '--quiet', this.repoUrl, this.repoDir])
        this.syncReady = true
        await this._ensureUpstream()
        this.log.info?.(`[dsh-aide-memoire] cloned the configured memory repo into ${this.repoDir}`)
      } catch (err) {
        this.syncReady = false
        this.syncError = this._friendlyGitError(err, 'clone the configured repoUrl')
        this.log.warn?.(`[dsh-aide-memoire] could not ${this.syncError}`)
      }
      return
    }
    // Occupied without .git: migrate. Rename the old dir aside, clone, merge
    // legacy synced memories into the clone, push, then drop the backup. On
    // any failure the original directory is restored untouched.
    const backup = `${this.repoDir}.migrate-${Date.now()}`
    try {
      await fs.mkdir(path.dirname(this.repoDir), { recursive: true })
      await fs.rename(this.repoDir, backup)
      await this._gitAt(path.dirname(this.repoDir), ['clone', '--quiet', this.repoUrl, this.repoDir])
      this.syncReady = true
      await this._ensureUpstream()
      const legacyFile = path.join(backup, 'memories', DATA_FILE)
      const legacy = await fs.readFile(legacyFile, 'utf8')
        .then(raw => JSON.parse(raw.replace(/^\uFEFF/, '')), () => null)
      if (legacy && Array.isArray(legacy.items) && legacy.items.length) {
        await fs.mkdir(this.syncDir, { recursive: true })
        const remote = await this._readFile('synced')
        const byId = new Map(remote.items.map(r => [r.id, r]))
        for (const item of legacy.items.map(r => normalise(r, 'synced')).filter(Boolean)) {
          // The clone is the authoritative current state; legacy items only add.
          if (!byId.has(item.id)) byId.set(item.id, item)
        }
        await this._writeFile('synced', { items: [...byId.values()] })
        const pushed = await this.push('chore: migrate local-only memories into the memory repo')
        if (!pushed.ok) this.log.warn?.(`[dsh-aide-memoire] migrated memories saved locally but not pushed: ${pushed.error}`)
      }
      await fs.rm(backup, { recursive: true, force: true })
      this.log.info?.(`[dsh-aide-memoire] adopted pre-existing local memories: cloned ${this.repoUrl} into ${this.repoDir}`)
    } catch (err) {
      // Put the user's original data back exactly as it was.
      await fs.rm(this.repoDir, { recursive: true, force: true }).catch(() => {})
      await fs.rename(backup, this.repoDir).catch(() => {})
      this.syncReady = false
      this.syncError = this._friendlyGitError(err, 'clone into the occupied repo directory')
      this.log.warn?.(`[dsh-aide-memoire] could not ${this.syncError}`)
    }
  }

  /** Turn git's terse failures into a message the user can act on. */
  _friendlyGitError(err, action) {
    const raw = err && err.stderr ? String(err.stderr).trim() : String((err && err.message) || err)
    if (err && (err.code === 'ENOENT' || /spawn.*ENOENT/.test(raw))) {
      return `git 未安装或不在 PATH 上,无法${action}:请先安装 Git(https://git-scm.com)后重试`
    }
    if (/authentication|could not read Username|403|Permission denied/i.test(raw)) {
      return `仓库鉴权失败(私有仓库需要先让本机 git 登录,例如 git-credential-manager 或 gh auth login):${raw}`
    }
    return raw
  }

  /**
   * A clone of a non-empty remote already tracks origin/<branch>. A clone of an
   * *empty* remote has no branch to track, and the first `git push` would then die
   * with "The current branch has no upstream branch".
   */
  async _ensureUpstream() {
    const upstream = await this._git(['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}'], { allowFail: true })
    if (upstream) return
    const branch = await this._git(['rev-parse', '--abbrev-ref', 'HEAD'], { allowFail: true })
    if (!branch || branch === 'HEAD') return
    const heads = await this._git(['ls-remote', '--heads', 'origin', branch], { allowFail: true })
    if (heads) await this._git(['branch', '--set-upstream-to', `origin/${branch}`, branch], { allowFail: true })
  }

  /** Why sync is unavailable, in words the user can act on. */
  syncUnavailableReason() { return this._syncUnavailable() }

  _syncUnavailable() {
    return this.syncError
      || `memory repo not configured: set repoUrl in the plugin config (or clone your own repo into ${this.repoDir})`
  }

  /** origin URLs may embed credentials; the panel is rendered in a browser. */
  _maskRemote(url) {
    return url ? String(url).replace(/\/\/[^/@]+@/, '//***@') : url
  }

  async pull() {
    if (!this.syncReady) return { ok: false, error: this._syncUnavailable() }
    try {
      const local = await this._readFile('synced')
      let out
      try {
        out = await this._git(['pull', '--ff-only', '--quiet'])
      } catch {
        // Two different cases used to collapse into one silent success: a diverged
        // branch (normal - keep the local copy, last writer wins) and an
        // unreachable or unauthorised remote. Fetch without allowFail so the second
        // one surfaces to the caller instead of pretending the pull worked.
        await this._git(['fetch', '--quiet'])
        await this._git(['reset', '--hard', 'HEAD', '--quiet'], { allowFail: true })
        await this._writeFile('synced', local)
        out = 'local state kept (last writer wins)'
      }
      this._cache = null
      this._view = null
      await this.all({ force: true })
      return { ok: true, output: out }
    } catch (err) {
      const detail = err && err.stderr ? String(err.stderr).trim() : String((err && err.message) || err)
      return { ok: false, error: detail }
    }
  }

  async push(message = 'chore: update assist memory') {
    if (!this.syncReady) return { ok: false, error: this._syncUnavailable() }
    try {
      // The store file lives under syncDir (repoDir/memories by default), not at
      // the repo root. Staging the bare file name made every push die with
      // "pathspec 'memories.json' did not match any files" - and because the
      // caller only got a returned error object, synced memories silently piled
      // up locally. Stage the real path, and scope the dirty check to it so an
      // unrelated file in the data repo cannot produce an empty commit.
      const relPath = path.relative(this.repoDir, this._fileFor('synced')).split(path.sep).join('/')
      await this._git(['add', '--', relPath])
      const status = await this._git(['status', '--porcelain', '--', relPath])
      if (status) {
        await this._git(['commit', '-m', message, '--', relPath])
      } else {
        // Nothing staged. An earlier push may still have failed *after* committing,
        // which used to make every later "sync" report success and strand the commit
        // locally forever. Ask git whether this branch is ahead of its upstream and
        // retry the push if so; '' means no upstream, i.e. nothing to retry here.
        const ahead = await this._git(['rev-list', '--count', '@{u}..HEAD'], { allowFail: true })
        if (!ahead || Number(ahead) === 0) return { ok: true, pushed: false, reason: 'no changes' }
      }
      try {
        await this._git(['push', '--quiet'])
      } catch (err) {
        // A clone of an *empty* remote has no branch to track, so the first push
        // fails with "The current branch has no upstream branch". Set it here
        // rather than making the user run git by hand.
        const detail = String((err && err.stderr) || (err && err.message) || err)
        if (!/no upstream|set-upstream/i.test(detail)) throw err
        await this._git(['push', '--quiet', '--set-upstream', 'origin', 'HEAD'])
      }
      return { ok: true, pushed: true }
    } catch (err) {
      // execFile puts git's own message in stderr; that text is the only part a
      // user can act on ("rejected", "authentication failed", ...).
      const detail = err && err.stderr ? String(err.stderr).trim() : String((err && err.message) || err)
      return { ok: false, error: detail }
    }
  }

  async sync() {
    if (!this.syncReady) {
      const error = this._syncUnavailable()
      return { configured: false, pulled: { ok: false, error }, pushed: { ok: false, error } }
    }
    return { configured: true, pulled: await this.pull(), pushed: await this.push() }
  }

  async status() {
    let branch = null, lastCommit = null, remote = null
    try { branch = await this._git(['rev-parse', '--abbrev-ref', 'HEAD'], { allowFail: true }) } catch {}
    try { lastCommit = await this._git(['log', '-1', '--format=%h %s'], { allowFail: true }) } catch {}
    try { remote = await this._git(['remote', 'get-url', 'origin'], { allowFail: true }) } catch {}
    return {
      homeDir: this.homeDir,
      repoDir: this.repoDir,
      branch,
      lastCommit,
      remote: this._maskRemote(remote) || null,
      // Whether Git sync is usable at all: false = local-only install, or the
      // configured repoUrl could not be cloned (see `error`).
      ready: !!this.syncReady,
      repoUrl: this.repoUrl ? this._maskRemote(this.repoUrl) : null,
      error: this.syncError || null,
      count: (await this.all()).length,
    }
  }
}
