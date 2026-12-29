import { configRows } from './adapter.js'
export async function samples(ctx, records) {
  const rows = configRows(ctx)
  const base = rows.find((r) => r.name === '@deepseek-ai/dsh-system-prompt')?.config
  const text = (value) => (typeof value === 'string' ? value : '')
  const persona = (plugins) => {
    if (!Array.isArray(plugins)) return ''
    const local = plugins.findLast((p) => p.name === '@deepseek-ai/dsh-persona')?.config
    return [
      text(local ? local.prefix : base?.personaPrefix),
      text(local ? local.suffix : base?.personaSuffix),
    ]
      .filter(Boolean)
      .join('\n\n')
  }
  const declarations = new Map(
    rows
      .filter((r) => r.name === '@deepseek-ai/dsh-agent-preset')
      .map((r) => [r.config?.id, r.config?.plugins]),
  )
  const standard = persona(declarations.get('standard'))
  const items = (await ctx.agentPresets.list())
    .filter((p) => !records.some((r) => r.id === p.id))
    .map((p) => ({ id: p.id, name: p.name || p.id, text: persona(declarations.get(p.id)) }))
  for (const r of records) {
    const current = r.draft || r.active
    if (current) items.push({ id: r.id, name: current.name, text: current.prompt || standard })
  }
  return items
}
