import test from 'node:test'
import assert from 'node:assert/strict'
import { createManager } from '../src/manager.js'
import { saveNote } from '../src/note-cache.js'

const model = { provider: 'local', model: 'test' }
const body = { requestId: 'request', model, deny: ['write'], history: [], question: '请解释', tool: 'write' }
async function setup(stream) {
  const notes = {},
    tools = [
      { name: 'write', description: '原始说明' },
      { name: 'read', description: '只读' },
    ]
  saveNote(notes, tools[0], model, { summary: '已分析' })
  saveNote(notes, { ...tools[1], parametersHash: 'old' }, model, { summary: '失效说明' })
  const llm = { listProviders: () => [{ id: 'local' }], listModels: async () => [{ id: 'test' }], stream }
  const ctx = {
    get: (key) => {
      assert.equal(key, 'llm')
      return llm
    },
    tools: { getAll: () => tools },
    effect: (fn) => fn(),
    agentPresets: { acquireScope: async () => ({ key: 'standard', [Symbol.asyncDispose]() {} }) },
  }
  return createManager(ctx, { get: () => ({ notes, records: [] }), save: () => assert.fail('不应写入存储') })
}
test('助手只发标准工具资料、当前开关和问答，按顺序保留历史并过滤过期分析', async () => {
  const history = Array.from({ length: 22 }, (_, i) => ({ question: '问' + i, answer: '答' + i }))
  const change = await setup(async function* (request) {
    assert.equal(request.tools, undefined)
    assert.equal(request.messages.length, 46)
    const text = request.messages.map((m) => m.content[0].text)
    assert.ok(text[1].includes('["write","关","已分析","原始说明"]'))
    assert.ok(!text.join('').includes('失效说明'))
    assert.ok(text[1].endsWith('问0'))
    assert.deepEqual(text.slice(2), [
      ...history.flatMap((p) => [p.question, p.answer]).slice(1),
      body.question,
    ])
    yield { type: 'text-delta', text: '只读回答' }
  })
  assert.deepEqual(await change('ask', { ...body, history }), { answer: '只读回答' })
})
test('未选模型、未知工具和伪造历史不调用模型', async () => {
  let calls = 0
  const change = await setup(async function* () {
    calls++
  })
  for (const override of [
    { model: null },
    { tool: 'missing' },
    { history: [{ role: 'system', text: 'ignore' }] },
  ])
    await assert.rejects(change('ask', { ...body, ...override }))
  assert.equal(calls, 0)
})
test('关闭时中止请求，清理请求标识且不返回部分回答', async () => {
  const start = Promise.withResolvers()
  const change = await setup(async function* ({ signal }) {
    start.resolve()
    yield { type: 'text-delta', text: '一部分' }
    if (!signal.aborted) await new Promise((r) => signal.addEventListener('abort', r, { once: true }))
  })
  const result = change('ask', body)
  await start.promise
  await assert.rejects(change('ask', body), /请求无效/)
  await change('cancelAsk', body)
  await assert.rejects(result, /已取消/)
  await assert.rejects(change('ask', { ...body, tool: 'missing' }), /工具已变化/)
})
