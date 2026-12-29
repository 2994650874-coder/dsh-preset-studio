import React, { useState, useRef, useEffect } from 'react'
import { stages, status } from './status.js'
export function Popup({ title, message, confirm, close }) {
  const ref = useRef()
  useEffect(() => {
    const d = ref.current
    d.showModal()
    return () => d.close()
  }, [])
  return (
    <dialog id="remove" aria-label={title} ref={ref} onCancel={close}>
      <h2>{title}</h2>
      <p>{message}</p>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          close()
          confirm?.()
        }}
      >
        {confirm && (
          <button type="button" onClick={close}>
            取消
          </button>
        )}
        <button id="save">{confirm ? '确认删除' : '知道了'}</button>
      </form>
    </dialog>
  )
}
export function Tile({ r, data, edit, run, notice, busy, override, fresh }) {
  const p = r.draft || r.active
  const [kind, label, percent, node, msg, tip] = override || status(r, data)
  const [menu, setMenu] = useState(false),
    ref = useRef()
  useEffect(() => {
    if (!menu) return
    const outside = (e) => {
      if (!ref.current?.contains(e.target)) setMenu(false)
    }
    document.addEventListener('pointerdown', outside)
    return () => document.removeEventListener('pointerdown', outside)
  }, [menu])
  return (
    <div
      data-kind={kind}
      className={
        'preset ' + (msg ? 'notice ' : '') + (percent !== 100 ? 'review ' : '') + (fresh ? 'fresh' : '')
      }
      onKeyDown={(e) => {
        if (e.key === 'Escape') setMenu(false)
      }}
    >
      <button className="openTile" disabled={busy} onClick={() => edit(r)}>
        <b title={p.name}>{p.name}</b>
        <span className="slide">
          <span className="info" aria-hidden={!!msg}>
            <span>预设：{p.prompt ? '已编辑' : '继承标准'}</span>
            <span>
              工具：{data.tools.filter((t) => !p.deny.includes(t.name)).length} / {data.tools.length} 项已选
            </span>
          </span>
          <span className="msg" title={r.error || r.issue} aria-live="polite">
            <span>{msg}</span>
            <span>{tip}</span>
          </span>
        </span>
      </button>
      <div ref={ref}>
        <button
          className="more"
          disabled={busy}
          aria-label="更多操作"
          aria-expanded={menu}
          onClick={() => setMenu(!menu)}
        >
          ⋮
        </button>
        {menu && (
          <div className="actions" onClick={() => setMenu(false)}>
            <button
              disabled={!r.active || busy}
              onClick={() => run('toggle', { id: r.id, enabled: !r.loaded })}
            >
              {r.loaded ? '停用' : '启用'}
            </button>
            <button
              disabled={busy}
              onClick={() =>
                notice({
                  title: '删除预设',
                  message: '删除「' + p.name + '」及其草稿？已有对话将保留。',
                  confirm: () => run('remove', { id: r.id }),
                })
              }
            >
              删除
            </button>
          </div>
        )}
      </div>
      <button
        className="verify"
        disabled={busy || r.disabled}
        aria-label={'验证预设 ' + p.name + ' ' + label}
        onClick={() => run('verify', { id: r.id, saved: true })}
      >
        <i>
          <u style={{ width: percent + '%' }} />
          {stages.map(
            ([x, t], i) =>
              node >= i && (
                <span
                  key={t}
                  data-end={i === stages.length - 1 ? true : undefined}
                  className={'pin reached ' + (node === i ? 'stop' : '')}
                  style={{ left: x + '%' }}
                >
                  <em>{t}</em>
                </span>
              ),
          )}
        </i>
        <span>{label}</span>
      </button>
    </div>
  )
}
