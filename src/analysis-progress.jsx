import React, { useState, useRef, useEffect } from 'react'
import { api } from './api.js'
import { ModelHint } from './controls.jsx'

export function AnalysisProgress({ busy, run, mergeNotes }) {
  const [status, set] = useState(null)
  const current = useRef(null)
  function stop() {
    if (current.current) clearTimeout(current.current.timer)
    current.current = null
  }
  useEffect(() => stop, [])
  async function start() {
    stop()
    const job = { requestId: crypto.randomUUID(), offset: 0 }
    current.current = job
    set({ reading: true })
    async function poll() {
      try {
        const p = await api('analysisProgress', { requestId: job.requestId, offset: job.offset })
        if (current.current !== job) return
        if (p?.total) {
          if (p.updates.length) mergeNotes(p.updates)
          if (!job.seen || job.offset !== p.done) set({ percent: Math.floor((100 * p.done) / p.total) })
          job.offset = p.done
          job.seen = true
        }
      } catch {
        /* A missed poll is retried from the same saved offset. */
      }
      if (current.current === job) job.timer = setTimeout(poll, 400)
    }
    job.timer = setTimeout(poll, 180)
    const result = await run('analyze', { requestId: job.requestId })
    if (current.current !== job) return
    stop()
    if (!result || result.unconfigured || result.serviceError) {
      set(result || null)
      return
    }
    set({ complete: true, duplicate: result.duplicate })
    current.current = { timer: setTimeout(() => set((prev) => ({ ...prev, hidden: true })), 1000) }
  }
  const visible = status && !status.serviceError && !status.unconfigured
  return (
    <>
      {status && !visible ? (
        <ModelHint status={status} />
      ) : (
        <div
          role="status"
          className={
            'testHint translation' +
            (visible && !status.hidden ? ' visible' : '') +
            (visible && !status.complete ? ' working' : '')
          }
        >
          <span>{status?.reading ? '读取 DSH 辅助模型设置。' : '已读取 DSH 辅助模型'}</span>
          <span>
            {status?.reading
              ? '正在核对已有说明…'
              : status?.complete
                ? status.duplicate
                  ? '已是最新，无需翻译'
                  : '翻译完成 · 100%'
                : '正在翻译中 · ' + (status?.percent ?? 0) + '%'}
          </span>
        </div>
      )}
      <button className="auxButton analyze" disabled={busy} onClick={start}>
        分析
      </button>
    </>
  )
}
