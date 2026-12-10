import { ChevronLeft, ChevronRight, MapPin, Truck, User } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import MobileBar from '../components/MobileBar'
import { DriverPhoto } from '../components/shared'
import { DateField, ErrorBox, StatusBadge } from '../components/ui'
import { useAuth } from '../lib/auth'
import { fmtDateShort, fmtTime, provinceOf } from '../lib/format'
import { supabase } from '../lib/supabase'
import { VEHICLE_LABEL, confirmationOf, type Booking } from '../lib/types'

const bkkToday = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Bangkok' })
const addDays = (iso: string, n: number) => {
  const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10)
}
const weekday = (iso: string) => new Date(iso + 'T00:00:00').toLocaleDateString('th-TH', { weekday: 'short' })
const dayNum = (iso: string) => new Date(iso + 'T00:00:00').getDate()
const longDate = (iso: string) => new Date(iso + 'T00:00:00').toLocaleDateString('th-TH', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
const SELECT = '*, confirmations(*), booking_files(*), creator:profiles!created_by(full_name)'

// ตารางรถรายวันสำหรับแผนกจัดส่ง: คำขอที่อนุมัติ/รอยืนยัน ของวันที่เลือก เรียงตามเวลารถออก
export default function Schedule() {
  const { profile } = useAuth()
  const today = bkkToday()
  const [day, setDay] = useState(today)
  const [rows, setRows] = useState<Booking[] | null>(null)
  const [week, setWeek] = useState<Record<string, number>>({})
  const [err, setErr] = useState<string | null>(null)

  // แถบ 7 วัน เริ่มจากวันที่เลือกถอยไป 1 วัน
  const strip = useMemo(() => Array.from({ length: 7 }, (_, i) => addDays(day, i - 1)), [day])

  const load = useCallback(async () => {
    const [a, b] = await Promise.all([
      supabase.from('bookings').select(SELECT).eq('delivery_date', day).in('status', ['approved', 'pending']).order('depart_time'),
      supabase.from('bookings').select('delivery_date').gte('delivery_date', strip[0]).lte('delivery_date', strip[6]).in('status', ['approved', 'pending']).limit(1000),
    ])
    if (a.error || b.error) { setErr((a.error ?? b.error)!.message); return }
    setErr(null)
    setRows(a.data as unknown as Booking[])
    const c: Record<string, number> = {}
    for (const r of (b.data ?? []) as { delivery_date: string }[]) c[r.delivery_date] = (c[r.delivery_date] ?? 0) + 1
    setWeek(c)
  }, [day, strip])

  useEffect(() => {
    setRows(null)
    load()
    const ch = supabase.channel('schedule-' + day)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'bookings' }, load)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'confirmations' }, load)
      .subscribe()
    return () => { supabase.removeChannel(ch) }
  }, [load, day])

  const approved = (rows ?? []).filter((r) => r.status === 'approved')
  const pending = (rows ?? []).filter((r) => r.status === 'pending')
  const v4 = approved.filter((r) => confirmationOf(r)?.vehicle_type === '4_wheel').length
  const v6 = approved.filter((r) => confirmationOf(r)?.vehicle_type === '6_wheel').length

  const chip = (label: string, d: string) => (
    <button key={label} type="button" onClick={() => setDay(d)} aria-pressed={day === d}
      className={`rounded-full border px-4 py-1.5 text-sm font-semibold ${day === d ? 'border-brand bg-brand-soft text-brand-dark' : 'border-line bg-white text-slate-700'}`}>{label}</button>
  )

  return (
    <div>
      <MobileBar title="ตารางรถรายวัน" subtitle={profile?.full_name} />
      <div className="mx-auto max-w-3xl space-y-4 p-4 lg:p-8">
        <h1 className="hidden text-3xl font-bold lg:block">ตารางรถรายวัน</h1>

        <div className="flex flex-wrap items-center gap-2">
          {chip('วันนี้', today)}{chip('พรุ่งนี้', addDays(today, 1))}
          <div className="ml-auto flex items-center gap-1">
            <button type="button" aria-label="วันก่อนหน้า" onClick={() => setDay(addDays(day, -1))} className="rounded-lg border border-line bg-white p-2"><ChevronLeft size={18} /></button>
            <div className="w-56"><DateField value={day} onChange={(v) => v && setDay(v)} /></div>
            <button type="button" aria-label="วันถัดไป" onClick={() => setDay(addDays(day, 1))} className="rounded-lg border border-line bg-white p-2"><ChevronRight size={18} /></button>
          </div>
        </div>

        <div className="grid grid-cols-7 gap-1.5" role="group" aria-label="เลือกวัน">
          {strip.map((d) => (
            <button key={d} type="button" onClick={() => setDay(d)} aria-pressed={d === day}
              className={`rounded-xl border px-1 py-2 text-center ${d === day ? 'border-brand bg-brand text-white' : 'border-line bg-white'}`}>
              <div className={`text-xs ${d === day ? 'text-white/80' : 'text-muted'}`}>{weekday(d)}</div>
              <div className="text-lg font-bold leading-tight">{dayNum(d)}</div>
              <div className={`text-xs ${d === day ? 'text-white/90' : week[d] ? 'font-semibold text-brand' : 'text-slate-400'}`}>{week[d] ? `${week[d]} รายการ` : '–'}</div>
            </button>
          ))}
        </div>

        <div>
          <h2 className="text-xl font-bold">{longDate(day)}</h2>
          {rows && (
            <p className="mt-0.5 text-muted">
              อนุมัติแล้ว {approved.length} คัน{approved.length > 0 && ` (4 ล้อ ${v4} · 6 ล้อ ${v6})`}
              {pending.length > 0 && ` · รอยืนยัน ${pending.length}`}
            </p>
          )}
        </div>

        <ErrorBox msg={err} />
        {rows === null && !err && <p className="py-8 text-center text-muted">กำลังโหลด…</p>}
        {rows && rows.length === 0 && <p className="py-12 text-center text-muted">ไม่มีรถออกในวันนี้</p>}
        <div className="space-y-3">
          {rows?.map((r) => {
            const c = confirmationOf(r)
            return (
              <Link key={r.id} to={`/bookings/${r.id}?s=${r.status}`} className="flex gap-3 rounded-2xl border border-line bg-white p-4">
                <div className="w-14 shrink-0 text-center">
                  <div className="text-xl font-bold leading-tight">{fmtTime(r.depart_time)}</div>
                  <div className="text-xs text-muted">รถออก</div>
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-start justify-between gap-2">
                    <div className="truncate text-lg font-bold">{r.customer_name}</div>
                    <StatusBadge status={r.status} />
                  </div>
                  <div className="mt-1 flex items-center gap-2 text-muted"><MapPin size={16} className="shrink-0" /><span className="truncate">{provinceOf(r.destination)}</span></div>
                  {r.status === 'approved' && c && (
                    <div className="mt-1 flex items-center gap-2 text-slate-700">
                      <Truck size={16} className="shrink-0" />
                      {c.vehicle_type ? VEHICLE_LABEL[c.vehicle_type] : '-'} · ถึงโรงงาน {fmtTime(c.factory_arrival_time)}
                    </div>
                  )}
                  {r.status === 'approved' && c?.driver_name && <div className="mt-1 flex items-center gap-2 text-slate-700"><User size={16} className="shrink-0" />{c.driver_name}</div>}
                  <div className="mt-1 text-xs text-muted">ส่งโดย {r.creator?.full_name || '-'} · วันที่ส่ง {fmtDateShort(r.delivery_date)}</div>
                </div>
                {r.status === 'approved' && c?.driver_photo_path && <DriverPhoto path={c.driver_photo_path} size={56} />}
              </Link>
            )
          })}
        </div>
      </div>
    </div>
  )
}
