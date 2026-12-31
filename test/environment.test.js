import test from 'node:test'
import assert from 'node:assert/strict'
import { scan } from '../src/adapter.js'
import { startupScan, drift, summarize, matches } from '../src/environment.js'
import { status } from '../src/status.js'
import { createManager } from '../src/manager.js'

function mock() {
  const tool = {
    name: 'read',
    description: 'read',
    parameters: { type: 'object', properties: { description: { type: 'string', description: 'label' } } },
  }
  const ctx = {
    get: () => ({
      entries: () => [
        { name: '@deepseek-ai/dsh-agent-preset', config: { id: 'standard', plugins: [{ name: 'base' }] } },
      ],
    }),
    tools: { getAll: () => [tool] },
    effect: () => {},
    agentPresets: {
      acquireScope: () => ({ [Symbol.asyncDispose]() {} }),
      readDocument: () => ({ content: 'base' }),
      register: () => () => {},
      resolve: () => true,
    },
  }
  return { ctx, tool }
}
test('documentation, structural changes and duplicate notifications', async () => {
  const { ctx, tool } = mock()
  const c = await scan(ctx)
  tool.description += '!'
  tool.parameters.properties.description.description = 'new label'
  ctx.agentPresets.readDocument = () => ({ content: 'base\r\n' })
  const next = await scan(ctx)
  assert.equal(next.signature, c.signature)
  assert.notEqual(next.tools[0].parametersHash, c.tools[0].parametersHash)
  tool.parameters.properties.description.type = 'number'
  const after = await scan(ctx)
  assert.notEqual(after.signature, c.signature)
  const d = drift({ environment: c.environment, baseline: ['read'] }, after)
  assert.deepEqual(d.changed, ['read'])
  assert.equal(
    summarize(
      new Map([
        [1, d],
        [2, d],
      ]),
    ).changed,
    1,
  )
  ctx.agentPresets.readDocument = () => ({ content: 'new rules' })
  assert.notEqual((await scan(ctx)).signature, after.signature)
})
test('startup retries only transient changes and stops on disposal', async () => {
  const records = [{ active: { signature: 'ok' } }],
    ctl = new AbortController()
  let calls = 0
  const read = async () => {
    if (++calls === 1) throw Error('loading')
    return { signature: calls === 2 ? 'early' : 'ok' }
  }
  const result = await startupScan(records, read, ctl.signal, async () => {})
  assert.equal(result.signature, 'ok')
  assert.equal(calls, 3)
  await startupScan(records, read, ctl.signal, async () => {})
  assert.equal(calls, 4)
  ctl.abort()
  await assert.rejects(startupScan(records, read, ctl.signal), { name: 'AbortError' })
  const fail = async () => {
    calls++
    throw Error('offline')
  }
  await assert.rejects(
    startupScan(records, fail, new AbortController().signal, async () => {}),
    /offline/,
  )
  assert.equal(calls, 9)
})
test('legacy migration, registration failure and recovery on open', async () => {
  const { ctx } = mock(),
    c = await scan(ctx),
    id = 'studio-' + 'a'.repeat(36)
  const r = { id, baseline: ['read'], active: { id, signature: c.legacySignature, name: 'sample', deny: [] } }
  assert.equal(matches(r, { ...c, legacySignature: 'changed' }), false)
  let state = { records: [r], notes: {} }
  let failed = true
  ctx.agentPresets.resolve = () => {
    if (failed) throw Error('unavailable')
  }
  const api = await createManager(
    ctx,
    { get: () => state, save: (patch) => Object.assign(state, patch) },
    null,
    () => {},
  )
  assert.equal((await api('notice')).kind, 'register')
  assert.equal(state.records[0].active.signature, c.signature)
  const data = await api('state')
  assert.equal(status(data.records[0], data)[0], 'fail')
  failed = false
  assert.ok((await api('state')).records[0].loaded)
  assert.equal(await api('notice'), null)
  assert.equal(status({ ...state.records[0], loaded: false }, data)[0], 'fail')
})
