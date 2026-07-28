import * as XLSX from 'xlsx'

// Đọc file Excel -> { headers: string[], data: any[][] }
// Header gồm 2 dòng (dòng 0 = nhóm/info, dòng 1 = câu hỏi con). Ghép giống push_form.py.
export async function readExcel(file) {
  const buf = await file.arrayBuffer()
  const wb = XLSX.read(buf, { type: 'array', cellDates: true })
  const ws = wb.Sheets[wb.SheetNames[0]]
  const rows = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null })

  const h0 = rows[0] || []
  const h1 = rows[1] || []
  const ncol = Math.max(h0.length, h1.length)
  const headers = []
  for (let c = 0; c < ncol; c++) {
    const a = h0[c]
    const b = h1[c]
    const bs = b != null && String(b).trim() ? String(b).trim() : ''
    const as = a != null ? String(a).trim() : ''
    headers.push(bs || as)
  }

  const data = rows
    .slice(2)
    .filter((r) => r.some((v) => v != null && String(v).trim() !== ''))

  return { headers, data, ncol }
}

// Đọc file danh sách người dân: header 1 dòng, dữ liệu từ dòng 1.
// Chọn sheet 'Danh sach nguoi dan' nếu có.
export async function readPeople(file, onProgress) {
  const buf = await file.arrayBuffer()
  const wb = XLSX.read(buf, { type: 'array', cellDates: true })
  const sheetName = wb.SheetNames.find((n) => /danh sach|nguoi dan/i.test(n)) || wb.SheetNames[0]
  const ws = wb.Sheets[sheetName]
  const rows = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null })
  const headers = (rows[0] || []).map((h) => (h == null ? '' : String(h).trim()))
  const data = rows.slice(1).filter((r) => r.some((v) => v != null && String(v).trim() !== ''))
  if (onProgress) onProgress(data.length)
  return { sheetName, headers, data }
}
