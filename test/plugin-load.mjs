/** Verify the Host plugin's export shape and tool registration with a mock ctx. */
import assert from 'node:assert/strict'
import os from 'node:os'
import path from 'node:path'
import { promises as fs } from 'node:fs'
import { apply, inject, name } from '../index.js'

assert.equal(name, 'dsh-aide-memoire')
assert.ok(inject.includes('tools'), 'declares tools injection')

const homeDir = await fs.mkdtemp(path.join(os.tmpdir(), 'assist-memory-load-'))
const registered = []
const sections = []
const mockCtx = {
  logger: { info() {}, warn() {}, error() {} },
  tools: { register: (t) => registered.push(t) },
  systemPrompt: {
    // Mirrors the real registry: it only validates `order`, stores the row and
    // later resolves `text` (string or sync function) at assembly time.
    section: (s) => {
      assert.ok(Number.isFinite(s.order), 'section order must be finite')
      assert.equal(typeof s.name, 'string', 'section must be registered by `name`, not `key`')
      assert.equal(s.key, undefined, 'unknown `key` field is not part of the contract')
      assert.equal(s.render, undefined, 'sections have no async `render`; use `text`')
      assert.ok(typeof s.text === 'string' || typeof s.text === 'function', 'section needs `text`')
      sections.push(s)
      return () => {}
    },
  },
  effect: (fn) => fn(),
  // Real Cordis only invokes the optional-service callback once the service
  // exists. This mock has no webServer, so the callback must not run — that is
  // exactly the "terminal-only profile" branch the plugin handles.
  inject: (deps, cb) => {
    if (!Array.isArray(deps) || !deps.includes('webServer')) {
      if (typeof cb === 'function') cb({ effect: (fn) => fn() })
    }
  },
  // Real Cordis ctx exposes `get`; the plugin probes it for optional services.
  get: () => undefined,
}

await apply(mockCtx, { homeDir, autoSync: false, injectCore: true })

const names = registered.map(t => t.name)
for (const expected of ['memory_remember', 'memory_recall', 'memory_forget', 'memory_archive', 'memory_restore', 'memory_collect', 'memory_sync']) {
  assert.ok(names.includes(expected), `missing tool ${expected}`)
}
assert.equal(sections.length, 1, 'core injection registered')
assert.equal(sections[0].name, 'dsh-aide-memoire')
assert.equal(typeof sections[0].text, 'function', 'text is resolved lazily per assembly')
// Assembly calls this synchronously and then runs `.indexOf` on the result.
const rendered = sections[0].text({ agent: undefined })
assert.equal(typeof rendered, 'string', 'section text must always be a string, never null/undefined')
assert.ok(rendered.includes('memory_remember'), 'proactive-recording rule is present even with zero memories')
assert.ok(rendered.includes('useful later'), 'rule judges by lasting usefulness, not a fixed category list')
assert.ok(!rendered.includes('Known about you:'), 'no memory list header when there are no memories yet')
assert.equal(mockCtx.assistMemory, undefined, 'no undeclared ctx property (loader rejects it)')

// Verify the official defineTool contract is exercised: the parameter field map
// compiles to an object JSON Schema, and field-level `required` is lifted to
// object-level `required` (the old mock kept a flat map; the bundled copy of
// dsh-tools produces the real shape).
const remember = registered.find(t => t.name === 'memory_remember')
assert.equal(remember.parameters.type, 'object', 'parameters compile to an object schema')
assert.deepEqual(remember.parameters.required.sort(), ['content'], 'required lifted to object level')
assert.equal(remember.parameters.properties.content.required, undefined, 'field-level required removed')

// Verify runtime argument validation from the official wrapper.
let threw = false
try { await remember.execute({}, {}) } catch { threw = true }
assert.equal(threw, true, 'missing required content rejected by defineTool wrapper')

// Only importance>=2 memories are auto-injected; a normal one is not.
await remember.execute({ content: '普通记忆不注入', tags: ['测试'] }, {})
const withNormal = sections[0].text({ agent: undefined })
assert.ok(!withNormal.includes('普通记忆不注入'), 'importance 1 is not injected')

// An important fact shows up in the very next assembly, synchronously.
await remember.execute({ content: '我住在成都温江', tags: ['画像'], importance: 2 }, {})
const withMemory = sections[0].text({ agent: undefined })
assert.ok(withMemory.includes('成都温江'), 'important memory is visible to the next prompt')
assert.ok(withMemory.includes('画像'), 'tags shown in injected line')

// User prose must survive verbatim: `{{...}}` is not a prompt variable here.
await remember.execute({ content: '模板占位写成 {{name}} 这种形式', tags: ['测试'], importance: 3 }, {})
const withBraces = sections[0].text({ agent: undefined })
assert.ok(withBraces.includes('{{name}}'), 'memory text is injected literally (interpolate: false)')

// Health hint: an expired memory produces an advisory line; nothing is deleted.
await remember.execute({
  content: '过期的旧事项', tags: ['临时'], expires: '2000-01-01T00:00:00.000Z',
}, {})
const withHint = sections[0].text({ agent: undefined })
assert.ok(withHint.includes('need review'), 'expired memory adds a one-line health hint')
assert.ok(!withHint.includes('过期的旧事项'), 'expired non-core memory is not injected, only hinted')

console.log('ok - plugin export shape')
console.log('ok - 7 tools registered:', names.join(', '))
console.log('ok - core injection registered: name/order/text (sync), never null')
console.log('ok - memory visible to the next assembly')
console.log('ok - no undeclared ctx property')
console.log('ok - official defineTool: required lifted + arg validation')
