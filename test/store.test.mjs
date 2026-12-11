/** Node built-in tests for the memory store. Run: node --test test/store.test.mjs */
import test from 'node:test'
import assert from 'node:assert/strict'
import os from 'node:os'
import path from 'node:path'
import { promises as fs } from 'node:fs'
import { MemoryStore } from '../src/store.js'

async function fresh() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'assist-memory-test-'))
  const store = new MemoryStore({ homeDir: dir, log: { info() {}, warn() {}, error() {} } })
  await store.init()
  return { dir, store }
}

test('create, recall and dedup', async () => {
  const { store } = await fresh()
  const a = await store.remember({ content: '我对花生过敏', type: 'health', scope: 'local' })
  assert.equal(a.action, 'created')
  const dup = await store.remember({ content: '我对花生过敏', type: 'health', scope: 'local' })
  assert.equal(dup.action, 'updated')
  assert.equal((await store.all()).length, 1)
  const found = await store.recall('花生')
  assert.equal(found.length, 1)
  assert.equal(found[0].id, a.record.id)
})

test('local scope never enters the repo dir', async () => {
  const { store } = await fresh()
  await store.remember({ content: '公司电脑内网地址 10.0.0.1', type: 'asset', scope: 'local' })
  await store.remember({ content: '家里两台路由器', type: 'asset', scope: 'synced' })
  const localFiles = await fs.readdir(store.localDir)
  const syncFiles = await fs.readdir(store.syncDir)
  assert.equal(localFiles.length, 1)
  assert.equal(syncFiles.length, 1)
})

test('forget creates a tombstone and hides the record', async () => {
  const { store } = await fresh()
  const a = await store.remember({ content: '周三取快递', type: 'schedule' })
  await store.forget(a.record.id)
  assert.equal((await store.all()).length, 0)
  assert.equal((await store.all({ includeDeleted: true })).length, 1)
})

test('expired memories are reported by collect', async () => {
  const { store } = await fresh()
  await store.remember({ content: '旧快递', type: 'event', expires: '2000-01-01T00:00:00.000Z' })
  const report = await store.collect()
  assert.ok(report.issues.some(i => i.kind === 'expired'))
})
