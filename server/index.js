/**
 * AI 智能打卡表 —— 零依赖 Node 后端
 *
 * 职责：
 *   1. 托管前端构建产物（dist/），SPA 回退到 index.html
 *   2. 反向代理 /api/ollama/* -> 本地 Ollama（支持流式 /api/chat、/api/generate）
 *   3. 账户系统：users / sessions 表，scrypt 密码哈希，Bearer Token 鉴权
 *   4. 多租户持久化：slots / records / settings / plan 全部按 user_id 隔离
 *   5. 管理端 API：用户增删改查、查看任意用户数据、全站总览
 *
 * 运行： node server/index.js  （或 npm run server，会在 build 后自动起）
 * 配置（环境变量）：
 *   PORT            监听端口，默认 8787
 *   HOST            监听地址，默认 127.0.0.1（设 0.0.0.0 可局域网访问）
 *   OLLAMA_HOST     Ollama 地址，默认 http://127.0.0.1:11434
 *   DATA_DIR        sqlite 文件目录，默认 <项目根>/.data
 *   REGISTER_OPEN   是否开放自助注册，默认 true（设 false 则仅管理员可建账号）
 *   SESSION_DAYS    登录会话有效期（天），默认 30
 *   ADMIN_USER      首次启动创建的默认管理员用户名，默认 admin
 *   ADMIN_PASS      默认管理员密码，默认 admin123（请尽快修改）
 */

import http from 'node:http'
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.join(__dirname, '..')
const DIST_DIR = path.join(ROOT, 'dist')
const DATA_DIR = process.env.DATA_DIR || path.join(ROOT, '.data')

const PORT = Number(process.env.PORT) || 8787
const HOST = process.env.HOST || '127.0.0.1'
const OLLAMA_HOST = process.env.OLLAMA_HOST || 'http://127.0.0.1:11434'
const OLLAMA_PREFIX = '/api/ollama'
const REGISTER_OPEN = process.env.REGISTER_OPEN !== 'false' // 默认开放
const SESSION_DAYS = Number(process.env.SESSION_DAYS) || 30
const DEFAULT_ADMIN_USER = process.env.ADMIN_USER || 'admin'
const DEFAULT_ADMIN_PASS = process.env.ADMIN_PASS || 'admin123'

const DEFAULT_SETTINGS = {
  ollamaBase: '/api/ollama',
  model: 'qwen3:8b',
  notifyBefore: 10,
  repeatEvery: 10,
  maxRepeat: 3,
  sound: true,
  desktopNotify: true,
  titleFlash: true,
  showThinking: false,
}

/* ---------------- sqlite ---------------- */
fs.mkdirSync(DATA_DIR, { recursive: true })
const dbPath = path.join(DATA_DIR, 'checkin.db')
const db = new DatabaseSync(dbPath)
db.exec('PRAGMA foreign_keys = ON')

const nowISO = () => new Date().toISOString()

/* ---------------- 密码哈希（scrypt，零依赖） ---------------- */
function hashPassword(password, salt = randomBytes(16).toString('hex')) {
  const hash = scryptSync(password, salt, 64).toString('hex')
  return { salt, hash }
}
function verifyPassword(password, salt, hash) {
  const h = scryptSync(password, salt, 64)
  const expected = Buffer.from(hash, 'hex')
  return h.length === expected.length && timingSafeEqual(h, expected)
}

/* ---------------- 账户 / 会话表 ---------------- */
function createUsersSessions() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id            TEXT PRIMARY KEY,
      username      TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      salt          TEXT NOT NULL,
      role          TEXT NOT NULL DEFAULT 'user',   -- 'admin' | 'user'
      display_name  TEXT NOT NULL DEFAULT '',
      disabled      INTEGER NOT NULL DEFAULT 0,
      created_at    TEXT NOT NULL,
      updated_at    TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_users_username ON users(username);

    CREATE TABLE IF NOT EXISTS sessions (
      token      TEXT PRIMARY KEY,
      user_id    TEXT NOT NULL,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );
  `)
}

/* ---------------- 多租户数据表（按 user_id 隔离） ---------------- */
function createMultiTenantTables() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS slots (
      user_id      TEXT NOT NULL,
      id           TEXT NOT NULL,
      label        TEXT NOT NULL,
      time         TEXT NOT NULL,
      grace_minutes INTEGER NOT NULL DEFAULT 0,
      days         TEXT NOT NULL DEFAULT '[]',
      category     TEXT NOT NULL DEFAULT '',
      note         TEXT NOT NULL DEFAULT '',
      enabled      INTEGER NOT NULL DEFAULT 1,
      sort_order   INTEGER NOT NULL DEFAULT 0,
      created_at   TEXT NOT NULL,
      updated_at   TEXT NOT NULL,
      PRIMARY KEY (user_id, id),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS records (
      user_id    TEXT NOT NULL,
      id         TEXT NOT NULL,                 -- 形如 "2026-08-11__<slotId>"
      date       TEXT NOT NULL,
      slot_id    TEXT NOT NULL,
      checked_at TEXT,
      late       INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (user_id, id),
      FOREIGN KEY (user_id, slot_id) REFERENCES slots(user_id, id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_records_date ON records(date);
    CREATE INDEX IF NOT EXISTS idx_records_slot ON records(slot_id);

    CREATE TABLE IF NOT EXISTS settings (
      user_id TEXT NOT NULL,
      key     TEXT NOT NULL,
      value   TEXT NOT NULL,
      PRIMARY KEY (user_id, key)
    );

    CREATE TABLE IF NOT EXISTS plan (
      user_id    TEXT NOT NULL,
      id         INTEGER NOT NULL CHECK (id = 1),  -- 单例
      name       TEXT,
      content    TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (user_id, id)
    );
  `)
}

