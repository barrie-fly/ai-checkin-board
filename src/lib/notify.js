/** 桌面通知 / 声音 / 标题闪烁 */

export function notifySupported() {
  return typeof window !== 'undefined' && 'Notification' in window
}

export function permission() {
  return notifySupported() ? Notification.permission : 'unsupported'
}

export async function requestPermission() {
  if (!notifySupported()) return 'unsupported'
  if (Notification.permission === 'granted') return 'granted'
  try {
    return await Notification.requestPermission()
  } catch {
    return Notification.permission
  }
}

export function sendDesktopNotification({ title, body, tag, onClick }) {
  if (!notifySupported() || Notification.permission !== 'granted') return null
  try {
    const n = new Notification(title, {
      body,
      tag,
      renotify: true,
      requireInteraction: false,
      icon:
        'data:image/svg+xml,' +
        encodeURIComponent(
          `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#5b8cff"/><text x="32" y="44" font-size="34" text-anchor="middle" fill="#fff">⏰</text></svg>`,
        ),
    })
    n.onclick = () => {
      window.focus()
      onClick?.()
      n.close()
    }
    return n
  } catch (e) {
    console.warn('通知发送失败', e)
    return null
  }
}

let audioCtx = null
/** 用 WebAudio 合成提示音，不依赖外部音频文件 */
export function beep(kind = 'remind') {
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)()
    if (audioCtx.state === 'suspended') audioCtx.resume()
    const seq =
      kind === 'success'
        ? [
            [660, 0, 0.12],
            [880, 0.1, 0.16],
          ]
        : kind === 'alert'
          ? [
              [880, 0, 0.14],
              [660, 0.16, 0.14],
              [880, 0.32, 0.2],
            ]
          : [
              [720, 0, 0.14],
              [960, 0.15, 0.18],
            ]
    const t0 = audioCtx.currentTime
    for (const [freq, offset, dur] of seq) {
      const osc = audioCtx.createOscillator()
      const gain = audioCtx.createGain()
      osc.type = 'sine'
      osc.frequency.value = freq
      gain.gain.setValueAtTime(0.0001, t0 + offset)
      gain.gain.exponentialRampToValueAtTime(0.22, t0 + offset + 0.02)
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + offset + dur)
      osc.connect(gain).connect(audioCtx.destination)
      osc.start(t0 + offset)
      osc.stop(t0 + offset + dur + 0.02)
    }
  } catch (e) {
    /* 忽略 */
  }
}

/** 标题闪烁 */
let flashTimer = null
let baseTitle = document.title
export function flashTitle(text) {
  stopFlash()
  let on = false
  flashTimer = setInterval(() => {
    document.title = on ? baseTitle : text
    on = !on
  }, 900)
}
export function stopFlash() {
  if (flashTimer) {
    clearInterval(flashTimer)
    flashTimer = null
  }
  document.title = baseTitle
}
