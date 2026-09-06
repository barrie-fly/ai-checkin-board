/**
 * 后端通信层（带离线降级）。
 *
 * 设计：后端（server/index.js）是「有则用之」的可选组件。
 *  - 后端在线：所有数据（slots/records/settings/plan）以服务端 SQLite 为准，并同步回 localStorage 作离线缓存。
 *  - 后端不在线（例如纯 `npm run dev` 的 Vite 开发模式）：自动降级为纯 localStorage，不影响使用。
 *
 * 账户系统接入后：所有请求自动附带登录令牌（Bearer），遇到 401 会清掉本地会话并触发
 * onUnauthorized 回调（由 App 注册，用于强制回到登录页）。
 */

import { getToken, clearSession } from './auth'

let unauthorizedHandler = null
/** App 注册：当会话失效（401）时回调，用于跳回登录 */
export function onUnauthorized(fn) {
  unauthorizedHandler = fn
}

async function reqJSON(path, options = {}) {
  const headers = { 'content-type': 'application/json', ...(options.headers || {}) }
  const token = getToken()
  if (token) headers['authorization'] = 'Bearer ' + token
  const res = await fetch(path, { ...options, headers })
  if (res.status === 401) {
    clearSession()
    if (unauthorizedHandler) {
      try {
        unauthorizedHandler()
      } catch {
        /* ignore */
      }
    }
    throw new Error('未登录或会话已过期')
  }
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  const ct = res.headers.get('content-type') || ''
  if (!ct.includes('application/json')) throw new Error('非 JSON 响应')
  return res.json()
}

/** 探测后端是否可用 */
export async function ping() {
  const data = await reqJSON('/api/health')
  return !!data?.ok
}

/** 拉取完整状态（slots/records/settings/plan） */
export async function fetchState() {
  const data = await reqJSON('/api/state')
  if (!data || typeof data !== 'object') throw new Error('状态结构异常')
  return data
}

/** 全量同步（防抖由调用方控制） */
export async function pushState(state) {
  return reqJSON('/api/sync', {
    method: 'POST',
    body: JSON.stringify({
      slots: state.slots,
      records: state.records,
      settings: state.settings,
      plan: state.plan,
    }),
  })
}

/** 导出：直接触发浏览器下载（走后端 /api/export，保证与服务端一致） */
export async function downloadExport(filename) {
  const token = getToken()
  const res = await fetch('/api/export', token ? { headers: { authorization: 'Bearer ' + token } } : {})
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  const blob = await res.blob()
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename || `打卡数据-${new Date().toISOString().slice(0, 10)}.json`
  a.click()
  URL.revokeObjectURL(url)
}

/** 导入：把整份数据推回后端 */
export async function importState(data) {
  return reqJSON('/api/import', {
    method: 'POST',
    body: JSON.stringify(data),
  })
}
