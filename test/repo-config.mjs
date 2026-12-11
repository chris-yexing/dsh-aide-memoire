/**
 * Memory-repo configuration test.
 *
 * The plugin must never assume a particular person's repo. Four install shapes:
 *   1. repoUrl points at an existing private repo  -> clone, pull it in, keep syncing
 *   2. repoUrl points at an empty repo             -> clone, first push sets upstream
 *   3. no repoUrl, no repo                         -> local-only, sync says so
 *   4. repoUrl unreachable                         -> start anyway, report the reason
 *
 * Run: node test/repo-config.mjs   (needs git on PATH; skipped otherwise)
 */
import os from 'node:os'
import path from 'node:path'
import { promises as fs } from 'node:fs'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { MemoryStore } from '../src/store.js'

const run = promisify(execFile)
const git = (cwd, ...args) => run('git', ['-C', cwd, ...args], { encoding: 'utf8' })

try {
  await run('git', ['--version'])
} catch {
  console.log('skip - git is not on PATH')
  process.exit(0)
}

const base = await fs.mkdtemp(path.join(os.tmpdir(), 'mem-repo-config-'))
let failed = 0
const check = (label, cond, detail) => {
  if (!cond) failed++
  console.log(`${cond ? 'ok  ' : 'FAIL'} - ${label}${detail ? ` (${detail})` : ''}`)
}
const identify = async (repo) => {
  await git(repo, 'config', 'user.email', 'test@example.invalid')
  await git(repo, 'config', 'user.name', 'test')
}
const quietLog = { info() {}, warn() {}, error() {} }

// ---------------------------------------------------------------- 1. clone existing
const remote = path.join(base, 'remote.git')
const seedHome = path.join(base, 'seed-home')
const seedRepo = path.join(seedHome, 'repo')
await fs.mkdir(seedRepo, { recursive: true })
await run('git', ['init', '--bare', '--initial-branch=main', remote])
await git(seedRepo, 'init', '--initial-branch=main')
await identify(seedRepo)
await fs.writeFile(path.join(seedRepo, 'README.md'), '# data\n', 'utf8')
await git(seedRepo, 'add', 'README.md')
await git(seedRepo, 'commit', '-m', 'init')
await git(seedRepo, 'remote', 'add', 'origin', remote)
await git(seedRepo, 'push', '-u', 'origin', 'main')

const seed = new MemoryStore({ homeDir: seedHome, log: quietLog })
await seed.init()
await seed.remember({ content: '远端已有的记忆', tags: ['克隆'] })
const seeded = await seed.push('seed')
check('seed push ok', seeded.ok === true && seeded.pushed === true, JSON.stringify(seeded))

const cloneHome = path.join(base, 'clone-home')
const cloneRepo = path.join(cloneHome, 'repo')
const clone = new MemoryStore({ homeDir: cloneHome, repoUrl: remote, log: quietLog })
await clone.init()
await identify(cloneRepo)
check('repoUrl is cloned automatically', clone.syncReady === true)
check('existing memories come down with the clone',
  (await clone.all({ force: true })).some(r => r.content === '远端已有的记忆'))
check('status reports ready + masked url',
  (await clone.status()).ready === true && typeof (await clone.status()).repoUrl === 'string')

await clone.remember({ content: '克隆之后本机新增', tags: ['克隆'] })
const clonePush = await clone.push('clone push')
check('clone keeps syncing', clonePush.ok === true && clonePush.pushed === true, JSON.stringify(clonePush))
const remoteShow = await git(remote, 'show', 'main:memories/memories.json')
check('new memory reached the user repo', remoteShow.stdout.includes('克隆之后本机新增'))

// ---------------------------------------------------------------- 2. empty remote
const emptyRemote = path.join(base, 'empty.git')
await run('git', ['init', '--bare', '--initial-branch=main', emptyRemote])
const freshHome = path.join(base, 'fresh-home')
const fresh = new MemoryStore({ homeDir: freshHome, repoUrl: emptyRemote, log: quietLog })
await fresh.init()
await identify(path.join(freshHome, 'repo'))
check('clone of an empty repo still starts ready', fresh.syncReady === true)
await fresh.remember({ content: '空仓库的第一次推送', tags: ['首次'] })
const firstPush = await fresh.push('first push')
check('first push into an empty repo succeeds', firstPush.ok === true && firstPush.pushed === true, JSON.stringify(firstPush))
const heads = await git(emptyRemote, 'ls-tree', '-r', '--name-only', 'main')
check('empty repo remote now holds the store', heads.stdout.includes('memories/memories.json'))

// ---------------------------------------------------------------- 3. local only
const loneHome = path.join(base, 'lone-home')
const lone = new MemoryStore({ homeDir: loneHome, log: quietLog })
await lone.init()
check('no repoUrl and no repo means local-only', lone.syncReady === false)
check('writing still works locally', (await lone.remember({ content: '本地独有的一条', tags: ['本地'] })).action === 'created')
const lonePush = await lone.push('x')
check('push says sync is not configured', lonePush.ok === false && /repoUrl|not configured/i.test(lonePush.error), String(lonePush.error).slice(0, 70))
const loneSync = await lone.sync()
check('sync reports configured:false', loneSync.configured === false && loneSync.pulled.ok === false)
const loneStatus = await lone.status()
check('status reports ready:false without a scary error', loneStatus.ready === false && loneStatus.error === null)

