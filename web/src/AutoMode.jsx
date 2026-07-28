import React, { useState, useRef } from 'react'
import { FIXED_FACILITIES, peopleForForm, sampleIndices, buildAutoPayload } from './generator'
import { FormSelect, RunLog, sleep, makeRng } from './shared'

// Chế độ tạo phiếu tự động từ danh sách người dân NHÚNG SẴN (people-data.js).
export default function AutoMode({ api, forms, formId, setFormId, form, loadingForm }) {
  const [facKey, setFacKey] = useState(FIXED_FACILITIES[0].key)
  const [count, setCount] = useState(30)
  const [dateStr, setDateStr] = useState(() => new Date().toISOString().slice(0, 10)) // yyyy-mm-dd, mặc định hôm nay
  const [running, setRunning] = useState(false)
  const [logs, setLogs] = useState([])
  const [done, setDone] = useState(0)
  const [total, setTotal] = useState(0)
  const abortRef = useRef(false)

  const facility = FIXED_FACILITIES.find((f) => f.key === facKey)
  const people = formId ? peopleForForm(formId) : []
  const isChild = Number(formId) === 21
  const pushLog = (e) => setLogs((p) => [...p, e])

  async function run(dryRun) {
    if (!form || !facility) return
    const n = Math.max(1, Math.min(count, people.length))
    setRunning(true); abortRef.current = false; setLogs([]); setDone(0); setTotal(n)

    const rng = makeRng()                 // ngẫu nhiên thật
    // ngày điền phiếu = ngày đã chọn, giờ 08:00 (UTC) cho gọn
    const dateISO = new Date(`${dateStr}T08:00:00Z`).toISOString()
    const picks = sampleIndices(people.length, n, rng)

    let ok = 0, fail = 0
    for (let i = 0; i < picks.length; i++) {
      if (abortRef.current) { pushLog({ n: i + 1, status: 'stopped', msg: 'Đã dừng.' }); break }
      const { payload, name, age, gender } = buildAutoPayload({
        row: people[picks[i]], form, formId, facility, rng, dateISO,
      })
      const who = `${name || '(không tên)'} · ${gender}${age != null ? ' · ' + age + 't' : ''}`
      if (dryRun) {
        ok++; pushLog({ n: i + 1, status: 'dry', msg: who })
      } else {
        try {
          const r = await api.submit(payload)
          if ((r.status === 200 || r.status === 201) && r.body && r.body.success) {
            ok++; pushLog({ n: i + 1, status: 'ok', msg: `id=${r.body.data.id} · ${who}` })
          } else { fail++; pushLog({ n: i + 1, status: 'err', msg: `HTTP ${r.status}: ${JSON.stringify(r.body).slice(0, 100)}` }) }
        } catch (e) { fail++; pushLog({ n: i + 1, status: 'err', msg: String(e) }) }
        await sleep(120)
      }
      setDone(i + 1)
    }
    pushLog({ n: '—', status: 'summary', msg: `Xong. Thành công ${ok}, Lỗi ${fail}` + (dryRun ? ' (xem trước, chưa gửi)' : '') + ` · cơ sở: ${facility.value}` })
    setRunning(false)
  }

  return (
    <>
      <FormSelect {...{ forms, formId, setFormId, form, loadingForm }} disabled={running} />

      <section className="card">
        <h2>Chọn cơ sở</h2>
        <select value={facKey} onChange={(e) => setFacKey(e.target.value)} disabled={running}>
          {FIXED_FACILITIES.map((f) => <option key={f.key} value={f.key}>{f.value}</option>)}
        </select>
      </section>

      <section className="card">
        <h2>Ngày điền phiếu</h2>
        <input type="date" value={dateStr} disabled={running}
          onChange={(e) => setDateStr(e.target.value)} style={{ maxWidth: 200 }} />
        <p className="hint">Mọi phiếu trong lần chạy này dùng ngày đã chọn.</p>
      </section>

      <section className="card">
        <h2>Danh sách người dân</h2>
        {!formId ? (
          <p className="hint">Chọn form để xác định nhóm người dân.</p>
        ) : (
          <p className="hint ok">
            ✓ Đã nhúng sẵn {people.length.toLocaleString('vi')} người (phường Bồ Đề,{' '}
            {isChild ? 'trẻ dưới 6 tuổi — cho tiêm chủng' : 'tuổi 21–70'}).
          </p>
        )}
      </section>

      <section className="card">
        <h2>Số lượng phiếu ngẫu nhiên</h2>
        <input type="number" min="1" max={people.length || undefined} value={count} disabled={running}
          onChange={(e) => setCount(parseInt(e.target.value || '0', 10))} style={{ maxWidth: 160 }} />
        {people.length > 0 && count > people.length && <span className="hint warn"> (tối đa {people.length.toLocaleString('vi')})</span>}
        <p className="hint">Chọn ngẫu nhiên bấy nhiêu người, mỗi người sinh 1 phiếu. Điểm hài lòng: 80% "Rất hài lòng", 20% "Hài lòng".</p>
      </section>

      {form && (
        <section className="card">
          <h2>Tạo & gửi</h2>
          <div className="btns">
            <button className="secondary" disabled={running} onClick={() => run(true)}>Xem trước (không gửi)</button>
            <button className="primary" disabled={running} onClick={() => run(false)}>Tạo & gửi lên server</button>
          </div>
          <RunLog {...{ done, total, logs, running }} onStop={() => (abortRef.current = true)} />
        </section>
      )}
    </>
  )
}