function createDefaultAdmin() {
  const id = 'u_' + randomBytes(10).toString('hex')
  const { salt, hash } = hashPassword(DEFAULT_ADMIN_PASS)
  const t = nowISO()
  db.prepare(
    `INSERT INTO users (id,username,password_hash,salt,role,display_name,disabled,created_at,updated_at)
     VALUES (?,?,?,?,'admin','管理员',0,?,?)`,
  ).run(id, DEFAULT_ADMIN_USER, hash, salt, t, t)
  console.log(`  🔑 已创建默认管理员账号： ${DEFAULT_ADMIN_USER} / ${DEFAULT_ADMIN_PASS}（请尽快在设置里修改密码）`)
  return { id }
}

function ensureOneAdmin() {
  const c = db.prepare('SELECT COUNT(*) c FROM users').get().c
  if (c === 0) createDefaultAdmin()
}

/* ---------------- 旧 kv 表迁移（仅一次） ---------------- */
const hasKvTable = (() => {
  try {
    return !!db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='kv'").get()
  } catch {
    return false
  }
})()

function migrateFromKv() {
  if (!hasKvTable) return
  const slotsCount = db.prepare('SELECT COUNT(*) c FROM slots').get().c
  if (slotsCount > 0) {
    db.exec('ALTER TABLE kv RENAME TO kv_legacy')
    return
  }
  const getOld = (k) => {
    const r = db.prepare('SELECT value FROM kv WHERE key = ?').get(k)
    return r ? r.value : null
  }
  const parse = (s, fb) => {
    try {
      return JSON.parse(s)
    } catch {
      return fb
    }
  }
  const t = nowISO()
  const slots = parse(getOld('slots'), [])
  const records = parse(getOld('records'), {})
  const settings = parse(getOld('settings'), {})
  const plan = parse(getOld('plan'), null)

  db.exec('BEGIN')
  try {
    if (Array.isArray(slots)) {
      const ins = db.prepare(
        'INSERT OR IGNORE INTO slots (id,label,time,grace_minutes,days,category,note,enabled,sort_order,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
      )
      slots.forEach((s, i) =>
        ins.run(
          s.id,
          s.label ?? '',
          s.time ?? '00:00',
          s.graceMinutes ?? 0,
          JSON.stringify(s.days ?? []),
          s.category ?? '',
          s.note ?? '',
          s.enabled === false ? 0 : 1,
          i,
          t,
          t,
        ),
      )
    }
    if (records && typeof records === 'object') {
      const ins = db.prepare(
        'INSERT OR IGNORE INTO records (id,date,slot_id,checked_at,late,created_at,updated_at) VALUES (?,?,?,?,?,?,?)',
      )
      for (const [date, map] of Object.entries(records)) {
        for (const [slotId, rec] of Object.entries(map || {})) {
          ins.run(`${date}__${slotId}`, date, slotId, rec?.checkedAt ?? null, rec?.late ? 1 : 0, t, t)
        }
      }
    }
    for (const [k, v] of Object.entries(settings || {})) {
      db.prepare('INSERT OR IGNORE INTO settings (key,value) VALUES (?,?)').run(k, JSON.stringify(v))
    }
    if (plan) {
      db.prepare('INSERT OR IGNORE INTO plan (id,name,content,created_at,updated_at) VALUES (1,?,?,?,?)').run(
        plan.name ?? null,
        JSON.stringify(plan),
        t,
        t,
      )
    }
    db.exec('COMMIT')
    db.exec('ALTER TABLE kv RENAME TO kv_legacy')
    console.log('  ℹ️ 检测到旧版 kv 数据，已自动迁移到结构化表（原表重命名为 kv_legacy）')
  } catch (e) {
    db.exec('ROLLBACK')
    console.error('  ⚠️ 旧数据迁移失败，已跳过：', e.message)
  }
}

