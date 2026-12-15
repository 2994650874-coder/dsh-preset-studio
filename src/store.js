import { readFile, mkdir, writeFile, rename, unlink } from 'node:fs/promises'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { homedir } from 'node:os'

export async function openStore(
  root = join(process.env.DSH_HOME || join(homedir(), '.dsh'), 'preset-studio'),
) {
  const path = join(root, 'settings.json')
  await mkdir(root, { recursive: true })
  let state = { records: [], notes: {}, model: null }
  try {
    state = JSON.parse(await readFile(path, 'utf8'))
    state.model = null
    if (!Array.isArray(state.records) || !state.notes) throw Error('配置损坏，已停止读取')
  } catch (e) {
    if (e.code !== 'ENOENT') throw e
  }
  return {
    get: () => state,
    async save(patch) {
      const next = { ...state, ...patch },
        temp = path + '.' + randomUUID()
      try {
        await writeFile(temp, JSON.stringify(next, null, 2), { flag: 'wx', mode: 0o600 })
        await rename(temp, path)
        state = next
      } finally {
        await unlink(temp).catch(() => {})
      }
    },
  }
}
export function normalize(input, records, catalog) {
  const name = String(input.name ?? '').trim(),
    prompt = String(input.prompt ?? '').trim()
  if (!name || name.length > 40 || /[\r\n]/.test(name)) throw Error('名称需为 1–40 个字符')
  if (prompt.length > 4000 || prompt.includes('{{')) throw Error('角色说明最多 4000 字，暂不支持模板变量')
  if (input.id && !records.some((r) => r.id === input.id)) throw Error('只能编辑本插件创建的预设')
  if (records.some((r) => r.id !== input.id && [r.active?.name, r.draft?.name].includes(name)))
    throw Error('名称已使用')
  const known = new Set(catalog.tools.map((t) => t.name))
  if (!Array.isArray(input.deny) || input.deny.some((n) => !known.has(n) || n === 'run_code'))
    throw Error('工具清单已变化，请重新扫描')
  const deny = [...new Set(input.deny)].sort()
  return { id: input.id || 'studio-' + randomUUID(), name, prompt, deny, signature: catalog.signature }
}
