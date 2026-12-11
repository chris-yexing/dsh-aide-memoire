/**
 * Host-side sync reporting test (A2 + A3).
 *
 * Drives the real apply() with a mock host, a throwaway git repo and a local bare
 * remote, and asserts:
 *   - a panel write forwards push()'s result instead of claiming success;
 *   - a broken remote turns into pushed.ok === false with a reason;
 *   - merging into an existing memory (action 'updated') still pushes (A2);
 *   - memory_sync reports both legs honestly.
 *
 * Run: node --import ./test/register.mjs test/sync-routes.mjs
 * (the flag maps @deepseek-ai/dsh-tools to the local mock; needs git on PATH)
 */
import os from 'node:os'
import path from 'node:path'
import { promises as fs } from 'node:fs'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { apply } from '../index.js'

const run = promisify(execFile)
const git = (cwd, ...args) => run('git', ['-C', cwd, ...args], { encoding: 'utf8' })

try {
  await run('git', ['--version'])
} catch {
  console.log('skip - git is not on PATH')
  process.exit(0)
}

const base = await fs.mkdtemp(path.join(os.tmpdir(), 'mem-sync-routes-'))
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
await fs.writeFile(path.join(repo, 'README.md'), '# data\n', 'utf8')
await git(repo, 'add', 'README.md')
await git(repo, 'commit', '-m', 'init')
await git(repo, 'remote', 'add', 'origin', remote)
await git(repo, 'push', '-u', 'origin', 'main')

const routes = new Map()
const tools = new Map()
const mockCtx = {
  logger: { info() {}, warn() {}, error() {} },
  tools: { register(tool) { tools.set(tool.name, tool) } },
  systemPrompt: { section: () => () => {} },
  effect: (fn) => fn(),
  inject: () => {},
  get: (name) => name === 'webServer'
    ? { register: (spec) => { routes.set(spec.path, spec.handler) } }
    : undefined,
}
await apply(mockCtx, { homeDir: home, autoSync: true, injectCore: false })

function mockReq(body) {
  const req = {
    method: 'POST', url: '/dsh-aide-memoire/write',
    headers: { host: 'localhost:1234' },
    socket: { remoteAddress: '127.0.0.1' },
    on(event, cb) {
      if (event === 'data') queueMicrotask(() => cb(JSON.stringify(body)))
      if (event === 'end') queueMicrotask(cb)
    },
  }
  const out = { status: null, body: null }
  const res = { writeHead(s) { out.status = s }, end(payload) { out.body = JSON.parse(payload) } }
  return { req, res, out }
}

const writeRoute = routes.get('/dsh-aide-memoire/write')
check('write route registered', typeof writeRoute === 'function')

let c = mockReq({ action: 'add', content: '面板写入的第一条', tags: ['测试'] })
await writeRoute(c.req, c.res)
check('add returns 200', c.out.status === 200)
check('add reports pushed.ok === true', c.out.body.pushed && c.out.body.pushed.ok === true, JSON.stringify(c.out.body.pushed))
const remoteShow = await git(remote, 'show', 'main:memories/memories.json')
check('panel write reached the remote', remoteShow.stdout.includes('面板写入的第一条'))

await git(repo, 'remote', 'set-url', 'origin', path.join(base, 'missing.git'))
c = mockReq({ action: 'add', content: '这条应当只留在本机' })
await writeRoute(c.req, c.res)
check('write still succeeds locally', c.out.status === 200 && c.out.body.ok === true)
check('push failure is reported, not swallowed', c.out.body.pushed && c.out.body.pushed.ok === false)
check('push failure carries a reason', typeof (c.out.body.pushed || {}).error === 'string' && c.out.body.pushed.error.length > 0)
await git(repo, 'remote', 'set-url', 'origin', remote)

const remember = tools.get('memory_remember')
await remember.execute({ content: '合并也要推送', tags: ['甲'] }, {})
await remember.execute({ content: '合并也要推送', tags: ['乙'] }, {})
const log = await git(remote, 'log', '--format=%s', '-3')
check('tool write was pushed', log.stdout.includes('memory: created'))
check('merged update was pushed too', log.stdout.includes('memory: updated'), log.stdout.trim().split('\n').join(' | '))
const show3 = await git(remote, 'show', 'main:memories/memories.json')
check('merged tag reached the remote', show3.stdout.includes('乙'))

const syncValue = await tools.get('memory_sync').execute({}, {})
check('memory_sync returns pulled/pushed objects', !!(syncValue.pulled && syncValue.pushed))
check('no-op sync is honest', syncValue.pushed.ok === true && syncValue.pushed.pushed === false, JSON.stringify(syncValue.pushed))

await fs.rm(base, { recursive: true, force: true })
console.log(failed ? `\n${failed} check(s) failed` : '\nsync reporting checks passed')
process.exit(failed ? 1 : 0)
