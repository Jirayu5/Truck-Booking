import { Search, ShieldCheck, Trash2, UserCheck, UserX } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import MobileBar from '../components/MobileBar'
import { ErrorBox, inputCls } from '../components/ui'
import { DEPT_LABEL, useAuth } from '../lib/auth'
import { fmtStamp } from '../lib/format'
import { supabase } from '../lib/supabase'
import type { Role } from '../lib/types'

interface UserRow {
  id: string; full_name: string; email: string; role: Role
  is_admin: boolean; active: boolean; created_at: string; last_sign_in_at: string | null
}
type Patch = { p_role?: Role; p_active?: boolean }
type Action = Patch | 'transfer' | 'delete'

export default function Users() {
  const { profile } = useAuth()
  const [rows, setRows] = useState<UserRow[] | null>(null)
  const [q, setQ] = useState('')
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc('admin_list_users')
    if (error) { setErr(error.message); setRows([]); return }
    setRows((data ?? []) as UserRow[])
  }, [])
  useEffect(() => { load() }, [load])

  async function update(u: UserRow, patch: Action, confirmMsg?: string) {
    if (confirmMsg && !window.confirm(confirmMsg)) return
    setErr(null); setBusy(u.id)
    const { error } = patch === 'transfer'
      ? await supabase.rpc('admin_transfer_admin', { p_to: u.id })
      : patch === 'delete'
        ? await supabase.rpc('admin_delete_user', { p_user: u.id })
        : await supabase.rpc('admin_update_user', { p_user: u.id, ...patch })
    setBusy(null)
    if (error) return setErr(error.message)
    if (patch === 'transfer') { window.location.reload(); return }
    load()
  }

  const shown = useMemo(() => {
    const t = q.trim().toLowerCase()
    return (rows ?? []).filter((u) => !t || u.full_name.toLowerCase().includes(t) || u.email.toLowerCase().includes(t))
  }, [rows, q])

  return (
    <div>
      <MobileBar title="จัดการผู้ใช้" subtitle={profile?.full_name} back="/account" />
      <div className="mx-auto max-w-3xl space-y-4 p-4 lg:p-8">
        <h1 className="hidden text-3xl font-bold lg:block">จัดการผู้ใช้ · ทั้งสองแผนก</h1>
        <div className="relative">
          <Search size={18} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
          <input className={`${inputCls} pl-10`} placeholder="ค้นหาชื่อหรืออีเมล" maxLength={100} aria-label="ค้นหาผู้ใช้" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <ErrorBox msg={err} />
        {rows === null && <p className="py-8 text-center text-muted">กำลังโหลด…</p>}
        {rows && shown.length === 0 && !err && <p className="py-8 text-center text-muted">ไม่พบผู้ใช้</p>}
        {rows && <p className="text-sm text-muted">ทั้งหมด {rows.length} คน · ใช้งานอยู่ {rows.filter((u) => u.active).length} คน</p>}
        {shown.map((u) => {
          const me = u.id === profile?.id
          const other: Role = u.role === 'sales' ? 'dispatch' : 'sales'
          const isAdminRow = u.role === 'admin'
          const off = busy === u.id
          return (
            <div key={u.id} className={`rounded-2xl border p-4 ${u.active ? 'border-line bg-white' : 'border-slate-300 bg-slate-100'}`}>
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-bold">{u.full_name || '(ไม่มีชื่อ)'}</span>
                {!isAdminRow && <span className="rounded-md bg-brand-soft px-2 py-0.5 text-xs font-semibold text-brand">{DEPT_LABEL[u.role]}</span>}
                {u.is_admin && <span className="inline-flex items-center gap-1 rounded-md bg-amber/30 px-2 py-0.5 text-xs font-semibold text-navy"><ShieldCheck size={13} />ผู้ดูแลระบบ</span>}
                {!u.active && <span className="rounded-md bg-slate-300 px-2 py-0.5 text-xs font-semibold text-slate-700">ปิดใช้งาน</span>}
                {me && <span className="text-xs text-muted">(คุณ)</span>}
              </div>
              <div className="break-all text-sm text-slate-700">{u.email}</div>
              <div className="text-sm text-muted">
                สมัคร {fmtStamp(u.created_at)} · เข้าใช้ล่าสุด {u.last_sign_in_at ? fmtStamp(u.last_sign_in_at) : 'ยังไม่เคย'}
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                {!me && !isAdminRow && (
                  <button disabled={off} className="min-h-11 rounded-lg border border-line bg-white px-3 py-2 text-sm font-medium disabled:opacity-50"
                    onClick={() => update(u, { p_role: other }, `ย้าย ${u.full_name || u.email} ไป${DEPT_LABEL[other]}? (ต้องกดเปิดแจ้งเตือนบนเครื่องใหม่อีกครั้ง)`)}>
                    ย้ายไป{DEPT_LABEL[other]}
                  </button>
                )}
                {!me && u.active && (
                  <button disabled={off} className="min-h-11 rounded-lg border border-line bg-white px-3 py-2 text-sm font-medium disabled:opacity-50"
                    onClick={() => update(u, 'transfer', `โอนสิทธิ์ผู้ดูแลระบบให้ ${u.full_name || u.email}? คนนี้จะเป็นผู้ดูแลระบบ (ใช้ระบบจองไม่ได้) ส่วนคุณจะกลับไปเป็น${DEPT_LABEL[u.role]}ทันที`)}>
                    โอนสิทธิ์ผู้ดูแลระบบให้คนนี้
                  </button>
                )}
                {!me && (u.active ? (
                  <button disabled={off} className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-bad/50 bg-white px-3 py-2 text-sm font-medium text-bad disabled:opacity-50"
                    onClick={() => update(u, { p_active: false }, `ปิดบัญชี ${u.full_name || u.email}? จะเข้าสู่ระบบไม่ได้ทันที และระบบจะลบบัญชีนี้อัตโนมัติเมื่อครบ 30 วัน (เปิดบัญชีกลับได้ก่อนครบกำหนด) คำขอเดิมยังอยู่`)}>
                    <UserX size={16} />ปิดบัญชี
                  </button>
                ) : (
                  <button disabled={off} className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-okay/50 bg-white px-3 py-2 text-sm font-medium text-okay disabled:opacity-50"
                    onClick={() => update(u, { p_active: true })}>
                    <UserCheck size={16} />เปิดบัญชีอีกครั้ง
                  </button>
                ))}
                {!me && !isAdminRow && !u.active && (
                  <button disabled={off} className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-bad bg-white px-3 py-2 text-sm font-medium text-bad disabled:opacity-50"
                    onClick={() => update(u, 'delete', `ลบบัญชี ${u.full_name || u.email} ถาวร? กู้คืนไม่ได้ (คำขอที่เคยส่งยังอยู่ แต่จะไม่มีชื่อผู้ส่ง)`)}>
                    <Trash2 size={16} />ลบบัญชีทันที
                  </button>
                )}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
