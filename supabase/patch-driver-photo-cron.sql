-- ตั้งเวลาให้ลบรูปพนักงานขับรถอัตโนมัติ (รันหลัง deploy Edge Function "cleanup-driver-photos" และตั้ง CRON_SECRET แล้ว)
-- 1) แก้ข้อความ ใส่รหัสลับของคุณ แทน  ใส่รหัสลับตรงนี้  (ต้องเป็นค่าเดียวกับ Secret ชื่อ CRON_SECRET ใน Supabase)
-- 2) ห้ามวางไฟล์ที่กรอกรหัสแล้วลง GitHub หรือส่งในแชท
create extension if not exists pg_net;
create extension if not exists pg_cron;

select cron.unschedule(jobid) from cron.job where jobname = 'cleanup-driver-photos';

select cron.schedule(
  'cleanup-driver-photos',
  '0 20 * * *',   -- 20:00 UTC = 03:00 น. เวลาไทย ทุกวัน
  $$select net.http_post(
      url := 'https://rlckpbypsydfalklcqdl.supabase.co/functions/v1/cleanup-driver-photos',
      headers := jsonb_build_object('x-cron-secret', 'c44b5891a69c27d41ec84741bae832ee68a74edca509fa3d
'),
      body := '{}'::jsonb
    )$$
);

select jobname, schedule, active from cron.job where jobname = 'cleanup-driver-photos';
