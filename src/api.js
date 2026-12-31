export const api = async (action, body) => {
  const res = await fetch('/api/preset-studio', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, body }),
  })
  const value = await res.json().catch(() => {
    throw Error('接口异常')
  })
  if (!res.ok) throw Error(value.error || '请求失败')
  if (action === 'state') window.dispatchEvent(new CustomEvent('studio:notice', { detail: value.notice }))
  return value
}
export function purpose(name) {
  if (/^(subagent|list_agents|workflow|list_subagent)/.test(name)) return '多智能体'
  if (/^(skill|plugin_|cordis_)/.test(name)) return '技能与插件'
  if (/^(todo_|update_goal|create_goal)/.test(name)) return '任务规划'
  if (name === 'ask_user_question') return '用户交互'
  if (/^(read|glob|grep)/.test(name)) return '文件读取'
  if (['edit', 'write', 'apply_patch'].includes(name)) return '文件修改'
  if (/^(terminal_|pwsh|bash|job_)/.test(name)) return '终端与任务'
  if (name.startsWith('session_')) return '会话查询'
  if (/^(web_|anysearch)/.test(name)) return '网络'
  if (/^(project|projectKnowledge|projectMemory)/.test(name)) return '项目'
  return '其他'
}
