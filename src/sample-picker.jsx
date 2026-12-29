import React, { useState, useRef } from 'react'
import { api } from './api.js'
import { useHover } from './controls.jsx'
export function SamplePicker({ value, choose }) {
  const [open, setOpen] = useState(false),
    [items, setItems] = useState(null),
    [error, report] = useState(false)
  const hover = useHover(false, () => setOpen(false))
  const button = useRef()
  async function toggle() {
    hover.set(true)
    setOpen(!open)
    if (open || items) return
    report(false)
    try {
      setItems(await api('samples'))
    } catch {
      report(true)
    }
  }
  return (
    <div
      {...hover.bind}
      className={'sample' + (hover.open || open || value ? ' expanded' : '')}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && open) {
          e.preventDefault()
          setOpen(false)
          button.current.focus()
        }
      }}
    >
      <button className="anchor" ref={button} aria-expanded={open} onClick={toggle}>
        样本<span>{value ? ' · ' + value.name : '选择预设'}</span>
        <i />
      </button>
      {open && (
        <div className="sampleMenu">
          {!items ? (
            <small>{error ? '读取失败，请重新打开' : '正在读取…'}</small>
          ) : (
            [null, ...items].map((item) => (
              <button
                key={item?.id || ''}
                title={item?.name || '无'}
                onClick={() => {
                  button.current.closest('article').scrollTop = 0
                  choose(item)
                  setOpen(false)
                  button.current.focus({ preventScroll: true })
                }}
              >
                {item?.name || '无'}
                {item?.id === value?.id && <em>✓</em>}
              </button>
            ))
          )}
        </div>
      )}
    </div>
  )
}
