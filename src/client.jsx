import { TestPicker } from './test-picker.jsx'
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
  const [test, choose] = useState(null),
    [failed, fail] = useState(false)
  const running = useRef(false)
  async function run(action, body = {}) {
    if (running.current) return
    if (action === 'verify') {
      if (!test)
        return notice({
          title: '请选择测试模型',
          message: '在「自定义预设」右侧展开「测试」，选择模型并确定。',
        })
      body = { ...body, test }
    }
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
      const result =
        action === 'model' ? await api('selectAnalysis', { model: body }) : await api(action, body)
      if (checking && (result.serviceError || result.progress?.percent === 100)) fail(!!result.serviceError)
      active = false
      clearInterval(timer)
      const next = ['state', 'model'].includes(action)
        ? result
        : await api('state', {
            model: action === 'analyze' ? body.model : null,
          })
      set(next)
      if (action === 'draft') flash(result.id)
      if (result.needsCheck)
        notice({
          title: '需要重新验证',
          message: '工具或标准预设已变化。验证通过后才能启用。',
        })
      if (result.duplicate)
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
  function open(r) {
    flash('')
    report('')
    edit(r)
  }
  return (
    <div className="ps-root">
      <style>{styles}</style>
      <div className="studioBoard">
        <TestPicker
          value={test}
          failed={failed}
          busy={busy}
          save={(m) => {
            choose(m)
            fail(false)
          }}
        />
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
          {...{ data, record, error, busy, run, notice }}
          close={() => {
            report('')
            set((d) => ({
              ...d,
              model: null,
              tools: d.tools.map((t) => ({ ...t, note: undefined })),
              components: d.components.map((t) => ({ ...t, note: undefined })),
            }))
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
