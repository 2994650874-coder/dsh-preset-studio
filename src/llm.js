import { randomUUID } from 'node:crypto'
export async function models(llm) {
  return (
    await Promise.all(
      (llm?.listProviders?.() ?? []).map(async (p) => {
        let timer
        try {
          const items = await Promise.race([
            llm.listModels(p.id),
            new Promise((_, reject) => {
              timer = setTimeout(reject, 6000)
            }),
          ])
          return items.map((m) => ({
            provider: p.id,
            model: m.id,
            providerName: p.name || p.id,
            modelName: m.name || m.id,
            label: (p.name || p.id) + ' · ' + (m.name || m.id),
          }))
        } catch {
          return []
        } finally {
          clearTimeout(timer)
        }
      }),
    )
  ).flat()
}
export function serviceMessage(e) {
  const code =
    [e?.status, e?.statusCode, e?.response?.status, e?.code, e?.error?.status, e?.cause?.status].find((v) =>
      /^[45][0-9]{2}$/.test(String(v)),
    ) ?? String(e?.message ?? e ?? '').match(/^(?:HTTP(?: error)?[: ]+)?([45][0-9]{2})(?:[ :]|$)/i)?.[1]
  if (code)
    return (
      'HTTP ' +
      code +
      ({ 401: ' · 身份验证失败', 403: ' · 访问被拒绝', 429: ' · 请求过于频繁', 503: ' · 服务不可用' }[code] ||
        '')
    )
  if (/timeout|timed out|超时/i.test(e?.name + ' ' + e?.message)) return '请求超时，请稍后重试'
  return '请求失败，请检查模型服务'
}
export async function complete(
  llm,
  selection,
  turns,
  maxTokens,
  signal = AbortSignal.timeout(90000),
  purpose = 'preset-studio',
) {
  const model = (await models(llm)).find(
    (m) => m.provider === selection?.provider && m.model === selection.model,
  )
  if (!model) throw Error('请选择可用模型')
  signal.throwIfAborted()
  let out = ''
  for await (const chunk of llm.stream({
    provider: model.provider,
    model: model.model,
    maxTokens,
    purpose,
    signal,
    messages: turns.map(([role, text]) => ({
      id: randomUUID(),
      role,
      source: { kind: 'preset-studio' },
      content: [{ type: 'text', text }],
    })),
  })) {
    if (chunk.type === 'text-delta') out += chunk.text
    else if (!out && chunk.type === 'block-end' && chunk.block?.type === 'text') out = chunk.block.text
    if (chunk.type === 'error' || chunk.reason?.kind === 'error')
      throw new Error(serviceMessage(chunk.reason?.failure ?? chunk.error ?? chunk.reason?.error ?? chunk), {
        cause: chunk.reason?.failure ?? chunk.error ?? chunk.reason?.error,
      })
  }
  signal.throwIfAborted()
  if (!out.trim()) throw Error('模型未返回文本，请重试')
  return out.trim()
}
