export const stages = [
  [18, '工具扫描'],
  [43, '预设规则'],
  [70, '无头测试'],
  [96, '注册与保存'],
]
export function failure(message = '', stage = -1) {
  const fail = (i, msg, tip) => ['fail', '异常', stages[i]?.[0] ?? 100, i, msg, tip]
  if (/接口|fetch|network|not a function|HTTP|服务不可用/i.test(message))
    return fail(-1, '接口异常', '请检查更新，或联系作者。')
  if (/变化|变更/.test(message)) return ['warn', '复验', 0, -1, '工具环境已变化', '请核对工具后重新验证。']
  if (/工具清单为空/.test(message)) return fail(0, '工具扫描 · 未取得工具列表。', '检查 DSH 运行状态后重试。')
  if (/标准预设声明|限制未生效|权限|保留名/.test(message))
    return fail(1, '预设规则 · ' + message, '请核对工具开关和插件版本。')
  if (/名称已使用/.test(message)) return fail(1, '预设名称已被占用。', '修改预设名称后重新验证。')
  if (/ENOSPC/.test(message)) return fail(3, '保存失败 · 磁盘空间不足。', '释放空间后重试。')
  if (/EACCES|EPERM|EROFS/.test(message))
    return fail(stage === 2 ? 2 : 3, '无法访问本机文件。', '检查目录权限后重试。')
  if (message.includes('CHECK_OK'))
    return fail(2, '无头测试 · 回复不符合要求。', '请检查 DSH 辅助模型后重试。')
  if (stage === 2)
    return fail(
      2,
      /工具与预设|角色说明/.test(message)
        ? message
        : /超时/.test(message)
          ? '无头测试 · 请求超时。'
          : '无头测试 · 请求未完成。',
      '检查本机 DSH 和预设配置后重试。',
    )
  if (stage === 3) return fail(3, '注册或保存失败。', '请检查插件状态及存储权限。')
  return fail(-1, '验证异常', '请重新验证，若问题持续，请联系作者。')
}
export function status(r, data) {
  if (r.disabled) return ['off', '停用', 100]
  if (data.unavailable) return failure(data.unavailable)
  if (r.error) return failure(r.error, r.failure)
  if (r.issueKind === 'register') return failure(r.issue, 3)
  if (r.issueKind === 'api') return failure(r.issue)
  const removed = (r.baseline || []).filter((n) => !data.tools.some((t) => t.name === n))
  if (removed.length && r.review !== data.signature)
    return [
      'warn',
      '移除',
      18,
      0,
      '工具扫描 · 减少 ' + removed.length + ' 项。',
      '打开预设，核对后保存并复验。',
    ]
  if (r.issueKind === 'review') return ['warn', '复验', 0, -1, r.issue, '请核对预设后重新验证。']
  if (r.issue) return failure(r.issue, 3)
  if (!r.active || r.draft) return ['idle', r.active ? '复验' : '验证', 0]
  if (!r.loaded) return failure('预设尚未注册', 3)
  if (r.active.signature !== data.signature) return failure('环境变化')
  if (r.added?.length)
    return [
      'warn',
      '新增',
      100,
      0,
      '工具扫描 · 发现 ' + r.added.length + ' 个新增工具。',
      '打开预设，选择是否使用新工具。',
    ]
  return ['ok', '成功', 100]
}
