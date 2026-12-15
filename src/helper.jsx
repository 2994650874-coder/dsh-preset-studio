import React, { useState, useEffect, useRef } from 'react'
import { api } from './api.js'
import { ModelOptions } from './controls.jsx'
import style from './helper.css'

export function useAssistant(dialog) {
  const [open, toggle] = useState(false),
    [ready, reveal] = useState(false)
  useEffect(() => {
    const article = dialog.current.querySelector('article'),
      head = article.querySelector('.head')
    const update = () =>
      reveal(
        head.getBoundingClientRect().top <= article.getBoundingClientRect().top + 26 ||
          article.scrollHeight - article.clientHeight - article.scrollTop < 2,
      )
    const observer = new ResizeObserver(update)
    observer.observe(article)
    observer.observe(article.querySelector('.identity'))
    article.addEventListener('scroll', update)
    return () => {
      observer.disconnect()
      article.removeEventListener('scroll', update)
    }
  }, [dialog])
  return {
    open,
    hide: () => toggle(false),
    button: (
      <button
        title="工具助手"
        aria-expanded={open}
        className={'helpToggle' + (ready || open ? ' visible' : '')}
        onClick={() => toggle(!open)}
      >
        <svg viewBox="0 0 24 24">
          <path d="M5 17a9 9 0 1 1 4 3L3 21z M8 10h8m-8 4h5" />
        </svg>
        助手
      </button>
    ),
  }
}

export function Helper({ visible, models, data, deny }) {
  const [history, write] = useState([]),
    [draft, type] = useState(''),
    [model, select] = useState(null),
    [menu, setMenu] = useState(''),
    [tool, attach] = useState(''),
    [pending, wait] = useState(''),
    [error, report] = useState('')
  const log = useRef(),
    input = useRef(),
    box = useRef(),
    active = useRef()
  useEffect(
    () => () => {
      if (active.current) {
        api('cancelAsk', { requestId: active.current }).catch(() => {})
        active.current = null
      }
    },
    [],
  )
  useEffect(() => {
    log.current.scrollTop = log.current.scrollHeight
  }, [history, pending, error])
  useEffect(() => {
    box.current.inert = !visible
    if (!visible) setMenu('')
  }, [visible])
  useEffect(() => {
    if (!menu) return
    const outside = (e) => {
      if (!box.current?.contains(e.target.closest('.helperPick'))) setMenu('')
    }
    document.addEventListener('pointerdown', outside, true)
    return () => document.removeEventListener('pointerdown', outside, true)
  }, [menu])
  function pick(kind) {
    setMenu(menu === kind ? '' : kind)
  }
  async function send() {
    const text = draft.trim()
    if (!text || active.current) return
    if (!model) {
      setMenu('models')
      return
    }
    const question = tool ? '「' + tool + '」 ' + text : text
    const requestId = crypto.randomUUID()
    active.current = requestId
    wait(question)
    type('')
    attach('')
    setMenu('')
    report('')
    try {
      const { answer } = await api('ask', {
        requestId,
        model,
        analysis: data.model,
        deny,
        history,
        question,
        tool,
      })
      if (active.current) write([...history, { question, answer }])
    } catch (e) {
      if (active.current) {
        type(draft)
        attach(tool)
        report(e.message)
      }
    } finally {
      active.current = null
      wait('')
    }
  }
  return (
    <aside
      className="helper"
      ref={box}
      data-open={visible}
      aria-label="工具助手"
      onKeyDown={(e) => {
        if (e.key === 'Escape' && menu) {
          e.preventDefault()
          setMenu('')
        }
      }}
    >
      <style>{style}</style>
      <div className="helperTop helperPick">
        <button
          disabled={!!pending}
          onClick={() => pick('models')}
          aria-expanded={menu === 'models'}
          aria-label="选择助手模型"
          title={model?.label || '选择模型'}
        >
          <span>{model?.modelName || '模型'}</span>
          <i />
        </button>
        {menu === 'models' && (
          <div className="choices" role="listbox">
            <ModelOptions
              models={models}
              model={model}
              select={(m) => {
                select(m)
                setMenu('')
                input.current.focus()
              }}
            />
          </div>
        )}
      </div>
      <div ref={log} className="messages" role="log">
        {!history.length && !pending && !error && <strong>想了解哪个工具？</strong>}
        {history.map((x, i) => (
          <React.Fragment key={i}>
            <div className="question">{x.question}</div>
            <div>{x.answer}</div>
          </React.Fragment>
        ))}
        {pending && (
          <>
            <div className="question">{pending}</div>
            <small>正在回复…</small>
          </>
        )}
        {error && <div role="alert">{error}</div>}
      </div>
      <div className="compose">
        {tool && (
          <button className="tag" onClick={() => attach('')}>
            {tool}　×
          </button>
        )}
        <div className="inputLine">
          <div className="helperPick">
            <button
              disabled={!!pending}
              className="plus"
              aria-label="选择工具"
              aria-expanded={menu === 'tools'}
              onClick={() => pick('tools')}
            >
              ＋
            </button>
            {menu === 'tools' && (
              <div className="choices toolList">
                {data.tools.map((t) => (
                  <button
                    key={t.name}
                    onClick={() => {
                      attach(t.name)
                      setMenu('')
                      input.current.focus()
                    }}
                  >
                    {t.name}
                  </button>
                ))}
              </div>
            )}
          </div>
          <textarea
            ref={input}
            rows={1}
            readOnly={!!pending}
            value={draft}
            placeholder="询问工具用途、用法或搭配建议…"
            aria-label="询问工具用途、使用方式或搭配建议"
            onChange={(e) => type(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault()
                send()
              }
            }}
          />
          <button
            disabled={!!pending}
            className="send"
            aria-label="发送"
            title="发送工具资料与本次问答给所选模型，会使用模型额度"
            onClick={send}
          >
            <svg viewBox="0 0 24 24">
              <path d="M12 20V4m-7 7 7-7 7 7" />
            </svg>
          </button>
        </div>
      </div>
    </aside>
  )
}
