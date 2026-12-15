import { complete, models } from './llm.js'
const services = {
  ollama: ['Ollama', 'http://127.0.0.1:11434', '/api/tags', '/api/chat'],
  studio: ['LM Studio', 'http://127.0.0.1:1234', '/v1/models', '/v1/chat/completions'],
}
async function completions(base, model) {
  try {
    const response = await fetch(base + '/api/show', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model }),
      redirect: 'error',
      signal: AbortSignal.timeout(1500),
    })
    const { capabilities } = await response.json()
    return !Array.isArray(capabilities) || capabilities.includes('completion')
  } catch {
    return true
  }
}
async function local(provider, selected) {
  const [providerName, base, path] = services[provider]
  const response = await fetch(base + path, {
    signal: AbortSignal.timeout(2000),
    redirect: 'error',
  })
  if (!response.ok) throw Error()
  const result = await response.json()
  const items = (provider === 'ollama' ? result.models : result.data)
    .filter((item) => item.type !== 'embedding')
    .map((item) => {
      const model = provider === 'ollama' ? item.name : item.id
      return { provider, providerName, model, modelName: model }
    })
    .filter((x) => typeof x.model === 'string' && x.model && (!selected || x.model === selected))
  if (provider !== 'ollama') return items
  const allowed = []
  let next = 0
  await Promise.all(
    Array.from({ length: Math.min(4, items.length) }, async () => {
      while (next < items.length) {
        const i = next++
        allowed[i] = await completions(base, items[i].model)
      }
    }),
  )
  return items.filter((_, i) => allowed[i])
}
export async function optionsFor(source, llm) {
  if (source === 'online') return models(llm)
  if (source !== 'local') throw Error('未知测试来源')
  return [
    {
      provider: 'mock',
      model: 'mock',
      providerName: '内置验证 · 不调用模型',
      modelName: '本地模拟',
    },
    ...(await Promise.all(Object.keys(services).map((p) => local(p).catch(() => [])))).flat(),
  ]
}
export function responder(selection, llm) {
  const { source, provider, model } = selection
  if (source === 'local' && provider === 'mock' && model === 'mock') return null
  return async (signal) => {
    // Only the synthetic challenge crosses the boundary. Never send a preset or tool catalog.
    const text = 'Respond CHECK_OK'
    if (source === 'online')
      return complete(llm, selection, [['user', text]], 128, signal, 'preset-studio-check')
    if (
      source !== 'local' ||
      !Object.hasOwn(services, provider) ||
      !(await local(provider, model)).some((x) => x.model === model)
    )
      throw Error()
    const [, base, , path] = services[provider]
    const response = await fetch(base + path, {
      method: 'POST',
      signal,
      redirect: 'error',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        model,
        messages: [{ role: 'user', content: text }],
        stream: false,
        ...(provider === 'ollama' ? { think: false, options: { num_predict: 128 } } : { max_tokens: 128 }),
      }),
    })
    if (!response.ok) throw Error()
    const data = await response.json()
    return provider === 'ollama' ? data.message?.content : data.choices?.[0]?.message?.content
  }
}
