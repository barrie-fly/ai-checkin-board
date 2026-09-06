import React from 'react'
import { CATEGORY_COLOR, STATE_META, WEEK_LABELS } from '../lib/schedule'

function fmtClock(iso) {
  const d = new Date(iso)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

export default function CheckinTable({
  slots,
  dayRecords,
  statusOf,
  isToday,
  isPast,
  onCheckin,
  onUndo,
  onEdit,
  onDelete,
  onToggle,
}) {
  if (!slots.length) {
    return (
      <div className="empty">
        <div className="empty-icon">🗓️</div>
        <div className="empty-title">还没有打卡计划</div>
        <div className="empty-desc">
          点右上角「AI 生成计划」，用一句话描述作息，本地 qwen3:8b 会帮你排好整张表
        </div>
      </div>
    )
  }

  return (
    <div className="table-wrap">
      <table className="checkin-table">
        <thead>
          <tr>
            <th style={{ width: 78 }}>时间</th>
            <th>打卡项</th>
            <th style={{ width: 96 }}>生效日</th>
            <th style={{ width: 88 }}>宽限</th>
            <th style={{ width: 104 }}>状态</th>
            <th style={{ width: 92 }}>打卡时间</th>
            <th style={{ width: 150 }}>操作</th>
          </tr>
        </thead>
        <tbody>
          {slots.map((slot) => {
            const rec = dayRecords[slot.id]
            const st = statusOf(slot, rec)
            const meta = STATE_META[st.state]
            const checked = !!rec?.checkedAt
            const disabledRow = slot.enabled === false || st.state === 'off'
            return (
              <tr
                key={slot.id}
                className={`row-${st.state} ${disabledRow ? 'row-off' : ''}`}
              >
                <td>
                  <div className="cell-time">{slot.time}</div>
                  {st.state === 'open' && (
                    <div className="cell-sub warn">剩 {Math.ceil(st.diff)}′</div>
                  )}
                  {st.state === 'soon' && (
                    <div className="cell-sub info">{Math.ceil(st.diff)}′ 后</div>
                  )}
                  {st.state === 'late' && !checked && (
                    <div className="cell-sub danger">超 {Math.floor(st.diff)}′</div>
                  )}
                </td>
                <td>
                  <div className="cell-main">
                    <span
                      className="cat-tag"
                      style={{
                        color: CATEGORY_COLOR[slot.category] || '#8b93a7',
                        background: (CATEGORY_COLOR[slot.category] || '#8b93a7') + '20',
                      }}
                    >
                      {slot.category}
                    </span>
                    <span className="cell-label">{slot.label}</span>
                  </div>
                  {slot.note && <div className="cell-note">{slot.note}</div>}
                </td>
                <td>
                  <span className="days">
                    {slot.days.length === 7
                      ? '每天'
                      : slot.days.length === 5 && slot.days.join() === '1,2,3,4,5'
                        ? '工作日'
                        : slot.days.map((d) => WEEK_LABELS[d]).join(' ')}
                  </span>
                </td>
                <td>
                  <span className="grace">{slot.graceMinutes} 分钟</span>
                </td>
                <td>
                  <span className={`status status-${st.state}`} style={{ color: meta.color, background: meta.bg }}>
                    {meta.text}
                  </span>
                </td>
                <td>
                  {checked ? (
                    <span className={rec.late ? 'stamp late' : 'stamp'}>{fmtClock(rec.checkedAt)}</span>
                  ) : (
                    <span className="stamp none">—</span>
                  )}
                </td>
                <td>
                  <div className="ops">
                    {checked ? (
                      <button className="btn btn-mini btn-ghost" onClick={() => onUndo(slot.id)}>
                        撤销
                      </button>
                    ) : st.state === 'off' ? (
                      <button className="btn btn-mini" disabled>
                        休息
                      </button>
                    ) : isToday || isPast ? (
                      <button
                        className={
                          st.state === 'late' ? 'btn btn-mini btn-danger' : 'btn btn-mini btn-primary'
                        }
                        onClick={() => onCheckin(slot.id)}
                      >
                        {st.state === 'late' || isPast ? '补卡' : '打卡'}
                      </button>
                    ) : (
                      <button className="btn btn-mini" disabled>
                        未到时间
                      </button>
                    )}
                    <button className="icon-btn sm" title="编辑" onClick={() => onEdit(slot)}>
                      ✎
                    </button>
                    <button
                      className="icon-btn sm"
                      title={slot.enabled === false ? '启用' : '停用'}
                      onClick={() => onToggle(slot.id)}
                    >
                      {slot.enabled === false ? '○' : '◉'}
                    </button>
                    <button className="icon-btn sm danger" title="删除" onClick={() => onDelete(slot.id)}>
                      ✕
                    </button>
                  </div>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
