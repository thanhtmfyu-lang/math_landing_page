-- 04/12/2026: thay đề 2 bài thi tháng 2K10 8+ (thi 19:30 04/12) bằng bản sửa ảnh cụt.
-- Bản sửa đã được đăng qua cổng đăng bài dưới khóa tạm <mã>-v2 (mở 2027 nên HS không thấy).
-- Migration này KHÔNG chứa đề/đáp án: chỉ chép exam, assets, source_version, verification từ khóa tạm sang bài gốc,
-- giữ nguyên material, lớp, giờ mở/đóng của bài gốc; rồi tắt khóa tạm. Dừng nếu bài gốc đã có lượt nộp.
begin;
set local lock_timeout='5s';
set local statement_timeout='60s';
do $m$
declare g text; t text; o mtm_hw_private.btvn_lessons; v mtm_hw_private.btvn_lessons;
begin
 foreach g in array array['thi-thang-2026-12-2k10-8-thi-ma-1','thi-thang-2026-12-2k10-8-thi-ma-2'] loop
  t=g||'-v2';
  select * into o from mtm_hw_private.btvn_lessons where code=g for update;
  if not found then raise exception 'THAY_DE_THIEU_BAI_GOC %',g;end if;
  select * into v from mtm_hw_private.btvn_lessons where code=t for update;
  if not found then raise exception 'THAY_DE_THIEU_KHOA_TAM %',t;end if;
  if v.publish_status<>'da_dang' or v.owner_id<>o.owner_id or v.kind<>o.kind then raise exception 'THAY_DE_KHOA_TAM_KHONG_HOP_LE %',t;end if;
  if v.source_version is not distinct from o.source_version then raise exception 'THAY_DE_CUNG_PHIEN_BAN %',g;end if;
  if jsonb_typeof(v.exam)<>'object' or jsonb_typeof(v.assets)<>'array' or jsonb_array_length(v.assets)=0 then raise exception 'THAY_DE_KHOA_TAM_THIEU_DE %',t;end if;
  if exists(select 1 from mtm_hw_private.btvn_work w where w.lesson_code=g and jsonb_array_length(w.receipts)>0) then
   raise exception 'THAY_DE_DA_CO_LUOT_NOP %',g;end if;
  update mtm_hw_private.btvn_lessons set exam=v.exam,assets=v.assets,source_version=v.source_version,verification=v.verification,updated_at=clock_timestamp()
   where code=g;
  if to_regclass('mtm_hw_private.btvn_publication_warnings') is not null then
   delete from mtm_hw_private.btvn_publication_warnings where lesson_code=g;
   insert into mtm_hw_private.btvn_publication_warnings(lesson_code,warnings)
    select g,warnings from mtm_hw_private.btvn_publication_warnings where lesson_code=t;
  end if;
  -- Tắt khóa tạm; giữ dòng để còn dấu vết, không xóa.
  update mtm_hw_private.btvn_lessons set active=false,publish_status='cho_duyet',updated_at=clock_timestamp() where code=t;
 end loop;
end$m$;
commit;
