/** localStorage 持久化（按用户隔离的离线缓存） */

const NS = 'ai-checkin:'

// 当前缓存作用域（用户 id）。未登录时为空串，所有用户共用同一份本地缓存。
let scope = ''
export function setScope(id) {
  scope = id ? id + ':' : ''
}

const BASE = {
  slots: 'slots',
  records: 'records',
  settings: 'settings',
  plan: 'plan',
  fired: 'fired',
}

function k(name) {
  return NS + scope + BASE[name]
}

export const DEFAULT_SETTINGS = {
  ollamaBase: '/api/ollama',
  model: 'qwen3:8b',
  notifyBefore: 10, // 提前多少分钟提醒
  repeatEvery: 10, // 超时未打卡后每隔多少分钟再提醒一次
  maxRepeat: 3, // 最多重复提醒次数
  sound: true,
  desktopNotify: true,
  titleFlash: true,
  showThinking: false,
}

export function load(name, fallback) {
  try {
    const raw = localStorage.getItem(k(name))
    if (raw == null) return fallback
    return JSON.parse(raw)
  } catch {
    return fallback
  }
}

export function save(name, value) {
  try {
    localStorage.setItem(k(name), JSON.stringify(value))
  } catch (e) {
    console.warn('保存失败', e)
  }
}

export function removeKey(name) {
  try {
    localStorage.removeItem(k(name))
  } catch {
    /* ignore */
  }
}

export function exportAll() {
  return {
    version: 1,
    exportedAt: new Date().toISOString(),
    plan: load('plan', null),
    slots: load('slots', []),
    records: load('records', {}),
    settings: load('settings', DEFAULT_SETTINGS),
  }
}
