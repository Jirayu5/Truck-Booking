import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { supabase } from './supabase'
import { EMPTY_FILTER, type ListFilter } from './filter'
import type { Booking, Status } from './types'

interface Ctx {
  rows: Booking[] | null
  error: string | null
  counts: Record<Status | 'all', number>
  reload: () => void
  total: number
  loadMore: () => void
  loadingMore: boolean
  filter: ListFilter
  setFilter: (p: Partial<ListFilter>) => void
  clearFilter: () => void
}
const C = createContext<Ctx>(null!)
export const useBookings = () => useContext(C)

const PAGE = 500
const STATUSES: Status[] = ['pending', 'approved', 'rejected', 'cancelled']
const SELECT = '*, confirmations(*), booking_files(*), creator:profiles!created_by(full_name)'

export function BookingsProvider({ children }: { children: ReactNode }) {
  const [rows, setRows] = useState<Booking[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [filter, setFilterState] = useState<ListFilter>(EMPTY_FILTER)
  const setFilter = useCallback((p: Partial<ListFilter>) => setFilterState((f) => ({ ...f, ...p })), [])
  const clearFilter = useCallback(() => setFilterState(EMPTY_FILTER), [])

  const [limit, setLimit] = useState(PAGE)
  const [loadingMore, setLoadingMore] = useState(false)
  const [serverCounts, setServerCounts] = useState<Record<Status, number> | null>(null)
  const loadMore = useCallback(() => { setLoadingMore(true); setLimit((l) => l + PAGE) }, [])

  const reload = useCallback(async () => {
    // ตัวเลขรวมแต่ละสถานะนับจากเซิร์ฟเวอร์ (ไม่ขึ้นกับจำนวนแถวที่โหลดมา)
    const countQ = STATUSES.map((s) => supabase.from('bookings').select('id', { count: 'exact', head: true }).eq('status', s))
    const [main, ...cs] = await Promise.all([
      supabase.from('bookings').select(SELECT, { count: 'exact' }).order('created_at', { ascending: false }).limit(limit),
      ...countQ,
    ])
    if (main.error) setError(main.error.message)
    else { setRows(main.data as unknown as Booking[]); setError(null) }
    if (cs.every((c) => c.count !== null)) {
      setServerCounts(Object.fromEntries(STATUSES.map((s, i) => [s, cs[i].count as number])) as Record<Status, number>)
    }
    setLoadingMore(false)
  }, [limit])

  useEffect(() => {
    reload()
    // เห็นการเปลี่ยนแปลงทันทีโดยไม่ต้องรีเฟรช
    const ch = supabase.channel('bookings-all')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'bookings' }, reload)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'confirmations' }, reload)
      .subscribe()
    return () => { supabase.removeChannel(ch) }
  }, [reload])

  const counts = useMemo(() => {
    if (serverCounts) return { ...serverCounts, all: STATUSES.reduce((a, s) => a + serverCounts[s], 0) }
    const c = { all: 0, pending: 0, approved: 0, rejected: 0, cancelled: 0 }
    for (const r of rows ?? []) { c.all++; c[r.status]++ }
    return c
  }, [rows, serverCounts])

  return <C.Provider value={{ rows, error, counts, reload, total: counts.all, loadMore, loadingMore, filter, setFilter, clearFilter }}>{children}</C.Provider>
}
