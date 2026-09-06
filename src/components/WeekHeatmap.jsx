import React from 'react'
import { dateKey, WEEK_LABELS } from '../lib/schedule'

function rateColor(rate) {
  if (rate == null) return { bg: '#10141f', fg: '#4d5568' }
  if (rate >= 100) return { bg: '#34d399', fg: '#0f2b20' }
  if (rate >= 70) return { bg: '#60a5fa', fg: '#0d1d3a' }
  if (rate >= 40) return { bg: '#a78bfa', fg: '#1e113a' }
  if (rate > 0) return { bg: '#fbbf24', fg: '#2e2000' }
  return { bg: '#3b3340', fg: '#7b6e86' }
}

/**
 * 4 周热力图日历：
 * - 28 天格子，按周排成 4 行 × 7 列
 * - 颜色深浅表示当日完成率
 * - 点击跳转到那一天
 * - 今天高亮框
 */
export default function WeekHeatmap({ slots, records, viewOffset, onViewOffset }) {
  const today = new Date()
  const todayKey = dateKey(today)
  const rows = []

  for (let w = 3; w >= 0; w--) {
    const cells = []
    for (let d = 0; d < 7; d++) {
      const day = new Date()
      day.setDate(day.getDate() - (w * 7 + (6 - d)))
      const key = dateKey(day)
      const active = slots.filter((s) => s.enabled !== false && s.days.includes(day.getDay()))
      const rec = records[key] || {}
      const done = active.filter((s) => rec[s.id]?.checkedAt).length
      const rate = active.length ? Math.round((done / active.length) * 100) : null

      const isToday = key === todayKey
      const isFuture = key > todayKey
      // compute day offset from today
      const offset = Math.floor((day.getTime() - new Date(todayKey + 'T00:00:00').getTime()) / 86400000)
      const isSelected = offset === viewOffset

      const color = rateColor(rate)

      cells.push(
        <div
          key={key}
          className={`hc-cell ${isToday ? 'hc-today' : ''} ${isFuture ? 'hc-future' : ''} ${isSelected ? 'hc-sel' : ''}`}
          style={{ background: isFuture ? '#10141f' : color.bg, color: isFuture ? '#2e3440' : color.fg }}
          title={`${day.getMonth() + 1}/${day.getDate()} 周${WEEK_LABELS[day.getDay()]} ${rate == null ? '无数据' : rate + '%（' + done + '/' + active.length + '）'}`}
          onClick={() => {
            if (isFuture) return
            onViewOffset(offset)
          }}
        >
          {rate == null ? (isFuture ? '·' : '') : rate}
        </div>,
      )
    }
    rows.push(
      <div className="hc-row" key={w}>
        {cells}
      </div>,
    )
  }

  const labels = WEEK_LABELS.map((w, i) => (
    <div className="hc-head" key={i}>{w}</div>
  ))

  return (
    <div className="hc-wrap">
      <div className="hc-row">{labels}</div>
      {rows}
    </div>
  )
}
