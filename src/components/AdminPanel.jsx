import React, { useCallback, useEffect, useState } from 'react'
import { listUsers, createUser, updateUser, deleteUser, getOverview } from '../lib/admin'

/**
 * 管理端面板：用户管理（增/禁用/删除/重置密码/改角色）+ 全站打卡总览。
 * 仅管理员可见（路由已校验权限）。
 */
export default function AdminPanel({ open, currentUser, onClose, toast }) {
  const [tab, setTab] = useState('users')
  const [users, setUsers] = useState([])
  const [overview, setOverview] = useState([])
  const [loading, setLoading] = useState(false)

  const [cUsername, setCUsername] = useState('')
  const [cPassword, setCPassword] = useState('')
  const [cName, setCName] = useState('')
  const [cRole, setCRole] = useState('user')
  const [cErr, setCErr] = useState('')

  const [resetId, setResetId] = useState(null)
  const [resetPw, setResetPw] = useState('')
  const [busyId, setBusyId] = useState(null)

  const refresh = useCallback(async () => {
    setLoading(true)
    try {
      const [u, o] = await Promise.all([listUsers(), getOverview()])
      setUsers(u)
      setOverview(o)
    } catch (e) {
      toast?.({ type: 'error', title: '加载失败', desc: e?.message })
    } finally {
      setLoading(false)
    }
  }, [toast])

  useEffect(() => {
    if (open) refresh()
  }, [open, refresh])

  if (!open) return null

  const doCreate = async (e) => {
    e.preventDefault()
    setCErr('')
    if (!/^[a-zA-Z0-9._-]{3,32}$/.test(cUsername.trim())) return setCErr('用户名需为 3-32 位字母/数字/._-')
    if (cPassword.length < 6) return setCErr('密码至少 6 位')
    try {
      await createUser({ username: cUsername.trim(), password: cPassword, displayName: cName.trim(), role: cRole })
      setCUsername('')
      setCPassword('')
      setCName('')
      setCRole('user')
      toast?.({ type: 'success', title: '已创建用户' })
      refresh()
    } catch (e2) {
      setCErr(e2?.message || '创建失败')
    }
  }

  const toggleDisable = async (u) => {
    setBusyId(u.id)
    try {
      await updateUser(u.id, { disabled: u.disabled ? 0 : 1 })
      refresh()
    } catch (e2) {
      toast?.({ type: 'error', title: '操作失败', desc: e2?.message })
    } finally {
      setBusyId(null)
    }
  }

  const toggleRole = async (u) => {
    setBusyId(u.id)
    try {
      await updateUser(u.id, { role: u.role === 'admin' ? 'user' : 'admin' })
      refresh()
    } catch (e2) {
      toast?.({ type: 'error', title: '操作失败', desc: e2?.message })
    } finally {
      setBusyId(null)
    }
  }

  const remove = async (u) => {
    if (!window.confirm(`确认删除用户「${u.displayName || u.username}」？其全部打卡数据将一并清除。`)) return
    setBusyId(u.id)
    try {
      await deleteUser(u.id)
      toast?.({ type: 'success', title: '已删除用户' })
      refresh()
    } catch (e2) {
      toast?.({ type: 'error', title: '删除失败', desc: e2?.message })
    } finally {
      setBusyId(null)
    }
  }

  const doResetPw = async (u) => {
    if (resetPw.length < 6) return toast?.({ type: 'warn', title: '密码至少 6 位' })
    setBusyId(u.id)
    try {
      await updateUser(u.id, { password: resetPw })
      setResetId(null)
      setResetPw('')
      toast?.({ type: 'success', title: '密码已重置' })
    } catch (e2) {
      toast?.({ type: 'error', title: '重置失败', desc: e2?.message })
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div className="modal-mask" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal modal-lg">
        <div className="modal-head">
          <div>
            <h3>🛡️ 管理后台</h3>
            <p className="modal-sub">管理用户账户与查看全站打卡总览</p>
          </div>
          <button className="icon-btn" onClick={onClose}>
            ×
          </button>
        </div>
        <div className="modal-body">
          <div className="seg" style={{ marginBottom: 14 }}>
            <button className={'seg-item' + (tab === 'users' ? ' active' : '')} onClick={() => setTab('users')}>
              用户管理
            </button>
            <button className={'seg-item' + (tab === 'overview' ? ' active' : '')} onClick={() => setTab('overview')}>
              打卡总览
            </button>
          </div>

          {loading && <div className="muted small">加载中…</div>}

          {tab === 'users' && (
            <div>
              <form onSubmit={doCreate} className="admin-create">
                <div className="form-row">
                  <div className="form-item grow">
                    <input
                      className="input"
                      value={cUsername}
                      onChange={(e) => setCUsername(e.target.value)}
                      placeholder="新用户名"
                    />
                  </div>
                  <div className="form-item grow">
                    <input
                      className="input"
                      type="password"
                      value={cPassword}
                      onChange={(e) => setCPassword(e.target.value)}
                      placeholder="初始密码（≥6）"
                    />
                  </div>
                  <div className="form-item grow">
                    <input
                      className="input"
                      value={cName}
                      onChange={(e) => setCName(e.target.value)}
                      placeholder="昵称（可选）"
                    />
                  </div>
                  <div className="form-item">
                    <select className="input" value={cRole} onChange={(e) => setCRole(e.target.value)}>
                      <option value="user">普通用户</option>
                      <option value="admin">管理员</option>
                    </select>
                  </div>
                  <div className="form-item">
                    <button className="btn btn-primary" type="submit">
                      ＋ 创建
                    </button>
                  </div>
                </div>
                {cErr && <div className="alert alert-error" style={{ marginBottom: 10 }}>{cErr}</div>}
              </form>

              <div className="table-wrap">
                <table className="checkin-table admin-table">
                  <thead>
                    <tr>
                      <th>用户</th>
                      <th>角色</th>
                      <th>打卡项</th>
                      <th>记录</th>
                      <th>最近打卡</th>
                      <th>操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    {users.map((u) => (
                      <React.Fragment key={u.id}>
                        <tr className={u.disabled ? 'row-off' : ''}>
                          <td>
                            <div className="cell-label">{u.displayName || u.username}</div>
                            <div className="cell-note">@{u.username}</div>
                          </td>
                          <td>
                            <span className={'role-badge ' + (u.role === 'admin' ? 'role-admin' : 'role-user')}>
                              {u.role === 'admin' ? '管理员' : '普通用户'}
                            </span>
                            {u.disabled && <span className="role-badge role-disabled">已禁用</span>}
                            {u.id === currentUser.id && <span className="role-badge role-me">我</span>}
                          </td>
                          <td className="cell-sub">{u.slotCount}</td>
                          <td className="cell-sub">{u.recordCount}</td>
                          <td className="cell-sub">{u.lastCheckin || '—'}</td>
                          <td>
                            <div className="ops">
                              <button className="btn btn-mini btn-ghost" onClick={() => { setResetId(u.id); setResetPw('') }}>
                                改密
                              </button>
                              {u.id !== currentUser.id && (
                                <>
                                  <button
                                    className="btn btn-mini btn-ghost"
                                    disabled={busyId === u.id}
                                    onClick={() => toggleRole(u)}
                                  >
                                    {u.role === 'admin' ? '降为普通' : '设为管理'}
                                  </button>
                                  <button
                                    className="btn btn-mini btn-ghost"
                                    disabled={busyId === u.id}
                                    onClick={() => toggleDisable(u)}
                                  >
                                    {u.disabled ? '启用' : '禁用'}
                                  </button>
                                  <button
                                    className="btn btn-mini btn-danger"
                                    disabled={busyId === u.id}
                                    onClick={() => remove(u)}
                                  >
                                    删除
                                  </button>
                                </>
                              )}
                            </div>
                          </td>
                        </tr>
                        {resetId === u.id && (
                          <tr className="reset-row">
                            <td colSpan={6}>
                              <div className="form-row" style={{ margin: 0, alignItems: 'center' }}>
                                <div className="form-item grow" style={{ margin: 0 }}>
                                  <input
                                    className="input"
                                    type="password"
                                    autoFocus
                                    value={resetPw}
                                    onChange={(e) => setResetPw(e.target.value)}
                                    placeholder={`为 ${u.displayName || u.username} 设置新密码（≥6）`}
                                  />
                                </div>
                                <div className="form-item" style={{ margin: 0 }}>
                                  <button className="btn btn-primary btn-mini" onClick={() => doResetPw(u)}>
                                    确认重置
                                  </button>
                                  <button className="btn btn-ghost btn-mini" onClick={() => setResetId(null)}>
                                    取消
                                  </button>
                                </div>
                              </div>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {tab === 'overview' && (
            <div className="table-wrap">
              <table className="checkin-table admin-table">
                <thead>
                  <tr>
                    <th>用户</th>
                    <th>今日完成率</th>
                    <th>连续全勤</th>
                    <th>打卡项</th>
                    <th>最近打卡</th>
                    <th>状态</th>
                  </tr>
                </thead>
                <tbody>
                  {overview.map((o) => (
                    <tr key={o.id}>
                      <td>
                        <div className="cell-label">{o.displayName || o.username}</div>
                        <div className="cell-note">@{o.username}</div>
                      </td>
                      <td>
                        <div className="mini-bar">
                          <div className="mini-bar-fill" style={{ width: o.todayRate + '%' }} />
                          <span>{o.todayRate}%</span>
                        </div>
                      </td>
                      <td className="cell-sub">{o.streak} 天</td>
                      <td className="cell-sub">{o.slotCount}</td>
                      <td className="cell-sub">{o.lastCheckin || '—'}</td>
                      <td>
                        <span className={'role-badge ' + (o.disabled ? 'role-disabled' : o.role === 'admin' ? 'role-admin' : 'role-user')}>
                          {o.disabled ? '已禁用' : o.role === 'admin' ? '管理员' : '正常'}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
