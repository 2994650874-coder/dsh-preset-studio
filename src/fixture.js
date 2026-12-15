import { definition, listTools, standardRows } from './adapter.js'
export async function installProbe(ctx, p) {
  const registry = ctx.agentPresets
  const dispose = await registry.register(definition(p, standardRows(ctx)))
  ctx.effect(() => dispose, 'studio:probe')
  ctx.on('agent/created', async ({ agent }) => {
    const tools = agent.ctx.tools
    await registry.mount(agent.ctx, 'standard')
    const before = listTools(tools, agent).map((t) => t.name)
    await registry.mount(agent.ctx, p.id)
    if (registry.composedPreset(agent.ctx) !== p.id) throw Error('预设挂载失败')
    const after = listTools(tools, agent).map((t) => t.name)
    for (const name of p.deny) {
      if (after.includes(name) || !tools.checkGuards({ agent, name }))
        throw Error('禁用工具仍可见或未拦截 · ' + name)
    }
    if (before.some((n) => !p.deny.includes(n) && !after.includes(n))) throw Error('预设意外移除了工具')
    console.error('STUDIO_CHECK ' + JSON.stringify({ before, after }))
  })
}
