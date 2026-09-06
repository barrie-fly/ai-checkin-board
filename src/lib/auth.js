/**
 * 账户通信层：登录 / 注册 / 登出 / 当前用户 / 改密 + token 本地存储。
 * token 以 Bearer 形式存入 localStorage，供 backend.js 自动附带到数据请求。
 */

const TOKEN_KEY = 'ai-checkin:token'
const USER_KEY = 'ai-checkin:user'

export function getToken() {
  try {
    return localStorage.getItem(TOKEN_KEY)
  } catch {
    return null
  }
}

export function setSession(token, user) {
  try {
    localStorage.setItem(TOKEN_KEY, token)
    localStorage.setItem(USER_KEY, JSON.stringify(user))
  } catch {
    /* ignore */
  }
}

export function clearSession() {
  try {
    localStorage.removeItem(TOKEN_KEY)
    localStorage.removeItem(USER_KEY)
  } catch {
    /* ignore */
  }
}

export function getCachedUser() {
  try {
    const raw = localStorage.getItem(USER_KEY)
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}

async function reqJSON(method, path, body) {
  const headers = { 'content-type': 'application/json' }
  const token = getToken()
  if (token) headers['authorization'] = 'Bearer ' + token
  const res = await fetch(path, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  })
  if (res.status === 401) {
    clearSession()
    const err = new Error('未登录或会话已过期')
    err.code = 401
    throw err
  }
  if (!res.ok) {
    let msg = `请求失败 (${res.status})`
    try {
      const d = await res.json()
      if (d && d.error) msg = d.error
    } catch {
      /* ignore */
    }
    throw new Error(msg)
  }
  const ct = res.headers.get('content-type') || ''
  if (!ct.includes('application/json')) return null
  return res.json()
}

export async function login(username, password) {
  const r = await reqJSON('POST', '/api/auth/login', { username, password })
  setSession(r.token, r.user)
  return r.user
}

export async function register(username, password, displayName) {
  const r = await reqJSON('POST', '/api/auth/register', { username, password, displayName })
  setSession(r.token, r.user)
  return r.user
}

export async function logout() {
  try {
    await reqJSON('POST', '/api/auth/logout', {})
  } catch {
    /* ignore */
  }
  clearSession()
}

export async function fetchMe() {
  const r = await reqJSON('GET', '/api/auth/me')
  return r.user
}

export async function changePassword(oldPassword, newPassword) {
  return reqJSON('POST', '/api/auth/change-password', { oldPassword, newPassword })
}

/** 探测后端是否在线 + 是否开放自助注册（无需登录） */
export async function fetchHealth() {
  const res = await fetch('/api/health')
  if (!res.ok) throw new Error('HTTP ' + res.status)
  return res.json()
}
