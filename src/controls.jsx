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
export function ModelHint({ status }) {
  if (!status) return null
  const { serviceError, unconfigured, readError, reading, prompt } = status
  const failed = serviceError || unconfigured
  const first =
    serviceError && !readError
      ? '辅助模型服务声明错误。'
      : prompt
        ? '请先点击「就绪」读取辅助模型设置。'
        : '读取 DSH 辅助模型设置。'
  const second = unconfigured
    ? '读取失败，请在设置页面配置模型。'
    : serviceError
      ? '错误信息：' + serviceError
      : reading || prompt
        ? ''
        : '读取成功，可执行预设验证。'
  return (
    <div
      className={'testHint' + (failed ? ' badTest' : '')}
      role="status"
      title={[first, second].join(' ')}
      key={first + second}
    >
      <span>{first}</span>
      <span>{second}</span>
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
