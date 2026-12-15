import { hash } from './adapter.js'

const scope = (t) => t.scope || 'tools'
const key = (t, m) => hash([3, scope(t), t.name, m.provider, m.model])
const legacy = (t, m) => hash([2, scope(t), t.name, t.description, m.provider, m.model])

export function saveNote(notes, t, m, result) {
  notes[key(t, m)] = {
    version: 3,
    scope: scope(t),
    title: t.name,
    content: t.description,
    parametersHash: t.parametersHash ?? null,
    group: result.group,
    summary: result.summary,
  }
  delete notes[legacy(t, m)]
}

export function upgradeNotes(notes, items, m) {
  let next = notes
  for (const item of items) {
    const old = notes[legacy(item, m)]
    if (!old || notes[key(item, m)]) continue
    if (next === notes) next = { ...notes }
    saveNote(next, item, m, old)
  }
  return next
}

export function lookup(notes, t, m) {
  if (!m?.provider || !m.model) return {}
  const entry = notes[key(t, m)]
  if (!entry) return {}
  if (
    entry.version !== 3 ||
    entry.scope !== scope(t) ||
    entry.title !== t.name ||
    entry.content !== t.description ||
    entry.parametersHash !== (t.parametersHash ?? null) ||
    !entry.summary
  )
    return { changed: true }
  return { note: { group: entry.group, summary: entry.summary } }
}
