import assert from 'node:assert/strict'
import test from 'node:test'
import { optionsFor, responder } from '../src/validation-model.js'

test('本地模型列表只读取固定回环地址，模型只收到测试口令', async (t) => {
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(options.redirect, 'error')
    calls.push(url)
    if (url.endsWith('/api/show'))
      return Response.json({
        capabilities: [JSON.parse(options.body).model === 'embed' ? 'embedding' : 'completion'],
      })
    if (options.body) {
      const body = JSON.parse(options.body)
      assert.deepEqual(body.messages, [{ role: 'user', content: 'Respond CHECK_OK' }])
      const message = { content: 'CHECK_OK' }
      return Response.json(url.endsWith('/api/chat') ? { message } : { choices: [{ message }] })
    }
    if (url === 'http://127.0.0.1:11434/api/tags')
      return Response.json({ models: [{ name: 'qwen' }, { name: 'embed' }] })
    assert.equal(url, 'http://127.0.0.1:1234/v1/models')
    return Response.json({ data: [{ id: 'local' }] })
  })
  const list = await optionsFor('local')
  assert.deepEqual(
    list.map((m) => m.provider),
    ['mock', 'ollama', 'studio'],
  )
  assert.equal(responder({ source: 'local', ...list[0] }), null)
  for (const item of list.slice(1)) {
    const ask = responder({ source: 'local', ...item, url: 'https://example.invalid', prompt: 'private' })
    assert.equal(await ask(AbortSignal.timeout(500)), 'CHECK_OK')
  }
  assert.equal(calls.length, 9)
  assert.ok(calls.every((url) => url.startsWith('http://127.0.0.1:')))
})

test('本地服务离线时保留模拟选项，禁止向未知地址发请求', async (t) => {
  const stub = t.mock.method(globalThis, 'fetch', async () => {
    throw Error('offline')
  })
  assert.equal((await optionsFor('local')).length, 1)
  await assert.rejects(responder({ source: 'local', provider: 'invalid', model: 'a' })())
  assert.equal(stub.mock.callCount(), 2)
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
