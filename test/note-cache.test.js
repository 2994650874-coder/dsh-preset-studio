import test from 'node:test'
import assert from 'node:assert/strict'
import { hash, listTools } from '../src/adapter.js'
import { analyze } from '../src/analysis.js'
import { lookup, upgradeNotes } from '../src/note-cache.js'
const model = { provider: 'local', model: 'A' }
function tool(parameters, name = 'read', description = 'read file') {
  return listTools({ getAll: () => [{ name, description, parameters }] })[0]
}
test('跨预设按标题、说明和参数复用，仅重新分析变动项', async () => {
  const calls = []
  const llm = {
    listProviders: () => [{ id: model.provider }],
    listModels: async () => [{ id: model.model }],
    async *stream(r) {
      const entries = JSON.parse(r.messages.at(-1).content[0].text)
      calls.push(entries)
      yield {
        type: 'text-delta',
        text: JSON.stringify(entries.map((t) => ({ name: t.name, summary: '说明' }))),
      }
    },
  }
  const first = tool({ type: 'object', properties: { file: { type: 'string' } } })
  const same = tool({ properties: { file: { type: 'string' } }, type: 'object' })
  const diff = tool({ type: 'object', properties: { file: { type: 'number' } } })
  const other = tool({}, 'grep')
  const notes = JSON.parse(JSON.stringify(await analyze(llm, model, [first, other], {})))
  assert.equal(Object.values(notes)[0].title, 'read')
  assert.equal(Object.values(notes)[0].content, 'read file')
  await analyze(llm, model, [other, same], notes)
  assert.equal(calls.length, 1)
  assert.ok(lookup(notes, diff, model).changed)
  assert.ok(lookup(notes, { ...first, description: 'new' }, model).changed)
  assert.ok(!lookup(notes, first, { ...model, model: 'B' }).note)
  assert.ok(!lookup(notes, { ...first, scope: 'components' }, model).note)
  const updated = await analyze(llm, model, [other, diff], notes)
  assert.deepEqual(calls[1], [{ name: 'read', description: 'read file' }])
  assert.equal(lookup(updated, diff, model).note.summary, '说明')
  assert.equal(Object.keys(updated).length, 2)
})
test('旧说明仅在名称、描述和模型相同时建立参数基准', () => {
  const item = tool({ type: 'string' })
  const id = hash([2, 'tools', item.name, item.description, model.provider, model.model])
  const old = { [id]: { summary: '读取' } }
  assert.equal(upgradeNotes(old, [{ ...item, description: 'new' }], model), old)
  const next = upgradeNotes(old, [item], model)
  assert.equal(lookup(next, item, model).note.summary, '读取')
  assert.ok(lookup(next, tool({ type: 'number' }), model).changed)
  assert.equal(upgradeNotes(next, [item], model), next)
})
