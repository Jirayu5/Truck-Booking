-- ชื่อพนักงานขับรถ + ลบรูปหลังวันส่งสินค้า 30 วัน (รันครั้งเดียว รันซ้ำได้)
-- หลังรันไฟล์นี้ ต้อง deploy Edge Function "cleanup-driver-photos" และตั้งเวลาเรียก (ดูคำอธิบายท้ายไฟล์)

alter table confirmations add column if not exists driver_name text;
alter table confirmations add column if not exists driver_photo_deleted_at timestamptz;
alter table confirmations drop constraint if exists confirmations_driver_name_len;
alter table confirmations add constraint confirmations_driver_name_len check (char_length(driver_name) <= 100);

-- เดิมบังคับว่าอนุมัติแล้วต้องมีรูปเสมอ → ต้องผ่อนให้รูปถูกลบทีหลังได้ (driver_photo_deleted_at)
do $$
declare c record;
begin
  for c in
    select conname from pg_constraint
    where conrelid = 'public.confirmations'::regclass and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%driver_photo_path%'
  loop
    execute format('alter table confirmations drop constraint %I', c.conname);
  end loop;
end $$;
alter table confirmations add constraint confirmations_decision_check check (
  (decision = 'rejected' and length(trim(coalesce(reject_reason, ''))) > 0)
  or
  (decision = 'approved' and vehicle_type is not null and factory_arrival_time is not null
     and (driver_photo_path is not null or driver_photo_deleted_at is not null))
);

-- ฟังก์ชันเดิมไม่มีพารามิเตอร์ชื่อคนขับ → ลบของเก่า (กันเรียกซ้ำซ้อน) แล้วสร้างใหม่
drop function if exists decide_booking(bigint, booking_status, text, vehicle_type, time, text, text);
drop function if exists update_confirmation(bigint, vehicle_type, time, text, text);

create or replace function decide_booking(
  p_booking_id bigint,
  p_decision booking_status,
  p_reject_reason text default null,
  p_vehicle_type vehicle_type default null,
  p_factory_arrival_time time default null,
  p_driver_photo_path text default null,
  p_note text default null,
  p_driver_name text default null
) returns void
language plpgsql security definer set search_path = public as $$
declare
  b bookings;
  msg text;
  v_driver text := nullif(trim(coalesce(p_driver_name, '')), '');
begin
  if not is_dispatch() then
    raise exception 'เฉพาะแผนกจัดส่งเท่านั้น' using errcode = '42501';
  end if;
  if p_decision not in ('approved', 'rejected') then
    raise exception 'ผลการยืนยันไม่ถูกต้อง';
  end if;
  if length(coalesce(p_reject_reason, '')) > 500 or length(coalesce(p_note, '')) > 1000 then
    raise exception 'ข้อความยาวเกินกำหนด';
  end if;
  if p_decision = 'rejected' and length(trim(coalesce(p_reject_reason, ''))) = 0 then
    raise exception 'กรุณาระบุเหตุผลที่ไม่อนุมัติ';
  end if;
  if p_decision = 'approved' and (p_vehicle_type is null or p_factory_arrival_time is null) then
    raise exception 'กรุณาระบุประเภทรถและเวลาถึงโรงงาน';
  end if;
  if p_decision = 'approved' and v_driver is null then
    raise exception 'กรุณาใส่ชื่อพนักงานขับรถ';
  end if;
  if length(coalesce(v_driver, '')) > 100 then raise exception 'ชื่อพนักงานขับรถยาวเกินกำหนด'; end if;
  if p_driver_photo_path is not null
     and (storage.foldername(p_driver_photo_path))[1] is distinct from auth.uid()::text then
    raise exception 'ไฟล์รูปไม่ถูกต้อง';
  end if;

  select * into b from bookings where id = p_booking_id for update;
  if not found then raise exception 'ไม่พบคำขอ'; end if;
  if b.status <> 'pending' then raise exception 'คำขอนี้ถูกดำเนินการไปแล้ว'; end if;

  insert into confirmations (booking_id, decision, reject_reason, vehicle_type,
                             factory_arrival_time, driver_photo_path, driver_name, note, decided_by)
  values (p_booking_id, p_decision, p_reject_reason,
          case when p_decision = 'approved' then p_vehicle_type end,
          case when p_decision = 'approved' then p_factory_arrival_time end,
          case when p_decision = 'approved' then p_driver_photo_path end,
          case when p_decision = 'approved' then v_driver end,
          p_note, auth.uid());

  update bookings set status = p_decision where id = p_booking_id;

  if p_decision = 'approved' then
    msg := 'รับจองแล้ว: ' || case p_vehicle_type when '4_wheel' then 'รถ 4 ล้อ' else 'รถ 6 ล้อ' end
           || ' ถึงโรงงาน ' || to_char(p_factory_arrival_time, 'HH24:MI');
  else
    msg := 'ไม่อนุมัติ: ' || p_reject_reason;
  end if;

  insert into notifications (user_id, booking_id, title, body)
  values (b.created_by, b.id, 'ผลการจอง ' || b.customer_name, msg);
