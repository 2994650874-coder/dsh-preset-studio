import { watchNotice } from './notice.js'
import { ModelHint } from './controls.jsx'
import React, { useEffect, useState, useRef } from 'react'
import styles from './styles.css'
import { api } from './api.js'
import { Tile, Popup } from './gallery.jsx'
import { Editor } from './editor.jsx'
import { failure } from './status.js'
function Panel() {
  const [data, set] = useState(),
    [error, report] = useState(''),
    [busy, lock] = useState(false),
    [modal, notice] = useState(null),
    [record, edit] = useState(null),
    [live, step] = useState({}),
    [fresh, flash] = useState('')
  const [ready, confirmReady] = useState(false),
    [status, showStatus] = useState(null)
  const running = useRef(false)
  async function run(action, body = {}) {
    if (running.current) return
    if (action === 'verify' && !ready) {
      showStatus({ prompt: true })
      return
    }
    if (action === 'ready') showStatus({ reading: true })
    running.current = true
    lock(true)
    report('')
    const id = body.id,
      checking = action === 'verify'
    let timer,
      last = 0,
      active = true
    const mark = (value) => step((old) => ({ ...old, [id]: value }))
    if (checking) {
      mark(['running', '0%', last])
      timer = setInterval(async () => {
        try {
          const p = await api('progress')
          if (active && p?.id === id && !p.failed && p.percent >= last && p.percent < 100) {
            last = p.percent
            mark(['running', last + '%', last])
          }
        } catch {
          if (active) mark(['wait', '等待', last, -1, '进度暂时失联', '正在等待最终结果，请勿重复提交。'])
        }
      }, 400)
    }
    try {
      const result = await api(action, body)
      active = false
      clearInterval(timer)
      if (checking || action === 'ready') {
        const valid = !result.unconfigured && !result.readError
        confirmReady(valid)
        showStatus(result)
        if (action === 'ready') return result
      }
      const next = action === 'state' ? result : await api('state')
      set(next)
      if (action === 'draft') flash(result.id)
      if (result.needsCheck)
        notice({
          title: '需要重新验证',
          message: '工具或标准预设已变化。验证通过后才能启用。',
        })
      if (result.duplicate && action !== 'analyze')
        notice({
          title: '无需重复验证',
          message: '预设内容、工具环境和测试模型均未变化，已保留上次的成功结果。',
        })
      if (result.removed)
        notice({
          title: '工具已移除',
          message: result.removed.join('、') + '。请在编辑器中核对并保存。',
        })
      if (action === 'state') step({})
      else if (id) mark(null)
      return result
    } catch (e) {
      if (checking) {
        const message = String(e.message)
        if (/fetch|network/i.test(message)) {
          mark(['wait', '待查', last, -1, '验证结果未确认', '请刷新预设列表，核对启用状态。'])
          try {
            const next = await api('state')
            set(next)
            if (next.progress?.id === id && (next.progress.failed || next.progress.percent === 100))
              mark(null)
          } catch {}
        } else mark(failure(message))
      } else if (action === 'ready') {
        confirmReady(false)
        showStatus({ readError: true, serviceError: '插件接口异常，请重试' })
      } else report(e.message || '接口异常')
    } finally {
      active = false
      clearInterval(timer)
      running.current = false
      lock(false)
    }
  }
  useEffect(() => {
    run('state')
  }, [])
  function mergeNotes(updates) {
    set((prev) => {
      const next = { ...prev }
      for (const scope of ['tools', 'components']) {
        const notes = new Map(updates.filter((t) => t.scope === scope).map((t) => [t.name, t.note]))
        if (notes.size)
          next[scope] = prev[scope].map((t) =>
            notes.has(t.name) ? { ...t, note: notes.get(t.name), changed: false } : t,
          )
      }
      return next
    })
  }
  async function open(r) {
    const latest = await run('state')
    if (!latest) return
    flash('')
    report('')
    edit(latest.records.find((item) => item.id === r.id) ?? r)
  }
  return (
    <div className="ps-root">
      <style>{styles}</style>
      <div className="studioBoard">
        <div className="testBar">
          <b>自定义预设</b>
          <div className="testArea">
            <ModelHint status={status} />
            <button className="auxButton" disabled={busy} onClick={() => run('ready')}>
              就绪
            </button>
          </div>
        </div>
        {!record && (error || data?.unavailable || Object.values(live).some((x) => x?.[0] === 'wait')) && (
          <div role="alert">
            {error || data?.unavailable}
            <button onClick={() => run('state')}>重新读取</button>
          </div>
        )}
        {data && (
          <div id="tiles">
            {data.records.map((r) => (
              <Tile
                key={r.id}
                {...{
                  data,
                  r,
                  busy,
                  notice,
                  run,
                  edit: open,
                  override: live[r.id],
                  fresh: fresh === r.id,
                }}
              />
            ))}
            <button id="add" disabled={busy || !!data.unavailable} onClick={() => open({})}>
              <svg
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                aria-hidden="true"
              >
                <path d="M12 4v16M4 12h16" />
              </svg>
              新建预设
            </button>
          </div>
        )}
      </div>
      {record && (
        <Editor
          {...{ data, record, error, busy, run, notice, mergeNotes }}
          close={() => {
            report('')
            edit(null)
          }}
        />
      )}
      {modal && <Popup {...modal} close={() => notice(null)} />}
    </div>
  )
}
export default {
  inject: ['slots'],
  apply(ctx) {
    ctx.effect(() => watchNotice(ctx), 'studio:notice')
    ctx.effect(
      () =>
        ctx.slots.inject('plugins.bundle.config', () =>
          ctx.slots.register(
            {
              name: 'plugins.bundle.config',
              key: 'dsh-preset-studio',
            },
            ({ view }) => (view === 'page' ? <Panel /> : null),
          ),
        ),
      'studio:settings',
    )
  },
}
