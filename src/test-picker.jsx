import React, { useState, useRef } from 'react'
import { useHover } from './controls.jsx'
import { api } from './api.js'

export function TestPicker({ value, failed, save, busy }) {
  const [source, sourceTo] = useState(null),
    [choice, pick] = useState(null),
    [menu, show] = useState(''),
    [rows, list] = useState([])
  const seq = useRef(0)
  function reset() {
    seq.current++
    show('')
    sourceTo(null)
    pick(null)
  }
  const h = useHover(false, reset)
  const mode = source || value?.source || 'local'
  const current = source ? choice : value
  const local = value?.source === 'local'
  const name = value?.modelName || value?.model
  async function load(next) {
    const index = ++seq.current
    show('loading')
    try {
      const result = await api('testModels', { source: next })
      if (seq.current === index) {
        list(result)
        show('models')
      }
    } catch {
      if (seq.current === index) show('error')
    }
  }
  function finish() {
    reset()
    h.set(false)
  }
  const sources = [
    ['local', '本地', '内置模拟或本机模型服务'],
    ['online', '在线', 'DSH 已配置的模型 · 可能产生费用'],
  ]
  const button = useRef()
  return (
    <div className="testBar">
      <b>自定义预设</b>
      <div className={'testArea' + (h.open ? ' wide' : '')}>
        {value && (
          <div className="testHint" role="status" title={value.label || name}>
            <span>{failed ? (local ? '本地模型不可用' : '在线模型不可用') : name}</span>
            <span>{failed ? (local ? '请检查本地服务' : '请检查 API 服务') : '点击卡片进度条验证'}</span>
          </div>
        )}
        <div
          {...h.bind}
          className="testPanel"
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              button.current.focus()
              finish()
            }
          }}
        >
          <div className="testSegment">
            {h.open && (
              <>
                <button
                  disabled={busy}
                  aria-expanded={menu === 'source'}
                  onClick={() => {
                    seq.current++
                    show(menu === 'source' ? '' : 'source')
                  }}
                >
                  {mode === 'local' ? '本地' : '在线'}
                </button>
                <button
                  disabled={busy}
                  aria-expanded={menu === 'models'}
                  onClick={() => (menu === 'models' ? show('') : load(mode))}
                >
                  <span>{current?.modelName || '选择模型'}</span>
                </button>
              </>
            )}
            <button
              ref={button}
              disabled={busy}
              aria-disabled={h.open && !current}
              className={!h.open && failed ? 'badTest' : ''}
              onClick={() => {
                if (!h.open) return h.set(true)
                if (current) {
                  save(current)
                  finish()
                }
              }}
            >
              {h.open ? '确定' : failed ? '异常' : value ? '就绪' : '测试'}
            </button>
          </div>
          {menu && (
            <div className="testBridge">
              <div className="choices">
                {menu === 'source' ? (
                  sources.map(([key, name, tip]) => (
                    <button
                      key={key}
                      role="option"
                      aria-selected={mode === key}
                      onClick={() => {
                        sourceTo(key)
                        pick(key === value?.source ? value : null)
                        load(key)
                      }}
                    >
                      <span>{name}</span>
                      <span>{tip}</span>
                    </button>
                  ))
                ) : menu === 'loading' ? (
                  <small>正在读取模型…</small>
                ) : menu === 'error' ? (
                  <small>读取失败，请重新选择来源</small>
                ) : (
                  <>
                    {rows.map((m) => (
                      <button
                        key={JSON.stringify([m.provider, m.model])}
                        role="option"
                        title={m.label || m.modelName}
                        aria-selected={current?.model === m.model && current?.provider === m.provider}
                        onClick={() => {
                          sourceTo(mode)
                          pick({ ...m, source: mode })
                          show('')
                          button.current.focus()
                        }}
                      >
                        <span>{m.providerName}</span>
                        <span>{m.modelName}</span>
                      </button>
                    ))}
                    {mode === 'local' && rows.length === 1 && <small>未检测到本机模型，可使用内置模拟</small>}
                    {!rows.length && <small>未找到可用模型，请检查 DSH 设置</small>}
                  </>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
