-- 30/11/2026: kỳ khảo sát (và các đợt sau) là BTVN bắt buộc cho HS MTM đúng khối.
-- Danh sách theo lớp cho bảng cuối ca / bot nhắc: em nào đã đăng ký SBD, đã nộp, điểm (thang 10).
-- plpgsql: thân hàm chỉ kiểm khi chạy (students.is_test có từ migration 100).
-- Chỉ service_role (bot, máy cuối ca). Bỏ HS thử, HS nghỉ (students.active=false). Đích chung >=150 bài HS MTM.
create or replace function public.mtm_pt_ks_lop(p_dot text default 'ks-hk1-2026') returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 return (with hs as (
  select s.id,s.full_name ten,c.label lop,c.grade khoi
  from mtm_hw_private.students s join mtm_hw_private.classes c on c.id=s.class_id
  where s.active and c.active and not s.is_test and c.grade between 10 and 12),
 dk as (select distinct on (d.hoc_sinh) d.hoc_sinh,d.sbd from mtm_phong_thi.dang_ky_dot d where d.dot=p_dot and d.hoc_sinh is not null order by d.hoc_sinh,d.tao_luc),
 bai as (
  select h.id,count(l.*) filter(where not l.qua_gio) n,max(round(l.diem/nullif(l.thang,0)*10,2)) filter(where not l.qua_gio) diem
  from hs h left join dk on dk.hoc_sinh=h.id
  left join mtm_phong_thi.luot l on l.dot=p_dot and (l.hoc_sinh=h.id or (dk.sbd is not null and l.sbd=dk.sbd))
  group by h.id),
 hang as (
  select h.lop,h.khoi,h.ten,dk.sbd,coalesce(b.n,0)>0 da_nop,b.diem
  from hs h left join dk on dk.hoc_sinh=h.id left join bai b on b.id=h.id)
 select jsonb_build_object('dot',p_dot,
  'tong',jsonb_build_object('hs',(select count(*) from hang),'daDangKy',(select count(*) from hang where sbd is not null),
   'daNop',(select count(*) from hang where da_nop),'dich',150),
  'lop',coalesce((select jsonb_agg(x order by x->>'lop') from (
    select jsonb_build_object('lop',lop,'khoi',khoi,'hs',count(*),'daNop',count(*) filter(where da_nop),
     'chuaNop',coalesce(jsonb_agg(jsonb_build_object('ten',ten,'sbd',sbd) order by ten) filter(where not da_nop),'[]'),
     'daNopDs',coalesce(jsonb_agg(jsonb_build_object('ten',ten,'diem',diem) order by ten) filter(where da_nop),'[]')) x
    from hang group by lop,khoi) t),'[]')));
end$$;
revoke all on function public.mtm_pt_ks_lop(text) from public,anon,authenticated;
grant execute on function public.mtm_pt_ks_lop(text) to service_role;
