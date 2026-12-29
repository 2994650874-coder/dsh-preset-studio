import { complete } from './llm.js'
export function auxiliaryReader(ctx) {
  let slot
  return async () => {
    const service = ctx.get('auxiliaryModel')
    if (!service?.constructor?.bindSlot) return null
    slot ??= service.constructor.bindSlot(ctx, {
      id: 'preset-studio',
      label: '预设管理器',
      defaultModel: 'auxiliary',
      defaultEffort: 'inherit',
    })
    // Never supply a primary fallback for automatic selection.
    const { route } = await slot.resolve(undefined, AbortSignal.timeout(8000))
    return route?.provider && route?.model ? route : null
  }
}
export function responder(selection, llm) {
  return (signal) =>
    complete(llm, selection, [['user', 'Respond CHECK_OK']], 128, signal, 'preset-studio-check')
}
