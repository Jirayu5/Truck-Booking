-- นโยบายเก็บข้อมูล: ปุ่มลบบัญชี + ลบบัญชีที่ปิดไว้เกิน 30 วันอัตโนมัติ (รันครั้งเดียว รันซ้ำได้)
-- (การลบคำขอเก่าเกิน 1 ปีพร้อมไฟล์แนบ ทำโดย Edge Function "cleanup-driver-photos" ตัวที่อัปเดตแล้ว)

-- 1) จำวันที่ปิดบัญชี
alter table profiles add column if not exists disabled_at timestamptz;
update profiles set disabled_at = now() where not active and disabled_at is null;

-- 2) ลบบัญชีได้โดยไม่ลบคำขอ: ผู้สร้างคำขอ/ผู้ตัดสินกลายเป็น "ไม่ทราบ" (ว่าง) แทนการบล็อกการลบ
alter table bookings alter column created_by drop not null;
alter table confirmations alter column decided_by drop not null;
do $$
declare r record;
begin
  for r in
    select c.conname, c.conrelid::regclass as tbl
    from pg_constraint c
    where c.contype = 'f' and c.confrelid = 'public.profiles'::regclass
      and ((c.conrelid = 'public.bookings'::regclass
            and c.conkey = array[(select attnum from pg_attribute where attrelid = 'public.bookings'::regclass and attname = 'created_by')])
        or (c.conrelid = 'public.confirmations'::regclass
            and c.conkey = array[(select attnum from pg_attribute where attrelid = 'public.confirmations'::regclass and attname = 'decided_by')]))
  loop
    execute format('alter table %s drop constraint %I', r.tbl, r.conname);
  end loop;
end $$;
alter table bookings add constraint bookings_created_by_fkey
  foreign key (created_by) references profiles(id) on delete set null;
alter table confirmations add constraint confirmations_decided_by_fkey
  foreign key (decided_by) references profiles(id) on delete set null;

-- 3) ปิดบัญชีแล้วบันทึกเวลา (ใช้ตัวนับ 30 วัน) / เปิดกลับแล้วล้างเวลา
create or replace function admin_update_user(
  p_user uuid, p_role user_role default null, p_active boolean default null
) returns void
language plpgsql security definer set search_path = public as $$
declare t profiles;
begin
  if not is_admin() then raise exception 'admin only' using errcode = '42501'; end if;
  select * into t from profiles where id = p_user for update;
  if not found then raise exception 'ไม่พบผู้ใช้'; end if;
  if p_user = auth.uid() then raise exception 'ไม่สามารถแก้บัญชีของตัวเองได้'; end if;
  if p_role = 'admin' then raise exception 'ตั้งผู้ดูแลระบบได้ด้วยการโอนสิทธิ์เท่านั้น'; end if;

  if p_role is not null and p_role <> t.role then
    update profiles set role = p_role where id = p_user;
    delete from push_subscriptions where user_id = p_user;
  end if;
  if p_active is not null and p_active <> t.active then
    update profiles set active = p_active, disabled_at = case when p_active then null else now() end where id = p_user;
    if p_active then
      update auth.users set banned_until = null where id = p_user;
    else
      update auth.users set banned_until = 'infinity' where id = p_user;
      delete from auth.sessions where user_id = p_user;
      delete from push_subscriptions where user_id = p_user;
    end if;
  end if;
end $$;
revoke all on function admin_update_user(uuid, user_role, boolean) from public, anon;
grant execute on function admin_update_user(uuid, user_role, boolean) to authenticated;

-- 4) ตัวลบบัญชีจริง (ภายในเท่านั้น ไม่เปิดให้เรียกจากหน้าเว็บ)
create or replace function _delete_account(p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  -- ปลดความเป็นเจ้าของไฟล์ใน Storage ก่อน (บางรุ่นของ Supabase ผูกกับ auth.users) ไม่มีคอลัมน์ก็ข้าม
  begin update storage.objects set owner = null where owner = p_user; exception when others then null; end;
  begin update storage.objects set owner_id = null where owner_id = p_user::text; exception when others then null; end;
  delete from auth.users where id = p_user;   -- ลบ profiles / อุปกรณ์แจ้งเตือน / แจ้งเตือน ตามไปด้วย
end $$;
revoke all on function _delete_account(uuid) from public, anon, authenticated;

-- 5) ปุ่ม "ลบบัญชี" ของผู้ดูแลระบบ (ต้องปิดบัญชีก่อน ลบแล้วกู้คืนไม่ได้)
create or replace function admin_delete_user(p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
declare t profiles;
begin
  if not is_admin() then raise exception 'admin only' using errcode = '42501'; end if;
  select * into t from profiles where id = p_user for update;
  if not found then raise exception 'ไม่พบผู้ใช้'; end if;
  if p_user = auth.uid() then raise exception 'ไม่สามารถลบบัญชีของตัวเองได้'; end if;
  if t.is_admin or t.role = 'admin' then raise exception 'ลบบัญชีผู้ดูแลระบบไม่ได้'; end if;
  if t.active then raise exception 'ต้องปิดบัญชีก่อนจึงจะลบได้'; end if;
  perform _delete_account(p_user);
end $$;
revoke all on function admin_delete_user(uuid) from public, anon;
grant execute on function admin_delete_user(uuid) to authenticated;

-- 6) ลบบัญชีที่ปิดไว้เกิน 30 วันอัตโนมัติ (เรียกจาก pg_cron วันละครั้ง)
create or replace function purge_disabled_users() returns integer
language plpgsql security definer set search_path = public as $$
declare r record; n integer := 0;
begin
  for r in
    select id from profiles
    where not active and not is_admin and role <> 'admin'
      and disabled_at is not null and disabled_at < now() - interval '30 days'
  loop
    begin
      perform _delete_account(r.id); n := n + 1;
    exception when others then
      raise warning 'ลบบัญชี % ไม่สำเร็จ: %', r.id, sqlerrm;
    end;
  end loop;
  return n;
end $$;
revoke all on function purge_disabled_users() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'purge-disabled-users';
    perform cron.schedule('purge-disabled-users', '10 20 * * *', 'select public.purge_disabled_users()');
  else
    raise notice 'ยังไม่ได้เปิด pg_cron — ข้ามการตั้งเวลา';
  end if;
end $$;

-- 7) สิทธิ์ให้ Edge Function (service_role) ลบคำขอเก่า
grant select, delete on bookings to service_role;
grant select on booking_files to service_role;
grant select, update on confirmations to service_role;

-- ตรวจผล: ควรได้ 3 แถว และ cron_scheduled เป็น true
select
  (select count(*) from pg_proc where pronamespace = 'public'::regnamespace
     and proname in ('admin_delete_user', 'purge_disabled_users', '_delete_account')) as functions,
  exists (select 1 from cron.job where jobname = 'purge-disabled-users') as cron_scheduled;
