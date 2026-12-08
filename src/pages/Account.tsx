import { Bell, ChevronRight, KeyRound, LogOut, ShieldCheck, User, Users } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import MobileBar from '../components/MobileBar'
import { DEPT_LABEL, useAuth } from '../lib/auth'
import { usePush, useUnread } from '../lib/hooks'

function Row({ to, icon, label, hint, badge }: { to: string; icon: ReactNode; label: string; hint?: string; badge?: number }) {
  return (
    <Link to={to} className="flex min-h-14 items-center gap-3 px-4 py-3 active:bg-slate-100">
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand-soft text-brand">{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block font-medium">{label}</span>
        {hint && <span className="block text-sm text-muted">{hint}</span>}
      </span>
      {!!badge && <span className="flex h-6 min-w-6 items-center justify-center rounded-full bg-amber px-1.5 text-sm font-bold text-navy">{badge}</span>}
      <ChevronRight size={20} className="shrink-0 text-slate-400" />
    </Link>
  )
}

// หน้า "บัญชี" (เมนูล่างบนมือถือ): ข้อมูลผู้ใช้ + เมนูรอง + ออกจากระบบ
export default function Account() {
  const { profile, signOut } = useAuth()
  const unread = useUnread(profile?.id)
  const push = usePush()
  const isAdmin = profile?.role === 'admin'
  return (
    <div>
      <MobileBar title="บัญชี" />
      <div className="mx-auto max-w-xl space-y-4 p-4 lg:p-8">
        <h1 className="hidden text-3xl font-bold lg:block">บัญชี</h1>
        <div className="flex items-center gap-4 rounded-2xl border border-line bg-white p-4">
          <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-navy text-white"><User size={26} /></span>
          <div className="min-w-0">
            <div className="truncate text-lg font-bold">{profile?.full_name || 'ผู้ใช้'}</div>
            <div className="text-sm text-muted">{profile ? DEPT_LABEL[profile.role] : ''}</div>
          </div>
        </div>
        <div className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-white">
          {!isAdmin && (
            <Row to="/notifications" icon={<Bell size={18} />} label="การแจ้งเตือน" badge={unread}
              hint={push.state === 'on' ? 'เปิดรับแจ้งเตือนบนเครื่องนี้แล้ว' : push.state === 'off' ? 'ยังไม่ได้เปิดบนเครื่องนี้' : undefined} />
          )}
          {isAdmin && <Row to="/users" icon={<Users size={18} />} label="จัดการผู้ใช้" hint="ดูและจัดการบัญชีทั้งสองแผนก" />}
          <Row to="/password" icon={<KeyRound size={18} />} label="เปลี่ยนรหัสผ่าน" />
          <Row to="/privacy" icon={<ShieldCheck size={18} />} label="ประกาศความเป็นส่วนตัว" />
        </div>
        <button onClick={signOut}
          className="flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl border border-bad/40 bg-white py-3 font-semibold text-bad">
          <LogOut size={18} />ออกจากระบบ
        </button>
      </div>
    </div>
  )
}
