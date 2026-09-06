import React from 'react'
import { CATEGORIES, CATEGORY_COLOR, STATE_META, isActiveOn, timeToMinutes, nowMinutes, dateKey } from '../lib/schedule'
import WeekHeatmap from './WeekHeatmap'

export default function SidePanel({
  trend,
  streak,
  slots,
  dayRecords,
  events,
  onClearEvents,
  viewOffset,
  onViewOffset,
  records,
}) {
  const now = new Date()
  const cur = nowMinutes(now)
  const next = slots
    .filter((s) => isActiveOn(s, now) && !dayRecords[s.id]?.checkedAt && timeToMinutes(s.time) >= cur)
    .sort((a, b) => timeToMinutes(a.time) - timeToMinutes(b.time))[0]

  const countdown = next ? timeToMinutes(next.time) - cur : null

  /* 今日分类统计 */
  const todayStats = CATEGORIES.map((cat) => {
    const catSlots = slots.filter((s) => isActiveOn(s, now) && s.category === cat)
    const done = catSlots.filter((s) => dayRecords[s.id]?.checkedAt).length
    return { cat, total: catSlots.length, done, rate: catSlots.length ? Math.round((done / catSlots.length) * 100) : 0 }
  }).filter((c) => c.total > 0)

  return (
    <aside className="side">
      <section className="card">
        <div className="card-title">下一次打卡</div>
        {next ? (
          <div className="next-box">
            <div className="next-time">{next.time}</div>
            <div className="next-label">
              <span
                className="cat-tag"
                style={{
                  color: CATEGORY_COLOR[next.category],
                  background: CATEGORY_COLOR[next.category] + '20',
                }}
              >
                {next.category}
              </span>
              {next.label}
            </div>
            <div className="next-count">
              {countdown > 60
                ? `${Math.floor(countdown / 60)} 小时 ${countdown % 60} 分后`
                : `${countdown} 分钟后`}
            </div>
          </div>
        ) : (
          <div className="next-empty">今天的打卡都安排完了 🎉</div>
        )}
      </section>

      {todayStats.length > 0 && (
        <section className="card">
          <div className="card-title">
            今日分类进度
            <span className="streak">🔥 连续 {streak} 天</span>
          </div>
          <div className="cat-chart">
            {todayStats.map((c) => (
              <div className="cat-row" key={c.cat}>
                <span className="cat-name" style={{ color: CATEGORY_COLOR[c.cat] }}>{c.cat}</span>
                <div className="cat-bar-bg">
                  <div
                    className="cat-bar"
                    style={{
                      width: `${Math.max(4, c.rate)}%`,
                      background: CATEGORY_COLOR[c.cat],
                    }}
                  />
                </div>
                <span className="cat-val">{c.done}/{c.total}</span>
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="card">
        <div className="card-title">
          最近 4 周
          <span className="streak">🔥 连续 {streak} 天</span>
        </div>
        <WeekHeatmap slots={slots} records={records} viewOffset={viewOffset} onViewOffset={onViewOffset} />
        <div className="hc-legend">
          <span className="hc-legend-label">完成率</span>
          <span className="hc-dot hc-d0" />0%
          <span className="hc-dot hc-d30" />30%
          <span className="hc-dot hc-d60" />60%
          <span className="hc-dot hc-d100" />100%
        </div>
      </section>

      <section className="card grow-card">
        <div className="card-title">
          提醒记录
          {events.length > 0 && (
            <button className="link-btn" onClick={onClearEvents}>
              清空
            </button>
          )}
        </div>
        <div className="event-list">
          {events.length === 0 && <div className="muted small">暂无提醒，到点会自动通知你</div>}
          {events.map((e) => (
            <div className="event" key={e.id}>
              <span className="event-dot" style={{ background: STATE_META[e.kind === 'late' ? 'late' : e.kind === 'open' ? 'open' : 'soon'].color }} />
              <div className="event-main">
                <div className="event-title">{e.title}</div>
                <div className="event-desc">{e.body}</div>
              </div>
              <span className="event-time">{e.at}</span>
            </div>
          ))}
        </div>
      </section>
    </aside>
  )
}
