import { fmtDate, fmtTime } from './format'
import { VEHICLE_LABEL, VEHICLE_SIZE, confirmationOf, type Booking } from './types'

export const SLIP_TITLE = 'ใบยืนยันการจองรถขนส่งสินค้า'

export interface SlipRow { label: string; value: string }

// ข้อมูลที่แสดงในใบยืนยัน (ใช้ร่วมกันทั้งหน้าจอและรูปภาพ)
export function slipRows(b: Booking): SlipRow[] {
  const c = confirmationOf(b)
  const rows: SlipRow[] = [
    { label: 'เลขที่คำขอ', value: `#${b.id}` },
    { label: 'ลูกค้า', value: b.customer_name },
    { label: 'วันที่ส่งสินค้า', value: fmtDate(b.delivery_date) },
    { label: 'เวลารถออกต้นทาง', value: fmtTime(b.depart_time) + ' น.' },
    { label: 'สถานที่ส่งสินค้า', value: b.destination },
  ]
  if (b.arrive_time) rows.push({ label: 'เวลาถึงปลายทาง', value: b.arrive_time })
  if (c?.vehicle_type) rows.push({ label: 'ประเภทรถ', value: `${VEHICLE_LABEL[c.vehicle_type]} (${VEHICLE_SIZE[c.vehicle_type]})` })
  if (c?.driver_name) rows.push({ label: 'พนักงานขับรถ', value: c.driver_name })
  if (c) rows.push({ label: 'เวลารถถึงโรงงาน', value: fmtTime(c.factory_arrival_time) + ' น.' })
  if (b.note) rows.push({ label: 'หมายเหตุ', value: b.note })
  return rows
}
export const slipFooter = (b: Booking) => {
  const c = confirmationOf(b)
  if (!c) return ''
  // ใช้วันที่เต็ม (ไม่ใช้คำว่า "วันนี้") เพราะใบนี้ถูกส่งต่อให้ผู้อื่นอ่านภายหลัง
  const d = new Date(c.decided_at)
  const time = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false })
  return `ยืนยันโดยแผนกจัดส่ง เมื่อ ${fmtDate(d.toLocaleDateString('en-CA'))} ${time} น.`
}

const FONT = '"Noto Sans Thai", system-ui, sans-serif'

function wrap(ctx: CanvasRenderingContext2D, text: string, maxW: number): string[] {
  const out: string[] = []
  for (const para of text.split('\n')) {
    // ภาษาไทยไม่มีช่องว่างคั่นคำ จึงตัดทีละตัวอักษรเมื่อเต็มบรรทัด
    let line = ''
    for (const ch of para) {
      if (ctx.measureText(line + ch).width > maxW && line) { out.push(line); line = ch } else line += ch
    }
    out.push(line)
  }
  return out
}

// วาดใบยืนยันเป็นรูป PNG (ไม่พึ่งไลบรารีภายนอก)
export async function renderSlipPng(b: Booking, photo: Blob | null): Promise<Blob> {
  try { await Promise.all([document.fonts.load(`400 28px ${FONT}`), document.fonts.load(`700 28px ${FONT}`)]) } catch { /* ใช้ฟอนต์สำรอง */ }
  const S = 2, W = 900, P = 48, LABEL_W = 250
  const rows = slipRows(b)
  const probe = document.createElement('canvas').getContext('2d')!
  probe.font = `400 28px ${FONT}`
  const laid = rows.map((r) => ({ ...r, lines: wrap(probe, r.value, W - P * 2 - LABEL_W) }))
  const photoImg = photo ? await createImageBitmap(photo) : null
  const rowsH = laid.reduce((a, r) => a + Math.max(r.lines.length, 1) * 42 + 14, 0)
  const photoH = photoImg ? 200 : 0
  const H = 150 + rowsH + photoH + 110

  const cv = document.createElement('canvas')
  cv.width = W * S; cv.height = H * S
  const ctx = cv.getContext('2d')!
  ctx.scale(S, S)
  ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, W, H)
  ctx.fillStyle = '#0b5f66'; ctx.fillRect(0, 0, W, 96)
  ctx.fillStyle = '#ffffff'; ctx.font = `700 36px ${FONT}`; ctx.textBaseline = 'middle'
  ctx.fillText(SLIP_TITLE, P, 48)

  let y = 130
  ctx.textBaseline = 'top'
  for (const r of laid) {
    ctx.font = `400 26px ${FONT}`; ctx.fillStyle = '#64748b'
    ctx.fillText(r.label, P, y + 3)
    ctx.font = `700 28px ${FONT}`; ctx.fillStyle = '#0f172a'
    r.lines.forEach((ln, i) => ctx.fillText(ln, P + LABEL_W, y + i * 42))
    y += Math.max(r.lines.length, 1) * 42 + 14
    ctx.strokeStyle = '#e2e8f0'; ctx.lineWidth = 1
    ctx.beginPath(); ctx.moveTo(P, y - 7); ctx.lineTo(W - P, y - 7); ctx.stroke()
  }
  if (photoImg) {
    ctx.font = `400 26px ${FONT}`; ctx.fillStyle = '#64748b'
    ctx.fillText('พนักงานขับรถ', P, y + 12)
    const s = 180, r = Math.min(s / photoImg.width, s / photoImg.height)
    const w = photoImg.width * r, h = photoImg.height * r
    ctx.drawImage(photoImg, P + LABEL_W, y + 4, w, h)
    y += photoH
  }
  ctx.font = `400 22px ${FONT}`; ctx.fillStyle = '#64748b'
  ctx.fillText(slipFooter(b), P, H - 70)
  ctx.fillText('เอกสารนี้ออกโดยระบบจองรถขนส่งสินค้า', P, H - 38)
  return new Promise((res, rej) => cv.toBlob((bl) => (bl ? res(bl) : rej(new Error('สร้างรูปไม่สำเร็จ'))), 'image/png'))
}