/* ---------------- 单租户结构化表 -> 多租户（按 user_id 隔离） ---------------- */
function migrateToMultiTenant(admin) {
  const t = nowISO()
  const aid = admin.id
  db.exec('ALTER TABLE slots RENAME TO slots_old')
  db.exec('ALTER TABLE records RENAME TO records_old')
  db.exec('ALTER TABLE settings RENAME TO settings_old')
  db.exec('ALTER TABLE plan RENAME TO plan_old')

  createMultiTenantTables()

  db.exec(
    `INSERT INTO slots (user_id,id,label,time,grace_minutes,days,category,note,enabled,sort_order,created_at,updated_at)
     SELECT '${aid}', id,label,time,grace_minutes,days,category,note,enabled,sort_order,
            COALESCE(created_at,'${t}'), COALESCE(updated_at,'${t}') FROM slots_old`,
  )
  db.exec(
    `INSERT INTO records (user_id,id,date,slot_id,checked_at,late,created_at,updated_at)
     SELECT '${aid}', id,date,slot_id,checked_at,late,COALESCE(created_at,'${t}'),COALESCE(updated_at,'${t}') FROM records_old`,
  )
  db.exec(`INSERT INTO settings (user_id,key,value) SELECT '${aid}', key, value FROM settings_old`)
  db.exec(
    `INSERT INTO plan (user_id,id,name,content,created_at,updated_at)
     SELECT '${aid}', id, name, content, COALESCE(created_at,'${t}'), COALESCE(updated_at,'${t}') FROM plan_old`,
  )
  db.exec('DROP TABLE slots_old; DROP TABLE records_old; DROP TABLE settings_old; DROP TABLE plan_old')
  console.log('  ℹ️ 已把原有单用户数据迁移到默认管理员账户下')
}

/* ---------------- 启动初始化 ---------------- */
const slotsExists = (() => {
  try {
    return !!db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='slots'").get()
  } catch {
    return false
  }
})()
const slotsHasUserCol = (() => {
  if (!slotsExists) return false
  try {
    return db.prepare('PRAGMA table_info(slots)').all().some((c) => c.name === 'user_id')
  } catch {
    return false
  }
})()

createUsersSessions()
if (!slotsExists) {
  createMultiTenantTables()
  createDefaultAdmin()
} else if (!slotsHasUserCol) {
  const admin = createDefaultAdmin()
  migrateToMultiTenant(admin)
} else {
  ensureOneAdmin()
}

/* ---------------- 读取（按用户隔离） ---------------- */
function readAllSlots(userId) {
  const rows = db.prepare('SELECT * FROM slots WHERE user_id = ? ORDER BY sort_order, id').all(userId)
  return rows.map((r) => ({
    id: r.id,
    label: r.label,
    time: r.time,
    graceMinutes: r.grace_minutes,
    days: JSON.parse(r.days || '[]'),
    category: r.category,
    note: r.note,
    enabled: !!r.enabled,
  }))
}

function readAllRecords(userId) {
  const rows = db.prepare('SELECT date, slot_id, checked_at, late FROM records WHERE user_id = ?').all(userId)
  const out = {}
  for (const r of rows) {
    ;(out[r.date] ||= {})[r.slot_id] = { checkedAt: r.checked_at ?? undefined, late: !!r.late }
  }
  return out
}

function readAllSettings(userId) {
  const rows = db.prepare('SELECT key, value FROM settings WHERE user_id = ?').all(userId)
  const out = {}
  for (const r of rows) {
    try {
      out[r.key] = JSON.parse(r.value)
    } catch {
      out[r.key] = r.value
    }
  }
  return out
}

function readPlan(userId) {
  const r = db.prepare('SELECT name, content FROM plan WHERE user_id = ? AND id = 1').get(userId)
  if (!r) return null
  try {
    return { name: r.name, ...JSON.parse(r.content) }
  } catch {
    return { name: r.name, raw: r.content }
  }
}

