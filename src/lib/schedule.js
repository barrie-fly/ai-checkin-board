/** 打卡时段的数据模型、校验与状态计算 */

export const WEEK_LABELS = ['日', '一', '二', '三', '四', '五', '六']
export const CATEGORIES = ['工作', '学习', '健康', '生活']

export const CATEGORY_COLOR = {
  工作: '#5b8cff',
  学习: '#a78bfa',
  健康: '#34d399',
  生活: '#fbbf24',
}

export function uid() {
  return 's_' + Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4)
}

export function pad2(n) {
  return String(n).padStart(2, '0')
}

/** Date -> "YYYY-MM-DD"（本地时区） */
export function dateKey(d = new Date()) {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`
}

/** "HH:mm" -> 当天分钟数 */
export function timeToMinutes(t) {
  const m = /^(\d{1,2}):(\d{1,2})$/.exec(String(t).trim())
  if (!m) return null
  const h = Number(m[1])
  const mi = Number(m[2])
  if (h < 0 || h > 23 || mi < 0 || mi > 59) return null
  return h * 60 + mi
}

export function minutesToTime(v) {
  const x = ((v % 1440) + 1440) % 1440
  return `${pad2(Math.floor(x / 60))}:${pad2(x % 60)}`
}

export function nowMinutes(d = new Date()) {
  return d.getHours() * 60 + d.getMinutes()
}

/** 把模型返回的原始 slots 清洗成合法数据 */
export function normalizeSlots(rawSlots) {
  const out = []
  const usedTimes = new Set()
  for (const raw of Array.isArray(rawSlots) ? rawSlots : []) {
    const time = normalizeTime(raw?.time)
    if (!time) continue
    if (usedTimes.has(time)) continue
    usedTimes.add(time)

    let days = Array.isArray(raw?.days)
      ? [...new Set(raw.days.map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n <= 6))]
      : []
    if (!days.length) days = [1, 2, 3, 4, 5]
    days.sort()

    let grace = Number(raw?.graceMinutes)
    if (!Number.isFinite(grace)) grace = 15
    grace = Math.min(180, Math.max(1, Math.round(grace)))

    out.push({
      id: uid(),
      label: String(raw?.label || '打卡').slice(0, 16) || '打卡',
      time,
      graceMinutes: grace,
      days,
      category: CATEGORIES.includes(raw?.category) ? raw.category : '工作',
      note: String(raw?.note || '').slice(0, 60),
      enabled: true,
    })
  }
  out.sort((a, b) => timeToMinutes(a.time) - timeToMinutes(b.time))
  return out
}

function normalizeTime(t) {
  if (typeof t !== 'string') return null
  const s = t.trim().replace('：', ':')
  const m = /^(\d{1,2})\s*[:：.]?\s*(\d{1,2})$/.exec(s)
  if (!m) return null
  const h = Number(m[1])
  const mi = Number(m[2])
  if (h > 23 || mi > 59) return null
  return `${pad2(h)}:${pad2(mi)}`
}

export function sortSlots(slots) {
  return [...slots].sort((a, b) => timeToMinutes(a.time) - timeToMinutes(b.time))
}

/** 该时段今天是否生效 */
export function isActiveOn(slot, date = new Date()) {
  return slot.enabled !== false && slot.days.includes(date.getDay())
}

/**
 * 计算某个时段在给定时刻的状态
 * upcoming 未到时间 | soon 即将开始（提前提醒窗口内） | open 可打卡（时间内）
 * late 超时未打卡（宽限期已过） | done 已打卡 | doneLate 迟到打卡 | off 今天不生效
 */
export function computeStatus(slot, record, date = new Date(), notifyBefore = 10) {
  if (!isActiveOn(slot, date)) return { state: 'off', diff: 0 }

  const start = timeToMinutes(slot.time)
  const end = start + slot.graceMinutes
  const cur = nowMinutes(date) + date.getSeconds() / 60

  if (record?.checkedAt) {
    return { state: record.late ? 'doneLate' : 'done', diff: 0 }
  }
  if (cur < start - notifyBefore) return { state: 'upcoming', diff: start - cur }
  if (cur < start) return { state: 'soon', diff: start - cur }
  if (cur <= end) return { state: 'open', diff: end - cur }
  return { state: 'late', diff: cur - end }
}

export const STATE_META = {
  upcoming: { text: '待打卡', color: '#8b93a7', bg: 'rgba(139,147,167,.12)' },
  soon: { text: '即将开始', color: '#60a5fa', bg: 'rgba(96,165,250,.14)' },
  open: { text: '可打卡', color: '#fbbf24', bg: 'rgba(251,191,36,.15)' },
  late: { text: '未打卡', color: '#f87171', bg: 'rgba(248,113,113,.15)' },
  done: { text: '已打卡', color: '#34d399', bg: 'rgba(52,211,153,.15)' },
  doneLate: { text: '迟到打卡', color: '#fb923c', bg: 'rgba(251,146,60,.15)' },
  off: { text: '休息', color: '#5c6273', bg: 'rgba(92,98,115,.1)' },
}

/** 今日进度统计 */
export function dayStats(slots, dayRecords, date = new Date()) {
  const active = slots.filter((s) => isActiveOn(s, date))
  let done = 0
  let late = 0
  let missed = 0
  const cur = nowMinutes(date)
  for (const s of active) {
    const rec = dayRecords?.[s.id]
    if (rec?.checkedAt) {
      done++
      if (rec.late) late++
    } else if (cur > timeToMinutes(s.time) + s.graceMinutes) {
      missed++
    }
  }
  return {
    total: active.length,
    done,
    late,
    missed,
    pending: active.length - done - missed,
    rate: active.length ? Math.round((done / active.length) * 100) : 0,
  }
}

/** 最近 N 天的完成率序列 */
export function recentTrend(slots, records, days = 7) {
  const out = []
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date()
    d.setDate(d.getDate() - i)
    const key = dateKey(d)
    const active = slots.filter((s) => s.enabled !== false && s.days.includes(d.getDay()))
    const rec = records[key] || {}
    const done = active.filter((s) => rec[s.id]?.checkedAt).length
    out.push({
      key,
      label: `${d.getMonth() + 1}/${d.getDate()}`,
      week: WEEK_LABELS[d.getDay()],
      total: active.length,
      done,
      rate: active.length ? Math.round((done / active.length) * 100) : null,
      isToday: i === 0,
    })
  }
  return out
}

/** 连续全勤天数（今天未过完则不打断） */
export function computeStreak(slots, records) {
  let streak = 0
  for (let i = 0; i < 365; i++) {
    const d = new Date()
    d.setDate(d.getDate() - i)
    const key = dateKey(d)
    const active = slots.filter((s) => s.enabled !== false && s.days.includes(d.getDay()))
    if (!active.length) continue
    const rec = records[key] || {}
    const done = active.filter((s) => rec[s.id]?.checkedAt).length
    if (done === active.length) streak++
    else if (i === 0) continue // 今天还没走完，不算断
    else break
  }
  return streak
}
