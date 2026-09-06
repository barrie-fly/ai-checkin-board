import React, { useEffect, useRef, useState } from 'react'
import { chatStream, extractJson } from '../lib/ollama'
import { SYSTEM_PROMPT, buildUserPrompt, PRESET_IDEAS } from '../lib/prompt'
import { normalizeSlots, WEEK_LABELS, CATEGORY_COLOR } from '../lib/schedule'

export default function AIPlanner({ open, onClose, settings, onApply, toast }) {
  const [desc, setDesc] = useState('')
  const [busy, setBusy] = useState(false)
  const [raw, setRaw] = useState('')
  const [thinking, setThinking] = useState('')
  const [preview, setPreview] = useState(null)
  const [error, setError] = useState('')
  const [mode, setMode] = useState('replace') // replace | append
  const [elapsed, setElapsed] = useState(0)
  const abortRef = useRef(null)
  const logRef = useRef(null)

  useEffect(() => {
    if (!busy) return
    setElapsed(0)
    const t0 = Date.now()
    const t = setInterval(() => setElapsed(Math.round((Date.now() - t0) / 1000)), 500)
    return () => clearInterval(t)
  }, [busy])

  useEffect(() => {
    if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight
  }, [raw, thinking])

  useEffect(() => {
    if (!open) {
      abortRef.current?.abort()
      setBusy(false)
    }
  }, [open])

  if (!open) return null

  const run = async () => {
    const text = desc.trim()
    if (!text) {
      setError('先描述一下你的作息或目标')
      return
    }
    setError('')
    setPreview(null)
    setRaw('')
    setThinking('')
    setBusy(true)
    const ctrl = new AbortController()
    abortRef.current = ctrl

    try {
      const full = await chatStream({
        base: settings.ollamaBase,
        model: settings.model,
        signal: ctrl.signal,
        think: false,
        temperature: 0.5,
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          { role: 'user', content: buildUserPrompt(text) },
        ],
        onDelta: (_d, acc) => setRaw(acc),
        onThinking: (t) => setThinking((p) => p + t),
      })

      const json = extractJson(full)
      const slots = normalizeSlots(json.slots)
      if (!slots.length) throw new Error('模型没有给出有效的打卡时段，换个说法再试试')
      setPreview({
        planName: String(json.planName || '我的打卡计划').slice(0, 20),
        summary: String(json.summary || '').slice(0, 80),
        slots,
      })
    } catch (e) {
      if (e.name === 'AbortError') {
        setError('已取消生成')
      } else {
        setError(e.message || String(e))
      }
    } finally {
      setBusy(false)
      abortRef.current = null
    }
  }

  const apply = () => {
    if (!preview) return
    onApply(preview, mode)
    toast?.({ type: 'success', title: '打卡计划已应用', desc: `${preview.slots.length} 个时段已写入表格` })
    setPreview(null)
    setRaw('')
    setThinking('')
    onClose()
  }

  const cleanRaw = raw.replace(/<think>[\s\S]*?<\/think>/gi, '').trim()

  return (
    <div className="modal-mask" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div className="modal modal-lg">
        <div className="modal-head">
          <div>
            <h3>✨ AI 生成打卡计划</h3>
            <p className="modal-sub">
              由本地 <code>{settings.model}</code> 生成，数据不出本机
            </p>
          </div>
          <button className="icon-btn" onClick={onClose} disabled={busy}>
            ×
          </button>
        </div>

        <div className="modal-body planner-body">
          <label className="field-label">描述你的作息 / 目标</label>
          <textarea
            className="textarea"
            rows={4}
            placeholder="例如：我是远程办公的程序员，早九晚六，希望有上下班打卡、午休提醒和下午的专注时段检查"
            value={desc}
            onChange={(e) => setDesc(e.target.value)}
            disabled={busy}
          />

          <div className="chips">
            {PRESET_IDEAS.map((p, i) => (
              <button key={i} className="chip" onClick={() => setDesc(p)} disabled={busy}>
                {p.slice(0, 16)}…
              </button>
            ))}
          </div>

          <div className="planner-actions">
            <div className="seg">
              <button
                className={mode === 'replace' ? 'seg-item active' : 'seg-item'}
                onClick={() => setMode('replace')}
              >
                替换现有
              </button>
              <button
                className={mode === 'append' ? 'seg-item active' : 'seg-item'}
                onClick={() => setMode('append')}
              >
                追加到现有
              </button>
            </div>
            {busy ? (
              <button className="btn btn-ghost" onClick={() => abortRef.current?.abort()}>
                停止生成
              </button>
            ) : (
              <button className="btn btn-primary" onClick={run}>
                生成计划
              </button>
            )}
          </div>

          {error && <div className="alert alert-error">{error}</div>}

          {(busy || cleanRaw) && (
            <div className="stream-box" ref={logRef}>
              <div className="stream-head">
                {busy ? (
                  <>
                    <span className="dot-pulse" />
                    {raw ? '模型输出中…' : '模型加载中，首次可能需要 30~60 秒…'}
                    <span className="elapsed">{elapsed}s</span>
                  </>
                ) : (
                  '模型原始输出'
                )}
              </div>
              {settings.showThinking && thinking && (
                <pre className="stream-think">{thinking}</pre>
              )}
              <pre className="stream-raw">{cleanRaw || '…'}</pre>
            </div>
          )}

          {preview && (
            <div className="preview">
              <div className="preview-head">
                <div>
                  <div className="preview-name">{preview.planName}</div>
                  {preview.summary && <div className="preview-sum">{preview.summary}</div>}
                </div>
                <button className="btn btn-primary" onClick={apply}>
                  应用到打卡表
                </button>
              </div>
              <div className="preview-list">
                {preview.slots.map((s) => (
                  <div className="preview-item" key={s.id}>
                    <span className="pv-time">{s.time}</span>
                    <span
                      className="pv-cat"
                      style={{
                        color: CATEGORY_COLOR[s.category],
                        background: CATEGORY_COLOR[s.category] + '22',
                      }}
                    >
                      {s.category}
                    </span>
                    <span className="pv-label">{s.label}</span>
                    <span className="pv-note">{s.note}</span>
                    <span className="pv-days">
                      {s.days.length === 7 ? '每天' : s.days.map((d) => WEEK_LABELS[d]).join('')}
                    </span>
                    <span className="pv-grace">宽限 {s.graceMinutes}′</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
