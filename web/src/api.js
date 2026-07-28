// API client cho suckhoethudo.vn — gọi trực tiếp từ trình duyệt (API không chặn CORS).
import { norm } from './mapping'

const DEFAULT_BASE = 'https://suckhoethudo.vn/api'

// Ánh xạ tên cơ sở trong Excel -> id hệ thống cho trường hợp không tra được tự động.
// Khoá đã chuẩn hoá bằng norm().
const FACILITY_ALIASES = {
  [norm('PKĐK Bồ Đề')]: { key: 'tyt-bo-de', value: 'Trạm y tế phường Bồ Đề' },
}

export function makeApi(base = DEFAULT_BASE) {
  base = base.replace(/\/+$/, '')
  const facCache = new Map()

  async function getForm(formId) {
    const r = await fetch(`${base}/forms/${formId}`)
    if (!r.ok) throw new Error(`Không tải được form ${formId}: HTTP ${r.status}`)
    const j = await r.json()
    return j.data
  }

  async function listForms() {
    const r = await fetch(`${base}/forms`)
    if (!r.ok) throw new Error(`Không tải được danh sách form: HTTP ${r.status}`)
    const j = await r.json()
    return (j.data && j.data.items) || []
  }

  async function resolveFacility(name, best) {
    if (!name) return null
    const nkey = norm(name)
    if (FACILITY_ALIASES[nkey]) return FACILITY_ALIASES[nkey]
    if (facCache.has(nkey)) return facCache.get(nkey)
    let items = []
    try {
      const r = await fetch(`${base}/social-facilities?search=${encodeURIComponent(name)}&limit=20`)
      if (r.ok) items = (await r.json()).data || []
    } catch (e) {
      /* ignore */
    }
    let result = null
    if (!items.length) {
      result = { notFound: true } // không tìm thấy -> để trống + cảnh báo ở tầng gọi
    } else {
      const { index, score } = best(name, items, (x) => x.name || '')
      if (index >= 0 && score >= 0.7) {
        result = { key: items[index].id, value: items[index].name }
      } else {
        // không chắc chắn -> KHÔNG tự đoán, để trống + kèm ứng viên để cảnh báo
        result = { uncertain: true, score, candidates: items.slice(0, 5).map((it) => `${it.id} (${it.name})`) }
      }
    }
    facCache.set(nkey, result)
    return result
  }

  async function submit(payload) {
    const r = await fetch(`${base}/feedbacks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })
    let body = null
    try { body = await r.json() } catch (e) { /* */ }
    return { status: r.status, ok: r.ok, body }
  }

  return { base, getForm, listForms, resolveFacility, submit }
}
