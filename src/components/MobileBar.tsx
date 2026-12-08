import { Bell, ChevronLeft } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import { useUnread, usePush } from '../lib/hooks'
import { Logo } from './ui'

// แถบหัวบนมือถือ (ซ่อนบนเดสก์ท็อป)
export default function MobileBar({ title, subtitle, back, right, logo = true }: {
  title: string; subtitle?: string; back?: string; right?: ReactNode; logo?: boolean
}) {
  const { profile } = useAuth()
  const unread = useUnread(profile?.id)
  const push = usePush()
  return (
    <header className="sticky top-0 z-20 flex items-center gap-3 bg-navy px-4 py-3 text-white lg:hidden" style={{ paddingTop: 'max(0.75rem, env(safe-area-inset-top))' }}>
      {back ? (
        <Link to={back} aria-label="กลับ" className="-ml-1 rounded-lg p-1"><ChevronLeft size={26} /></Link>
      ) : logo ? <Logo size={36} /> : null}
      <div className="min-w-0 flex-1">
        <div className="truncate text-lg font-bold leading-tight">{title}</div>
        {subtitle && <div className="truncate text-sm text-white/70">{subtitle}</div>}
      </div>
      {right ?? (profile?.role !== 'admin' && (
        <Link to="/notifications" className="relative -mr-1 flex h-11 w-11 items-center justify-center rounded-full active:bg-white/10" aria-label="การแจ้งเตือน">
          <Bell size={24} />
          {unread > 0 && <span className="absolute right-0.5 top-0.5 min-w-5 rounded-full bg-amber px-1 text-center text-[11px] font-bold leading-5 text-navy">{unread}</span>}
          {unread === 0 && push.state === 'off' && <span className="absolute right-2 top-2 h-2.5 w-2.5 rounded-full bg-amber" aria-hidden />}
        </Link>
      ))}
    </header>
  )
}
