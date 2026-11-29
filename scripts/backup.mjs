// สำรองข้อมูลทั้งระบบลงเครื่องของคุณ (ตาราง → JSON/CSV, ไฟล์แนบและรูปคนขับ → โฟลเดอร์ files/)
// ใช้: SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... node scripts/backup.mjs
// ⚠ service_role key มีสิทธิ์เต็ม ห้ามวางในแชต/คอมมิต/ใส่ในเว็บ — ใช้แค่ในเทอร์มินัลบนเครื่องคุณเอง
// ⚠ โฟลเดอร์ผลลัพธ์ backup-YYYY-MM-DD/ มีข้อมูลส่วนบุคคล เก็บในที่ปลอดภัย (ถูก .gitignore ไว้แล้ว)
import { createClient } from '@supabase/supabase-js'
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'

const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY } = process.env
if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
  console.error('ขาดตัวแปร: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY')
  process.exit(2)
}
const sb = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } })

const BUCKET = 'attachments'
const TABLES = ['profiles', 'bookings', 'booking_files', 'confirmations', 'notifications'] // ไม่รวม push_subscriptions / app_settings (มีรหัสลับ)
const day = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Bangkok' })
const out = `backup-${day}`
await mkdir(join(out, 'files'), { recursive: true })

const save = (name, data) => writeFile(join(out, name), typeof data === 'string' ? data : JSON.stringify(data, null, 2))
const counts = {}

async function dumpTable(t) {
  const rows = []
  for (let from = 0; ; from += 1000) {
    const { data, error } = await sb.from(t).select('*').order('id').range(from, from + 999)
    if (error) throw new Error(`${t}: ${error.message}`)
    rows.push(...data)
    if (data.length < 1000) break
  }
  counts[t] = rows.length
  await save(`${t}.json`, rows)
  return rows
}

const data = {}
for (const t of TABLES) data[t] = await dumpTable(t)

// อีเมลผู้ใช้ (ไม่เอาค่าแฮชรหัสผ่าน)
const users = []
for (let page = 1; ; page++) {
  const { data: d, error } = await sb.auth.admin.listUsers({ page, perPage: 1000 })
  if (error) throw new Error('users: ' + error.message)
  users.push(...d.users.map((u) => ({ id: u.id, email: u.email, created_at: u.created_at, last_sign_in_at: u.last_sign_in_at, banned_until: u.banned_until ?? null })))
  if (d.users.length < 1000) break
}
counts.users = users.length
await save('users.json', users)

// bookings.csv สำหรับเปิดใน Excel (มี BOM เพื่อให้ภาษาไทยไม่เพี้ยน)
const conf = new Map(data.confirmations.map((c) => [c.booking_id, c]))
const name = new Map(data.profiles.map((p) => [p.id, p.full_name]))
const cell = (v) => { const s = v == null ? '' : String(v); return /[",\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s }
const head = ['id', 'วันที่ส่ง', 'เวลาออก', 'ลูกค้า', 'สถานที่ส่ง', 'สถานะ', 'ผู้ส่งคำขอ', 'ประเภทรถ', 'เวลาถึงโรงงาน', 'เหตุผลปฏิเสธ', 'ส่งคำขอเมื่อ']
const lines = [head.join(',')]
for (const b of data.bookings) {
  const c = conf.get(b.id)
  lines.push([b.id, b.delivery_date, b.depart_time, b.customer_name, b.destination, b.status, name.get(b.created_by), c?.vehicle_type, c?.factory_arrival_time, c?.reject_reason, b.created_at].map(cell).join(','))
}
await save('bookings.csv', '﻿' + lines.join('\n'))

// ไฟล์แนบ/รูปคนขับ: ไล่โฟลเดอร์ของแต่ละผู้ใช้
async function listAll(prefix = '') {
  const files = []
  for (let offset = 0; ; offset += 100) {
    const { data: items, error } = await sb.storage.from(BUCKET).list(prefix, { limit: 100, offset })
    if (error) throw new Error('storage list: ' + error.message)
    for (const it of items) {
      const p = prefix ? `${prefix}/${it.name}` : it.name
      if (it.id === null || it.metadata == null) files.push(...(await listAll(p)))
      else files.push(p)
    }
    if (items.length < 100) break
  }
  return files
}
const paths = await listAll()
let okFiles = 0
const failed = []
for (const p of paths) {
  const { data: blob, error } = await sb.storage.from(BUCKET).download(p)
  if (error) { failed.push(p); continue }
  const dest = join(out, 'files', p)
  await mkdir(dirname(dest), { recursive: true })
  await writeFile(dest, Buffer.from(await blob.arrayBuffer()))
  okFiles++
}
counts.files = okFiles
await save('manifest.json', { created_at: new Date().toISOString(), counts, failed_files: failed })

console.log(`สำรองเสร็จ → ${out}/`)
console.log(counts)
if (failed.length) console.log(`⚠ ดาวน์โหลดไฟล์ไม่สำเร็จ ${failed.length} ไฟล์ (ดู manifest.json)`)
console.log('เก็บโฟลเดอร์นี้ในที่ปลอดภัย และอย่าอัปโหลดขึ้น GitHub')
