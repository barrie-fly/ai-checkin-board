import React, { useEffect, useState } from 'react'
import { CATEGORIES, WEEK_LABELS, uid } from '../lib/schedule'

const blank = () => ({
  id: uid(),
  label: '',
  time: '09:00',
  graceMinutes: 15,
  days: [1, 2, 3, 4, 5],
  category: '工作',
  note: '',
  enabled: true,
})

export default function SlotEditor({ open, slot, onSave, onClose }) {
  const [draft, setDraft] = useState(blank())

  useEffect(() => {
    if (open) setDraft(slot ? { ...slot } : blank())
  }, [open, slot])

  if (!open) return null

  const set = (k, v) => setDraft((d) => ({ ...d, [k]: v }))
  const toggleDay = (d) =>
    setDraft((x) => ({
      ...x,
      days: x.days.includes(d) ? x.days.filter((n) => n !== d) : [...x.days, d].sort(),
    }))

  const submit = () => {
    if (!draft.label.trim()) return
    if (!draft.days.length) return
    onSave({ ...draft, label: draft.label.trim(), graceMinutes: Number(draft.graceMinutes) || 15 })
    onClose()
  }

  return (
    <div className="modal-mask" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal">
        <div className="modal-head">
          <h3>{slot ? '编辑打卡项' : '新增打卡项'}</h3>
          <button className="icon-btn" onClick={onClose}>
            ×
          </button>
        </div>
        <div className="modal-body">
          <div className="form-row">
            <div className="form-item grow">
              <label className="field-label">名称</label>
              <input
                className="input"
                value={draft.label}
                maxLength={16}
                placeholder="例如：晨间签到"
                onChange={(e) => set('label', e.target.value)}
              />
            </div>
            <div className="form-item">
              <label className="field-label">时间</label>
              <input
                className="input"
                type="time"
                value={draft.time}
                onChange={(e) => set('time', e.target.value)}
              />
            </div>
            <div className="form-item">
              <label className="field-label">宽限(分钟)</label>
              <input
                className="input"
                type="number"
                min={1}
                max={180}
                value={draft.graceMinutes}
                onChange={(e) => set('graceMinutes', e.target.value)}
              />
            </div>
          </div>

          <div className="form-item">
            <label className="field-label">分类</label>
            <div className="seg">
              {CATEGORIES.map((c) => (
                <button
                  key={c}
                  className={draft.category === c ? 'seg-item active' : 'seg-item'}
                  onClick={() => set('category', c)}
                >
                  {c}
                </button>
              ))}
            </div>
          </div>

          <div className="form-item">
            <label className="field-label">生效星期</label>
            <div className="week-picker">
              {WEEK_LABELS.map((w, i) => (
                <button
                  key={i}
                  className={draft.days.includes(i) ? 'day active' : 'day'}
                  onClick={() => toggleDay(i)}
                >
                  {w}
                </button>
              ))}
              <button className="btn btn-mini btn-ghost" onClick={() => set('days', [1, 2, 3, 4, 5])}>
                工作日
              </button>
              <button
                className="btn btn-mini btn-ghost"
                onClick={() => set('days', [0, 1, 2, 3, 4, 5, 6])}
              >
                每天
              </button>
            </div>
          </div>

          <div className="form-item">
            <label className="field-label">备注</label>
            <input
              className="input"
              value={draft.note}
              maxLength={60}
              placeholder="这个时段要做什么"
              onChange={(e) => set('note', e.target.value)}
            />
          </div>
        </div>
        <div className="modal-foot">
          <button className="btn btn-ghost" onClick={onClose}>
            取消
          </button>
          <button className="btn btn-primary" onClick={submit} disabled={!draft.label.trim() || !draft.days.length}>
            保存
          </button>
        </div>
      </div>
    </div>
  )
}
