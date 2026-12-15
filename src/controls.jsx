import React, { useRef, useState, useEffect } from 'react'
export function useHover(keep, close) {
  const [open, set] = useState(false),
    timer = useRef(),
    root = useRef()
  const cancel = () => clearTimeout(timer.current)
  useEffect(() => cancel, [])
  useEffect(() => {
    if (!open) return
    const outside = (e) => {
      if (root.current?.contains(e.target)) return
      cancel()
      close?.()
      set(false)
    }
    document.addEventListener('pointerdown', outside, true)
    return () => document.removeEventListener('pointerdown', outside, true)
  }, [open, close])
  function leave() {
    cancel()
    timer.current = setTimeout(() => {
      if (
        !root.current ||
        root.current.matches(':hover') ||
        root.current.querySelector(':focus-visible,input:focus')
      )
        return
      close?.()
      set(false)
    }, 1000)
  }
  return {
    open: open || keep,
    set,
    bind: {
      ref: root,
      onPointerEnter: (e) => {
        cancel()
        if (e.pointerType === 'mouse') timer.current = setTimeout(() => set(true), 80)
      },
      onPointerLeave: leave,
      onBlur: leave,
      onFocus: (e) => {
        if (e.target.matches(':focus-visible')) set(true)
      },
    },
  }
}
export function Search({ query, change }) {
  const input = useRef(),
    h = useHover(!!query)
  return (
    <div {...h.bind} className={'pill search ' + (h.open ? 'expanded' : '')}>
      <button
        aria-label="搜索工具"
        onClick={() => {
          h.set(true)
          input.current.focus()
        }}
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
          <circle cx="10" cy="10" r="7" />
          <path d="m15 15 6 6" />
        </svg>
      </button>
      <input
        type="search"
        ref={input}
        tabIndex={h.open ? 0 : -1}
        aria-label="搜索工具名称或用途"
        placeholder="搜索工具"
        value={query}
        onChange={(e) => change(e.target.value)}
      />
    </div>
  )
}
export function Analyze({ model, models, busy, select, analyze }) {
  const [pos, setPos] = useState(null),
    box = useRef(),
    list = useRef(),
    shell = useRef()
  function close() {
    const menu = list.current
    if (!menu || matchMedia('(prefers-reduced-motion:reduce)').matches) return setPos(null)
    if (menu.dataset.closing) return
    menu.dataset.closing = '1'
    menu
      .animate(
        [
          { opacity: 1, transform: 'translateY(0)' },
          { opacity: 0, transform: 'translateY(var(--dy))' },
        ],
        { duration: 125, easing: 'ease-in', fill: 'forwards' },
      )
      .finished.then(() => setPos(null))
      .catch(() => setPos(null))
  }
  const h = useHover(false, close)
  useEffect(() => {
    if (!pos) return
    window.addEventListener('resize', close)
    const article = shell.current.closest('article')
    article.addEventListener('scroll', close)
    return () => {
      window.removeEventListener('resize', close)
      article.removeEventListener('scroll', close)
    }
  }, [pos])
  function show() {
    if (pos) return close()
    const r = box.current.parentElement.getBoundingClientRect(),
      bounds = box.current.closest('dialog').getBoundingClientRect(),
      above = r.top - bounds.top,
      below = bounds.bottom - r.bottom,
      up = below < Math.min(320, models.length * 52 + 12) + 14 && above > below
    setPos({
      right: document.documentElement.clientWidth - r.right,
      up,
      edge: up ? innerHeight - r.top : r.bottom,
      max: Math.min(320, (up ? above : below) - 14),
    })
  }
  const keys = (e) => {
    if (!pos) return
    if (e.key === 'Escape') {
      e.preventDefault()
      close()
      box.current.focus()
    }
    if (['ArrowDown', 'ArrowUp'].includes(e.key)) {
      e.preventDefault()
      const rows = [...list.current.querySelectorAll('button')]
      if (rows.length)
        rows[
          (rows.indexOf(document.activeElement) + (e.key === 'ArrowDown' ? 1 : -1) + rows.length) %
            rows.length
        ].focus()
    }
  }
  return (
    <div ref={shell} onKeyDown={keys}>
      <div {...h.bind} className={'pill analyze ' + (h.open ? 'expanded' : '')}>
        <div
          className="model"
          role="button"
          tabIndex={h.open ? 0 : -1}
          ref={box}
          aria-label="选择分析模型"
          title={model?.label || '选择模型'}
          aria-expanded={!!pos}
          onKeyDown={(e) => {
            if (['Enter', ' '].includes(e.key)) {
              e.preventDefault()
              show()
            }
          }}
          onClick={show}
        >
          <span>{model?.model || '选择模型'}</span>
        </div>
        <button
          aria-disabled={!model || busy}
          onClick={() => {
            if (!h.open) return h.set(true)
            if (!model || busy) return
            close()
            analyze()
          }}
        >
          分析
        </button>
        {pos && (
          <div
            style={{
              position: 'fixed',
              zIndex: 10,
              width: 159,
              right: pos.right,
              [pos.up ? 'bottom' : 'top']: pos.edge - 1,
              [pos.up ? 'paddingBottom' : 'paddingTop']: 7,
            }}
          >
            <div
              className="choices"
              ref={list}
              role="listbox"
              style={{ position: 'static', maxHeight: pos.max, '--dy': pos.up ? '7px' : '-7px' }}
            >
              <ModelOptions
                {...{ models, busy, model }}
                select={(m) => {
                  close()
                  select(m)
                }}
              />
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

export function ModelOptions({ models, busy, model, select }) {
  return (
    <>
      {!models.length && <small>暂无可用模型</small>}
      {models.map((m) => (
        <button
          key={JSON.stringify([m.model, m.provider])}
          disabled={busy}
          role="option"
          title={m.label}
          aria-selected={model?.provider === m.provider && model?.model === m.model}
          onClick={() => {
            select(m)
          }}
        >
          <span>{m.providerName || m.provider}</span>
          <span>{m.modelName || m.model}</span>
        </button>
      ))}
    </>
  )
}
