import { setTimeout as sleep } from 'node:timers/promises'

export function matches(r, c) {
  return r.active.signature === c.signature || (!r.environment && r.active.signature === c.legacySignature)
}

// All presets share a scan. Only retry a mismatch or an unavailable registry.
export async function startupScan(records, read, signal, wait = sleep) {
  const delays = [0, 350, 850, 1800, 3000]
  for (const delay of delays) {
    const last = delay === delays.at(-1)
    if (delay) await wait(delay, undefined, { signal })
    signal.throwIfAborted()
    try {
      const c = await read()
      if (records.every((r) => matches(r, c)) || last) return c
    } catch (e) {
      if (last) throw e
    }
  }
}

export function drift(r, c) {
  const before = new Set(r.baseline || []),
    now = new Set(c.tools.map((t) => t.name))
  const added = [...now].filter((n) => !before.has(n))
  const removed = [...before].filter((n) => !now.has(n))
  const changed = r.environment
    ? [...now].filter((n) => before.has(n) && r.environment.tools[n] !== c.environment.tools[n])
    : []
  const standard = r.environment && r.environment.standard !== c.environment.standard
  const labels = [
    added.length && '新增 ' + added.length + ' 项',
    removed.length && '移除 ' + removed.length + ' 项',
    changed.length && '参数变化 ' + changed.length + ' 项',
    standard && '标准预设变化',
  ].filter(Boolean)
  return {
    kind: 'review',
    added,
    removed,
    changed,
    standard: !!standard,
    message: labels.join('，') || '旧版验证记录需复核',
  }
}

export function summarize(issues, records = []) {
  const all = [...issues.values()]
  if (!all.length) return null
  const names = records
    .filter((r) => issues.has(r.id))
    .slice(0, 2)
    .map((r) => r.active.name)
  const error = all.find((t) => t.kind === 'api') || all.find((t) => t.kind === 'register')
  if (error) return { kind: error.kind, count: all.length, names }
  const count = (k) => new Set(all.flatMap((t) => t[k])).size
  return {
    kind: 'review',
    count: all.length,
    names,
    added: count('added'),
    removed: count('removed'),
    changed: count('changed'),
    standard: all.some((t) => t.standard),
  }
}
