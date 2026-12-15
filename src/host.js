import { existsSync } from 'node:fs'
import { join, delimiter } from 'node:path'
export function hostExe() {
  const env = process.env
  if (env.STUDIO_DSH_EXE) return env.STUDIO_DSH_EXE
  if (process.versions.electron) return process.execPath
  const dirs = [
    env.LOCALAPPDATA && join(env.LOCALAPPDATA, 'Programs'),
    env.ProgramFiles,
    ...(env.PATH || '').split(delimiter),
  ]
  for (const dir of dirs.filter(Boolean))
    for (const sub of ['DeepSeek Harness', '']) {
      const file = join(dir, sub, 'DeepSeek Harness.exe')
      if (existsSync(file)) return file
    }
  throw Error('未找到 DSH，请通过 STUDIO_DSH_EXE 指定桌面程序路径')
}
