/**
 * Push path regression test (A1).
 *
 * Builds a throwaway home dir, a git repo and a local bare "remote", writes
 * memories through MemoryStore, pushes, and asserts the bytes really landed in
 * the remote. Before the fix, `push()` staged the bare file name `memories.json`
 * while the store lives at `memories/memories.json`, so every push died on a
 * pathspec error and synced memories piled up locally without a single warning.
 *
 * Run: node test/sync-push.mjs   (needs git on PATH; skipped otherwise)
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

const base = await fs.mkdtemp(path.join(os.tmpdir(), 'mem-push-'))
const remote = path.join(base, 'remote.git')
const home = path.join(base, 'home')
const repo = path.join(home, 'repo')

let failed = 0
const check = (label, cond, detail) => {
  if (!cond) failed++
  console.log(`${cond ? 'ok  ' : 'FAIL'} - ${label}${detail ? ` (${detail})` : ''}`)
}

await fs.mkdir(repo, { recursive: true })
await run('git', ['init', '--bare', '--initial-branch=main', remote])
await git(repo, 'init', '--initial-branch=main')
await git(repo, 'config', 'user.email', 'test@example.invalid')
await git(repo, 'config', 'user.name', 'test')
await fs.writeFile(path.join(repo, 'README.md'), '# data repo\n', 'utf8')
await git(repo, 'add', 'README.md')
await git(repo, 'commit', '-m', 'init')
await git(repo, 'remote', 'add', 'origin', remote)
await git(repo, 'push', '-u', 'origin', 'main')

const store = new MemoryStore({ homeDir: home, log: { info() {}, warn() {}, error() {} } })
await store.init()

const rec = await store.remember({ content: '推送链路端到端验证', tags: ['测试'], importance: 1 })
check('memory created', rec.action === 'created', rec.record.id)

const first = await store.push('test: first push')
check('push ok', first.ok === true, JSON.stringify(first))
check('push reports pushed:true', first.pushed === true, String(first.pushed))

const show = await git(remote, 'show', 'main:memories/memories.json')
check('remote has memories/memories.json', show.stdout.includes('推送链路端到端验证'))

const log = await git(remote, 'log', '--format=%s', '-2')
check('remote got the commit message', log.stdout.includes('test: first push'))

const dup = await store.remember({ content: '推送链路端到端验证', tags: ['合并'] })
check('duplicate merged instead of created', dup.action === 'updated', dup.action)
const second = await store.push('test: merged push')
check('push after merge ok', second.ok === true && second.pushed === true, JSON.stringify(second))
const show2 = await git(remote, 'show', 'main:memories/memories.json')
check('merged tags reached the remote', show2.stdout.includes('合并'))

const third = await store.push('test: noop')
check('noop push is ok + pushed:false', third.ok === true && third.pushed === false, JSON.stringify(third))

// No local change means the remote is never contacted, so a broken remote is
// invisible here - that is correct, not a swallowed error.
const quiet = await store.push('test: quiet')
check('quiet push stays ok + pushed:false', quiet.ok === true && quiet.pushed === false, JSON.stringify(quiet))

await git(repo, 'remote', 'set-url', 'origin', path.join(base, 'missing.git'))
await store.remember({ content: '远端故障期间写入的一条', tags: ['测试'] })
const broken = await store.push('test: broken remote')
check('broken remote returns ok:false', broken.ok === false)
check('broken remote carries a reason', typeof broken.error === 'string' && broken.error.length > 0,
  String(broken.error).split('\n')[0].slice(0, 80))

const synced = await store.sync()
check('sync reports a failed pull', synced.pulled.ok === false, JSON.stringify(synced.pulled).slice(0, 90))
check('sync reports a failed push', synced.pushed.ok === false)
check('local store intact after failures', (await store.all({ force: true })).some(r => r.content === '远端故障期间写入的一条'))

await fs.rm(base, { recursive: true, force: true })
console.log(failed ? `\n${failed} check(s) failed` : '\npush sync checks passed')
process.exit(failed ? 1 : 0)
