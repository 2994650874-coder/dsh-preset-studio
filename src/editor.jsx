import { SamplePicker } from './sample-picker.jsx'
import { Helper, useAssistant } from './helper.jsx'
import React, { useRef, useState, useEffect } from 'react'
import { ModelHint, Search } from './controls.jsx'
import { api, purpose } from './api.js'
function motion(d, reverse) {
  const current = d.getAnimations().find((a) => a.id === 'studio' && a.playState === 'running')
  if (current) {
    current.reverse()
    return current.finished
  }
  return d.animate(
    [
      { clipPath: 'inset(50% 0 round 12px)', opacity: 0 },
      { clipPath: 'inset(0 0 round 12px)', opacity: 1 },
    ],
    {
      id: 'studio',
      duration: matchMedia('(prefers-reduced-motion:reduce)').matches ? 0 : 250,
      direction: reverse ? 'reverse' : 'normal',
      easing: 'cubic-bezier(.38,0,.62,1)',
    },
  ).finished
}
export function Editor({ data, record, run, notice, error, busy, close }) {
  const dialog = useRef(),
    area = useRef(),
    closing = useRef(false)
  const [sample, choose] = useState(null)
  const assistant = useAssistant(dialog)
  const [form, set] = useState(() => ({
    ...(record?.draft || record?.active || { name: '', prompt: '', deny: [] }),
    signature: data.signature,
  }))
  const [role, expand] = useState(false),
    [query, search] = useState(''),
    [parts, show] = useState(false),
    [models, list] = useState([]),
    [hint, say] = useState('')
  useEffect(() => {
    const d = dialog.current
    d.showModal()
    motion(d, false)
    api('models')
      .then(list)
      .catch(() => say('无法读取模型列表，仍可编辑预设。'))
    return () => d.close()
  }, [])
  async function finish(save) {
    if (busy || closing.current) return
    closing.current = true
    if (save && !(await run('draft', form))) {
      closing.current = false
      return
    }
    if (dialog.current) {
      await motion(dialog.current, true)
      close()
    }
  }
  const changed = [...data.tools, ...data.components].filter((t) => t.changed).map((t) => t.name)
  const missing = form.deny.filter((n) => !data.tools.some((t) => t.name === n))
  const removed = record?.baseline?.filter((n) => !data.tools.some((t) => t.name === n)) || []
  const [analysisStatus, updateStatus] = useState(null)
  async function analyze() {
    updateStatus({ reading: true })
    say('正在核对工具和标准预设组件的已有说明…')
    const result = await run('analyze')
    const failed = result?.unconfigured || result?.serviceError
    updateStatus(failed ? result : null)
    say(result && !failed && !result.duplicate ? '已更新工具和标准预设组件说明。' : '')
  }
  const groups = new Map()
  for (const t of data.tools) {
    const k = purpose(t.name) === '其他' ? t.note?.group || '其他' : purpose(t.name)
    if (
      ![t.name, t.description, k, t.note?.summary]
        .join(' ')
        .toLowerCase()
        .includes(query.trim().toLowerCase())
    )
      continue
    if (!groups.has(k)) groups.set(k, [])
    groups.get(k).push(t)
  }
  const cards = (items, tool) => (
    <div className="grid">
      {items.map((t) => {
        const enabled = !form.deny.includes(t.name)
        return (
          <div className="card" key={t.name}>
            <div className="row">
              <button
                title={t.name}
                onClick={() =>
                  notice({
                    title: t.name,
                    message: [t.note?.summary, t.description || '暂无原始说明'].filter(Boolean).join('\n\n'),
                  })
                }
              >
                <b>{t.name}</b>
              </button>
              {tool && (
                <button
                  className="toggle"
                  role="switch"
                  aria-label={t.name}
                  aria-checked={enabled}
                  disabled={t.name === 'run_code'}
                  onClick={() =>
                    set({
                      ...form,
                      deny: enabled ? [...form.deny, t.name] : form.deny.filter((n) => n !== t.name),
                    })
                  }
                />
              )}
            </div>
            <p title={t.note?.summary}>{t.note?.summary}</p>
          </div>
        )
      })}
    </div>
  )
  return (
    <dialog
      className="editor"
      ref={dialog}
      aria-label="预设编辑器"
      onCancel={(e) => {
        e.preventDefault()
        if (assistant.open) assistant.hide()
        else finish(false)
      }}
    >
      <header>
        <b>{form.id ? '编辑预设' : '新建预设'}</b>
        {assistant.button}
      </header>
      <article>
        <div className="identity">
          <label className="row">
            <span>
              预设名称<small id="hint">显示在新对话的模式列表中</small>
            </span>
            <input
              id="name"
              maxLength={40}
              placeholder="输入名称"
              value={form.name}
              onChange={(e) => set({ ...form, name: e.target.value })}
            />
          </label>
          <div className="roleBar">
            <button
              className="role"
              aria-expanded={role}
              onClick={() => {
                expand(!role)
                if (!role) requestAnimationFrame(() => area.current?.focus({ preventScroll: true }))
              }}
            >
              <b>角色说明</b>
              <span>{!role && (form.prompt.trim() || '继承标准模式')}</span>
              <em>{role ? '收起' : '编辑'}</em>
            </button>
            {role && <SamplePicker value={sample} choose={choose} />}
          </div>
          <div className="rolePanel" aria-hidden={!role}>
            <div>
              <div className={sample ? 'split dual' : 'split'}>
                <textarea
                  aria-label="角色说明"
                  ref={area}
                  disabled={!role}
                  rows={4}
                  maxLength={4000}
                  placeholder="描述角色和工作方式，留空继承标准模式。"
                  value={form.prompt}
                  onChange={(e) => set({ ...form, prompt: e.target.value })}
                />
                {sample && (
                  <pre key={sample.id} aria-label="样本原文" tabIndex={role ? 0 : -1}>
                    {sample.text || '没有可读取的角色说明。'}
                  </pre>
                )}
              </div>
            </div>
          </div>
        </div>
        <div className="head">
          <h2>工具 · 已关闭 {form.deny.length} 个</h2>
          <div className="right">
            <Search query={query} change={search} />
            <ModelHint status={analysisStatus} />
            <button className="auxButton analyze" disabled={busy} onClick={analyze}>
              分析
            </button>
          </div>
        </div>
        {changed.length > 0 && <p>工具或组件定义已更新 · {changed.join('、')}。点击「分析」更新说明。</p>}
        {removed.length > 0 && <p>已移除的工具：{removed.join('、')}</p>}
        {missing.length > 0 && (
          <button onClick={() => set({ ...form, deny: form.deny.filter((n) => !missing.includes(n)) })}>
            移除失效项 · {missing.join('、')}
          </button>
        )}
        {record?.added?.length > 0 && <p>新增工具：{record.added.join('、')}</p>}
        <div>
          {[...groups].map(([k, items]) => (
            <section key={k}>
              <h3>{k}</h3>
              {cards(items, true)}
            </section>
          ))}
          {!groups.size && <p>没有匹配的工具</p>}
        </div>
        <div className="head">
          <h2>
            <button className="fold" aria-expanded={parts} onClick={() => show(!parts)}>
              标准预设组件 · {data.components.length}
            </button>
          </h2>
        </div>
        {parts && (
          <>
            <p>组件只读。会话额外工具由 DSH 管理。{data.extras.join('、')}</p>
            {cards(data.components, false)}
            <button
              onClick={async () => {
                const result = await run('state')
                if (result) set({ ...form, signature: result.signature })
              }}
            >
              重新扫描
            </button>
          </>
        )}
      </article>
      <Helper visible={assistant.open} models={models} data={data} deny={form.deny} />
      <footer>
        <small role={error ? 'alert' : 'status'}>
          {error ||
            hint ||
            '分析会发送工具及组件的名称和说明，会使用 DSH 辅助模型额度。保存后请在卡片上验证。'}
        </small>
        <div className="right">
          <button disabled={busy} onClick={() => finish(false)}>
            取消
          </button>
          <button
            id="save"
            disabled={busy || !form.name.trim() || !!missing.length || !!data.unavailable}
            onClick={() => finish(true)}
          >
            保存预设
          </button>
        </div>
      </footer>
    </dialog>
  )
}
