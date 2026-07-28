// Sinh phiếu khảo sát tự động từ danh sách người dân nhúng sẵn (people-data.js).
// - Chọn ngẫu nhiên N người
// - Điền thông tin cá nhân (tên, tuổi, giới tính, SĐT, BHYT) vào phiếu
// - Sinh điểm hài lòng ngẫu nhiên "thiên tích cực" (đa số 4-5, thỉnh thoảng 3)
import { buildFormIndex } from './mapping.js'
import { PEOPLE_ADULT, PEOPLE_CHILD } from './people-data.js'

// Danh sách người dân dạng gọn: mỗi phần tử [tên, tuổi, 'M'|'F', SĐT, BHYT(1|0)]
export { PEOPLE_ADULT, PEOPLE_CHILD }

// Chọn danh sách theo form: tiêm chủng (21) -> trẻ dưới 6 tuổi; còn lại -> người lớn.
export function peopleForForm(formId) {
  return Number(formId) === 21 ? PEOPLE_CHILD : PEOPLE_ADULT
}

// 2 cơ sở cố định
export const FIXED_FACILITIES = [
  { key: 'tyt-bo-de', value: 'Trạm y tế phường Bồ Đề' },
  { key: 'pkdk-ngoc-lam', value: 'PKĐK Ngọc lâm' },
]

// Chuyển 1 phần tử gọn -> object dễ đọc
export function parsePerson(row) {
  return {
    name: row[0] || '',
    age: typeof row[1] === 'number' ? row[1] : null,
    isFemale: row[2] === 'F',
    phone: row[3] || '',
    hasBhyt: row[4] === 1,
  }
}

// ---- Sinh số ngẫu nhiên (dùng rng để có thể seed cho test) ----
function pick(rng, arr) { return arr[Math.floor(rng() * arr.length)] }

// Chọn phương án tích cực nhất cho câu single_choice.
function pickPositiveChoice(opts, rng) {
  if (!opts.length) return null
  const scored = opts.map((o) => {
    const v = String(o.value || '').toLowerCase()
    let s = 0
    const negative = /không bao giờ|không muốn|chuyển sang|rất đắt|đắt hơn|không hài lòng|kém/.test(v)
    if (negative) s -= 10
    if (/chắc chắn.*quay lại|giới thiệu cho người khác/.test(v)) s += 10
    if (/tương xứng/.test(v)) s += 8
    if (/có thể sẽ quay lại/.test(v)) s += 4
    if (/rẻ hơn/.test(v)) s += 3
    if (/khác|ghi rõ/.test(v)) s -= 3
    return { o, s }
  })
  scored.sort((a, b) => b.s - a.s)
  if (scored[0].s > 0) return scored[0].o
  const nonNeg = scored.filter((x) => x.s >= 0).map((x) => x.o)
  return pick(rng, nonNeg.length ? nonNeg : opts)
}

// Điểm hài lòng: 80% "Rất hài lòng" (5), 20% "Hài lòng" (4)
function randomScore(rng) {
  return rng() < 0.8 ? 5 : 4
}

// Chọn ngẫu nhiên k chỉ số khác nhau từ [0..n) (Fisher-Yates một phần)
export function sampleIndices(n, k, rng) {
  const idx = Array.from({ length: n }, (_, i) => i)
  const m = Math.min(k, n)
  for (let i = 0; i < m; i++) {
    const j = i + Math.floor(rng() * (n - i))
    ;[idx[i], idx[j]] = [idx[j], idx[i]]
  }
  return idx.slice(0, m)
}

function setSelect(infoFull, field, label) {
  const opts = field.option || []
  const o = opts.find((x) => x.value === label) || opts[0]
  if (o) infoFull[field.key] = { key: field.key, value: { key: o.key, value: o.value } }
}

// ---- Sinh payload cho 1 người ----
export function buildAutoPayload({ row, form, formId, facility, rng, dateISO }) {
  const p = parsePerson(row)
  const { info } = buildFormIndex(form)
  const infoFull = { title: '', description: '' }

  for (const f of info) {
    const t = f.type
    const title = String(f.title || '').toLowerCase()
    if (t === 'facility_multiselect') {
      infoFull[f.key] = { key: f.key, value: { key: facility.key, value: facility.value } }
    } else if (t === 'date') {
      infoFull[f.key] = { key: f.key, value: dateISO }
    } else if (t === 'number') {
      if (title.includes('tuổi') || title.includes('năm sinh')) {
        if (p.age != null) infoFull[f.key] = { key: f.key, value: String(p.age) }
      } else if (title.includes('di động') || title.includes('điện thoại')) {
        if (p.phone) infoFull[f.key] = { key: f.key, value: p.phone }
      }
    } else if (t === 'select') {
      if (title.includes('giới tính')) {
        setSelect(infoFull, f, p.isFemale ? 'Nữ' : 'Nam')
      } else if (title.includes('người phỏng vấn') || title.includes('điền phiếu')) {
        setSelect(infoFull, f, 'Người bệnh tự điền (hoặc người nhà)')
      } else if (title.includes('người trả lời')) {
        const label = (f.option || []).some((o) => o.value === 'Người bệnh')
          ? 'Người bệnh' : 'Người được tiêm chủng'
        setSelect(infoFull, f, label)
      } else if (title.includes('người được tiêm chủng')) {
        setSelect(infoFull, f, p.age != null && p.age < 6 ? 'Trẻ em' : 'Đối tượng khác')
      } else if (title.includes('nơi sinh sống')) {
        setSelect(infoFull, f, 'Thành thị')
      } else if (title.includes('mức sống')) {
        setSelect(infoFull, f, 'Khác')
      } else if (title.includes('bhyt')) {
        setSelect(infoFull, f, p.hasBhyt ? 'Có' : 'Không')
      } else {
        setSelect(infoFull, f, (f.option && f.option[0] && f.option[0].value) || '')
      }
    }
  }

  // submission_data: điền điểm ngẫu nhiên
  const sections = JSON.parse(JSON.stringify(form.data || []))
  for (const sec of sections) {
    for (const q of sec.option || []) {
      const atype = q.answerType || 'score1_5'
      if (atype === 'score1_5') {
        const sc = randomScore(rng)
        for (const fld of ['progress', 'rating', 'ratingVote']) {
          q[fld] = { ...(q[fld] || {}), value: sc }
        }
      } else if (atype === 'single_choice') {
        const chosen = pickPositiveChoice(q.answerOptions || [], rng)
        q.answerValue = chosen ? chosen.value : ''
      } else if (atype === 'percentage') {
        q.answerValue = String(90 + Math.floor(rng() * 11)) // 90-100%
      }
    }
  }

  const payload = {
    user_id: null,
    form_id: Number(formId),
    survey_key: null,
    creator_name: p.name || '',
    info: infoFull,
    type: form.type || 'evaluate',
    submission_data: sections,
    status: 'pending',
  }
  return { payload, name: p.name, age: p.age, gender: p.isFemale ? 'Nữ' : 'Nam' }
}
