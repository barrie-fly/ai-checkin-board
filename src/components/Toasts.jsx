import React from 'react'

const ICON = { info: 'ℹ️', success: '✅', warn: '⚠️', error: '⛔' }

export default function Toasts({ items, onClose }) {
  return (
    <div className="toasts">
      {items.map((t) => (
        <div key={t.id} className={`toast toast-${t.type}`}>
          <span className="toast-icon">{ICON[t.type] || 'ℹ️'}</span>
          <div className="toast-body">
            <div className="toast-title">{t.title}</div>
            {t.desc && <div className="toast-desc">{t.desc}</div>}
          </div>
          <button className="toast-close" onClick={() => onClose(t.id)} aria-label="关闭">
            ×
          </button>
        </div>
      ))}
    </div>
  )
}
