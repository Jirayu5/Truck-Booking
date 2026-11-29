import { BarChart3, Table2 } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import MobileBar from '../components/MobileBar'
import { ErrorBox, StatusBadge } from '../components/ui'
import { useAuth } from '../lib/auth'
import { supabase } from '../lib/supabase'
import { VEHICLE_LABEL, VEHICLE_SIZE, type Status } from '../lib/types'

interface Day { d: string; total: number; approved: number; rejected: number; pending: number; cancelled: number }
interface Summary { daily: Day[]; vehicle: { '4_wheel': number; '6_wheel': number }; avg_decision_minutes: number | null }

const RANGES = [{ days: 7, label: '7 วัน' }, { days: 30, label: '30 วัน' }, { days: 90, label: '90 วัน' }]
const STATUSES: Status[] = ['approved', 'rejected', 'pending', 'cancelled']

const bkkToday = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Bangkok' })
const addDays = (iso: string, n: number) => {
  const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10)
}
const dayLabel = (iso: string) => new Date(iso + 'T00:00:00').toLocaleDateString('th-TH', { day: 'numeric', month: 'short' })
const fmtMinutes = (m: number | null) => {
  if (m === null || m === undefined) return '–'
  if (m < 60) return `${m} นาที`
  const h = Math.floor(m / 60), r = m % 60
  return r ? `${h} ชม. ${r} นาที` : `${h} ชม.`
}
const niceMax = (v: number) => {
  if (v <= 4) return 4
  const p = Math.pow(10, Math.floor(Math.log10(v))), f = v / p
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * p
}

function Tile({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-2xl border border-line bg-white p-4">
      <div className="text-sm text-muted">{label}</div>
      <div className="mt-1 text-3xl font-bold text-slate-900">{value}</div>
      {sub && <div className="mt-0.5 text-sm text-muted">{sub}</div>}
    </div>
  )
}

function Bar({ value, max }: { value: number; max: number }) {
  return (
    <div className="h-2 flex-1 rounded-full bg-slate-200/70">
      <div className="h-2 rounded-full bg-brand" style={{ width: `${max ? Math.max(value ? 3 : 0, (value / max) * 100) : 0}%` }} />
    </div>
  )
}

// กราฟแท่งจำนวนคำขอต่อวัน: ซีรีส์เดียว สีเดียว มี tooltip ตอน hover/แตะ
function DailyChart({ days }: { days: Day[] }) {
  const [hover, setHover] = useState<number | null>(null)
  const W = 640, H = 230, L = 34, R = 8, T = 10, B = 28
  const max = niceMax(Math.max(0, ...days.map((d) => d.total)))
  const cw = (W - L - R) / Math.max(days.length, 1)
  const bw = Math.max(2, Math.min(28, cw - 3))
  const y = (v: number) => T + (H - T - B) * (1 - v / max)
  const step = Math.ceil(days.length / 7)
  const ticks = [0, max / 2, max].filter((t, i, a) => a.indexOf(t) === i)
  const h = hover !== null ? days[hover] : null
  return (
    <div className="relative pt-12">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="กราฟแท่งจำนวนคำขอต่อวัน" onMouseLeave={() => setHover(null)}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={L} x2={W - R} y1={y(t)} y2={y(t)} className="stroke-slate-200" />
            <text x={L - 6} y={y(t) + 4} textAnchor="end" className="fill-slate-500" fontSize="11">{Number.isInteger(t) ? t : t.toFixed(1)}</text>
          </g>
        ))}
        {days.map((d, i) => {
          const x = L + i * cw + (cw - bw) / 2
          const top = y(d.total), base = y(0)
          return (
            <g key={d.d}>
              {d.total > 0 && <path d={`M${x},${base} V${top + 4} Q${x},${top} ${x + 4},${top} H${x + bw - 4} Q${x + bw},${top} ${x + bw},${top + 4} V${base} Z`}
                className={hover === i ? 'fill-brand-dark' : 'fill-brand'} />}
              {i % step === 0 && <text x={x + bw / 2} y={H - 8} textAnchor="middle" className="fill-slate-500" fontSize="11">{dayLabel(d.d)}</text>}
              <rect x={L + i * cw} y={T} width={cw} height={H - T - B} fill="transparent"
                onMouseEnter={() => setHover(i)} onClick={() => setHover(i)} onTouchStart={() => setHover(i)} />
            </g>
          )
        })}
        <line x1={L} x2={W - R} y1={y(0)} y2={y(0)} className="stroke-slate-300" />
      </svg>
      {h && hover !== null && (
        <div className="pointer-events-none absolute top-0 z-10 rounded-xl border border-line bg-white px-3 py-2 text-sm shadow-lg"
          style={{ left: `${Math.min(Math.max(((L + hover * cw + cw / 2) / W) * 100, 14), 86)}%`, transform: 'translateX(-50%)' }}>
          <div className="font-bold">{dayLabel(h.d)} · {h.total} คำขอ</div>
          <div className="text-muted">อนุมัติ {h.approved} · ปฏิเสธ {h.rejected} · รอ {h.pending} · ยกเลิก {h.cancelled}</div>
        </div>
      )}
    </div>
  )
}

