import React, { useEffect, useState, useCallback, useRef } from 'react'
import { readExcel } from './excel'
import { buildFormIndex, mapColumns, buildPayload } from './mapping'
import { FormSelect, RunLog, sleep } from './shared'

// Chế độ đẩy kết quả có sẵn từ file Excel (khớp cột theo tiêu đề).
export default function UploadMode({ api, forms, formId, setFormId, form, loadingForm, setError }) {
  const [file, setFile] = useState(null)
  const [excel, setExcel] = useState(null)
  const [mapping, setMapping] = useState(null)
  const [running, setRunning] = useState(false)
  const [logs, setLogs] = useState([])
  const [done, setDone] = useState(0)
  const [total, setTotal] = useState(0)
  const abortRef = useRef(false)

  const onFile = useCallback(async (f) => {
    setFile(f); setExcel(null); setError('')
    if (!f) return
    try { setExcel(await readExcel(f)) } catch (e) { setError('Không đọc được Excel: ' + e) }
  }, [setError])

  useEffect(() => {
    if (!form || !excel) { setMapping(null); return }
    const { info, questions } = buildFormIndex(form)
    const { infoCol, qCol } = mapColumns(excel.headers, info, questions)
    setMapping({ info, questions, infoCol, qCol })
  }, [form, excel])

  const matchedQ = mapping
    ? mapping.questions.filter((q) => mapping.qCol[`${q.si},${q.qi}`] != null).length : 0

  const pushLog = (e) => setLogs((p) => [...p, e])

  async function run(dryRun) {
    if (!form || !excel || !mapping) return
    setRunning(true); abortRef.current = false; setLogs([]); setDone(0)
    const rows = excel.data; setTotal(rows.length)
    let ok = 0, fail = 0
    for (let i = 0; i < rows.length; i++) {
      if (abortRef.current) { pushLog({ n: i + 1, status: 'stopped', msg: 'Đã dừng.' }); break }
      const { payload, warnings, answered } = await buildPayload(
        rows[i], form, formId, mapping.info, mapping.questions, mapping.infoCol, mapping.qCol, api)
      if (dryRun) {
        ok++; pushLog({ n: i + 1, status: 'dry', msg: `${answered} câu` + (warnings.length ? ` — ⚠ ${warnings.join('; ')}` : '') })
      } else {
        try {
          const r = await api.submit(payload)
          if ((r.status === 200 || r.status === 201) && r.body && r.body.success) {
            ok++; pushLog({ n: i + 1, status: 'ok', msg: `id=${r.body.data.id}, ${answered} câu` })
          } else { fail++; pushLog({ n: i + 1, status: 'err', msg: `HTTP ${r.status}: ${JSON.stringify(r.body).slice(0, 120)}` }) }
        } catch (e) { fail++; pushLog({ n: i + 1, status: 'err', msg: String(e) }) }
        await sleep(120)
      }
      setDone(i + 1)
    }
    pushLog({ n: '—', status: 'summary', msg: `Xong. Thành công ${ok}, Lỗi ${fail}` + (dryRun ? ' (xem trước, chưa gửi)' : '') })
    setRunning(false)
  }

  return (
    <>
      <FormSelect {...{ forms, formId, setFormId, form, loadingForm }} disabled={running} />

      <section className="card">
        <h2>Chọn file Excel kết quả</h2>
        <input type="file" accept=".xlsx,.xls" disabled={running}
          onChange={(e) => onFile(e.target.files[0])} />
        {excel && <p className="hint">Đã đọc {excel.data.length} dòng, {excel.ncol} cột.</p>}
      </section>

      {mapping && (
        <section className="card">
          <h2>Kiểm tra ánh xạ</h2>
          <div className="mapstat">Câu hỏi khớp: <b className={matchedQ === mapping.questions.length ? 'ok' : 'warn'}>
            {matchedQ}/{mapping.questions.length}</b></div>
          <details><summary>Trường thông tin ({mapping.info.length})</summary>
            <table><tbody>{mapping.info.map((f) => {
              const col = mapping.infoCol[f.key]
              return <tr key={f.key}><td>{f.title}</td><td className="arrow">←</td>
                <td className={col == null ? 'nomatch' : ''}>{col == null ? '(không khớp)' : `cột ${col}: ${excel.headers[col]}`}</td></tr>
            })}</tbody></table>
          </details>
          <details><summary>Câu hỏi ({mapping.questions.length})</summary>
            <table><tbody>{mapping.questions.map(({ si, qi, q }) => {
              const col = mapping.qCol[`${si},${qi}`]
              return <tr key={`${si},${qi}`}><td>{q.content}</td><td className="arrow">←</td>
                <td className={col == null ? 'nomatch' : ''}>{col == null ? '(không khớp)' : `cột ${col}`}</td></tr>
            })}</tbody></table>
          </details>
        </section>
      )}

      {mapping && (
        <section className="card">
          <h2>Gửi</h2>
          <div className="btns">
            <button className="secondary" disabled={running} onClick={() => run(true)}>Xem trước (không gửi)</button>
            <button className="primary" disabled={running} onClick={() => run(false)}>Gửi thật lên server</button>
          </div>
          <RunLog {...{ done, total, logs, running }} onStop={() => (abortRef.current = true)} />
        </section>
      )}
    </>
  )
}
