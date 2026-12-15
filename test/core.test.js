import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { listTools, definition } from '../src/adapter.js'
import { createManager } from '../src/manager.js'
import { openStore, normalize } from '../src/store.js'
import { analyze } from '../src/analysis.js'
import { apply } from '../src/policy.js'

test('fail visibly on drift or empty tools', () => {
  assert.throws(() => listTools({ schemas: () => [] }), /不兼容/)
  assert.throws(() => listTools({ getAll: () => [] }), /为空/)
})
test('no mutations of original rows or reserved IDs', () => {
  const rows = [{ name: '@deepseek-ai/dsh-persona', config: { prefix: 'abc' } }]
  const custom = definition({ prompt: 'xyz', deny: ['write'] }, rows)
  assert.equal(custom.plugins[0].config.prefix, 'xyz')
  assert.equal(rows[0].config.prefix, 'abc')
  assert.equal(rows.length, 1)
  assert.throws(() => normalize({ name: 'A', id: 'standard' }, [], {}), /只能编辑/)
})
test('policy masks inherited tools and rejects direct calls', () => {
  let filter, guard
  apply(
    {
      tools: { restrict: (f) => (filter = f), guard: (g) => (guard = g) },
      effect: (f) => f(),
    },
    { deny: ['write'] },
  )
  assert.deepEqual(filter.deny, ['write'])
  assert.equal(guard({ name: 'read' }), undefined)
  assert.ok(guard({ name: 'write' }))
})
test('model cache ignores irrelevant changes, invalid output cannot enable anything', async () => {
  let calls = 0
  const model = { provider: 'a', model: 'b' },
    input = [{ name: 'read', description: 'read a file' }]
  const llm = {
    listProviders: () => [{ id: 'a' }],
    listModels: async () => [{ id: 'b' }],
    async *stream() {
      calls++
      yield {
        type: 'text-delta',
        text: calls === 1 ? '[{"name":"read","summary":"读取文件"}]' : '[]',
      }
    },
  }
  const notes = await analyze(llm, model, input, {})
  await analyze(llm, model, input, notes)
  assert.equal(calls, 1)
  await assert.rejects(analyze(llm, model, [{ name: 'read', description: 'changed' }], notes), /不完整/)
})
test('failed probe, failed registration and stale scan preserve approved preset', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'studio-test-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const registry = new Map()
  const ctx = {
    get: () => ({
      entries: () => [
        {
          name: '@deepseek-ai/dsh-agent-preset',
          config: { id: 'standard', plugins: [{ name: 'read' }] },
        },
      ],
    }),
    tools: { getAll: () => [{ name: 'read' }] },
    effect: (f) => f(),
    agentPresets: {
      list: () => [],
      readDocument: () => ({ content: 'baseline' }),
      acquireScope: () => ({ key: 'k', [Symbol.asyncDispose]() {} }),
      register(d) {
        if (d.name === 'bad') throw Error('registration')
        registry.set(d.id, d.name)
        return () => registry.delete(d.id)
      },
      resolve: () => true,
    },
  }
  const api = await createManager(ctx, await openStore(root), async (p) => {
    if (p.name === 'fail') throw Error('probe')
    return { count: 1, checked: [] }
  })
  const input = {
    name: 'ok',
    deny: [],
    signature: (await api('state')).signature,
  }
  const { id } = await api('verify', {
    ...input,
    test: { source: 'local', provider: 'mock', model: 'mock' },
  })
  for (const name of ['fail', 'bad']) {
    const r = await api('verify', {
      test: { source: 'local', provider: 'mock', model: 'mock' },
      ...input,
      name,
      id,
    })
    assert.equal(r.progress.failed, true)
    assert.equal(registry.get(id), 'ok')
    const { records } = (await openStore(root)).get()
    assert.equal(records[0].active.name, 'ok')
    assert.equal(records[0].draft.name, name)
  }
  await assert.rejects(
    api('verify', {
      test: { source: 'local', provider: 'mock', model: 'mock' },
      ...input,
      id,
      signature: 'stale',
    }),
    /变化/,
  )
  assert.equal(registry.get(id), 'ok')
  await api('remove', { id })
  assert.equal(registry.size, 0)
})

test('停用跨重启保持，复验比对工具变化，禁用不误恢复', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'studio-life-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  let calls = 0,
    names = ['read']
  const ids = new Set()
  const ctx = {
    get: () => ({
      entries: () => [
        {
          name: '@deepseek-ai/dsh-agent-preset',
          config: { id: 'standard', plugins: [{ name: 'read' }] },
        },
      ],
    }),
    tools: { getAll: () => names.map((name) => ({ name })) },
    effect: (f) => f(),
    agentPresets: {
      list: () => [],
      readDocument: () => ({ content: 'test' }),
      acquireScope: () => ({ key: 'scope', [Symbol.asyncDispose]() {} }),
      register: (p) => {
        ids.add(p.id)
        return () => ids.delete(p.id)
      },
      resolve: () => true,
    },
  }
  const create = async () =>
    createManager(ctx, await openStore(root), async () => {
      calls++
      return { count: names.length, checked: [] }
    })
  let call = await create()
  const { id } = await call('draft', {
    name: 'A',
    deny: [],
    signature: (await call('state')).signature,
  })
  const verify = () =>
    call('verify', {
      test: { source: 'local', provider: 'mock', model: 'mock' },
      id,
      saved: true,
    })
  await verify()
  assert.ok((await verify()).duplicate)
  assert.equal(calls, 1)
  await call('toggle', { id, enabled: false })
  call = await create()
  assert.equal(ids.size, 0)
  assert.equal((await call('state')).records[0].disabled, true)
  await call('toggle', { id, enabled: true })
  assert.ok(ids.has(id))
  names.push('extra')
  await verify()
  assert.deepEqual((await call('state')).records[0].added, ['extra'])
  names.pop()
  assert.deepEqual((await verify()).removed, ['extra'])
  assert.equal(calls, 2)
  await call('draft', {
    id,
    name: 'A',
    deny: [],
    signature: (await call('state')).signature,
  })
  await verify()
  assert.equal(calls, 3)
  await call('toggle', { id, enabled: false })
  await call('remove', { id })
  assert.equal(ids.size, 0)
})
