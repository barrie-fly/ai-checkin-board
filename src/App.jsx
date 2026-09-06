import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import AIPlanner from './components/AIPlanner'
import CheckinTable from './components/CheckinTable'
import SlotEditor from './components/SlotEditor'
import SidePanel from './components/SidePanel'
import SettingsPanel from './components/SettingsPanel'
import Toasts from './components/Toasts'
import AuthScreen from './components/AuthScreen'
import AdminPanel from './components/AdminPanel'
import { useReminder } from './hooks/useReminder'
import { listModels, listRunning, warmup } from './lib/ollama'
import { beep, requestPermission } from './lib/notify'
import { DEFAULT_SETTINGS, load, save, setScope, removeKey } from './lib/storage'
import { fetchState, pushState, onUnauthorized } from './lib/backend'
import { getToken, fetchMe, clearSession, logout, changePassword } from './lib/auth'
import {
  CATEGORY_COLOR,
  computeStatus,
  computeStreak,
  dateKey,
  dayStats,
  isActiveOn,
  recentTrend,
  sortSlots,
  timeToMinutes,
  WEEK_LABELS,
} from './lib/schedule'

let toastSeq = 0

/* ====================== 鉴权门 ====================== */
export default function App() {
  const [user, setUser] = useState(null)
  const [phase, setPhase] = useState('checking') // checking | unauth | ready

  const forceReauth = useCallback(() => {
    setUser(null)
    setPhase('unauth')
  }, [])

  useEffect(() => {
    onUnauthorized(forceReauth)
  }, [forceReauth])

  useEffect(() => {
    const token = getToken()
    if (!token) {
      setPhase('unauth')
      return
    }
    fetchMe()
      .then((u) => {
        setUser(u)
        setPhase('ready')
      })
      .catch(() => {
        clearSession()
        setPhase('unauth')
      })
  }, [])

  if (phase === 'checking') {
    return <div className="splash">检测登录状态…</div>
  }
  if (phase === 'unauth') {
    return <AuthScreen onAuthed={(u) => { setUser(u); setPhase('ready') }} />
  }
  return <CheckinBoard key={user.id} user={user} onLogout={() => { logout(); forceReauth() }} />
}

