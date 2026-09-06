/**
 * 本地 Ollama 调用层
 * 默认走本地服务 / 开发服务器代理 /api/ollama -> http://127.0.0.1:11434，避免浏览器 CORS 问题。
 * 也支持在「设置」里改成直连 http://localhost:11434（需要 OLLAMA_ORIGINS=* ）。
 */

export const DEFAULT_BASE = '/api/ollama'
export const DEFAULT_MODEL = 'qwen3:8b'
/** 让模型在显存/内存里多驻留一会儿，避免每次生成都要冷启动（8B 冷启动约 1 分钟） */
export const KEEP_ALIVE = '30m'

function join(base, path) {
  return `${String(base || DEFAULT_BASE).replace(/\/+$/, '')}${path}`
}

/** 拉取本地已安装的模型列表 */
export async function listModels(base = DEFAULT_BASE, signal) {
  const res = await fetch(join(base, '/api/tags'), { signal })
  if (!res.ok) throw new Error(`Ollama 返回 ${res.status} ${res.statusText}`)
  const data = await res.json()
  return (data.models || []).map((m) => ({
    name: m.name,
    size: m.size,
    family: m?.details?.family,
    params: m?.details?.parameter_size,
    quant: m?.details?.quantization_level,
    caps: m?.capabilities || [],
  }))
}

/**
 * 流式对话。逐块回调，返回完整文本。
 * qwen3 是思考型模型，用 think:false 关闭思考链；老版本 Ollama 不认这个字段也无妨，
 * 我们会在解析时把 <think>...</think> 剥掉。
 */
export async function chatStream({
  base = DEFAULT_BASE,
  model = DEFAULT_MODEL,
  messages,
  signal,
  think = false,
  temperature = 0.4,
  onDelta,
  onThinking,
}) {
  const res = await fetch(join(base, '/api/chat'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal,
    body: JSON.stringify({
      model,
      messages,
      stream: true,
      think,
      keep_alive: KEEP_ALIVE,
      options: { temperature, num_ctx: 8192 },
    }),
  })

  if (!res.ok) {
    const text = await res.text().catch(() => '')
    throw new Error(`Ollama ${res.status}: ${text.slice(0, 300) || res.statusText}`)
  }
  if (!res.body) throw new Error('浏览器不支持流式读取')

  const reader = res.body.getReader()
  const decoder = new TextDecoder('utf-8')
  let buffer = ''
  let full = ''

  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    const lines = buffer.split('\n')
    buffer = lines.pop() ?? ''
    for (const line of lines) {
      const s = line.trim()
      if (!s) continue
      let obj
      try {
        obj = JSON.parse(s)
      } catch {
        continue
      }
      if (obj.error) throw new Error(String(obj.error))
      const thinking = obj?.message?.thinking
      if (thinking && onThinking) onThinking(thinking)
      const delta = obj?.message?.content
      if (delta) {
        full += delta
        onDelta?.(delta, full)
      }
    }
  }
  return full
}

/**
 * 预热：让 Ollama 提前把模型加载进内存并保持常驻。
 * 只生成 1 个 token，几乎不耗算力，但能把后续首次生成的等待从 ~60s 降到几秒。
 */
export async function warmup(base = DEFAULT_BASE, model = DEFAULT_MODEL, signal) {
  try {
    await fetch(join(base, '/api/generate'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal,
      body: JSON.stringify({
        model,
        prompt: 'hi',
        stream: false,
        think: false,
        keep_alive: KEEP_ALIVE,
        options: { num_predict: 1 },
      }),
    })
    return true
  } catch {
    return false
  }
}

/** 查询当前已加载到内存中的模型 */
export async function listRunning(base = DEFAULT_BASE, signal) {
  try {
    const res = await fetch(join(base, '/api/ps'), { signal })
    if (!res.ok) return []
    const data = await res.json()
    return (data.models || []).map((m) => m.name)
  } catch {
    return []
  }
}

/** 去掉 qwen3 的思考块与 markdown 代码围栏，抽出第一个完整 JSON 对象 */
export function extractJson(raw) {
  let t = String(raw || '')
  t = t.replace(/<think>[\s\S]*?<\/think>/gi, '')
  t = t.replace(/<think>[\s\S]*$/i, '')
  const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/i)
  if (fence) t = fence[1]

  const start = t.indexOf('{')
  if (start === -1) throw new Error('模型输出里找不到 JSON')

  let depth = 0
  let inStr = false
  let esc = false
  for (let i = start; i < t.length; i++) {
    const c = t[i]
    if (inStr) {
      if (esc) esc = false
      else if (c === '\\') esc = true
      else if (c === '"') inStr = false
      continue
    }
    if (c === '"') inStr = true
    else if (c === '{') depth++
    else if (c === '}') {
      depth--
      if (depth === 0) return JSON.parse(t.slice(start, i + 1))
    }
  }
  throw new Error('模型输出的 JSON 不完整')
}
