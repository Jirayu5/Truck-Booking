import { Download, Printer } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import MobileBar from '../components/MobileBar'
import { ErrorBox } from '../components/ui'
import { useBookings } from '../lib/bookings'
import { signedUrl } from '../lib/files'
import { SLIP_TITLE, renderSlipPng, slipFooter, slipRows } from '../lib/slip'
import { confirmationOf } from '../lib/types'

// ใบยืนยันการจอง: พิมพ์/บันทึก PDF ผ่านเบราว์เซอร์ หรือบันทึก/แชร์เป็นรูปภาพ
export default function Slip() {
  const { id } = useParams()
  const { rows } = useBookings()
  const b = (rows ?? []).find((r) => String(r.id) === id)
  const path = b ? confirmationOf(b)?.driver_photo_path : null
  const [photo, setPhoto] = useState<Blob | null>(null)
  const [showPhoto, setShowPhoto] = useState(true)
  const [photoUrl, setPhotoUrl] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  useEffect(() => {
    setPhoto(null)
    if (!path) return
    let off = false
    ;(async () => {
      try {
        const u = await signedUrl(path)
        if (!u) return
        const bl = await (await fetch(u)).blob()
        if (!off) setPhoto(bl)
      } catch { /* ไม่มีรูปก็ออกใบได้ */ }
    })()
    return () => { off = true }
  }, [path])
  useEffect(() => {
    if (!photo) { setPhotoUrl(null); return }
    const u = URL.createObjectURL(photo); setPhotoUrl(u)
    return () => URL.revokeObjectURL(u)
  }, [photo])

  if (!rows) return <p className="p-8 text-center text-muted">กำลังโหลด…</p>
  if (!b || b.status !== 'approved') {
    return (
      <div><MobileBar title="ใบยืนยันการจอง" back={id ? `/bookings/${id}` : '/'} />
        <p className="p-8 text-center text-muted">ออกใบยืนยันได้เฉพาะคำขอที่อนุมัติแล้ว</p></div>
    )
  }

  async function save() {
    if (!b) return
    setBusy(true); setErr(null)
    try {
      const blob = await renderSlipPng(b, showPhoto ? photo : null)
      const file = new File([blob], `ใบยืนยันการจอง-${b.id}.png`, { type: 'image/png' })
      if (navigator.canShare?.({ files: [file] })) {
        try { await navigator.share({ files: [file], title: SLIP_TITLE }) } catch (e) { if ((e as Error).name !== 'AbortError') throw e }
      } else {
        const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = file.name; a.click()
        setTimeout(() => URL.revokeObjectURL(a.href), 5000)
      }
    } catch (e) { setErr((e as Error).message || 'บันทึกรูปไม่สำเร็จ') }
    setBusy(false)
  }

  return (
    <div>
      <MobileBar title="ใบยืนยันการจอง" subtitle={b.customer_name} back={`/bookings/${b.id}`} />
      <div className="mx-auto max-w-xl space-y-4 p-4 lg:p-8">
        <h1 className="hidden text-3xl font-bold print:hidden lg:block">ใบยืนยันการจอง</h1>
        <div id="slip" className="overflow-hidden rounded-2xl border border-line bg-white">
          <div className="bg-brand px-5 py-4 text-xl font-bold text-white">{SLIP_TITLE}</div>
          <dl className="divide-y divide-line px-5">
            {slipRows(b).map((r) => (
              <div key={r.label} className="grid grid-cols-[8.5rem_1fr] gap-3 py-2.5">
                <dt className="text-muted">{r.label}</dt>
                <dd className="whitespace-pre-line break-words font-bold">{r.value}</dd>
              </div>
            ))}
            {showPhoto && photoUrl && (
              <div className="grid grid-cols-[8.5rem_1fr] gap-3 py-2.5">
                <dt className="text-muted">พนักงานขับรถ</dt>
                <dd><img src={photoUrl} alt="พนักงานขับรถ" className="h-32 w-32 rounded-xl object-cover" /></dd>
              </div>
            )}
          </dl>
          <p className="px-5 pb-4 pt-2 text-sm text-muted">{slipFooter(b)}<br />เอกสารนี้ออกโดยระบบจองรถขนส่งสินค้า</p>
        </div>

        <div className="space-y-3 print:hidden">
          {path && (
            <label className="flex items-center gap-2 text-slate-700">
              <input type="checkbox" checked={showPhoto} onChange={(e) => setShowPhoto(e.target.checked)} className="h-5 w-5" />
              แสดงรูปพนักงานขับรถในใบยืนยัน
            </label>
          )}
          <ErrorBox msg={err} />
          <div className="grid grid-cols-2 gap-3">
            <button type="button" onClick={save} disabled={busy} className="flex items-center justify-center gap-2 rounded-xl bg-brand py-3 font-semibold text-white disabled:opacity-50">
              <Download size={18} />{busy ? 'กำลังสร้าง…' : 'บันทึก/แชร์รูป'}
            </button>
            <button type="button" onClick={() => window.print()} className="flex items-center justify-center gap-2 rounded-xl border border-brand bg-white py-3 font-semibold text-brand">
              <Printer size={18} />พิมพ์ / PDF
            </button>
          </div>
          <p className="text-sm text-muted">เลือก "บันทึกเป็น PDF" ในหน้าต่างพิมพ์เพื่อได้ไฟล์ PDF · บนมือถือ "บันทึก/แชร์รูป" ส่งต่อผ่าน LINE ได้ทันที</p>
        </div>
      </div>
    </div>
  )
}
