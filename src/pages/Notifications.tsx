import { Bell } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import MobileBar from '../components/MobileBar'
import PushBanner from '../components/PushToggle'
import { useAuth } from '../lib/auth'
import { usePush } from '../lib/hooks'
import { fmtStamp } from '../lib/format'
import { supabase } from '../lib/supabase'
import type { AppNotification } from '../lib/types'

export default function Notifications() {
  const { profile } = useAuth()
  const push = usePush()
  const [rows, setRows] = useState<AppNotification[] | null>(null)

  const load = useCallback(async () => {
    const { data } = await supabase.from('notifications').select('*').order('created_at', { ascending: false }).limit(100)
    setRows((data ?? []) as AppNotification[])
  }, [])

  useEffect(() => {
    load()
    if (!profile) return
    const ch = supabase.channel('notif-page-' + profile.id)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'notifications', filter: `user_id=eq.${profile.id}` }, load)
      .subscribe()
    return () => { supabase.removeChannel(ch) }
  }, [load, profile])

  const markAll = async () => {
    await supabase.from('notifications').update({ read_at: new Date().toISOString() }).is('read_at', null)
    load()
  }
  const markOne = (id: number) => supabase.from('notifications').update({ read_at: new Date().toISOString() }).eq('id', id).then(() => {})

  return (
    <div>
      <MobileBar title="การแจ้งเตือน" subtitle={profile?.full_name} back="/account" right={<span />} />
      <div className="mx-auto max-w-2xl space-y-3 p-4 lg:p-8">
        <div className="hidden items-center justify-between lg:flex">
          <h1 className="text-3xl font-bold">การแจ้งเตือน</h1>
        </div>
        <div className="flex justify-end">
          {rows?.some((r) => !r.read_at) && <button onClick={markAll} className="text-sm font-medium text-brand underline">อ่านทั้งหมดแล้ว</button>}
        </div>
        {push.state === 'off' && (
          <div className="flex items-center gap-3 rounded-2xl border border-amber/60 bg-amber/15 p-4">
            <Bell size={22} className="shrink-0 text-navy" />
            <div className="min-w-0 flex-1 text-sm text-slate-800">
              <p>ยังไม่ได้เปิดการแจ้งเตือนบนเครื่องนี้ จะไม่เห็นคำขอใหม่ทันที</p>
              {push.err && <p className="mt-1 break-words font-medium text-bad">เปิดไม่สำเร็จ: {push.err}</p>}
            </div>
            <button onClick={push.enable} disabled={push.busy} className="shrink-0 rounded-xl bg-navy px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">เปิดเลย</button>
          </div>
        )}
        <PushBanner />
        {rows?.length === 0 && <p className="py-12 text-center text-muted">ยังไม่มีการแจ้งเตือน</p>}
        {rows?.map((n) => {
          const body = (
            <div className={`rounded-2xl border p-4 ${n.read_at ? 'border-line bg-white' : 'border-brand/40 bg-brand-soft/60'}`}>
              <div className="font-bold">{n.title}</div>
              <div className="text-slate-700">{n.body}</div>
              <div className="mt-1 text-sm text-muted">{fmtStamp(n.created_at)}</div>
            </div>
          )
          return n.booking_id
            ? <Link key={n.id} to={`/bookings/${n.booking_id}`} onClick={() => markOne(n.id)} className="block">{body}</Link>
            : <div key={n.id}>{body}</div>
        })}
      </div>
    </div>
  )
}