export default function Dashboard() {
  const { profile } = useAuth()
  const [n, setN] = useState(30)
  const [data, setData] = useState<Summary | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [table, setTable] = useState(false)

  const load = useCallback(async () => {
    setErr(null); setData(null)
    const to = bkkToday()
    const { data, error } = await supabase.rpc('dashboard_summary', { p_from: addDays(to, -(n - 1)), p_to: to })
    if (error) return setErr(error.message)
    setData(data as Summary)
  }, [n])
  useEffect(() => { load() }, [load])

  const sum = useMemo(() => {
    const s = { total: 0, approved: 0, rejected: 0, pending: 0, cancelled: 0 }
    for (const d of data?.daily ?? []) { s.total += d.total; s.approved += d.approved; s.rejected += d.rejected; s.pending += d.pending; s.cancelled += d.cancelled }
    return s
  }, [data])
  const decided = sum.approved + sum.rejected
  const rate = decided ? Math.round((sum.approved / decided) * 100) : null
  const v4 = data?.vehicle['4_wheel'] ?? 0, v6 = data?.vehicle['6_wheel'] ?? 0

  return (
    <div>
      <MobileBar title="สรุปภาพรวม" subtitle={profile?.full_name} />
      <div className="mx-auto max-w-3xl space-y-4 p-4 lg:p-8">
        <h1 className="hidden text-3xl font-bold lg:block">สรุปภาพรวม</h1>
        <div className="flex items-center gap-2">
          {RANGES.map((r) => (
            <button key={r.days} type="button" onClick={() => setN(r.days)} aria-pressed={n === r.days}
              className={`rounded-full border px-4 py-1.5 text-sm font-semibold ${n === r.days ? 'border-brand bg-brand-soft text-brand-dark' : 'border-line bg-white text-slate-700'}`}>
              {r.label}
            </button>
          ))}
          <span className="ml-auto text-xs text-muted">นับตามวันที่ส่งสินค้า</span>
        </div>
        <ErrorBox msg={err} />
        {!data && !err && <p className="py-12 text-center text-muted">กำลังโหลด…</p>}
        {data && (
          <>
            <div className="grid grid-cols-2 gap-3">
              <Tile label="คำขอทั้งหมด" value={String(sum.total)} sub={`ใน ${n} วันล่าสุด`} />
              <Tile label="อัตราอนุมัติ" value={rate === null ? '–' : `${rate}%`} sub={`อนุมัติ ${sum.approved} · ปฏิเสธ ${sum.rejected}`} />
              <Tile label="รอยืนยันอยู่" value={String(sum.pending)} />
              <Tile label="ตอบกลับเฉลี่ย" value={fmtMinutes(data.avg_decision_minutes)} sub="จากส่งคำขอถึงมีผล" />
            </div>

            <section className="rounded-2xl border border-line bg-white p-4">
              <div className="mb-2 flex items-center">
                <h2 className="font-bold">จำนวนคำขอต่อวัน</h2>
                <button type="button" onClick={() => setTable((t) => !t)} className="ml-auto flex items-center gap-1.5 text-sm font-medium text-brand underline">
                  {table ? <><BarChart3 size={16} />ดูเป็นกราฟ</> : <><Table2 size={16} />ดูเป็นตาราง</>}
                </button>
              </div>
              {table ? (
                <div className="max-h-80 overflow-auto">
                  <table className="w-full text-sm">
                    <thead className="sticky top-0 bg-white text-left text-muted"><tr><th className="py-1">วันที่</th><th>ทั้งหมด</th><th>อนุมัติ</th><th>ปฏิเสธ</th><th>รอ</th><th>ยกเลิก</th></tr></thead>
                    <tbody>{[...data.daily].reverse().map((d) => (
                      <tr key={d.d} className="border-t border-line"><td className="py-1">{dayLabel(d.d)}</td><td>{d.total}</td><td>{d.approved}</td><td>{d.rejected}</td><td>{d.pending}</td><td>{d.cancelled}</td></tr>
                    ))}</tbody>
                  </table>
                </div>
              ) : sum.total === 0 ? <p className="py-10 text-center text-muted">ยังไม่มีคำขอในช่วงนี้</p> : <DailyChart days={data.daily} />}
            </section>

            <section className="rounded-2xl border border-line bg-white p-4">
              <h2 className="mb-3 font-bold">สถานะคำขอ</h2>
              <div className="space-y-2.5">
                {STATUSES.map((s) => (
                  <div key={s} className="flex items-center gap-3">
                    <span className="w-28 shrink-0"><StatusBadge status={s} /></span>
                    <Bar value={sum[s]} max={sum.total} />
                    <span className="w-8 text-right font-semibold tabular-nums">{sum[s]}</span>
                  </div>
                ))}
              </div>
            </section>

            <section className="rounded-2xl border border-line bg-white p-4">
              <h2 className="mb-3 font-bold">ประเภทรถที่อนุมัติ</h2>
              <div className="space-y-2.5">
                {([['4_wheel', v4], ['6_wheel', v6]] as const).map(([k, v]) => (
                  <div key={k} className="flex items-center gap-3">
                    <span className="w-28 shrink-0 font-medium">{VEHICLE_LABEL[k]}<span className="block text-xs font-normal text-muted">{VEHICLE_SIZE[k]}</span></span>
                    <Bar value={v} max={Math.max(v4, v6)} />
                    <span className="w-8 text-right font-semibold tabular-nums">{v}</span>
                  </div>
                ))}
              </div>
            </section>
          </>
        )}
      </div>
    </div>
  )
}
