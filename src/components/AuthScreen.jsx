import React, { useEffect, useState } from 'react'
import { login, register, fetchHealth } from '../lib/auth'

/**
 * 登录 / 注册门面。
 *  - 后端不可达时提示需先启动服务端（账户功能依赖后端）。
 *  - 后端关闭自助注册时隐藏注册入口（仅管理员可建账号）。
 */
export default function AuthScreen({ onAuthed }) {
  const [mode, setMode] = useState('login') // 'login' | 'register'
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const [backendUp, setBackendUp] = useState(null) // null=检测中, true, false
  const [registerOpen, setRegisterOpen] = useState(true)

  useEffect(() => {
    let alive = true
    fetchHealth()
      .then((h) => {
        if (!alive) return
        setBackendUp(true)
        setRegisterOpen(h?.registerOpen !== false)
      })
      .catch(() => {
        if (alive) setBackendUp(false)
      })
    return () => {
      alive = false
    }
  }, [])

  const submit = async (e) => {
    e.preventDefault()
    setErr('')
    if (!username.trim()) return setErr('请输入用户名')
    if (password.length < 6) return setErr('密码至少 6 位')
    if (mode === 'register' && !/^[a-zA-Z0-9._-]{3,32}$/.test(username.trim()))
      return setErr('用户名需为 3-32 位字母/数字/._-')
    setBusy(true)
    try {
      const user =
        mode === 'login'
          ? await login(username.trim(), password)
          : await register(username.trim(), password, displayName.trim())
      onAuthed(user)
    } catch (e2) {
      setErr(e2?.message || '操作失败')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="auth-screen">
      <div className="auth-card">
        <div className="auth-brand">
          <div className="brand-logo">⏰</div>
          <div>
            <h1>AI 智能打卡表</h1>
            <div className="brand-sub">登录后即可使用你的专属打卡空间</div>
          </div>
        </div>

        {backendUp === false && (
          <div className="alert alert-error" style={{ marginBottom: 14 }}>
            无法连接数据服务。账户功能需要启动后端：<code>npm run server</code>（或 <code>npm run serve</code>）。
          </div>
        )}

        <div className="auth-tabs">
          <button
            className={'seg-item' + (mode === 'login' ? ' active' : '')}
            onClick={() => {
              setMode('login')
              setErr('')
            }}
          >
            登录
          </button>
          <button
            className={'seg-item' + (mode === 'register' ? ' active' : '')}
            onClick={() => {
              setMode('register')
              setErr('')
            }}
            disabled={!registerOpen}
            title={registerOpen ? '' : '管理员已关闭自助注册'}
          >
            注册
          </button>
        </div>

        <form onSubmit={submit} className="auth-form">
          <div className="form-item">
            <label className="field-label">用户名</label>
            <input
              className="input"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="3-32 位字母/数字/._-"
              autoFocus
              autoComplete="username"
            />
          </div>

          {mode === 'register' && (
            <div className="form-item">
              <label className="field-label">昵称（可选）</label>
              <input
                className="input"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="显示名称，留空则用用户名"
              />
            </div>
          )}

          <div className="form-item">
            <label className="field-label">密码</label>
            <input
              className="input"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="至少 6 位"
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
            />
          </div>

          {err && <div className="alert alert-error" style={{ marginBottom: 12 }}>{err}</div>}

          <button className="btn btn-primary auth-submit" type="submit" disabled={busy || backendUp === false}>
            {busy ? '处理中…' : mode === 'login' ? '登录' : '注册并登录'}
          </button>
        </form>

        {mode === 'login' && registerOpen && (
          <div className="auth-foot">
            还没有账号？
            <button
              className="link-btn"
              onClick={() => {
                setMode('register')
                setErr('')
              }}
            >
              立即注册
            </button>
          </div>
        )}
        {mode === 'register' && (
          <div className="auth-foot">
            已有账号？
            <button
              className="link-btn"
              onClick={() => {
                setMode('login')
                setErr('')
              }}
            >
              去登录
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
