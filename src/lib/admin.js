/** 管理端 API 客户端（需管理员令牌，令牌由 auth.js 自动附带） */
import { getToken } from './auth'

async function req(method, path, body) {
  const headers = { 'content-type': 'application/json' }
  const token = getToken()
  if (token) headers['authorization'] = 'Bearer ' + token
  const res = await fetch(path, { method, headers, body: body ? JSON.stringify(body) : undefined })
  if (!res.ok) {
    let msg = `请求失败 (${res.status})`
    try {
      const d = await res.json()
      if (d?.error) msg = d.error
    } catch {
      /* ignore */
    }
    throw new Error(msg)
  }
  const ct = res.headers.get('content-type') || ''
  if (!ct.includes('application/json')) return null
  return res.json()
}

export function listUsers() {
  return req('GET', '/api/admin/users').then((d) => d.users)
}

export function createUser({ username, password, displayName, role }) {
  return req('POST', '/api/admin/users', { username, password, displayName, role }).then((d) => d.user)
}

export function updateUser(id, patch) {
  return req('PUT', `/api/admin/users/${encodeURIComponent(id)}`, patch).then((d) => d.user)
}

export function deleteUser(id) {
  return req('DELETE', `/api/admin/users/${encodeURIComponent(id)}`)
}

export function getOverview() {
  return req('GET', '/api/admin/overview').then((d) => d.overview)
}
