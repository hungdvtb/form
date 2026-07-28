// Logic khớp cột Excel <-> câu hỏi form + chuyển đổi giá trị.
// Port từ push_form.py.

// Nhãn score1_5 -> điểm (theo bundle web: HvA)
const SCORE_MAP = {
  'rat khong hai long': 1,
  'khong hai long': 2,
  'binh thuong': 3,
  'hai long': 4,
  'rat hai long': 5,
  'khong su dung': 0,
  'rat kem': 1, kem: 2, 'trung binh': 3, tot: 4, 'rat tot': 5,
}

export function stripAccents(s) {
  return String(s || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
}

export function norm(s) {
  let x = stripAccents(s).toLowerCase().trim()
  x = x.replace(/^\s*[a-e]?\d*\s*[.)\-]\s*/, '') // bỏ tiền tố "A1." "3)" "a."
  x = x.replace(/[^\w\s]/g, ' ')
  x = x.replace(/\s+/g, ' ').trim()
  return x
}

function tokens(s) {
  const t = norm(s).split(' ').filter(Boolean)
  return new Set(t)
}

export function jaccard(a, b) {
  const ta = tokens(a), tb = tokens(b)
  if (!ta.size || !tb.size) return 0
  let inter = 0
  for (const x of ta) if (tb.has(x)) inter++
  return inter / (ta.size + tb.size - inter)
}

export function best(target, candidates, key = (x) => x) {
  let bi = -1, bs = 0
  candidates.forEach((c, i) => {
    const s = jaccard(target, key(c))
    if (s > bs) { bi = i; bs = s }
  })
  return { index: bi, score: bs }
}

export function scoreFromLabel(label) {
  const n = norm(label)
  if (n in SCORE_MAP) return SCORE_MAP[n]
  for (const [k, v] of Object.entries(SCORE_MAP)) {
    if (n === k || (n.includes(k) && n.length - k.length <= 6)) return v
  }
  return null
}

function digitsOnly(s) {
  const m = String(s).match(/\d[\d.,]*/)
  return m ? m[0].replace(/[.,]+$/, '') : String(s)
}

function parseDateISO(raw) {
  if (raw instanceof Date && !isNaN(raw)) return raw.toISOString()
  const s = String(raw).trim()
  // "28/05/2026 02:00" | "01/07/2026" | "2026-05-28"
  let m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/)
  if (m) {
    const [, d, mo, y, h = '0', mi = '0', se = '0'] = m
    const dt = new Date(Date.UTC(+y, +mo - 1, +d, +h, +mi, +se))
    if (!isNaN(dt)) return dt.toISOString().replace('.000Z', 'Z')
  }
  m = s.match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (m) {
    const dt = new Date(`${s}T00:00:00Z`)
    if (!isNaN(dt)) return dt.toISOString().replace('.000Z', 'Z')
  }
  return null
}

// ---- Xây chỉ mục form ----
export function buildFormIndex(form) {
  const info = (form.info || []).filter((f) => f.status !== false)
  const questions = [] // {si, qi, q}
  ;(form.data || []).forEach((sec, si) => {
    ;(sec.option || []).forEach((q, qi) => {
      if (q.status !== false) questions.push({ si, qi, q })
    })
  })
  return { info, questions }
}

const TYPE_HINTS = { date: 'thoi gian gui ngay dien phieu ngay' }

// ---- Ghép cột Excel với trường form ----
export function mapColumns(headers, info, questions, minMatch = 0.4) {
  const used = new Set()
  const infoCol = {}
  const qCol = {}

  for (const f of info) {
    const title = f.title || ''
    const hint = TYPE_HINTS[f.type] || ''
    const texty = /[a-zA-Z]{3,}/.test(stripAccents(title))
    let target
    if (hint && !texty) target = hint
    else if (hint) target = `${title} ${hint}`.trim()
    else target = title

    const cand = headers.map((h, c) => ({ c, h })).filter((x) => !used.has(x.c) && x.h)
    if (!cand.length) continue
    const { index, score } = best(target, cand, (x) => x.h)
    if (index >= 0 && score >= minMatch) {
      infoCol[f.key] = cand[index].c
      used.add(cand[index].c)
    }
  }

  for (const { si, qi, q } of questions) {
    const cand = headers.map((h, c) => ({ c, h })).filter((x) => !used.has(x.c) && x.h)
    if (!cand.length) continue
    const { index, score } = best(q.content || '', cand, (x) => x.h)
    if (index >= 0 && score >= minMatch) {
      qCol[`${si},${qi}`] = cand[index].c
      used.add(cand[index].c)
    }
  }
  return { infoCol, qCol }
}

