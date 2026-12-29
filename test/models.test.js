import assert from 'node:assert/strict'
import test from 'node:test'
import { auxiliaryReader, responder } from '../src/validation-model.js'
import { serviceMessage } from '../src/llm.js'
test('no primary fallback, fresh auxiliary selection on each operation', async () => {
  assert.equal(await auxiliaryReader({ get: () => null })(), null)
  let calls = 0
  class Service {
    static bindSlot(ctx, task) {
      assert.equal(task.defaultModel, 'auxiliary')
      return {
        resolve: async (primary) => {
          assert.equal(primary, undefined)
          return { route: { provider: 'p', model: String(++calls) } }
        },
      }
    }
  }
  const read = auxiliaryReader({ get: () => new Service() })
  assert.equal((await read()).model, '1')
  assert.equal((await read()).model, '2')
})
test('safe status messages', () => {
  assert.match(serviceMessage({ status: 429, message: 'secret' }), /^HTTP 429 · 请求过于频繁$/)
  assert.match(serviceMessage({ name: 'TimeoutError' }), /超时/)
  assert(!serviceMessage({ message: 'secret' }).includes('secret'))
})
test('在线验证仅调用所选 DSH 模型，未注册模型无法调用', async () => {
  let count = 0
  const llm = {
    listProviders: () => [{ id: 'p' }],
    listModels: async () => [{ id: 'm' }],
    async *stream(request) {
      count++
      assert.equal(request.messages.length, 1)
      assert.deepEqual(request.messages[0].content, [{ type: 'text', text: 'Respond CHECK_OK' }])
      assert.equal(request.model, 'm')
      yield { type: 'text-delta', text: 'CHECK_OK' }
    },
  }
  const config = { source: 'online', provider: 'p', model: 'm' }
  assert.equal(await responder(config, llm)(), 'CHECK_OK')
  await assert.rejects(responder({ ...config, model: 'missing' }, llm)())
  assert.equal(count, 1)
})

test('missing auxiliary model never starts probes or reads a client model', async () => {
  const { createManager } = await import('../src/manager.js')
  const api = await createManager(
    {
      effect() {},
      get() {
        return null
      },
    },
    { get: () => ({ records: [], notes: {} }) },
    () => assert.fail('unexpected probe'),
  )
  for (const action of ['ready', 'verify', 'analyze'])
    assert.deepEqual(
      await api(action, {
        model: { provider: 'x', model: 'x' },
        test: { source: 'local', provider: 'mock', model: 'mock' },
      }),
      { unconfigured: true },
    )
})
