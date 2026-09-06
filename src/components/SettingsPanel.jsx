import React, { useEffect, useState } from 'react'
import { listModels } from '../lib/ollama'
import { DEFAULT_SETTINGS, exportAll } from '../lib/storage'
import { requestPermission, permission, beep } from '../lib/notify'
import { downloadExport } from '../lib/backend'

export default function SettingsPanel({ open, settings, onChange, onClose, onImport, backend, toast }) {
  const [models, setModels] = useState([])
  const [probing, setProbing] = useState(false)
  const [probeMsg, setProbeMsg] = useState('')
  const [perm, setPerm] = useState(permission())

  useEffect(() => {
    if (open) {
      probe()
      setPerm(permission())
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, settings.ollamaBase])

  if (!open) return null

  const set = (k, v) => onChange({ ...settings, [k]: v })

  async function probe() {
    setProbing(true)
    setProbeMsg('')
    try {
      const list = await listModels(settings.ollamaBase)
      setModels(list)
      setProbeMsg(`已连接，检测到 ${list.length} 个模型`)
    } catch (e) {
      setModels([])
      setProbeMsg('连接失败：' + (e.message || e))
    } finally {
      setProbing(false)
    }
  }

  const doExport = async () => {
    try {
      // 后端在线时优先从服务端导出，保证与服务端数据一致；否则退回浏览器本地缓存
      if (backend?.connected) {
        await downloadExport(`打卡数据-${new Date().toISOString().slice(0, 10)}.json`)
      } else {
        const data = exportAll()
        const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
        const a = document.createElement('a')
        a.href = URL.createObjectURL(blob)
        a.download = `打卡数据-${new Date().toISOString().slice(0, 10)}.json`
        a.click()
        URL.revokeObjectURL(a.href)
      }
      toast?.({ type: 'success', title: '数据已导出' })
    } catch (e) {
      toast?.({ type: 'error', title: '导出失败', desc: String(e?.message || e) })
    }
  }

  const doImport = (e) => {
    const file = e.target.files?.[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => {
      try {
        onImport(JSON.parse(String(reader.result)))
        toast?.({ type: 'success', title: '数据已导入' })
      } catch (err) {
        toast?.({ type: 'error', title: '导入失败', desc: String(err.message || err) })
      }
    }
    reader.readAsText(file)
    e.target.value = ''
  }

  return (
    <div className="modal-mask" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal">
        <div className="modal-head">
          <h3>⚙️ 设置</h3>
          <button className="icon-btn" onClick={onClose}>
            ×
          </button>
        </div>
        <div className="modal-body">
          <div className="sec-title">本地模型</div>
          <div className="form-row">
            <div className="form-item grow">
              <label className="field-label">Ollama 地址</label>
              <input
                className="input"
                value={settings.ollamaBase}
                onChange={(e) => set('ollamaBase', e.target.value)}
                placeholder="/api/ollama 或 http://localhost:11434"
              />
              <div className="hint">
                默认 <code>/api/ollama</code> 走本地服务/开发服务器代理，可绕开 CORS；直连需设置 OLLAMA_ORIGINS
              </div>
            </div>
            <div className="form-item">
              <label className="field-label">&nbsp;</label>
              <button className="btn btn-ghost" onClick={probe} disabled={probing}>
                {probing ? '检测中…' : '测试连接'}
              </button>
            </div>
          </div>
          {probeMsg && (
            <div className={probeMsg.startsWith('已连接') ? 'alert alert-ok' : 'alert alert-error'}>
              {probeMsg}
            </div>
          )}
          <div className="form-item">
            <label className="field-label">模型</label>
            {models.length ? (
              <select
                className="input"
                value={settings.model}
                onChange={(e) => set('model', e.target.value)}
              >
                {models.map((m) => (
                  <option key={m.name} value={m.name}>
                    {m.name} · {m.params || '?'} · {m.quant || ''}
                  </option>
                ))}
              </select>
            ) : (
              <input className="input" value={settings.model} onChange={(e) => set('model', e.target.value)} />
            )}
          </div>

          <div className="sec-title">提醒</div>
          <div className="form-row">
            <div className="form-item grow">
              <label className="field-label">提前提醒（分钟）</label>
              <input
                className="input"
                type="number"
                min={0}
                max={120}
                value={settings.notifyBefore}
                onChange={(e) => set('notifyBefore', Number(e.target.value) || 0)}
              />
            </div>
            <div className="form-item grow">
              <label className="field-label">超时重复间隔（分钟）</label>
              <input
                className="input"
                type="number"
                min={1}
                max={120}
                value={settings.repeatEvery}
                onChange={(e) => set('repeatEvery', Number(e.target.value) || 10)}
              />
            </div>
            <div className="form-item grow">
              <label className="field-label">最多重复次数</label>
              <input
                className="input"
                type="number"
                min={1}
                max={20}
                value={settings.maxRepeat}
                onChange={(e) => set('maxRepeat', Number(e.target.value) || 3)}
              />
            </div>
          </div>

          <div className="switch-list">
            <Switch
              label="桌面通知"
              desc={
                perm === 'granted'
                  ? '已授权'
                  : perm === 'denied'
                    ? '已被浏览器拒绝，请在地址栏站点设置里手动开启'
                    : '需要授权'
              }
              checked={settings.desktopNotify}
              onChange={async (v) => {
                if (v) {
                  const p = await requestPermission()
                  setPerm(p)
                  if (p !== 'granted') {
                    toast?.({ type: 'warn', title: '未获得通知权限', desc: '将只在页面内弹出提醒' })
                  }
                }
                set('desktopNotify', v)
              }}
            />
            <Switch
              label="提示音"
              desc="到点与超时用不同音效"
              checked={settings.sound}
              onChange={(v) => {
                set('sound', v)
                if (v) beep('remind')
              }}
            />
            <Switch
              label="标题栏闪烁"
              desc="有漏卡时标签页标题闪动"
              checked={settings.titleFlash}
              onChange={(v) => set('titleFlash', v)}
            />
            <Switch
              label="显示模型思考过程"
              desc="生成计划时展示 qwen3 的 thinking 内容"
              checked={settings.showThinking}
              onChange={(v) => set('showThinking', v)}
            />
          </div>

          <div className="sec-title">数据</div>
          <div className="btn-row">
            <button className="btn btn-ghost" onClick={doExport}>
              导出 JSON
            </button>
            <label className="btn btn-ghost">
              导入 JSON
              <input type="file" accept="application/json" hidden onChange={doImport} />
            </label>
            <button className="btn btn-ghost" onClick={() => onChange({ ...DEFAULT_SETTINGS })}>
              恢复默认设置
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

function Switch({ label, desc, checked, onChange }) {
  return (
    <div className="switch-row" onClick={() => onChange(!checked)}>
      <div>
        <div className="switch-label">{label}</div>
        <div className="switch-desc">{desc}</div>
      </div>
      <div className={checked ? 'switch on' : 'switch'}>
        <span />
      </div>
    </div>
  )
}
