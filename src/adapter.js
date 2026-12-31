import { createHash } from 'node:crypto'
export const hash = (value) => createHash('sha256').update(JSON.stringify(value)).digest('hex')
// Ignore JSON object key order while preserving ordered arrays.
function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical)
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((k) => [k, canonical(value[k])]),
    )
  return value
}
// Ignore documentation only in schema nodes, never in property names or enum values.
function contract(s) {
  if (!s || typeof s !== 'object' || Array.isArray(s)) return s
  const entries = []
  for (const [key, value] of Object.entries(s)) {
    if (['title', 'description', 'examples', '$comment'].includes(key)) continue
    let v = value
    if (
      ['properties', 'patternProperties', '$defs', 'definitions', 'dependentSchemas'].includes(key) &&
      value
    )
      v = Object.fromEntries(Object.entries(value).map(([k, x]) => [k, contract(x)]))
    else if (
      ['items', 'additionalProperties', 'contains', 'not', 'if', 'then', 'else', 'propertyNames'].includes(
        key,
      )
    )
      v = contract(value)
    else if (['oneOf', 'anyOf', 'allOf', 'prefixItems'].includes(key) && Array.isArray(value))
      v = value.map(contract)
    else if (key === 'required' && Array.isArray(value)) v = [...value].sort()
    entries.push([key, v])
  }
  return Object.fromEntries(entries)
}
export function listTools(tools, key) {
  if (typeof tools?.getAll !== 'function') throw Error('工具接口不兼容，请检查 DSH 版本')
  const items = tools.getAll(key)
  if (!items.length) throw Error('工具清单为空，已停止验证')
  return items
    .map(({ name, description, parameters }) => ({
      contractHash: parameters == null ? null : hash(canonical(contract(parameters))),
      parametersHash: parameters == null ? null : hash(canonical(parameters)),
      name,
      description: typeof description === 'string' ? description : '',
    }))
    .sort((a, b) => a.name.localeCompare(b.name))
}
async function scoped(ctx, id, read) {
  const lease = await ctx.agentPresets.acquireScope(id)
  try {
    return await read(lease.key)
  } finally {
    await lease[Symbol.asyncDispose]()
  }
}
export function configRows(ctx) {
  return (
    ctx
      .get('configEditor')
      ?.entries?.()
      .map((x) => x.options ?? x) ?? []
  )
}
export function standardRows(ctx) {
  const rows = configRows(ctx).find(
    (x) => x.name === '@deepseek-ai/dsh-agent-preset' && x.config?.id === 'standard',
  )?.config.plugins
  if (!Array.isArray(rows) || !rows.length) throw Error('未找到标准预设声明，未改动任何预设')
  return rows
}
export function definition(p, rows) {
  const plugins = rows.slice()
  if (p.prompt) {
    const i = plugins.findIndex((x) => x.name === '@deepseek-ai/dsh-persona')
    const row = { id: 'studio-persona', name: '@deepseek-ai/dsh-persona', config: { prefix: p.prompt } }
    if (i < 0) plugins.push(row)
    else plugins[i] = { ...plugins[i], config: { ...plugins[i].config, prefix: p.prompt } }
  }
  plugins.push({ id: 'studio-policy', name: 'dsh-preset-studio/policy', config: { deny: p.deny } })
  return { id: p.id, name: p.name, description: '预设管理器 · ' + p.name, plugins }
}
export function standardTools(ctx) {
  return scoped(ctx, 'standard', (k) => listTools(ctx.tools, k))
}
export async function scan(ctx) {
  const rows = standardRows(ctx)
  const tools = await standardTools(ctx)
  const document = await ctx.agentPresets.readDocument('standard')
  const plugins = rows.map((r) => r.name)
  // Analysis metadata must not invalidate installed presets.
  const legacySignature = hash([
    document.content,
    tools.map(({ name, description }) => ({ name, description })),
    process.versions.electron,
  ])
  const environment = {
    standard: hash(document.content.replace(/\r\n?/g, '\n').trimEnd()),
    tools: Object.fromEntries(tools.map((t) => [t.name, t.contractHash])),
  }
  const signature = hash(canonical(environment))
  // Observe names only. Never merge a project's dynamic capabilities into a global preset.
  const extras = new Set(),
    base = new Set(tools.map((t) => t.name))
  for (const agent of ctx.get('agents')?.list?.() ?? []) {
    try {
      if (ctx.agentPresets.composedPreset(agent.ctx) !== 'standard') continue
      for (const { name } of agent.ctx.get('tools').getAll(agent)) if (!base.has(name)) extras.add(name)
    } catch {
      /* A disposing Agent is not a baseline source. */
    }
  }
  const components = [...new Set(plugins.filter(Boolean))].map((name) => {
    const row = rows.find((r) => r.name === name)
    return {
      name,
      scope: 'components',
      description: typeof row.description === 'string' ? row.description : '标准预设组件 ' + name,
    }
  })
  return { components, tools, plugins, signature, environment, legacySignature, extras: [...extras].sort() }
}
export async function register(ctx, p) {
  const dispose = await ctx.agentPresets.register(definition(p, standardRows(ctx)))
  try {
    await ctx.agentPresets.resolve(p.id)
    await scoped(ctx, p.id, (key) => {
      const names = new Set(listTools(ctx.tools, key).map((x) => x.name))
      // A registry lease reads the preset's own layer. It cannot test visibility in a child Agent.
      for (const name of p.deny) {
        if (ctx.tools.checkGuards({ name, agent: key })?.reason !== '此预设已关闭该工具')
          throw Error('执行限制未生效 · ' + name)
      }
      if (!names.size) throw Error('没有可用工具')
    })
    return dispose
  } catch (e) {
    await dispose()
    throw e
  }
}