/* ====================== 打卡看板 ====================== */
function CheckinBoard({ user, onLogout }) {
  // 离线缓存按当前用户隔离
  setScope(user.id)

  const [slots, setSlots] = useState(() => load('slots', []))
  const [records, setRecords] = useState(() => load('records', {}))
  const [settings, setSettings] = useState(() => {
    const s = { ...DEFAULT_SETTINGS, ...load('settings', {}) }
    if (s.ollamaBase === '/ollama') s.ollamaBase = '/api/ollama'
    return s
  })
  const [plan, setPlan] = useState(() => load('plan', null))

  const [now, setNow] = useState(() => new Date())
  const [viewOffset, setViewOffset] = useState(0) // 0=今天，-1=昨天
  const [toasts, setToasts] = useState([])
  const [events, setEvents] = useState([])
  const [conn, setConn] = useState({ state: 'checking', text: '检测中' })

  const [backend, setBackend] = useState({ connected: null, text: '数据服务连接中' })

  const [plannerOpen, setPlannerOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [editorOpen, setEditorOpen] = useState(false)
  const [editing, setEditing] = useState(null)

  // 账户相关 UI
  const [adminOpen, setAdminOpen] = useState(false)
  const [acctMenuOpen, setAcctMenuOpen] = useState(false)
  const [pwOpen, setPwOpen] = useState(false)
  const [pwOld, setPwOld] = useState('')
  const [pwNew, setPwNew] = useState('')
  const [pwErr, setPwErr] = useState('')

  /* ---------------- 持久化（localStorage 作离线缓存，按用户隔离） ---------------- */
  useEffect(() => save('slots', slots), [slots])
  useEffect(() => save('records', records), [records])
  useEffect(() => save('settings', settings), [settings])
  useEffect(() => save('plan', plan), [plan])

  /* ---------------- 后端：拉取状态 / 离线降级 / 首次播种 ---------------- */
  const initBackend = useCallback(() => {
    let alive = true
    setBackend({ connected: null, text: '数据服务连接中' })
    ;(async () => {
      try {
        const remote = await fetchState()
        if (!alive) return
        const hasRemote =
          (remote.slots && remote.slots.length) ||
          (remote.records && Object.keys(remote.records).length) ||
          remote.plan ||
          (remote.settings && Object.keys(remote.settings).length)
        if (hasRemote) {
          if (Array.isArray(remote.slots)) setSlots(remote.slots)
          if (remote.records && typeof remote.records === 'object') setRecords(remote.records)
          if (remote.settings) setSettings({ ...DEFAULT_SETTINGS, ...remote.settings })
          if ('plan' in remote) setPlan(remote.plan)
          setBackend({ connected: true, text: '已同步到本地服务' })
        } else {
          setBackend({ connected: true, text: '已同步到本地服务' })
          const snapshot = {
            slots: load('slots', []),
            records: load('records', {}),
            settings: { ...DEFAULT_SETTINGS, ...load('settings', {}) },
            plan: load('plan', null),
          }
          if (
            snapshot.slots.length ||
            Object.keys(snapshot.records).length ||
            snapshot.plan ||
            Object.keys(snapshot.settings).length > Object.keys(DEFAULT_SETTINGS).length
          ) {
            pushState(snapshot).catch(() => {})
          }
        }
      } catch {
        if (!alive) return
        setBackend({ connected: false, text: '本地服务未连接 · 数据仅存浏览器' })
      }
    })()
    return () => {
      alive = false
    }
  }, [])

  useEffect(() => initBackend(), [initBackend])

  /* ---------------- 后端：状态变化防抖同步 ---------------- */
  useEffect(() => {
    if (backend.connected !== true) return
    const t = setTimeout(() => {
      pushState({ slots, records, settings, plan }).catch(() => {})
    }, 500)
    return () => clearTimeout(t)
  }, [slots, records, settings, plan, backend.connected])

  /* ---------------- 时钟 ---------------- */
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000)
    return () => clearInterval(t)
  }, [])

  /* ---------------- toast ---------------- */
  const toast = useCallback((t) => {
    const id = ++toastSeq
    setToasts((prev) => [...prev.slice(-4), { id, type: 'info', ...t }])
    setTimeout(() => setToasts((prev) => prev.filter((x) => x.id !== id)), t.sticky ? 15000 : 5000)
  }, [])
  const closeToast = useCallback((id) => setToasts((p) => p.filter((x) => x.id !== id)), [])

  /* ---------------- Ollama 连接状态 + 模型预热 ---------------- */
  const warmedRef = useRef('')
  useEffect(() => {
    let alive = true
    const check = async () => {
      try {
        const list = await listModels(settings.ollamaBase)
        if (!alive) return
        const has = list.some((m) => m.name === settings.model)
        if (!has) {
          setConn({ state: 'warn', text: `未找到 ${settings.model}` })
          return
        }
        const running = await listRunning(settings.ollamaBase)
        if (!alive) return
        const loaded = running.includes(settings.model)
        setConn({
          state: 'ok',
          text: loaded ? `${settings.model} 已就绪` : `${settings.model} 预热中`,
        })
        const tag = settings.ollamaBase + '|' + settings.model
        if (!loaded && warmedRef.current !== tag) {
          warmedRef.current = tag
          warmup(settings.ollamaBase, settings.model).then((ok) => {
            if (alive && ok) setConn({ state: 'ok', text: `${settings.model} 已就绪` })
          })
        }
      } catch {
        if (alive) setConn({ state: 'off', text: 'Ollama 未连接' })
      }
    }
    check()
    const t = setInterval(check, 30000)
    return () => {
      alive = false
      clearInterval(t)
    }
  }, [settings.ollamaBase, settings.model])

  /* ---------------- 通知权限 ---------------- */
  const [notifPerm, setNotifPerm] = useState(() =>
    'Notification' in window ? Notification.permission : 'unsupported',
  )
  const askNotify = async () => {
    const p = await requestPermission()
    setNotifPerm(p)
    if (p === 'granted') {
      toast({ type: 'success', title: '桌面通知已开启', desc: '漏卡时会弹出系统通知提醒你' })
      beep('success')
    } else {
      toast({
        type: 'warn',
        title: '通知未开启',
        desc: '浏览器拒绝了授权，提醒将只在页面内显示',
      })
    }
  }

  /* ---------------- 提醒引擎 ---------------- */
  const onReminderEvent = useCallback(
    (evt) => {
      setEvents((prev) =>
        [
          {
            id: `${Date.now()}-${Math.random()}`,
            kind: evt.kind,
            title: evt.title,
            body: evt.body,
            at: new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }),
          },
          ...prev,
        ].slice(0, 40),
      )
      if (!evt.silent) {
        toast({
          type: evt.kind === 'late' ? 'warn' : 'info',
          title: evt.title,
          desc: evt.body,
          sticky: evt.kind === 'late',
        })
      }
    },
    [toast],
  )
  useReminder({ slots, records, settings, onEvent: onReminderEvent })

  /* ---------------- 视图日期 ---------------- */
  const viewDate = useMemo(() => {
    const d = new Date()
    d.setDate(d.getDate() + viewOffset)
    return d
  }, [viewOffset, now.getDate()])

  const viewKey = dateKey(viewDate)
  const todayKey = dateKey(now)
  const isToday = viewKey === todayKey
  const isPast = viewKey < todayKey
  const dayRecords = records[viewKey] || {}

  const sorted = useMemo(() => sortSlots(slots), [slots])
  const visibleSlots = useMemo(
    () => sorted.filter((s) => s.days.includes(viewDate.getDay()) || s.enabled === false),
    [sorted, viewDate],
  )

  const statusOf = useCallback(
    (slot, rec) => {
      if (rec?.checkedAt) return { state: rec.late ? 'doneLate' : 'done', diff: 0 }
      if (!slot.days.includes(viewDate.getDay()) || slot.enabled === false) return { state: 'off', diff: 0 }
      if (isPast) return { state: 'late', diff: 0 }
      if (!isToday) return { state: 'upcoming', diff: 0 }
      return computeStatus(slot, rec, now, settings.notifyBefore)
    },
    [viewDate, isPast, isToday, now, settings.notifyBefore],
  )

  const stats = useMemo(() => {
    if (isToday) return dayStats(slots, dayRecords, now)
    const active = slots.filter((s) => s.enabled !== false && s.days.includes(viewDate.getDay()))
    const done = active.filter((s) => dayRecords[s.id]?.checkedAt).length
    return {
      total: active.length,
      done,
      late: active.filter((s) => dayRecords[s.id]?.late).length,
      missed: isPast ? active.length - done : 0,
      pending: isPast ? 0 : active.length - done,
      rate: active.length ? Math.round((done / active.length) * 100) : 0,
    }
  }, [slots, dayRecords, isToday, isPast, viewDate, now])

  const trend = useMemo(() => recentTrend(slots, records, 7), [slots, records, now.getDate()])
  const streak = useMemo(() => computeStreak(slots, records), [slots, records])

  const todayRecords = records[todayKey] || {}
  const currentSlot = useMemo(() => {
    if (!isToday) return null
    for (const s of sorted) {
      if (!isActiveOn(s, now)) continue
      if (todayRecords[s.id]?.checkedAt) continue
      const st = computeStatus(s, todayRecords[s.id], now, settings.notifyBefore)
      if (st.state === 'open' || st.state === 'soon' || st.state === 'late') return { slot: s, st }
    }
    return null
  }, [sorted, isToday, now, settings.notifyBefore, todayRecords])

  /* ---------------- 操作 ---------------- */
  const checkin = (slotId) => {
    const slot = slots.find((s) => s.id === slotId)
    if (!slot) return
    const at = isToday ? new Date() : new Date(`${viewKey}T${slot.time}:00`)
    const late = isToday
      ? at.getHours() * 60 + at.getMinutes() > timeToMinutes(slot.time) + slot.graceMinutes
      : true
    setRecords((prev) => ({
      ...prev,
      [viewKey]: { ...(prev[viewKey] || {}), [slotId]: { checkedAt: at.toISOString(), late } },
    }))
    if (settings.sound) beep('success')
    toast({
      type: late ? 'warn' : 'success',
      title: late ? `${slot.label} 已补卡` : `${slot.label} 打卡成功`,
      desc: late ? '本次记为迟到' : `准时完成，今日进度 ${stats.done + 1}/${stats.total}`,
    })
  }

  const undo = (slotId) => {
    setRecords((prev) => {
      const day = { ...(prev[viewKey] || {}) }
      delete day[slotId]
      return { ...prev, [viewKey]: day }
    })
  }

  const saveSlot = (slot) => {
    setSlots((prev) => {
      const exists = prev.some((s) => s.id === slot.id)
      return exists ? prev.map((s) => (s.id === slot.id ? slot : s)) : [...prev, slot]
    })
  }

  const deleteSlot = (id) => {
    const s = slots.find((x) => x.id === id)
    if (!window.confirm(`确认删除「${s?.label}」？历史记录会保留。`)) return
    setSlots((prev) => prev.filter((x) => x.id !== id))
  }

  const toggleSlot = (id) =>
    setSlots((prev) => prev.map((s) => (s.id === id ? { ...s, enabled: s.enabled === false } : s)))

  const applyPlan = (preview, mode) => {
    setPlan({ name: preview.planName, summary: preview.summary, createdAt: new Date().toISOString() })
    setSlots((prev) => (mode === 'append' ? sortSlots([...prev, ...preview.slots]) : preview.slots))
    removeKey('fired')
  }

  const importData = (data) => {
    if (Array.isArray(data.slots)) setSlots(data.slots)
    if (data.records && typeof data.records === 'object') setRecords(data.records)
    if (data.settings) setSettings({ ...DEFAULT_SETTINGS, ...data.settings })
    if (data.plan) setPlan(data.plan)
  }

  /* ---------------- 改密码 ---------------- */
  const doChangePw = async () => {
    setPwErr('')
    if (pwOld.length < 6 || pwNew.length < 6) return setPwErr('密码至少 6 位')
    try {
      await changePassword(pwOld, pwNew)
      setPwOpen(false)
      setPwOld('')
      setPwNew('')
      toast({ type: 'success', title: '密码已修改' })
    } catch (e) {
      setPwErr(e?.message || '修改失败')
    }
  }

  /* ---------------- 键盘快捷键 ---------------- */
  const kbRef = useRef({})
  kbRef.current = { currentSlot, checkin, setViewOffset, setEditing, setEditorOpen, setSettingsOpen, setPlannerOpen, settingsOpen, plannerOpen, editorOpen }
  useEffect(() => {
    const onKey = (e) => {
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.isContentEditable) return
      if (e.metaKey || e.ctrlKey || e.altKey) return
      const k = kbRef.current
      switch (e.key) {
        case ' ':
          e.preventDefault()
          if (k.currentSlot?.st.state === 'open' || k.currentSlot?.st.state === 'late') {
            k.checkin(k.currentSlot.slot.id)
          }
          break
        case 'ArrowLeft':
          k.setViewOffset((v) => v - 1)
          break
        case 'ArrowRight':
          k.setViewOffset((v) => v + 1)
          break
        case 'n': case 'N':
          k.setEditing(null)
          k.setEditorOpen(true)
          break
        case 's': case 'S':
          k.setSettingsOpen(true)
          break
        case 'e': case 'E':
          k.setPlannerOpen(true)
          break
        case 'Escape':
          if (k.settingsOpen) k.setSettingsOpen(false)
          else if (k.plannerOpen) k.setPlannerOpen(false)
          else if (k.editorOpen) k.setEditorOpen(false)
          else if (pwOpen) setPwOpen(false)
          else if (adminOpen) setAdminOpen(false)
          else if (acctMenuOpen) setAcctMenuOpen(false)
          break
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [pwOpen, adminOpen, acctMenuOpen])

  const clock = now.toLocaleTimeString('zh-CN', { hour12: false })
  const dateLabel = `${viewDate.getMonth() + 1}月${viewDate.getDate()}日 周${WEEK_LABELS[viewDate.getDay()]}`
  const initial = (user.displayName || user.username || '?').slice(0, 1).toUpperCase()

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <div className="brand-logo">⏰</div>
          <div>
            <h1>AI 智能打卡表</h1>
            <div className="brand-sub">
              {plan?.name ? plan.name : '本地 Ollama 驱动 · 数据全部留在你的电脑'}
            </div>
          </div>
        </div>

        <div className="topbar-mid">
          <div className="clock">{clock}</div>
          <div className={`conn conn-${conn.state}`}>
            <span className="conn-dot" />
            {conn.text}
          </div>
          <div
            className={`conn conn-${backend.connected === true ? 'ok' : backend.connected === false ? 'off' : 'warn'}`}
            title="数据同步状态 · 点击重新连接"
            onClick={initBackend}
            style={{ cursor: 'pointer' }}
          >
            <span className="conn-dot" />
            {backend.text}
          </div>
        </div>

        <div className="topbar-actions">
          {notifPerm === 'default' && (
            <button className="btn btn-attn" onClick={askNotify} title="开启后漏卡会弹系统通知">
              🔔 开启通知
            </button>
          )}
          <button className="btn btn-primary" onClick={() => setPlannerOpen(true)}>
            ✨ AI 生成计划
          </button>
          <button
            className="btn btn-ghost"
            onClick={() => {
              setEditing(null)
              setEditorOpen(true)
            }}
          >
            ＋ 新增打卡
          </button>
          {user.role === 'admin' && (
            <button className="btn btn-ghost" onClick={() => setAdminOpen(true)} title="管理用户与总览">
              🛡 管理
            </button>
          )}
          <div className="user-chip" onClick={() => setAcctMenuOpen((o) => !o)}>
            <span className="user-avatar">{initial}</span>
            <span className="user-name">{user.displayName || user.username}</span>
            <span className="caret">▾</span>
            {acctMenuOpen && (
              <div className="acct-menu" onClick={(e) => e.stopPropagation()}>
                <div className="acct-name">
                  {user.displayName || user.username}
                  <span className="muted small"> @{user.username}</span>
                </div>
                <div className="acct-role">{user.role === 'admin' ? '管理员' : '普通用户'}</div>
                <button
                  className="acct-item"
                  onClick={() => {
                    setAcctMenuOpen(false)
                    setPwOpen(true)
                  }}
                >
                  🔑 修改密码
                </button>
                <button
                  className="acct-item danger"
                  onClick={() => {
                    setAcctMenuOpen(false)
                    onLogout()
                  }}
                >
                  ⎋ 退出登录
                </button>
              </div>
            )}
          </div>
          <button className="icon-btn" title="设置" onClick={() => setSettingsOpen(true)}>
            ⚙
          </button>
        </div>
      </header>

      <div className="statbar">
        <StatCard label="今日完成" value={`${stats.done}/${stats.total}`} tone="ok" sub={`完成率 ${stats.rate}%`} />
        <StatCard label="待打卡" value={stats.pending} tone="info" sub="还没到时间或进行中" />
        <StatCard label="未打卡" value={stats.missed} tone={stats.missed ? 'danger' : 'muted'} sub="已超过宽限期" />
        <StatCard label="迟到" value={stats.late} tone={stats.late ? 'warn' : 'muted'} sub="宽限期后补卡" />
        <div className="ring-card">
          <Ring value={stats.rate} />
          <div>
            <div className="ring-title">{dateLabel}</div>
            <div className="ring-sub">
              {isToday ? '今天' : isPast ? '历史记录（可补卡）' : '未来计划'}
            </div>
            <div className="date-nav">
              <button className="icon-btn sm" onClick={() => setViewOffset((v) => v - 1)}>
                ‹
              </button>
              <button className="btn btn-mini btn-ghost" onClick={() => setViewOffset(0)} disabled={isToday}>
                今天
              </button>
              <button className="icon-btn sm" onClick={() => setViewOffset((v) => v + 1)}>
                ›
              </button>
            </div>
          </div>
        </div>
      </div>

      {isToday && currentSlot && (
        <div className={`quickbar qbar-${currentSlot.st.state}`}>
          <div className="qbar-left">
            <span className="qbar-time">{currentSlot.slot.time}</span>
            <span
              className="cat-tag"
              style={{
                color: CATEGORY_COLOR[currentSlot.slot.category] || '#8b93a7',
                background: (CATEGORY_COLOR[currentSlot.slot.category] || '#8b93a7') + '20',
              }}
            >
              {currentSlot.slot.category}
            </span>
            <span className="qbar-label">{currentSlot.slot.label}</span>
            {currentSlot.slot.note && <span className="qbar-note">{currentSlot.slot.note}</span>}
          </div>
          <div className="qbar-right">
            {currentSlot.st.state === 'open' && (
              <span className="qbar-hint warn">剩 {Math.ceil(currentSlot.st.diff)} 分钟</span>
            )}
            {currentSlot.st.state === 'soon' && (
              <span className="qbar-hint info">{Math.ceil(currentSlot.st.diff)} 分钟后开始</span>
            )}
            {currentSlot.st.state === 'late' && (
              <span className="qbar-hint danger">已超时 {Math.floor(currentSlot.st.diff)} 分钟</span>
            )}
            <button
              className={currentSlot.st.state === 'late' ? 'btn btn-danger qbar-btn' : 'btn btn-primary qbar-btn'}
              onClick={() => checkin(currentSlot.slot.id)}
            >
              {currentSlot.st.state === 'late' ? '立即补卡' : '快捷打卡'}
              <kbd className="kbd-hint">空格</kbd>
            </button>
          </div>
        </div>
      )}

      <main className="main">
        <section className="board card">
          <div className="card-title">
            打卡表 · {dateLabel}
            <span className="muted small">
              {visibleSlots.length} 个时段 · 每 15 秒自动检查一次
            </span>
          </div>
          <CheckinTable
            slots={visibleSlots}
            dayRecords={dayRecords}
            statusOf={statusOf}
            isToday={isToday}
            isPast={isPast}
            onCheckin={checkin}
            onUndo={undo}
            onEdit={(s) => {
              setEditing(s)
              setEditorOpen(true)
            }}
            onDelete={deleteSlot}
            onToggle={toggleSlot}
          />
        </section>

        <SidePanel
          trend={trend}
          streak={streak}
          slots={sorted}
          dayRecords={records[todayKey] || {}}
          records={records}
          events={events}
          onClearEvents={() => setEvents([])}
          viewOffset={viewOffset}
          onViewOffset={setViewOffset}
        />
      </main>

      <AIPlanner
        open={plannerOpen}
        onClose={() => setPlannerOpen(false)}
        settings={settings}
        onApply={applyPlan}
        toast={toast}
      />
      <SlotEditor
        open={editorOpen}
        slot={editing}
        onSave={saveSlot}
        onClose={() => setEditorOpen(false)}
      />
      <SettingsPanel
        open={settingsOpen}
        settings={settings}
        onChange={setSettings}
        onClose={() => setSettingsOpen(false)}
        onImport={importData}
        backend={backend}
        toast={toast}
      />
      <AdminPanel
        open={adminOpen}
        currentUser={user}
        onClose={() => setAdminOpen(false)}
        toast={toast}
      />
      {pwOpen && (
        <div className="modal-mask" onMouseDown={(e) => e.target === e.currentTarget && setPwOpen(false)}>
          <div className="modal">
            <div className="modal-head">
              <h3>🔑 修改密码</h3>
              <button className="icon-btn" onClick={() => setPwOpen(false)}>
                ×
              </button>
            </div>
            <div className="modal-body">
              <div className="form-item">
                <label className="field-label">原密码</label>
                <input className="input" type="password" value={pwOld} onChange={(e) => setPwOld(e.target.value)} />
              </div>
              <div className="form-item">
                <label className="field-label">新密码（至少 6 位）</label>
                <input className="input" type="password" value={pwNew} onChange={(e) => setPwNew(e.target.value)} />
              </div>
              {pwErr && <div className="alert alert-error" style={{ marginBottom: 12 }}>{pwErr}</div>}
              <div className="btn-row">
                <button className="btn btn-primary" onClick={doChangePw}>
                  确认修改
                </button>
                <button className="btn btn-ghost" onClick={() => setPwOpen(false)}>
                  取消
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      <Toasts items={toasts} onClose={closeToast} />
    </div>
  )
}

const STAT_ICON = { ok: '✅', info: '⏳', danger: '⚠️', warn: '⏰', muted: '·' }

function StatCard({ label, value, sub, tone }) {
  return (
    <div className={`stat stat-${tone}`}>
      <span className="stat-icon">{STAT_ICON[tone] || '·'}</span>
      <div className="stat-label">{label}</div>
      <div className="stat-value">{value}</div>
      <div className="stat-sub">{sub}</div>
    </div>
  )
}

function Ring({ value }) {
  const r = 26
  const c = 2 * Math.PI * r
  const off = c * (1 - Math.min(100, Math.max(0, value)) / 100)
  return (
    <svg width="68" height="68" viewBox="0 0 68 68" className="ring">
      <circle cx="34" cy="34" r={r} fill="none" stroke="#2a2f3d" strokeWidth="7" />
      <circle
        cx="34"
        cy="34"
        r={r}
        fill="none"
        stroke="url(#g1)"
        strokeWidth="7"
        strokeLinecap="round"
        strokeDasharray={c}
        strokeDashoffset={off}
        transform="rotate(-90 34 34)"
        style={{ transition: 'stroke-dashoffset .6s ease' }}
      />
      <defs>
        <linearGradient id="g1" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#5b8cff" />
          <stop offset="100%" stopColor="#34d399" />
        </linearGradient>
      </defs>
      <text x="34" y="39" textAnchor="middle" fill="#e6e9f0" fontSize="16" fontWeight="700">
        {value}%
      </text>
    </svg>
  )
}
