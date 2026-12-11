/**
 * Verify the panel write route: actions are allowlisted and delegate to the
 * same store methods as the agent tools. Uses a mock webServer to capture
 * registered routes and mock req/res to drive them.
 */
import assert from 'node:assert/strict'
import os from 'node:os'
import path from 'node:path'
import { promises as fs } from 'node:fs'
import { apply } from '../index.js'

const homeDir = await fs.mkdtemp(path.join(os.tmpdir(), 'assist-write-route-'))
const routes = new Map()
const mockCtx = {
  logger: { info() {}, warn() {}, error() {} },
  tools: { register() {} },
  systemPrompt: { section: () => () => {} },
  effect: (fn) => fn(),
  inject: () => {},
  get: (name) => name === 'webServer'
    ? { register: (spec) => { routes.set(spec.path, spec.handler) } }
    : undefined,
}
await apply(mockCtx, { homeDir, autoSync: false, injectCore: false })

assert.ok(routes.has('/dsh-aide-memoire/write'), 'write route registered')
assert.ok(routes.has('/dsh-aide-memoire/list'), 'list route registered')

function mockReqRes(method, body) {
  const headers = { host: 'localhost:1234' }
  const req = {
    method,
    headers,
    socket: { remoteAddress: '127.0.0.1' },
    url: '/dsh-aide-memoire/write',
    on(event, cb) { if (event === 'end') queueMicrotask(cb) },
  }
  const out = { status: null, body: null }
  const res = {
    writeHead(s, h) { out.status = s; out.headers = h },
    end(payload) { out.body = JSON.parse(payload) },
  }
  return { req, res, out, body }
}

// Drive handlers by passing a pre-serialized body through a fake req.
async function callWrite(action, extra = {}) {
  const payload = JSON.stringify({ action, ...extra })
  const { req, res, out } = mockReqRes('POST')
  req.on = (event, cb) => { if (event === 'end') queueMicrotask(() => cb()) }
  // Provide body via a one-shot async iterator stub.
  req[Symbol.asyncIterator] = async function* () { yield payload }
  // readBody uses .on('data'); emulate one chunk.
  req.on = (event, cb) => {
    if (event === 'data') queueMicrotask(() => cb(payload))
    if (event === 'end') queueMicrotask(() => cb())
  }
  await routes.get('/dsh-aide-memoire/write')(req, res)
  return out
}

let r = await callWrite('add', { content: '面板新增的记忆', tags: ['健康'], scope: 'local' })
assert.equal(r.status, 200, 'add returns 200')
assert.equal(r.body.ok, true, 'add ok')
assert.deepEqual(r.body.result.record.tags, ['健康'], 'add stores tags')
const id = r.body.result.record.id
console.log('ok - write/add')

r = await callWrite('update', { id, fields: { content: '面板修订后的记忆', tags: ['财务'] } })
assert.deepEqual(r.body.result.record.tags, ['财务'], 'update replaces tags')
assert.equal(r.body.ok, true, 'update ok')
assert.equal(r.body.result.action, 'revised')
const revisedId = r.body.result.record.id
assert.equal(revisedId, id, 'update keeps same id (no version file)')
console.log('ok - write/update')

r = await callWrite('archive', { id: revisedId })
assert.equal(r.body.ok, true, 'archive ok')
assert.equal(r.body.result.status, 'archived')
console.log('ok - write/archive')

r = await callWrite('restore', { id: revisedId })
assert.equal(r.body.ok, true, 'restore ok')
assert.equal(r.body.result.status, 'active')
console.log('ok - write/restore')

r = await callWrite('forget', { id: revisedId })
assert.equal(r.body.ok, true, 'forget ok')
assert.equal(r.body.result.status, 'deleted')
console.log('ok - write/forget')

r = await callWrite('bogus')
assert.equal(r.status, 400, 'unknown action rejected with 400')
assert.equal(r.body.ok, false)
console.log('ok - write rejects unknown action')

// Method guard.
const g = mockReqRes('GET')
await routes.get('/dsh-aide-memoire/write')(g.req, g.res)
assert.equal(g.out.status, 405, 'GET on write route rejected')
console.log('ok - write route is POST-only')

console.log('\nwrite route checks passed')
