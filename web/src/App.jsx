import React, { useEffect, useState } from 'react'
import { makeApi } from './api'
import UploadMode from './UploadMode'
import AutoMode from './AutoMode'

const api = makeApi()

export default function App() {
  const [tab, setTab] = useState('auto') // 'auto' | 'upload'
  const [forms, setForms] = useState([])
  const [formId, setFormId] = useState('')
  const [form, setForm] = useState(null)
  const [loadingForm, setLoadingForm] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    api.listForms().then(setForms).catch((e) => setError(String(e)))
  }, [])

  useEffect(() => {
    if (!formId) { setForm(null); return }
    setLoadingForm(true); setError('')
    api.getForm(formId)
      .then(setForm)
      .catch((e) => setError(String(e)))
      .finally(() => setLoadingForm(false))
  }, [formId])

  const shared = { api, forms, formId, setFormId, form, loadingForm, setError }

  return (
    <div className="wrap">
      <header>
        <h1>Công cụ khảo sát — suckhoethudo.vn</h1>
        <p className="sub">Đẩy kết quả lên cổng khảo sát</p>
      </header>

      <div className="tabs">
        <button className={tab === 'auto' ? 'tab active' : 'tab'} onClick={() => setTab('auto')}>
          Tạo tự động (ngẫu nhiên)
        </button>
        <button className={tab === 'upload' ? 'tab active' : 'tab'} onClick={() => setTab('upload')}>
          Đẩy từ file kết quả
        </button>
      </div>

      {error && <div className="alert err">{error}</div>}

      {tab === 'auto' ? <AutoMode {...shared} /> : <UploadMode {...shared} />}

      <footer>
        <p>Chạy hoàn toàn trong trình duyệt · gọi trực tiếp API suckhoethudo.vn</p>
      </footer>
    </div>
  )
}