/* ---------------- 写入（按用户隔离，全量 upsert） ---------------- */
function upsertAll(data, userId) {
  const t = nowISO()
  db.exec('BEGIN')
  try {
    if (data.slots !== undefined) {
      const incoming = data.slots || []
      const ids = incoming.map((s) => s.id)
      if (ids.length) {
        const ph = ids.map(() => '?').join(',')
        db.prepare(`DELETE FROM slots WHERE user_id = ? AND id NOT IN (${ph})`).run(userId, ...ids)
      } else {
        db.prepare('DELETE FROM slots WHERE user_id = ?').run(userId)
      }
      const ups = db.prepare(
        `INSERT INTO slots (user_id,id,label,time,grace_minutes,days,category,note,enabled,sort_order,created_at,updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?)
         ON CONFLICT(user_id,id) DO UPDATE SET
           label=excluded.label, time=excluded.time, grace_minutes=excluded.grace_minutes,
           days=excluded.days, category=excluded.category, note=excluded.note,
           enabled=excluded.enabled, sort_order=excluded.sort_order, updated_at=excluded.updated_at`,
      )
      incoming.forEach((s, i) =>
        ups.run(
          userId,
          s.id,
          s.label ?? '',
          s.time ?? '00:00',
          s.graceMinutes ?? 0,
          JSON.stringify(s.days ?? []),
          s.category ?? '',
          s.note ?? '',
          s.enabled === false ? 0 : 1,
          i,
          t,
          t,
        ),
      )
    }

    if (data.records !== undefined) {
      const recs = data.records || {}
      db.prepare('DELETE FROM records WHERE user_id = ?').run(userId)
      const ups = db.prepare(
        'INSERT INTO records (user_id,id,date,slot_id,checked_at,late,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?)',
      )
      for (const [date, map] of Object.entries(recs)) {
        for (const [slotId, rec] of Object.entries(map || {})) {
          ups.run(userId, `${date}__${slotId}`, date, slotId, rec?.checkedAt ?? null, rec?.late ? 1 : 0, t, t)
        }
      }
    }

    if (data.settings !== undefined) {
      const st = data.settings || {}
      db.prepare('DELETE FROM settings WHERE user_id = ?').run(userId)
      const ins = db.prepare('INSERT OR REPLACE INTO settings (user_id,key,value) VALUES (?,?,?)')
      for (const [k, v] of Object.entries(st)) ins.run(userId, k, JSON.stringify(v))
    }

    if (data.plan !== undefined) {
      const plan = data.plan
      if (plan == null) {
        db.prepare('DELETE FROM plan WHERE user_id = ? AND id = 1').run(userId)
      } else {
        db.prepare(
          `INSERT INTO plan (user_id,id,name,content,created_at,updated_at) VALUES (?,1,?,?,?,?)
           ON CONFLICT(user_id,id) DO UPDATE SET name=excluded.name, content=excluded.content, updated_at=excluded.updated_at`,
        ).run(userId, plan.name ?? null, JSON.stringify(plan), t, t)
      }
    }

    db.exec('COMMIT')
  } catch (e) {
    db.exec('ROLLBACK')
    throw e
  }
}

/* ---------------- 鉴权 ---------------- */
function publicUser(u) {
  return {
    id: u.id,
    username: u.username,
    role: u.role,
    displayName: u.display_name,
    disabled: !!u.disabled,
    createdAt: u.created_at,
  }
}

function authUser(req) {
  const auth = req.headers['authorization'] || ''
  const m = /^Bearer\s+(.+)$/i.exec(auth)
  if (!m) return null
  const token = m[1]
  const s = db.prepare('SELECT user_id, expires_at FROM sessions WHERE token = ?').get(token)
  if (!s) return null
  if (new Date(s.expires_at).getTime() < Date.now()) {
    db.prepare('DELETE FROM sessions WHERE token = ?').run(token)
    return null
  }
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(s.user_id)
  if (!u || u.disabled) return null
  return u
}

function requireAuth(req, res) {
  const u = authUser(req)
  if (!u) {
    sendJSON(res, 401, { error: '未登录或会话已过期' })
    return null
  }
  return u
}

function requireAdmin(req, res) {
  const u = requireAuth(req, res)
  if (!u) return null
  if (u.role !== 'admin') {
    sendJSON(res, 403, { error: '需要管理员权限' })
    return null
  }
  return u
}

