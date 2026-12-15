import { openStore } from './src/store.js'
import { createManager } from './src/manager.js'
import { installProbe } from './src/fixture.js'

export const inject = ['agentPresets', 'tools']
export async function apply(ctx, config) {
  if (config?.probe) return installProbe(ctx, config.probe)
  const change = await createManager(ctx, await openStore())
  ctx.inject(['connection'], (scope) => {
    scope.effect(
      () =>
        scope.connection.fetch.register({
          path: '/api/preset-studio',
          methods: ['POST'],
          requestBody: 'buffered',
          async fetch(request) {
            try {
              if (request.headers.get('content-type')?.split(';')[0] !== 'application/json')
                return new Response(null, { status: 415 })
              const { action, body } = await request.json()
              return Response.json(await change(action, body ?? {}))
            } catch (e) {
              return Response.json({ error: String(e.message).slice(0, 240) }, { status: 400 })
            }
          },
        }),
      'studio:api',
    )
  })
}
