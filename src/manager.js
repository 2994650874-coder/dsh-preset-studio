import { startupScan, matches, drift, summarize } from './environment.js'
import { samples } from './samples.js'
import { auxiliaryReader, responder } from './validation-model.js'
import { hash, scan, register, standardTools } from './adapter.js'
import { normalize } from './store.js'
import { probe } from './probe.js'
import { lookup, upgradeNotes } from './note-cache.js'
import { analyze } from './analysis.js'
import { models, serviceMessage } from './llm.js'
import { ask } from './assistant.js'

export async function createManager(ctx, store, runProbe = probe, readAux = auxiliaryReader(ctx)) {
  const active = new Map(),
    issues = new Map(),
    requests = new Map()
  let busy = false,
    progress = null,
    translation = null,
    closed = false
  const current = () => store.get()
  const saveRecord = (record) => {
    const records = [...current().records]
    const index = records.findIndex((r) => r.id === record.id)
    records[index < 0 ? records.length : index] = record
    return store.save({ records })
  }
  async function enable(p) {
    if (closed) throw Error('插件已停用')
    const dispose = await register(ctx, p)
    if (closed) {
      await dispose()
      throw Error('插件已停用')
    }
    active.set(p.id, dispose)
  }
  async function disable(id) {
    await active.get(id)?.()
    active.delete(id)
  }
  const lifetime = new AbortController()
  ctx.effect(
    () => async () => {
      closed = true
      lifetime.abort()
      for (const controller of requests.values()) controller.abort()
      for (const id of active.keys()) await disable(id)
    },
    'studio:presets',
  )
  async function restore(records, c) {
    for (const r of records) {
      if (closed) return
      if (!matches(r, c)) {
        issues.set(r.id, drift(r, c))
        continue
      }
      try {
        if (!/^studio-[a-f0-9-]{36}$/.test(r.id) || r.active.id !== r.id) throw Error('预设标识无效')
        if (!r.environment)
          await saveRecord({
            ...r,
            active: { ...r.active, signature: c.signature },
            environment: c.environment,
          })
        if (!active.has(r.id)) await enable(r.active)
        issues.delete(r.id)
      } catch {
        issues.set(r.id, { kind: 'register', message: '预设注册失败，请检查配置后重试' })
      }
    }
  }
  async function startup() {
    const records = current().records.filter((r) => r.active && !r.disabled)
    if (!records.length) return
    try {
      const c = await startupScan(records, () => scan(ctx), lifetime.signal)
      await restore(records, c)
    } catch {
      if (!closed)
        for (const r of records)
          issues.set(r.id, { kind: 'api', message: '工具接口异常，请检查 DSH 和插件版本' })
    }
  }
  // Do not block other plugins from registering during startup.
  const ready = startup()
  async function view(catalog) {
    const model = current().analysisModel ?? null
    try {
      catalog ??= await scan(ctx)
    } catch (e) {
      catalog = {
        tools: [],
        components: [],
        plugins: [],
        extras: [],
        unavailable: e.message,
      }
    }
    let { notes, records } = current()
    if (model?.model && model?.provider) {
      notes = upgradeNotes(notes, [...catalog.tools, ...catalog.components], model)
    }
    return {
      ...catalog,
      notice: summarize(issues, current().records),

      model,
      components: catalog.components.map((t) => ({
        ...t,
        ...lookup(notes, t, model),
      })),
      tools: catalog.tools.map((t) => ({
        ...t,
        ...lookup(notes, t, model),
      })),
      records: records.map((r) => ({
        ...r,
        loaded: active.has(r.id),
        issue: issues.get(r.id)?.message,
        issueKind: issues.get(r.id)?.kind,
      })),
      progress,
      busy,
    }
  }
  async function change(action, body) {
    await ready
    if (closed) throw Error('插件已停用')
    if (action === 'notice') return summarize(issues, current().records)
    if (action === 'cancelAsk') {
      requests.get(body.requestId)?.abort()
      return { ok: true }
    }
    if (action === 'ask') {
      const id = body.requestId
      if (closed || typeof id !== 'string' || !id || requests.has(id)) throw Error('请求无效')
      const controller = new AbortController()
      requests.set(id, controller)
      try {
        const tools = await standardTools(ctx)
        return await ask(ctx.get('llm'), tools, current().notes, body, controller.signal)
      } finally {
        requests.delete(id)
      }
    }
    if (action === 'samples') return samples(ctx, current().records)
    if (action === 'state') {
      let catalog
      if (!busy && issues.size) {
        busy = true
        try {
          const retry = current().records.filter(
            (r) => r.active && !r.disabled && issues.has(r.id) && !active.has(r.id),
          )
          if (retry.length) {
            catalog = await scan(ctx).catch(() => null)
            if (catalog) await restore(retry, catalog)
          }
        } finally {
          busy = false
        }
      }
      return view(catalog)
    }
    if (action === 'models') return models(ctx.get('llm'))
    if (action === 'analysisProgress') {
      if (!translation || translation.id !== body.requestId) return null
      const { total, updates } = translation
      return { total, done: updates.length, updates: updates.slice(body.offset || 0) }
    }
    if (action === 'progress') return progress
    if (busy) throw Error('有操作正在进行，请稍后重试')
    busy = true
    try {
      let { records, notes } = current()
      const bodySaved = body.saved
      let model
      if (['ready', 'verify', 'analyze'].includes(action)) {
        try {
          model = await readAux()
        } catch (e) {
          if (e.code !== 'AUXILIARY_MODEL_UNAVAILABLE')
            return { serviceError: serviceMessage(e), readError: true }
        }
        if (!model) return { unconfigured: true }
        if (action === 'ready') return { ready: true }
      }
      const fingerprint = action === 'verify' ? hash(['online', model.provider, model.model]) : null
      const prev = records.find((r) => r.id === body.id)

      const loaded = prev && active.has(prev.id)
      if (action === 'toggle') {
        if (!prev?.active || prev.active.id !== body.id || !/^studio-[a-f0-9-]{36}$/.test(body.id))
          throw Error('请先验证预设')
        let updated = prev
        if (body.enabled) {
          const catalog = await scan(ctx)
          if (!matches(prev, catalog)) {
            await saveRecord({ ...prev, disabled: false })
            issues.set(prev.id, drift(prev, catalog))
            return { needsCheck: true }
          }
          if (!loaded) await enable(prev.active)
          if (!prev.environment)
            updated = {
              ...prev,
              environment: catalog.environment,
              active: { ...prev.active, signature: catalog.signature },
            }
        } else await disable(prev.id)
        try {
          await saveRecord({ ...updated, disabled: !body.enabled })
          issues.delete(prev.id)
        } catch (e) {
          if (!loaded) await disable(prev.id)
          else if (!active.has(prev.id)) await enable(prev.active)
          throw e
        }
        return { ok: true }
      }
      if (action === 'remove') {
        if (!prev) throw Error('未找到自定义预设')
        await disable(prev.id)
        try {
          await store.save({ records: records.filter((r) => r !== prev) })
        } catch (e) {
          if (loaded) await enable(prev.active)
          throw e
        }
        issues.delete(prev.id)
        progress = null
      } else if (action === 'analyze') {
        const catalog = await scan(ctx)

        const upgraded = upgradeNotes(notes, [...catalog.tools, ...catalog.components], model)
        if (upgraded !== notes) await store.save({ notes: upgraded })
        let saved = upgraded
        const queues = [catalog.tools, catalog.components].map((items) =>
          items.filter((t) => !lookup(saved, t, model).note),
        )
        translation = { id: body.requestId, total: queues[0].length + queues[1].length, updates: [] }
        for (const pending of queues) {
          for (let i = 0; i < pending.length; i += 20) {
            if (closed) throw Error('插件已停用')
            const batch = pending.slice(i, i + 20)
            try {
              saved = await analyze(ctx.get('llm'), model, batch, saved)
            } catch (e) {
              return {
                serviceError:
                  e instanceof SyntaxError || e.message?.startsWith('分析结果')
                    ? '分析结果格式异常，请重试'
                    : serviceMessage(e),
              }
            }
            await store.save({ notes: saved, analysisModel: model })
            for (const item of batch)
              translation.updates.push({
                scope: item.scope || 'tools',
                name: item.name,
                note: lookup(saved, item, model).note,
              })
          }
        }
        if (saved === upgraded) {
          if (
            current().analysisModel?.provider !== model.provider ||
            current().analysisModel?.model !== model.model
          )
            await store.save({ analysisModel: model })
          return { duplicate: true }
        }
      } else if (['draft', 'verify'].includes(action)) {
        const catalog = await scan(ctx)

        const names = catalog.tools.map((t) => t.name)
        if (action === 'verify' && body.saved && !prev) throw Error('未找到自定义预设')
        if (action === 'verify' && prev && body.saved) {
          const target = prev.draft || prev.active
          if (!target || prev.disabled) throw Error('请先启用预设')
          if (
            !prev.draft &&
            loaded &&
            !prev.error &&
            prev.baseline &&
            prev.fingerprint === fingerprint &&
            target.signature === catalog.signature
          )
            return { duplicate: true }
          const removed = prev.baseline?.filter((n) => !names.includes(n)) || []
          if (removed.length && prev.review !== catalog.signature) return { removed }
          body = { ...target, signature: catalog.signature }
        }
        if (body.signature !== catalog.signature) throw Error('扫描结果已变化，请刷新后再保存')
        const p = normalize(body, records, catalog)
        const roster = await ctx.agentPresets.list()
        if (
          roster.some((x) => x.id !== p.id && (x.name === p.name || x.id === p.name)) ||
          p.name === '标准模式'
        )
          throw Error('预设名称已使用')

        const baseline = prev?.baseline || names
        const added = names.filter((n) => !baseline.includes(n))
        if (
          action === 'draft' &&
          prev &&
          !prev.error &&
          JSON.stringify(prev.draft || prev.active) === JSON.stringify(p) &&
          prev.baseline
        ) {
          if (prev.added?.length) await saveRecord({ ...prev, added: [] })
          return { id: p.id }
        }
        const draft = {
          ...prev,
          baseline,
          review: action === 'draft' ? catalog.signature : prev?.review,
          id: p.id,
          draft: p,
          error: undefined,
          failure: undefined,
          added: undefined,
        }
        await saveRecord(draft)
        progress = null
        if (action === 'verify') {
          const step = (percent, label) => {
            progress = { id: p.id, percent, label }
          }
          let stage = 1
          step(15, '配置和标准预设已检查')
          try {
            stage = 2
            step(35, '正在运行隔离的 DSH 请求')
            const result = await runProbe(p, step, responder(model, ctx.get?.('llm')))
            step(75, '临时数据已清理，正在核对宿主配置')
            if ((await scan(ctx)).signature !== catalog.signature) throw Error('验证期间工具清单变化，请重试')
            stage = 3
            const wasLoaded = active.has(p.id)
            await disable(p.id)
            try {
              await enable(p)
              step(95, '正在保存验证结果')
              await saveRecord({
                id: p.id,
                baseline: names,
                environment: catalog.environment,
                added,
                active: p,
                result,
                fingerprint,
                verifiedAt: Date.now(),
              })
            } catch (e) {
              await disable(p.id)
              if (wasLoaded) await enable(prev.active)
              throw e
            }
            issues.delete(p.id)
            step(100, '成功')
          } catch (e) {
            const message = e.killed
              ? '无头测试超时'
              : e.cmd
                ? '无头 DSH 未完成，请检查宿主版本与路径'
                : e.message.slice(0, 200)
            progress = { ...progress, stage, failed: true, label: message }
            if (message === '测试模型不可用') {
              if (prev && bodySaved) await saveRecord(prev)
              return { id: p.id, progress, serviceError: serviceMessage(e.cause) }
            }
            await saveRecord({ ...draft, failure: stage, error: message })
          }
        }
        return { id: p.id, progress }
      } else throw Error('不支持的操作')
      return { ok: true }
    } finally {
      translation = null
      busy = false
    }
  }
  return change
}