/** 解析目标 userId：管理员可带 ?user= 查看他人，普通用户只能看自己 */
function resolveTargetUserId(req, currentUser) {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`)
  const q = url.searchParams.get('user')
  if (!q) return currentUser.id
  if (currentUser.role === 'admin') return q
  return currentUser.id
}

/* ---------------- 工具 ---------------- */
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.map': 'application/json; charset=utf-8',
}

function sendJSON(res, status, obj) {
  const body = JSON.stringify(obj)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
    'cache-control': 'no-store',
  })
  res.end(body)
}

function readBody(req, limit = 5 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let data = ''
    let size = 0
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > limit) {
        reject(new Error('请求体过大'))
        req.destroy()
        return
      }
      data += chunk
    })
    req.on('end', () => resolve(data))
    req.on('error', reject)
  })
}

function parseBody(req) {
  return readBody(req).then(
    (text) => {
      if (!text) return {}
      try {
        return JSON.parse(text)
      } catch {
        throw Object.assign(new Error('JSON 解析失败'), { status: 400 })
      }
    },
    (e) => {
      throw Object.assign(e, { status: e.status || 400 })
    },
  )
}

/* ---------------- Ollama 流式反向代理 ---------------- */
function proxyOllama(req, res, ollamaPath) {
  let target
  try {
    target = new URL(OLLAMA_HOST)
  } catch {
    sendJSON(res, 502, { error: 'OLLAMA_HOST 配置非法: ' + OLLAMA_HOST })
    return
  }
  const headers = { ...req.headers }
  headers.host = target.host
  delete headers['connection']
  delete headers['content-length']

  const proxyReq = http.request(
    {
      protocol: target.protocol,
      hostname: target.hostname,
      port: target.port || (target.protocol === 'https:' ? 443 : 80),
      method: req.method,
      path: ollamaPath,
      headers,
    },
    (proxyRes) => {
      const outHeaders = { ...proxyRes.headers }
      delete outHeaders['connection']
      outHeaders['cache-control'] = 'no-cache'
      res.writeHead(proxyRes.statusCode || 502, outHeaders)
      proxyRes.pipe(res)
      proxyRes.on('error', () => {
        if (!res.writableEnded) res.end()
      })
    },
  )

  proxyReq.on('error', (e) => {
    if (!res.headersSent) {
      sendJSON(res, 502, { error: 'Ollama 代理失败: ' + e.message })
    } else if (!res.writableEnded) {
      res.end()
    }
  })
  req.on('aborted', () => proxyReq.destroy())
  req.pipe(proxyReq)
}

/* ---------------- 静态文件托管 ---------------- */
async function serveStatic(req, res, pathname) {
  let filePath = path.join(DIST_DIR, pathname)
  if (pathname === '/' || pathname === '') filePath = path.join(DIST_DIR, 'index.html')

  const resolved = path.resolve(filePath)
  if (!resolved.startsWith(path.resolve(DIST_DIR))) {
    sendJSON(res, 403, { error: 'forbidden' })
    return
  }

  try {
    const stat = await fsp.stat(resolved)
    if (stat.isDirectory()) filePath = path.join(resolved, 'index.html')
  } catch {
    if (req.method === 'GET') {
      const indexFile = path.join(DIST_DIR, 'index.html')
      if (fs.existsSync(indexFile)) {
        serveFile(res, indexFile, true)
        return
      }
      sendNoBuild(res)
      return
    }
    sendJSON(res, 404, { error: 'not found' })
    return
  }

  serveFile(res, filePath, pathname === '/' || pathname.endsWith('.html'))
}

function serveFile(res, filePath, noCache) {
  const ext = path.extname(filePath).toLowerCase()
  const mime = MIME[ext] || 'application/octet-stream'
  const data = fs.readFileSync(filePath)
  const headers = { 'content-type': mime, 'content-length': data.length }
  if (noCache) headers['cache-control'] = 'no-cache'
  else if (ext === '.js' || ext === '.css' || ext === '.svg' || ext === '.png' || ext === '.woff2')
    headers['cache-control'] = 'public, max-age=31536000, immutable'
  res.writeHead(200, headers)
  res.end(data)
}

function sendNoBuild(res) {
  const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>AI 智能打卡表</title>
<style>body{font-family:system-ui,'Microsoft YaHei',sans-serif;background:#0c0e15;color:#e8ebf4;display:grid;place-items:center;height:100vh;margin:0}
.box{max-width:520px;padding:28px 32px;background:#171c2b;border:1px solid #262d40;border-radius:14px;line-height:1.7}
code{background:#0b0e16;border:1px solid #262d40;border-radius:5px;padding:1px 6px;color:#9fc0ff}
h1{font-size:18px;margin:0 0 10px}</style></head>
<body><div class="box"><h1>⏰ 前端还没构建</h1>
<p>后端已启动，但 <code>dist/</code> 目录为空。</p>
<p>请先在本项目根目录执行：</p>
<p><code>npm install &amp;&amp; npm run build</code></p>
<p>然后再运行 <code>npm run server</code>。</p>
<p style="color:#69718a;font-size:12px">开发模式也可直接 <code>npm run dev</code>（Vite 会代理 Ollama，但账户功能需要后端）。</p>
</div></body></html>`
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
  res.end(html)
}

