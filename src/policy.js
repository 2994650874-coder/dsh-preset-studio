// Mounted only inside a Studio preset. Restriction controls visibility, guard blocks direct calls.
export const inject = ['tools']
export function apply(ctx, config) {
  const denied = new Set(config.deny)
  if (!denied.size) return
  ctx.effect(() => ctx.tools.restrict({ deny: [...denied] }), 'studio:visibility')
  ctx.effect(
    () => ctx.tools.guard((call) => (denied.has(call.name) ? '此预设已关闭该工具' : undefined)),
    'studio:execution',
  )
}
