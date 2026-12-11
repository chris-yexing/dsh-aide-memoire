/** Direct smoke test without node:test runner (no child process spawn). */
import os from 'node:os'
import path from 'node:path'
import { promises as fs } from 'node:fs'
import { MemoryStore, SCOPES } from '../src/store.js'

const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'assist-memory-smoke-'))
const store = new MemoryStore({ homeDir: dir, log: { info() {}, warn() {}, error() {} } })
await store.init()

let pass = 0
function check(cond, label) {
  if (!cond) throw new Error(`FAIL: ${label}`)
  console.log(`ok - ${label}`)
  pass++
}

// Free tags instead of fixed types.
const a = await store.remember({ content: '我对花生过敏', tags: ['健康', '饮食', '花生'], scope: 'local' })
check(a.action === 'created', 'create memory with free tags')
check(a.record.tags.includes('健康') && a.record.tags.includes('花生'), 'tags stored')
check(a.record.expires === null, 'expires defaults to permanent')
const dup = await store.remember({ content: '我对花生过敏', tags: ['医疗'], scope: 'local' })
check(dup.action === 'updated' && dup.record.id === a.record.id, 'duplicate keeps same id')
check(dup.record.tags.includes('医疗'), 'duplicate merges tags')

await store.remember({ content: '公司内网 10.0.0.1', tags: ['工作'], scope: 'local' })
await store.remember({ content: '家里两台路由器', tags: ['物品'], scope: 'synced' })
check((await fs.readdir(store.localDir)).filter(n => n.endsWith('.json')).length === 1, 'local scope is one JSON file')
check((await fs.readdir(store.syncDir)).filter(n => n.endsWith('.json')).length === 1, 'synced scope is one JSON file')
check((await store.all()).length === 3, 'three live records')

// Top-level scope split: recall can filter by scope; dedup never crosses scopes.
check((await store.recall('', { scope: 'local' })).length === 2, 'scope filter local')
check((await store.recall('', { scope: 'synced' })).length === 1, 'scope filter synced')
const priv = await store.remember({ content: '同一条内容', tags: ['x'], scope: 'local' })
const pub = await store.remember({ content: '同一条内容', tags: ['x'], scope: 'synced' })
check(priv.action === 'created' && pub.action === 'created', 'identical content across scopes stays separate')

// Tag filtering requires all tags.
check((await store.recall('', { tags: ['健康'] })).length === 1, 'tag filter single')
check((await store.recall('', { tags: ['健康', '花生'] })).length === 1, 'tag filter multiple (all must match)')
check((await store.recall('', { tags: ['健康', '不存在'] })).length === 0, 'tag filter all-must-match')

// REAL delete: no tombstone, file count stays one.
const before = (await store.all()).length
await store.forget(a.record.id)
check((await store.all()).length === before - 1, 'forget removes the record')
check(!(await store.get(a.record.id)), 'forgotten id not retrievable (real delete)')
const localData = JSON.parse(await fs.readFile(path.join(store.localDir, 'memories.json'), 'utf8'))
check(!localData.items.some(r => r.id === a.record.id), 'deleted item absent from disk')

// Importance>=2 is auto-injected; default 1 is not.
await store.remember({ content: '普通记忆', tags: ['普通'], scope: 'synced' })
check(!store.coreSync().some(l => l.includes('普通记忆')), 'importance 1 not injected')
await store.remember({ content: '常驻事实', tags: ['核心'], scope: 'synced', importance: 2 })
check(store.coreSync().some(l => l.includes('常驻事实')), 'importance 2 injected')
check(store.coreSync().some(l => l.includes('核心')), 'injected line shows tags')

// Expiry: default permanent, explicit expired flagged.
await store.remember({ content: '旧快递', tags: ['临时'], expires: '2000-01-01T00:00:00.000Z' })
check((await store.collect()).issues.some(i => i.kind === 'expired'), 'expired memory flagged')

// Archive: hidden from view, kept in file, restorable.
const toArchive = await store.remember({ content: '归档测试', tags: ['测试'] })
await store.archive(toArchive.record.id, { reason: 'test' })
check(!(await store.all()).some(r => r.id === toArchive.record.id), 'archived hidden from view')
check((await store.all({ includeArchived: true })).some(r => r.id === toArchive.record.id), 'archived kept in file')
check((await store.get(toArchive.record.id)).status === 'archived', 'archived retrievable')
const restored = await store.restore(toArchive.record.id)
check(restored.status === 'active' && restored.archivedAt === undefined, 'restore clears archive metadata')
let restoreFailed = false
try { await store.restore(toArchive.record.id) } catch { restoreFailed = true }
check(restoreFailed, 'restoring non-archived rejected')