/* ---------------- 请求路由 ---------------- */
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`)
  const pathname = decodeURIComponent(url.pathname)

  try {
    // Ollama 代理（无需鉴权）
    if (pathname.startsWith(OLLAMA_PREFIX)) {
      const rest = pathname.slice(OLLAMA_PREFIX.length) || '/'
      proxyOllama(req, res, rest + url.search)
      return
    }

    // 健康检查
    if (pathname === '/api/health' && req.method === 'GET') {
      let tables = null
      try {
        tables = {
          users: db.prepare('SELECT COUNT(*) c FROM users').get().c,
          slots: db.prepare('SELECT COUNT(*) c FROM slots').get().c,
          records: db.prepare('SELECT COUNT(*) c FROM records').get().c,
          settings: db.prepare('SELECT COUNT(*) c FROM settings').get().c,
          plan: db.prepare('SELECT COUNT(*) c FROM plan').get().c,
        }
      } catch {
        tables = null
      }
      sendJSON(res, 200, {
        ok: true,
        app: 'ai-checkin-board',
        multiTenant: true,
        registerOpen: REGISTER_OPEN,
        ollama: OLLAMA_HOST,
        db: dbPath,
        tables,
        node: process.version,
      })
      return
    }

    /* ---------------- 账户 API ---------------- */
    if (pathname === '/api/auth/register' && req.method === 'POST') {
      if (!REGISTER_OPEN) {
        sendJSON(res, 403, { error: '当前已关闭自助注册，请联系管理员创建账号' })
        return
      }
      const body = await parseBody(req)
      const username = String(body.username || '').trim()
      const password = String(body.password || '')
      const displayName = String(body.displayName || '').trim().slice(0, 32)
      if (!/^[a-zA-Z0-9._-]{3,32}$/.test(username)) {
        sendJSON(res, 400, { error: '用户名需为 3-32 位字母/数字/._-' })
        return
      }
      if (password.length < 6) {
        sendJSON(res, 400, { error: '密码至少 6 位' })
        return
      }
      const exists = db.prepare('SELECT id FROM users WHERE username = ?').get(username)
      if (exists) {
        sendJSON(res, 409, { error: '用户名已被占用' })
        return
      }
      const id = 'u_' + randomBytes(10).toString('hex')
      const { salt, hash } = hashPassword(password)
      const t = nowISO()
      db.prepare(
        `INSERT INTO users (id,username,password_hash,salt,role,display_name,disabled,created_at,updated_at)
         VALUES (?,?,?,?,'user',?,0,?,?)`,
      ).run(id, username, hash, salt, displayName || username, t, t)
      const token = issueSession(id)
      sendJSON(res, 200, { token, user: publicUser({ id, username, role: 'user', display_name: displayName || username, disabled: 0, created_at: t }) })
      return
    }

    if (pathname === '/api/auth/login' && req.method === 'POST') {
      const body = await parseBody(req)
      const username = String(body.username || '').trim()
      const password = String(body.password || '')
      const u = db.prepare('SELECT * FROM users WHERE username = ?').get(username)
      if (!u || u.disabled || !verifyPassword(password, u.salt, u.password_hash)) {
        sendJSON(res, 401, { error: '用户名或密码错误' })
        return
      }
      const token = issueSession(u.id)
      sendJSON(res, 200, { token, user: publicUser(u) })
      return
    }

    if (pathname === '/api/auth/logout' && req.method === 'POST') {
      const auth = req.headers['authorization'] || ''
      const m = /^Bearer\s+(.+)$/i.exec(auth)
      if (m) db.prepare('DELETE FROM sessions WHERE token = ?').run(m[1])
      sendJSON(res, 200, { ok: true })
      return
    }

    if (pathname === '/api/auth/me' && req.method === 'GET') {
      const u = requireAuth(req, res)
      if (!u) return
      sendJSON(res, 200, { user: publicUser(u) })
      return
    }

    if (pathname === '/api/auth/change-password' && req.method === 'POST') {
      const u = requireAuth(req, res)
      if (!u) return
      const body = await parseBody(req)
      const oldP = String(body.oldPassword || '')
      const newP = String(body.newPassword || '')
      if (!verifyPassword(oldP, u.salt, u.password_hash)) {
        sendJSON(res, 400, { error: '原密码不正确' })
        return
      }
      if (newP.length < 6) {
        sendJSON(res, 400, { error: '新密码至少 6 位' })
        return
      }
      const { salt, hash } = hashPassword(newP)
      const t = nowISO()
      db.prepare('UPDATE users SET password_hash=?, salt=?, updated_at=? WHERE id=?').run(hash, salt, t, u.id)
      sendJSON(res, 200, { ok: true })
      return
    }

    /* ---------------- 数据 API（需鉴权，按用户隔离） ---------------- */
    if (pathname === '/api/state' && req.method === 'GET') {
      const u = requireAuth(req, res)
      if (!u) return
      const userId = resolveTargetUserId(req, u)
      sendJSON(res, 200, {
        slots: readAllSlots(userId),
        records: readAllRecords(userId),
        settings: { ...DEFAULT_SETTINGS, ...readAllSettings(userId) },
        plan: readPlan(userId),
        syncedAt: nowISO(),
      })
      return
    }

    if (pathname === '/api/sync' && req.method === 'POST') {
      const u = requireAuth(req, res)
      if (!u) return
      const body = await parseBody(req)
      if (typeof body !== 'object' || body === null) {
        sendJSON(res, 400, { error: '请求体必须是对象' })
        return
      }
      try {
        upsertAll(body, u.id)
      } catch (e) {
        sendJSON(res, 500, { error: '写入数据库失败: ' + (e?.message || e) })
        return
      }
      sendJSON(res, 200, { ok: true, savedAt: nowISO() })
      return
    }

    if (pathname === '/api/export' && req.method === 'GET') {
      const u = requireAuth(req, res)
      if (!u) return
      const userId = resolveTargetUserId(req, u)
      sendJSON(res, 200, {
        version: 2,
        exportedAt: nowISO(),
        exportedFor: userId,
        plan: readPlan(userId),
        slots: readAllSlots(userId),
        records: readAllRecords(userId),
        settings: { ...DEFAULT_SETTINGS, ...readAllSettings(userId) },
      })
      return
    }

    if (pathname === '/api/import' && req.method === 'POST') {
      const u = requireAuth(req, res)
      if (!u) return
      const body = await parseBody(req)
      if (typeof body !== 'object' || body === null) {
        sendJSON(res, 400, { error: '请求体必须是对象' })
        return
      }
      try {
        upsertAll(body, u.id)
      } catch (e) {
        sendJSON(res, 500, { error: '导入数据库失败: ' + (e?.message || e) })
        return
      }
      sendJSON(res, 200, { ok: true, importedAt: nowISO() })
      return
    }

    /* ---------------- 管理端 API（需管理员） ---------------- */
    if (pathname === '/api/admin/users' && req.method === 'GET') {
      const admin = requireAdmin(req, res)
      if (!admin) return
      const rows = db.prepare('SELECT id, username, role, display_name, disabled, created_at, updated_at FROM users ORDER BY created_at').all()
      const out = rows.map((r) => {
        const slotCount = db.prepare('SELECT COUNT(*) c FROM slots WHERE user_id = ?').get(r.id).c
        const recCount = db.prepare('SELECT COUNT(*) c FROM records WHERE user_id = ?').get(r.id).c
        const lastRec = db.prepare('SELECT MAX(date) d FROM records WHERE user_id = ?').get(r.id).d
        return {
          ...publicUser(r),
          slotCount,
          recordCount: recCount,
          lastCheckin: lastRec || null,
        }
      })
      sendJSON(res, 200, { users: out })
      return
    }

    if (pathname === '/api/admin/users' && req.method === 'POST') {
      const admin = requireAdmin(req, res)
      if (!admin) return
      const body = await parseBody(req)
      const username = String(body.username || '').trim()
      const password = String(body.password || '')
      const displayName = String(body.displayName || '').trim().slice(0, 32)
      const role = body.role === 'admin' ? 'admin' : 'user'
      if (!/^[a-zA-Z0-9._-]{3,32}$/.test(username)) {
        sendJSON(res, 400, { error: '用户名需为 3-32 位字母/数字/._-' })
        return
      }
      if (password.length < 6) {
        sendJSON(res, 400, { error: '密码至少 6 位' })
        return
      }
      const exists = db.prepare('SELECT id FROM users WHERE username = ?').get(username)
      if (exists) {
        sendJSON(res, 409, { error: '用户名已被占用' })
        return
      }
      const id = 'u_' + randomBytes(10).toString('hex')
      const { salt, hash } = hashPassword(password)
      const t = nowISO()
      db.prepare(
        `INSERT INTO users (id,username,password_hash,salt,role,display_name,disabled,created_at,updated_at)
         VALUES (?,?,?,?,?,?,0,?,?)`,
      ).run(id, username, hash, salt, role, displayName || username, t, t)
      sendJSON(res, 200, { user: publicUser({ id, username, role, display_name: displayName || username, disabled: 0, created_at: t }) })
      return
    }

    // /api/admin/users/:id  (PUT 更新 / DELETE 删除)
    {
      const m = /^\/api\/admin\/users\/([^/]+)$/.exec(pathname)
      if (m) {
        const admin = requireAdmin(req, res)
        if (!admin) return
        const targetId = decodeURIComponent(m[1])
        const target = db.prepare('SELECT * FROM users WHERE id = ?').get(targetId)
        if (!target) {
          sendJSON(res, 404, { error: '用户不存在' })
          return
        }
        if (req.method === 'PUT') {
          const body = await parseBody(req)
          const t = nowISO()
          const sets = []
          const params = []
          if (body.displayName !== undefined) {
            sets.push('display_name = ?')
            params.push(String(body.displayName).trim().slice(0, 32))
          }
          if (body.role === 'admin' || body.role === 'user') {
            sets.push('role = ?')
            params.push(body.role)
          }
          if (body.disabled !== undefined) {
            sets.push('disabled = ?')
            params.push(body.disabled ? 1 : 0)
          }
          if (body.password) {
            if (String(body.password).length < 6) {
              sendJSON(res, 400, { error: '密码至少 6 位' })
              return
            }
            const { salt, hash } = hashPassword(String(body.password))
            sets.push('password_hash = ?, salt = ?')
            params.push(hash, salt)
          }
          if (sets.length) {
            sets.push('updated_at = ?')
            params.push(t, targetId)
            db.prepare(`UPDATE users SET ${sets.join(', ')} WHERE id = ?`).run(...params)
          }
          const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(targetId)
          sendJSON(res, 200, { user: publicUser(updated) })
          return
        }
        if (req.method === 'DELETE') {
          if (target.id === admin.id) {
            sendJSON(res, 400, { error: '不能删除当前登录的管理员账号' })
            return
          }
          db.prepare('DELETE FROM users WHERE id = ?').run(targetId)
          sendJSON(res, 200, { ok: true })
          return
        }
      }
    }

    // /api/admin/users/:id/state  —— 管理员查看某用户的完整打卡数据
    {
      const m = /^\/api\/admin\/users\/([^/]+)\/state$/.exec(pathname)
      if (m && req.method === 'GET') {
        const admin = requireAdmin(req, res)
        if (!admin) return
        const targetId = decodeURIComponent(m[1])
        const target = db.prepare('SELECT id FROM users WHERE id = ?').get(targetId)
        if (!target) {
          sendJSON(res, 404, { error: '用户不存在' })
          return
        }
        sendJSON(res, 200, {
          slots: readAllSlots(targetId),
          records: readAllRecords(targetId),
          settings: { ...DEFAULT_SETTINGS, ...readAllSettings(targetId) },
          plan: readPlan(targetId),
        })
        return
      }
    }

    // /api/admin/overview —— 全站概览
    if (pathname === '/api/admin/overview' && req.method === 'GET') {
      const admin = requireAdmin(req, res)
      if (!admin) return
      const users = db.prepare('SELECT id, username, display_name, role, disabled FROM users ORDER BY created_at').all()
      const todayKey = new Date().toISOString().slice(0, 10)
      const out = users.map((r) => {
        const slots = readAllSlots(r.id)
        const records = readAllRecords(r.id)
        const lastRec = db.prepare('SELECT MAX(date) d FROM records WHERE user_id = ?').get(r.id).d
        // 今日完成率
        const todayRec = records[todayKey] || {}
        const active = slots.filter((s) => s.enabled !== false)
        const done = active.filter((s) => todayRec[s.id]?.checkedAt).length
        const todayRate = active.length ? Math.round((done / active.length) * 100) : 0
        // 连续全勤
        let streak = 0
        for (let i = 0; i < 365; i++) {
          const d = new Date()
          d.setDate(d.getDate() - i)
          const key = d.toISOString().slice(0, 10)
          const wk = new Date(key + 'T00:00:00')
          const act = slots.filter((s) => s.enabled !== false && (s.days || []).includes(wk.getDay()))
          if (!act.length) continue
          const rc = records[key] || {}
          const dn = act.filter((s) => rc[s.id]?.checkedAt).length
          if (dn === act.length) streak++
          else if (i === 0) continue
          else break
        }
        return {
          id: r.id,
          username: r.username,
          displayName: r.display_name,
          role: r.role,
          disabled: !!r.disabled,
          slotCount: slots.length,
          todayRate,
          streak,
          lastCheckin: lastRec || null,
        }
      })
      sendJSON(res, 200, { overview: out })
      return
    }

    // 未知 API -> 404
    if (pathname.startsWith('/api/')) {
      sendJSON(res, 404, { error: 'no such api: ' + pathname })
      return
    }

    // 静态资源 / SPA 回退
    await serveStatic(req, res, pathname)
  } catch (e) {
    if (!res.headersSent) sendJSON(res, e?.status || 500, { error: 'server error: ' + (e?.message || e) })
    else if (!res.writableEnded) res.end()
  }
})

function issueSession(userId) {
  const token = randomBytes(32).toString('hex')
  const t = nowISO()
  const expires = new Date(Date.now() + SESSION_DAYS * 86400000).toISOString()
  db.prepare('INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES (?,?,?,?)').run(
    token,
    userId,
    t,
    expires,
  )
  return token
}

// 启动前迁移旧数据（如有）
migrateFromKv()

server.listen(PORT, HOST, () => {
  console.log(`\n  ⏰ AI 智能打卡表 后端已启动（多用户账户版）`)
  console.log(`     访问:    http://${HOST}:${PORT}`)
  console.log(`     Ollama:  ${OLLAMA_HOST}`)
  console.log(`     数据库:  ${dbPath}`)
  console.log(`     注册:    ${REGISTER_OPEN ? '开放自助注册' : '仅管理员可创建'}`)
  console.log(`     托管:    ${fs.existsSync(path.join(DIST_DIR, 'index.html')) ? DIST_DIR : '(dist 未构建)'}\n`)
})
