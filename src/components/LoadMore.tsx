import { useBookings } from '../lib/bookings'
import { hasFilter } from '../lib/filter'

// แสดงเมื่อมีรายการเก่ากว่าที่โหลดมา (โหลดทีละ 500 รายการ ล่าสุดก่อน)
export default function LoadMore() {
  const { rows, total, loadMore, loadingMore, filter } = useBookings()
  if (!rows || total <= rows.length) return null
  return (
    <div className="rounded-xl border border-line bg-white px-4 py-3 text-sm">
      <div className="text-slate-700">
        โหลดแล้ว {rows.length} จาก {total} รายการ (ล่าสุดก่อน)
        {hasFilter(filter) && ' · ผลค้นหา/กรองนับเฉพาะรายการที่โหลดแล้ว'}
      </div>
      <button type="button" onClick={loadMore} disabled={loadingMore} className="mt-1.5 font-semibold text-brand underline disabled:opacity-50">
        {loadingMore ? 'กำลังโหลด…' : 'โหลดรายการเก่าเพิ่ม'}
      </button>
    </div>
  )
}