function cell(row, col) {
  if (col == null || col >= row.length) return null
  const v = row[col]
  if (v == null) return null
  return v
}

// ---- Xây payload cho 1 dòng ----
// resolveFacility là async => hàm này async.
export async function buildPayload(row, form, formId, info, questions, infoCol, qCol, api) {
  const warnings = []

  // info object
  const infoFull = { title: '', description: '' }
  for (const f of info) {
    const col = infoCol[f.key]
    const raw = cell(row, col)
    if (raw == null || String(raw).trim() === '') continue
    const rawS = String(raw).trim()
    const t = f.type

    if (t === 'facility_multiselect') {
      const fac = await api.resolveFacility(rawS, best)
      if (fac && fac.key) {
        infoFull[f.key] = { key: f.key, value: { key: fac.key, value: fac.value } }
      } else if (fac && fac.uncertain) {
        warnings.push(`Cơ sở '${rawS}' KHÔNG khớp chắc chắn → để trống. Ứng viên: ${fac.candidates.join(', ')}`)
      } else {
        warnings.push(`KHÔNG tìm thấy cơ sở '${rawS}' → để trống`)
      }
    } else if (t === 'select') {
      const opts = f.option || []
      const { index, score } = best(rawS, opts, (o) => o.value || '')
      if (index >= 0 && score >= 0.34) {
        infoFull[f.key] = { key: f.key, value: { key: opts[index].key, value: opts[index].value } }
      } else {
        warnings.push(`Trường '${f.title}': '${rawS}' không khớp lựa chọn → bỏ trống`)
      }
    } else if (t === 'date') {
      const iso = parseDateISO(raw)
      if (iso) infoFull[f.key] = { key: f.key, value: iso }
      else warnings.push(`Trường '${f.title}': ngày '${rawS}' không đọc được`)
    } else if (t === 'number') {
      infoFull[f.key] = { key: f.key, value: digitsOnly(rawS) }
    } else {
      infoFull[f.key] = { key: f.key, value: rawS }
    }
  }

  // submission_data: deep-copy sections rồi điền đáp án
  const sections = JSON.parse(JSON.stringify(form.data || []))
  sections.forEach((sec, si) => {
    ;(sec.option || []).forEach((q, qi) => {
      const col = qCol[`${si},${qi}`]
      const raw = cell(row, col)
      const atype = q.answerType || 'score1_5'
      if (raw == null || String(raw).trim() === '') return
      const rawS = String(raw).trim()

      if (atype === 'score1_5') {
        const sc = scoreFromLabel(rawS)
        if (sc == null) { warnings.push(`Câu (${si},${qi}) điểm lạ: '${rawS}'`); return }
        for (const fld of ['progress', 'rating', 'ratingVote']) {
          q[fld] = { ...(q[fld] || {}), value: sc }
        }
      } else if (atype === 'single_choice') {
        const opts = q.answerOptions || []
        const { index, score } = best(rawS, opts, (o) => String(o.value || ''))
        q.answerValue = index >= 0 && score >= 0.34 ? opts[index].value : rawS
      } else if (atype === 'percentage') {
        q.answerValue = digitsOnly(rawS)
      } else {
        q.answerValue = rawS
      }
    })
  })

  const payload = {
    user_id: null,
    form_id: Number(formId),
    survey_key: null,
    creator_name: '',
    info: infoFull,
    type: form.type || 'evaluate',
    submission_data: sections,
    status: 'pending',
  }

  // đếm số câu đã trả lời
  let answered = 0
  for (const sec of sections) {
    for (const q of sec.option || []) {
      const rv = q.ratingVote && q.ratingVote.value
      if ((rv != null && rv !== -1) || (q.answerValue != null && q.answerValue !== '' && q.answerValue !== -1)) answered++
    }
  }

  return { payload, warnings, answered }
}
