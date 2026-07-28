import React from 'react'

// Dropdown chọn form + tự tải định nghĩa form.
export function FormSelect({ forms, formId, setFormId, form, loadingForm, disabled }) {
  return (
    <section className="card">
      <h2>Chọn form đích</h2>
      <select value={formId} onChange={(e) => setFormId(e.target.value)} disabled={disabled}>
        <option value="">— Chọn form —</option>
        {forms.map((f) => (
          <option key={f.id} value={f.id}>{f.id} — {f.name}</option>
        ))}
      </select>
      {loadingForm && <span className="hint"> đang tải…</span>}
      {form && <span className="hint ok"> ✓ {form.name}</span>}
    </section>
  )
}

// Thanh tiến độ + log gửi.
export function RunLog({ done, total, logs, running, onStop }) {
  return (
    <>
      {total > 0 && (
        <div className="progress">
          <div className="bar"><div className="fill" style={{ width: `${(done / total) * 100}%` }} /></div>
          <span>{done}/{total}</span>
          {running && <button className="danger sm" onClick={onStop}>Dừng</button>}
        </div>
      )}
      {logs.length > 0 && (
        <div className="log">
          {logs.map((l, i) => (
            <div key={i} className={`logrow ${l.status}`}>
              <span className="ln">{l.n}</span>
              <span className="lmsg">{l.msg}</span>
            </div>
          ))}
        </div>
      )}
    </>
  )
}

export function sleep(ms) { return new Promise((r) => setTimeout(r, ms)) }

// RNG có thể seed (mulberry32) để test tái lập; không seed thì dùng Math.random.
export function makeRng(seed) {
  if (seed == null) return Math.random
  let a = seed >>> 0
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
