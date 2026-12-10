// Supabase Edge Function: เก็บกวาดข้อมูลตามนโยบาย (เรียกวันละครั้งจาก pg_cron)
//  1) ลบรูปพนักงานขับรถที่เกิน 30 วันหลังวันส่งสินค้า (เก็บชื่อไว้)
//  2) ลบคำขอที่วันส่งสินค้าเก่าเกิน 1 ปี พร้อมไฟล์แนบและรูปใน Storage
// เรียกวันละครั้งจาก pg_cron (ดู supabase/patch-driver-photo-cron.sql) ลบไฟล์จริงใน Storage ผ่าน API
// (การลบด้วย SQL ตรงๆ จะทิ้งไฟล์ค้างในที่เก็บและยังนับพื้นที่)
import { createClient } from 'npm:@supabase/supabase-js@2'

const KEEP_DAYS = 30
const REQUEST_KEEP_DAYS = 365
const BUCKET = 'attachments'

const supabase = createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, // ฝั่งเซิร์ฟเวอร์เท่านั้น
)

// วันที่ตามเวลาไทย (UTC+7) ย้อนหลัง KEEP_DAYS วัน รูปแบบ YYYY-MM-DD
function cutoffDate(days = KEEP_DAYS): string {
  const d = new Date(Date.now() + 7 * 3600_000 - days * 86400_000)
  return d.toISOString().slice(0, 10)
}

Deno.serve(async (req) => {
  // ตรวจรหัสลับ กันคนนอกเรียกฟังก์ชันตรงๆ
  const secret = Deno.env.get('CRON_SECRET')
  if (!secret || req.headers.get('x-cron-secret') !== secret) {
    return new Response('unauthorized', { status: 401 })
  }

  const cutoff = cutoffDate()
  let deleted = 0
  let failed = 0

  // ทำเป็นชุดละ 100 จนหมด (จำกัดรอบเพื่อกันลูปไม่จบ)
  for (let round = 0; round < 20; round++) {
    const { data, error } = await supabase
      .from('confirmations')
      .select('id, driver_photo_path, bookings!inner(delivery_date)')
      .not('driver_photo_path', 'is', null)
      .lt('bookings.delivery_date', cutoff)
      .limit(100)
    if (error) {
      console.error('select failed:', error.message)
      return new Response(error.message, { status: 500 })
    }
    if (!data?.length) break

    const paths = data.map((r) => r.driver_photo_path as string)
    const { error: rmErr } = await supabase.storage.from(BUCKET).remove(paths)
    if (rmErr) {
      // ลบไฟล์ไม่สำเร็จ → ไม่แตะฐานข้อมูล ปล่อยให้รอบหน้าลองใหม่
      console.error('storage remove failed:', rmErr.message)
      failed += paths.length
      break
    }

    const { error: upErr } = await supabase
      .from('confirmations')
      .update({ driver_photo_path: null, driver_photo_deleted_at: new Date().toISOString() })
      .in('id', data.map((r) => r.id))
    if (upErr) {
      console.error('update failed:', upErr.message)
      failed += paths.length
      break
    }
    deleted += paths.length
  }

  // ---- 2) ลบคำขอเก่าเกิน 1 ปี (ไฟล์ใน Storage ก่อน แล้วค่อยลบแถวในฐานข้อมูล) ----
  const oldCutoff = cutoffDate(REQUEST_KEEP_DAYS)
  let purgedBookings = 0
  for (let round = 0; round < 20; round++) {
    const { data, error } = await supabase
      .from('bookings')
      .select('id, booking_files(file_path), confirmations(driver_photo_path)')
      .lt('delivery_date', oldCutoff)
      .limit(50)
    if (error) { console.error('purge select failed:', error.message); failed++; break }
    if (!data?.length) break

    const paths: string[] = []
    for (const b of data as Array<{ booking_files: { file_path: string }[] | null; confirmations: { driver_photo_path: string | null }[] | { driver_photo_path: string | null } | null }>) {
      for (const f of b.booking_files ?? []) if (f.file_path) paths.push(f.file_path)
      const cs = Array.isArray(b.confirmations) ? b.confirmations : b.confirmations ? [b.confirmations] : []
      for (const c of cs) if (c.driver_photo_path) paths.push(c.driver_photo_path)
    }
    if (paths.length) {
      const { error: rmErr } = await supabase.storage.from(BUCKET).remove(paths)
      if (rmErr) { console.error('purge storage remove failed:', rmErr.message); failed += paths.length; break }
    }
    const { error: delErr } = await supabase.from('bookings').delete().in('id', data.map((b) => b.id))
    if (delErr) { console.error('purge delete failed:', delErr.message); failed += data.length; break }
    purgedBookings += data.length
  }

  console.log(`cleanup done: photos=${deleted} purgedBookings=${purgedBookings} failed=${failed} cutoff=${cutoff} oldCutoff=${oldCutoff}`)
  return new Response(JSON.stringify({ deleted, purgedBookings, failed, cutoff, oldCutoff }), { headers: { 'content-type': 'application/json' } })
})