end $$;
revoke all on function decide_booking(bigint, booking_status, text, vehicle_type, time, text, text, text) from public, anon;
grant execute on function decide_booking(bigint, booking_status, text, vehicle_type, time, text, text, text) to authenticated;

create or replace function update_confirmation(
  p_booking_id bigint,
  p_vehicle_type vehicle_type,
  p_factory_arrival_time time,
  p_driver_photo_path text default null,   -- ไม่ส่ง = ใช้รูปเดิม
  p_note text default null,
  p_driver_name text default null
) returns void
language plpgsql security definer set search_path = public as $$
declare
  b bookings;
  v_driver text := nullif(trim(coalesce(p_driver_name, '')), '');
begin
  if not is_dispatch() then
    raise exception 'เฉพาะแผนกจัดส่งเท่านั้น' using errcode = '42501';
  end if;
  select * into b from bookings where id = p_booking_id for update;
  if not found then raise exception 'ไม่พบคำขอ'; end if;
  if b.status <> 'approved' then raise exception 'แก้ผลได้เฉพาะคำขอที่อนุมัติแล้ว'; end if;
  if not exists (select 1 from confirmations where booking_id = p_booking_id) then
    raise exception 'ไม่พบผลการอนุมัติ';
  end if;
  if p_vehicle_type is null or p_factory_arrival_time is null then
    raise exception 'กรุณาระบุประเภทรถและเวลาถึงโรงงาน';
  end if;
  if v_driver is null then raise exception 'กรุณาใส่ชื่อพนักงานขับรถ'; end if;
  if length(v_driver) > 100 then raise exception 'ชื่อพนักงานขับรถยาวเกินกำหนด'; end if;
  if length(coalesce(p_note, '')) > 1000 then raise exception 'ข้อความยาวเกินกำหนด'; end if;
  if p_driver_photo_path is not null
     and (storage.foldername(p_driver_photo_path))[1] is distinct from auth.uid()::text then
    raise exception 'ไฟล์รูปไม่ถูกต้อง';
  end if;

  update confirmations set
    vehicle_type = p_vehicle_type,
    factory_arrival_time = p_factory_arrival_time,
    driver_name = v_driver,
    -- ถ้าอัปโหลดรูปใหม่ ให้ล้างสถานะ "รูปถูกลบ" เพื่อให้รอบลบถัดไปจัดการรูปใหม่ตามปกติ
    driver_photo_path = coalesce(p_driver_photo_path, driver_photo_path),
    driver_photo_deleted_at = case when p_driver_photo_path is not null then null else driver_photo_deleted_at end,
    note = nullif(trim(coalesce(p_note, '')), ''),
    updated_at = now()
  where booking_id = p_booking_id;

  insert into notifications (user_id, booking_id, title, body)
  values (b.created_by, b.id, 'แผนกจัดส่งแก้ไขผลการจอง ' || b.customer_name,
          'ตอนนี้: ' || case p_vehicle_type when '4_wheel' then 'รถ 4 ล้อ' else 'รถ 6 ล้อ' end
          || ' ถึงโรงงาน ' || to_char(p_factory_arrival_time, 'HH24:MI'));
end $$;
revoke all on function update_confirmation(bigint, vehicle_type, time, text, text, text) from public, anon;
grant execute on function update_confirmation(bigint, vehicle_type, time, text, text, text) to authenticated;

-- ตรวจผล: ควรได้ 2 แถว (decide_booking, update_confirmation) ฟังก์ชันละ 1 แบบ
select proname, pronargs from pg_proc
where pronamespace = 'public'::regnamespace and proname in ('decide_booking', 'update_confirmation')
order by proname;
