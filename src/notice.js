import { api } from './api.js'
import css from './notice.css'

function copy(n) {
  const names = n.names?.map((name) => '「' + name + '」').join('、')
  const affected = (names ? names + (n.count > 2 ? '等' : '') + ' ' : '') + n.count + ' 个预设暂未启用。'
  if (n.kind === 'api') return ['工具接口异常', '无法读取 DSH 工具清单。', '请检查 DSH 和插件版本。']
  if (n.kind === 'register') return ['预设注册失败', affected, '请检查预设配置后重试。']
  const changes = [
    n.added && '新增 ' + n.added + ' 个工具',
    n.removed && '移除 ' + n.removed + ' 个工具',
    n.changed && n.changed + ' 个工具参数变化',
    n.standard && '标准预设变化',
  ].filter(Boolean)
  return ['请复检预设插件', changes.length ? changes.join('，') + '。' : '旧版验证记录需复核。', affected]
}

export function watchNotice(ctx) {
  let card,
    timer,
    closed = false,
    sequence = 0,
    dismissed = new Set()
  function render(n) {
    card?.remove()
    if (!n) {
      dismissed.clear()
      return
    }
    if (dismissed.has(n.kind)) return
    const [title, reason, tip] = copy(n)
    card = document.createElement('section')
    card.className = 'studio-notice ' + n.kind
    card.setAttribute('role', 'alert')
    function add(tag, text) {
      const node = document.createElement(tag)
      node.textContent = text
      card.append(node)
      return node
    }
    add('style', css)
    const dismiss = () => {
      dismissed.add(n.kind)
      card.remove()
    }
    const close = add('button', '×')
    close.setAttribute('aria-label', '关闭预设提醒')
    close.onclick = (e) => {
      e.stopPropagation()
      dismiss()
    }
    add('strong', '预设管理器 · ' + title)
    add('div', reason)
    add('div', tip)
    const go = add('button', '前往预设管理器 ›')
    card.onclick = () => {
      const nav = ctx.get('pluginNavigation')
      if (!nav) {
        go.textContent = '请打开「插件 → 预设管理器 → 设置」'
        return
      }
      nav.openBundle('dsh-preset-studio')
      dismiss()
    }
    document.body.append(card)
  }
  async function load(attempt = 0) {
    const id = ++sequence
    try {
      const n = await api('notice')
      if (!closed && id === sequence) render(n)
    } catch {
      if (!closed && id === sequence && attempt < 3)
        timer = setTimeout(() => load(attempt + 1), 600 * (attempt + 1))
    }
  }
  function refresh(e) {
    clearTimeout(timer)
    sequence++
    render(e.detail)
  }
  window.addEventListener('studio:notice', refresh)
  load()
  return () => {
    closed = true
    clearTimeout(timer)
    card?.remove()
    window.removeEventListener('studio:notice', refresh)
  }
}
