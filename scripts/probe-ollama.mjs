/**
 * 本地自检脚本：验证 Ollama 能否按提示词稳定产出合法 JSON 打卡计划。
 * 用法： node scripts/probe-ollama.mjs ["你的需求描述"]
 */
import { SYSTEM_PROMPT, buildUserPrompt } from '../src/lib/prompt.js'

const BASE = process.env.OLLAMA_HOST || 'http://127.0.0.1:11434'
const MODEL = process.env.OLLAMA_MODEL || 'qwen3:8b'
const desc =
  process.argv[2] || '我是远程办公的程序员，早九晚六，希望有上下班打卡、午休提醒和下午的专注时段检查'

const t0 = Date.now()
const res = await fetch(`${BASE}/api/chat`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    model: MODEL,
    stream: false,
    think: false,
    options: { temperature: 0.5, num_ctx: 8192 },
    messages: [
      { role: 'system', content: SYSTEM_PROMPT },
      { role: 'user', content: buildUserPrompt(desc) },
    ],
  }),
})

if (!res.ok) {
  console.error('HTTP', res.status, await res.text())
  process.exit(1)
}
const data = await res.json()
const content = data?.message?.content || ''
console.log('耗时:', ((Date.now() - t0) / 1000).toFixed(1), 's')
console.log('是否返回 thinking 字段:', !!data?.message?.thinking)
console.log('----- 原始 content -----')
console.log(content.slice(0, 1500))

// 与前端一致的解析逻辑
try {
  let t = content.replace(/<think>[\s\S]*?<\/think>/gi, '')
  const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/i)
  if (fence) t = fence[1]
  const json = JSON.parse(t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1))
  console.log('----- 解析成功 -----')
  console.log('planName:', json.planName)
  console.log('slots:', json.slots?.length)
  for (const s of json.slots || []) {
    console.log(`  ${s.time}  ${s.label}  [${s.category}]  宽限${s.graceMinutes}′  days=${JSON.stringify(s.days)}`)
  }
} catch (e) {
  console.error('解析失败:', e.message)
  process.exit(2)
}
