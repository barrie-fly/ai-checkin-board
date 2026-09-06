/**
 * 打卡数据库管理 CLI（零依赖，使用 node:sqlite）
 *
 * 用法：
 *   node scripts/db-cli.mjs            查看概览（各表行数 + 打卡项 + 最近记录）
 *   node scripts/db-cli.mjs stats      同上
 *   node scripts/db-cli.mjs slots      列出所有打卡项
 *   node scripts/db-cli.mjs records [YYYY-MM-DD]   查看某天/最近的打卡记录
 *   node scripts/db-cli.mjs backup     备份 .data/checkin.db 到 .data/backups/带时间戳文件
 *
 * 环境变量 DATA_DIR 与 server/index.js 保持一致（默认 <项目根>/.data）
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { DatabaseSync } from 'node:sqlite'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.join(__dirname, '..')
const DATA_DIR = process.env.DATA_DIR || path.join(ROOT, '.data')
const dbPath = path.join(DATA_DIR, 'checkin.db')

function open() {
  if (!fs.existsSync(dbPath)) {
    console.error(`❌ 数据库不存在：${dbPath}\n   请先运行 npm run server 启动后端（会自动建库）。`)
    process.exit(1)
  }
  const db = new DatabaseSync(dbPath)
  db.exec('PRAGMA foreign_keys = ON')
  return db
}

const cmd = process.argv[2] || 'stats'

if (cmd === 'backup') {
  const backupsDir = path.join(DATA_DIR, 'backups')
  fs.mkdirSync(backupsDir, { recursive: true })
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  const dest = path.join(backupsDir, `checkin-${stamp}.db`)
  fs.copyFileSync(dbPath, dest)
  console.log(`✅ 已备份到：\n   ${dest}`)
  process.exit(0)
}

const db = open()

if (cmd === 'slots') {
  const rows = db.prepare('SELECT id,label,time,grace_minutes,days,category,enabled FROM slots ORDER BY sort_order, id').all()
  if (!rows.length) {
    console.log('（暂无打卡项）')
    process.exit(0)
  }
  console.log(`共 ${rows.length} 个打卡项：\n`)
  for (const r of rows) {
    const days = JSON.parse(r.days || '[]').join(',')
    console.log(
      `  ${r.enabled ? '✅' : '⏸ '} ${r.time}  ${r.label}` +
        `  [宽限${r.grace_minutes}分]` +
        `  星期${days}` +
        (r.category ? `  #${r.category}` : ''),
    )
  }
  process.exit(0)
}

if (cmd === 'records') {
  const date = process.argv[3]
  let rows
  if (date) {
    rows = db.prepare('SELECT date,slot_id,checked_at,late FROM records WHERE date=? ORDER BY date,slot_id').all(date)
  } else {
    rows = db.prepare('SELECT date,slot_id,checked_at,late FROM records ORDER BY date DESC,slot_id LIMIT 30').all()
  }
  if (!rows.length) {
    console.log('（暂无打卡记录）')
    process.exit(0)
  }
  console.log(`${date ? date + ' 的' : '最近'} ${rows.length} 条打卡记录：\n`)
  for (const r of rows) {
    const status = r.checked_at ? (r.late ? `迟到 ✓ (${r.checked_at})` : `已打卡 ✓ (${r.checked_at})`) : '✗ 未打卡'
    console.log(`  ${r.date}  ${r.slot_id}  →  ${status}`)
  }
  process.exit(0)
}

// 默认：stats 概览
const counts = {
  slots: db.prepare('SELECT COUNT(*) c FROM slots').get().c,
  records: db.prepare('SELECT COUNT(*) c FROM records').get().c,
  settings: db.prepare('SELECT COUNT(*) c FROM settings').get().c,
  plan: db.prepare('SELECT COUNT(*) c FROM plan').get().c,
}
console.log('📊 打卡数据库概览')
console.log(`   路径：${dbPath}`)
console.log(`   表行数：slots=${counts.slots}  records=${counts.records}  settings=${counts.settings}  plan=${counts.plan}`)

const checked = db.prepare("SELECT COUNT(*) c FROM records WHERE checked_at IS NOT NULL").get().c
console.log(`   打卡记录：已打卡 ${checked} / 共 ${counts.records}`)

const slotRows = db.prepare('SELECT label,time,enabled FROM slots ORDER BY sort_order, id LIMIT 8').all()
if (slotRows.length) {
  console.log('\n   打卡项（前 8）：')
  for (const r of slotRows) console.log(`     ${r.enabled ? '✅' : '⏸ '} ${r.time}  ${r.label}`)
  if (counts.slots > 8) console.log(`     … 其余 ${counts.slots - 8} 项（db-cli slots 查看全部）`)
}
console.log('\n   其他命令：slots | records [日期] | backup')