// ---------------------------------------------------------------- 4. bad repoUrl
const badHome = path.join(base, 'bad-home')
const bad = new MemoryStore({ homeDir: badHome, repoUrl: path.join(base, 'does-not-exist.git'), log: quietLog })
await bad.init()
check('unreachable repoUrl does not throw', true)
check('unreachable repoUrl leaves sync off', bad.syncReady === false)
check('the reason is recorded', typeof bad.syncError === 'string' && bad.syncError.length > 0, String(bad.syncError).split('\n')[0].slice(0, 70))
check('memory still works after a failed clone', (await bad.remember({ content: '克隆失败后仍可记录', tags: ['容错'] })).action === 'created')
const badStatus = await bad.status()
check('status surfaces the clone error', badStatus.ready === false && !!badStatus.error)

// credentials must never reach the browser
const masked = new MemoryStore({ homeDir: loneHome })
check('credentials in a remote url are masked',
  masked._maskRemote('https://user:{{PASSWORD_k3m9x2qp}}@example.com/x.git') === 'https://***@example.com/x.git')

// ------------------------------------------------- 5. local-only era, then repoUrl
// The panel journey: install, use with no repoUrl (repo/memories is created), THEN
// configure repoUrl. git clone refuses a non-empty target, so the store must migrate.
const lateHome = path.join(base, 'late-home')
const lateLegacy = new MemoryStore({ homeDir: lateHome, log: quietLog })
await lateLegacy.init()
await lateLegacy.remember({ content: '纯本地时代的旧记忆甲', tags: ['迁移'] })
await lateLegacy.remember({ content: '纯本地时代的旧记忆乙', tags: ['迁移'] })
check('local-only era created a data dir inside repoDir',
  await fs.access(path.join(lateHome, 'repo', 'memories', 'memories.json')).then(() => true, () => false))

// give the remote a commit that also has one memory, so the merge is a real union
await git(remote, 'clone', '--quiet', remote, path.join(base, 'seed-worktree'))
const seedWorktree = path.join(base, 'seed-worktree')
await git(seedWorktree, 'config', 'user.email', 'test@example.invalid')
await git(seedWorktree, 'config', 'user.name', 'test')

const late = new MemoryStore({ homeDir: lateHome, repoUrl: remote, log: quietLog })
await late.init()
const lateRepo = path.join(lateHome, 'repo')
await identify(lateRepo)
check('occupied repoDir is migrated: sync becomes ready', late.syncReady === true, String(late.syncError).slice(0, 70))
check('legacy memories survived the migration',
  (await late.all({ force: true })).some(r => r.content === '纯本地时代的旧记忆甲')
  && (await late.all({ force: true })).some(r => r.content === '纯本地时代的旧记忆乙'))
check('remote memories merged in as well',
  (await late.all({ force: true })).some(r => r.content === '远端已有的记忆'))
const migratePush = await late.push('post-migration push')
check('migrated store keeps syncing', migratePush.ok === true && migratePush.pushed === true, JSON.stringify(migratePush))
const remoteAfter = await git(remote, 'show', 'main:memories/memories.json')
check('legacy memories reached the remote after migration', remoteAfter.stdout.includes('纯本地时代的旧记忆甲'))
check('no migration backup left behind',
  !(await fs.readdir(lateHome)).some(n => n.startsWith('repo.migrate-')))

// ------------------------------------------------- 6. the archive layer syncs too
const hotBefore = await late.all({ force: true })
const toArchive = hotBefore.find(r => r.content === '远端已有的记忆')
await late.archive(toArchive.id, { reason: 'sync test' })
const archivePush = await late.push('archive push')
check('archiving a memory pushes the archive file', archivePush.ok === true, JSON.stringify(archivePush))
const remoteArchive = await git(remote, 'show', 'main:memories/archive.json')
check('archive.json reached the remote', remoteArchive.stdout.includes('远端已有的记忆'))
check('the hot file on the remote no longer holds it',
  !(await git(remote, 'show', 'main:memories/memories.json')).stdout.includes(toArchive.id))
const back = await late.restore(toArchive.id, { reason: 'back' })
check('restore pulls the memory out of the archive layer', back.status === 'active')
await late.push('restore push')
check('the restored memory is back on the remote',
  (await git(remote, 'show', 'main:memories/memories.json')).stdout.includes(toArchive.id))

// ------------------------------------------------- 7. history compaction
const squashHome = path.join(base, 'squash-home')
const squasher = new MemoryStore({ homeDir: squashHome, repoUrl: remote, compactAt: 2, log: quietLog })
await squasher.init()
await identify(path.join(squashHome, 'repo'))
for (let i = 0; i < 4; i++) {
  await squasher.remember({ content: `压平测试 ${i}`, tags: ['压平'] })
  await squasher.push(`p${i}`)
}
const count = Number((await git(remote, 'rev-list', '--count', 'main')).stdout.trim())
check('history is compacted once it passes compactAt', count <= 2, `commits on remote: ${count}`)
const squashData = await git(remote, 'show', 'main:memories/memories.json')
check('compaction keeps every memory', [0, 1, 2, 3].every(i => squashData.stdout.includes(`压平测试 ${i}`)))

await fs.rm(base, { recursive: true, force: true })
console.log(failed ? `\n${failed} check(s) failed` : '\nrepo configuration checks passed')
process.exit(failed ? 1 : 0)