// 0.1.3 cold/hot layers: the archive lives in its own file, the hot file stays clean.
const toCold = await store.remember({ content: '冷数据测试', tags: ['冷'] })
await store.archive(toCold.record.id, { reason: 'layer test' })
const hotRaw = JSON.parse(await fs.readFile(path.join(dir, 'repo', 'memories', 'memories.json'), 'utf8'))
check(!hotRaw.items.some(r => r.id === toCold.record.id), 'archived item removed from the hot file')
check(!hotRaw.items.some(r => r.status === 'archived'), 'hot file has no inline archived items')
const coldRaw = JSON.parse(await fs.readFile(path.join(dir, 'repo', 'memories', 'archive.json'), 'utf8'))
check(coldRaw.items.some(r => r.id === toCold.record.id && r.status === 'archived'), 'archived item lives in archive.json')

// Option A fallback: recall still finds the archived memory, flagged cold.
const coldHit = (await store.recall('冷数据测试'))[0]
check(coldHit && coldHit._cold === true, 'recall falls back to the archive layer (cold flag)')
const activeHit = (await store.recall('路由器'))[0]
check(activeHit && activeHit._cold !== true, 'active hits are ranked before cold ones')

// One-time migration: inline archived items from <=0.1.2 move into the archive layer.
const legacyHome = await fs.mkdtemp(path.join(os.tmpdir(), 'assist-memory-legacy-'))
await fs.mkdir(path.join(legacyHome, 'repo', 'memories'), { recursive: true })
await fs.writeFile(path.join(legacyHome, 'repo', 'memories', 'memories.json'), JSON.stringify({
  items: [coldRaw.items[0]],
}), 'utf8')
const legacyStore = new MemoryStore({ homeDir: legacyHome, log: { info() {}, warn() {}, error() {} } })
await legacyStore.init()
const legacyHot = JSON.parse(await fs.readFile(path.join(legacyHome, 'repo', 'memories', 'memories.json'), 'utf8'))
check(!legacyHot.items.some(r => r.id === toCold.record.id), 'migration removes inline archived items from the hot file')
const legacyCold = JSON.parse(await fs.readFile(path.join(legacyHome, 'repo', 'memories', 'archive.json'), 'utf8'))
check(legacyCold.items.some(r => r.id === toCold.record.id), 'migration writes the archive layer')
check((await legacyStore.all({ force: true })).every(r => r.status !== 'archived'), 'default view still hides archived after migration')

// Revision in place: same id, tags editable, scope change moves file.
const toEdit = await store.remember({ content: '原始内容', tags: ['旧'], scope: 'synced', importance: 1 })
const edited = await store.update(toEdit.record.id, { content: '修订后', tags: ['新'], importance: 2 })
check(edited.record.id === toEdit.record.id, 'update keeps same id')
check(edited.record.tags.includes('新') && !edited.record.tags.includes('旧'), 'update can replace tags')
check((await store.recall('修订后'))[0].id === toEdit.record.id, 'revised record is live')
const moved = await store.update(toEdit.record.id, { scope: 'local' })
check(moved.record.scope === 'local', 'update can change scope')
const localAfter = JSON.parse(await fs.readFile(path.join(store.localDir, 'memories.json'), 'utf8'))
const syncedAfter = JSON.parse(await fs.readFile(path.join(store.syncDir, 'memories.json'), 'utf8'))
check(localAfter.items.some(r => r.id === edited.record.id) && !syncedAfter.items.some(r => r.id === edited.record.id), 'scope change moves item between files')

// Legacy data compatibility: an old event file with `type` is read as a tag.
await fs.writeFile(path.join(store.localDir, 'm20260101000000-legacy.json'), JSON.stringify({
  id: 'legacy-1', type: 'health', scope: 'local', content: '旧模型记录', status: 'active',
}), 'utf8')
// Old per-memory files are ignored; legacy memories.json records with type are folded.
const legacyFile = path.join(store.localDir, 'memories.json')
const legacyData = JSON.parse(await fs.readFile(legacyFile, 'utf8'))
legacyData.items.push({ id: 'legacy-2', type: 'finance', scope: 'local', content: '旧财务', status: 'active' })
await fs.writeFile(legacyFile, JSON.stringify(legacyData), 'utf8')
const withLegacy = await store.all({ force: true })
check(!withLegacy.some(r => r.id === 'legacy-1'), 'legacy per-memory files ignored')
const legacy2 = withLegacy.find(r => r.id === 'legacy-2')
check(legacy2 && legacy2.tags.includes('财务') && legacy2.type === undefined, 'legacy type folded into tag')

check(SCOPES.length === 2, 'exactly two scopes')
console.log(`\n${pass} checks passed`)
