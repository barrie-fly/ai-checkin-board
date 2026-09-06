import { useEffect, useRef } from 'react'
import { computeStatus, dateKey, isActiveOn, timeToMinutes, nowMinutes } from '../lib/schedule'
import { beep, flashTitle, sendDesktopNotification, stopFlash } from '../lib/notify'
import { load, save } from '../lib/storage'

/** 超过这个分钟数的历史漏卡不再弹桌面通知，只在表格里标红，避免刷新页面时被轰炸 */
const STALE_LIMIT = 180

/**
 * 定时提醒引擎：
 *  - 提前 N 分钟：即将开始
 *  - 到点：可以打卡了
 *  - 超过宽限期未打卡：未打卡警告，并每隔 repeatEvery 分钟重复，最多 maxRepeat 次
 * 已触发记录持久化，刷新页面不会重复轰炸。
 */
export function useReminder({ slots, records, settings, onEvent }) {
  const firedRef = useRef(load('fired', {}))
  const stateRef = useRef({ slots, records, settings, onEvent })
  stateRef.current = { slots, records, settings, onEvent }

  useEffect(() => {
    let alive = true

    const tick = () => {
      if (!alive) return
      const { slots, records, settings, onEvent } = stateRef.current
      const now = new Date()
      const today = dateKey(now)
      const dayRec = records[today] || {}

      // 清理非今日的已触发记录
      const fired = firedRef.current
      for (const k of Object.keys(fired)) if (k !== today) delete fired[k]
      if (!fired[today]) fired[today] = {}
      const todayFired = fired[today]

      let dirty = false
      let anyMissed = false

      for (const slot of slots) {
        if (!isActiveOn(slot, now)) continue
        const rec = dayRec[slot.id]
        if (rec?.checkedAt) continue

        const { state } = computeStatus(slot, rec, now, settings.notifyBefore)
        const f = (todayFired[slot.id] = todayFired[slot.id] || { soon: 0, open: 0, late: 0 })

        if (state === 'soon' && !f.soon) {
          f.soon = 1
          dirty = true
          fire(settings, onEvent, {
            kind: 'soon',
            slot,
            title: `⏳ ${slot.label} 即将开始`,
            body: `${slot.time} 开始打卡${slot.note ? ' · ' + slot.note : ''}`,
          })
        }

        if (state === 'open' && !f.open) {
          f.open = 1
          f.soon = 1
          dirty = true
          fire(settings, onEvent, {
            kind: 'open',
            slot,
            title: `🔔 该打卡了：${slot.label}`,
            body: `计划时间 ${slot.time}，${slot.graceMinutes} 分钟内完成打卡`,
          })
        }

        if (state === 'late') {
          anyMissed = true
          const overdue = nowMinutes(now) - (timeToMinutes(slot.time) + slot.graceMinutes)
          const repeatEvery = Math.max(1, settings.repeatEvery)
          const shouldCount = Math.min(
            Math.max(1, settings.maxRepeat),
            Math.floor(overdue / repeatEvery) + 1,
          )
          if (f.late < shouldCount) {
            const first = f.late === 0
            f.late = shouldCount
            f.soon = 1
            f.open = 1
            dirty = true
            if (overdue <= STALE_LIMIT) {
              fire(settings, onEvent, {
                kind: 'late',
                slot,
                alert: true,
                title: `⚠️ 未打卡：${slot.label}`,
                body: first
                  ? `${slot.time} 的打卡已超时 ${Math.max(0, Math.round(overdue))} 分钟，请尽快补卡`
                  : `第 ${shouldCount} 次提醒，${slot.label} 仍未打卡`,
              })
            } else if (first) {
              onEvent?.({
                kind: 'late',
                slot,
                silent: true,
                title: `${slot.label} 今日漏卡`,
                body: `${slot.time} 的打卡已过期较久，可在表格中补卡`,
              })
            }
          }
        }
      }

      if (dirty) save('fired', fired)

      if (settings.titleFlash) {
        if (anyMissed) flashTitle('⚠️ 有打卡未完成')
        else stopFlash()
      } else {
        stopFlash()
      }
    }

    tick()
    const timer = setInterval(tick, 15000)
    return () => {
      alive = false
      clearInterval(timer)
      stopFlash()
    }
  }, [])
}

function fire(settings, onEvent, evt) {
  if (settings.desktopNotify) {
    sendDesktopNotification({
      title: evt.title,
      body: evt.body,
      tag: `checkin-${evt.slot.id}-${evt.kind}`,
    })
  }
  if (settings.sound) beep(evt.alert ? 'alert' : 'remind')
  onEvent?.(evt)
}
