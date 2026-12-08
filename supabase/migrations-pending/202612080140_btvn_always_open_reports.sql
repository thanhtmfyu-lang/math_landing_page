-- L01c: report windows only. No receipt/grade/deadline/ACL mutation.
begin;
set local lock_timeout='2s';
set local statement_timeout='20s';
do $pin$ begin
if to_regprocedure('mtm_hw_private.j39_due_rows(text,date)') is not null and md5(pg_get_functiondef(to_regprocedure('mtm_hw_private.j39_due_rows(text,date)')))<>'3dfd1640f0d90a1e85acbcf69b7cd685' then raise exception 'SOURCE_DRIFT:mtm_hw_private.j39_due_rows';end if;
if to_regprocedure('mtm_hw_private.hv_ca_rows(date,date)') is not null and md5(pg_get_functiondef(to_regprocedure('mtm_hw_private.hv_ca_rows(date,date)')))<>'fc3b9fc53bb8bf23be7da25e0c557054' then raise exception 'SOURCE_DRIFT:mtm_hw_private.hv_ca_rows';end if;
if to_regprocedure('mtm_hw_private.btvn_rank_rows(text,text,text,text,uuid)') is not null and md5(pg_get_functiondef(to_regprocedure('mtm_hw_private.btvn_rank_rows(text,text,text,text,uuid)')))<>'b1c39a7630d005119df007f898cd3078' then raise exception 'SOURCE_DRIFT:mtm_hw_private.btvn_rank_rows';end if;
if to_regprocedure('public.mtm_btvn_sheet_csv(text)') is not null and md5(pg_get_functiondef(to_regprocedure('public.mtm_btvn_sheet_csv(text)')))<>'5d5a1766d55deca8f8b0e75f2b59f00c' then raise exception 'SOURCE_DRIFT:public.mtm_btvn_sheet_csv';end if;
if to_regprocedure('public.mtm_dd_api(jsonb)') is not null and md5(pg_get_functiondef(to_regprocedure('public.mtm_dd_api(jsonb)')))<>'18fe921f1fa7d3bbe24a7c57bd0fcdc0' then raise exception 'SOURCE_DRIFT:public.mtm_dd_api';end if;
if to_regprocedure('public.mtm_btvn_scorebook_before_sync063(date,boolean)') is not null and md5(pg_get_functiondef(to_regprocedure('public.mtm_btvn_scorebook_before_sync063(date,boolean)')))<>'5e0335450df0ea10b26c3ca83ad6f3a7' then raise exception 'SOURCE_DRIFT:public.mtm_btvn_scorebook_before_sync063';end if;
end $pin$;
CREATE OR REPLACE FUNCTION mtm_hw_private.btvn_report_receipts(p_student uuid,p_lesson text,p_report_at timestamptz DEFAULT statement_timestamp())
RETURNS TABLE(receipt jsonb,score numeric,submitted_at numeric)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $window$
 select r.receipt,r.score,r.submitted_at
 from mtm_hw_private.btvn_official_receipts(p_student,p_lesson) r
 join mtm_hw_private.btvn_lessons l on l.code=p_lesson
 join mtm_hw_private.students s on s.id=p_student and s.owner_id=l.owner_id
 join mtm_hw_private.classes c on c.id=s.class_id and c.owner_id=s.owner_id
 where l.kind<>'btvn' or r.submitted_at between
 extract(epoch from mtm_hw_private.btvn_opens_at(l.material,coalesce(mtm_hw_private.btvn_access_class(s.id,l.code),c.label)))*1000
 and extract(epoch from p_report_at)*1000
$window$;
REVOKE ALL ON FUNCTION mtm_hw_private.btvn_report_receipts(uuid,text,timestamptz) FROM public,anon,authenticated,service_role,mtm_btvn_publisher;
CREATE OR REPLACE FUNCTION mtm_hw_private.j39_due_rows(p_class text, p_day date)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select coalesce(jsonb_agg(jsonb_build_object(
  'source','db_due_v1','fullName',btrim(regexp_replace(s.full_name,'\s*[\(\[].*$','')),
  'homeClass',c.label,'btvn',coalesce(a.items,'[]'::jsonb)) order by s.full_name),'[]'::jsonb)
 from mtm_hw_private.students s join mtm_hw_private.classes c on c.id=s.class_id
 left join lateral (
  select jsonb_agg(jsonb_build_object('code',l.code,'title',coalesce(l.exam->>'title',l.code),
   'date',coalesce(l.material->'classDates'->>c.label,l.material->>'date'),
   'dueAt',d.due_at,'dueSource',case when d.extra_due is not null then 'override'
    when w.expected_due_at is not null then 'expected_due_at' else 'btvn_planned_due' end,
   'best',(select max(o.score) from mtm_hw_private.btvn_report_receipts(s.id,l.code) o),
   'submissions',(select count(*) from mtm_hw_private.btvn_report_receipts(s.id,l.code) o where o.submitted_at is not null))
   order by l.code) items
  from mtm_hw_private.btvn_lessons l
  left join mtm_hw_private.btvn_work w on w.student_id=s.id and w.lesson_code=l.code
  cross join lateral (select mtm_hw_private.btvn_override_due(s.id,l.code) extra_due) ex
  cross join lateral (select ex.extra_due,coalesce(ex.extra_due,w.expected_due_at,
    mtm_hw_private.btvn_planned_due(c.label,coalesce(l.material->'classDates'->>c.label,l.material->>'date')::date)) due_at) d
  where l.active and not l.is_test and l.kind='btvn' and l.owner_id=s.owner_id and s.class_id=any(l.class_ids)
   and (d.due_at at time zone 'Asia/Ho_Chi_Minh')::date=p_day
 ) a on true
 where s.active and not s.is_test and c.active and not c.is_test and c.label=p_class
  and coalesce(s.source_identity,'') not like 'qa:%' and p_class !~* '(^|[^[:alnum:]_])TSA([^[:alnum:]_]|$)';
$function$
;
CREATE OR REPLACE FUNCTION mtm_hw_private.hv_ca_rows(p_from date, p_to date)
 RETURNS TABLE(ngay date, ca_lop text, gio text, che_do text, hoc_sinh text, lop_goc text, nguon_dk text, trang_thai text, hinh_thuc text, nguon_dd text, gio_vao text, gio_ra text, ghi_chu text, btvn_bai text, btvn_lan1 numeric, btvn_cao_nhat numeric, btvn_so_lan integer, btvn_nop_muon boolean, student_id uuid)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 with recursive
 nowvn as (select (current_timestamp at time zone 'Asia/Ho_Chi_Minh') t),
 days as (select generate_series(p_from,p_to,'1 day')::date d),
 ca as (select d.d ngay,t.* from days d join mtm_hw_private.timetable t on t.weekday=mtm_hw_private.vn_wd(d.d)),
 hs as (select s.id,s.full_name,mtm_hw_private.lop_chuan(c.label) lop,s.class_id,split_part(c.label,' ',1) cohort,mtm_hw_private.lich_rieng(s.full_name) lr,
   case when upper(normalize(coalesce(s.full_name,''),NFC)) ~ 'HỌC\s*(CN|CHỦ\s*NHẬT)' then date '2026-10-19' else '-infinity'::date end lr_from,
   exists(select 1 from mtm_hw_private.xps_slot x where x.class_label=mtm_hw_private.lop_chuan(c.label)) is_xps
  from mtm_hw_private.students s join mtm_hw_private.classes c on c.id=s.class_id
  join mtm_hw_private.btvn_roster_scope scope on scope.singleton and scope.owner_id=s.owner_id
  where (s.active or mtm_hw_private.nghi_tu(s.id) is not null) and c.active and coalesce(s.source_identity,'') not like 'qa:%'),
 -- ===== ca thường (không thuộc nhóm XPS) =====
 dk as (
  select ca.ngay,ca.class_label,ca.start_hm,ca.end_hm,ca.mode,hs.id,'Lớp gốc'::text nguon,''::text con
  from ca join hs on mtm_hw_private.lop_tai(hs.id,hs.lop,ca.ngay)=ca.class_label
  where not exists(select 1 from mtm_hw_private.xps_slot x where x.class_label=ca.class_label and x.weekday=ca.weekday and x.start_hm=ca.start_hm)
  union
  select m.to_date,m.to_class,coalesce(t.start_hm,''),coalesce(t.end_hm,''),coalesce(t.mode,''),m.student_id,'Chuyển đến',''
  from mtm_hw_private.schedule_moves m left join mtm_hw_private.timetable t on t.class_label=m.to_class and t.weekday=mtm_hw_private.vn_wd(m.to_date)
  where m.cancelled_at is null and m.to_date between p_from and p_to
   and not exists(select 1 from mtm_hw_private.xps_slot x where x.class_label=m.to_class and x.weekday=mtm_hw_private.vn_wd(m.to_date))
 ),
 -- ===== nhóm XPS: mỗi em mỗi buổi đúng một ca =====
 wkd as (select generate_series(date_trunc('week',p_from)::date,(date_trunc('week',p_to)::date+6),'1 day')::date d),
 opt as (select date_trunc('week',w.d)::date wk,x.cohort,x.slot,w.d ngay,t.class_label,t.start_hm,t.end_hm,t.mode
  from wkd w join mtm_hw_private.xps_slot x on x.weekday=mtm_hw_private.vn_wd(w.d)
  join mtm_hw_private.timetable t on t.class_label=x.class_label and t.weekday=x.weekday and t.start_hm=x.start_hm),
 slots as (select distinct wk,cohort,slot from opt where wk between date_trunc('week',p_from)::date and date_trunc('week',p_to)::date),
 pick as (
  select s.wk,s.slot,h.id,ch.*
  from slots s join hs h on h.is_xps and h.cohort=s.cohort
  cross join lateral (
   select o.ngay,o.class_label,o.start_hm,o.end_hm,o.mode,
    case when a.student_id is not null then case when o.class_label=mtm_hw_private.lop_tai(h.id,h.lop,o.ngay) then 'Lớp gốc' else 'Học ca khác cùng buổi' end
     when m.id is not null then 'Chuyển đến'
     when h.lr is not null and o.ngay>=h.lr_from and mtm_hw_private.vn_wd(o.ngay) in (select jsonb_array_elements_text(h.lr->'days')::int) and o.start_hm=h.lr->>'start' then 'Lịch riêng'
     else 'Lớp gốc' end nguon,
    (select string_agg(to_char(o2.ngay,'DD/MM')||' '||o2.class_label,', ' order by o2.ngay) from opt o2
      where o2.wk=s.wk and o2.cohort=s.cohort and o2.slot=s.slot
       and (o2.ngay+o2.end_hm::time) > (select t from nowvn) and not (o2.ngay=o.ngay and o2.class_label=o.class_label)) con
   from opt o
   left join mtm_hw_private.attendance a on a.student_id=h.id and a.session_date=o.ngay and a.class_label=o.class_label
   left join mtm_hw_private.schedule_moves m on m.student_id=h.id and m.to_date=o.ngay and m.to_class=o.class_label and m.cancelled_at is null
   where o.wk=s.wk and o.cohort=s.cohort and o.slot=s.slot
   order by (a.student_id is not null and a.status in ('co_mat','hoc_online','di_muon','ve_som')) desc,(a.student_id is not null) desc,(m.id is not null) desc,
    (h.lr is not null and o.ngay>=h.lr_from and mtm_hw_private.vn_wd(o.ngay) in (select jsonb_array_elements_text(h.lr->'days')::int) and o.start_hm=h.lr->>'start') desc,
    (o.class_label=mtm_hw_private.lop_tai(h.id,h.lop,o.ngay)) desc,o.ngay desc,o.start_hm desc
   limit 1) ch
 ),
 allrows_legacy as (
  select ngay,class_label,start_hm,end_hm,mode,id,nguon,con from dk
  union all
  select ngay,class_label,start_hm,end_hm,mode,id,nguon,con from pick where ngay between p_from and p_to

 ),
 allrows as (
  select r.* from allrows_legacy r
  where not mtm_hw_private.student_has_schedule(r.id,r.ngay)
   or exists(select 1 from mtm_hw_private.attendance a_keep where a_keep.student_id=r.id and a_keep.session_date=r.ngay and a_keep.class_label=r.class_label
    and a_keep.status in ('co_mat','hoc_online','di_muon','ve_som')
    and (a_keep.source in ('zoom','van_tay','quan_ly') or coalesce(a_keep.time_in,'')<>'' or coalesce(a_keep.time_out,'')<>''))
   or exists(select 1 from mtm_hw_private.schedule_moves m_keep where m_keep.student_id=r.id and m_keep.to_date=r.ngay and m_keep.to_class=r.class_label and m_keep.cancelled_at is null)
  union
  select d.d,r.class_label,r.start_hm,r.end_hm,r.mode,r.student_id,'Lịch riêng chuẩn'::text,''::text
  from days d join mtm_hw_private.student_schedule_rules r on d.d>=r.from_date and (r.to_date is null or d.d<=r.to_date)
   and (r.cancelled_from is null or d.d<r.cancelled_from) and r.weekday=extract(isodow from d.d)::int
  where not exists(select 1 from allrows_legacy old_slot join mtm_hw_private.attendance a_actual
    on a_actual.student_id=old_slot.id and a_actual.session_date=old_slot.ngay and a_actual.class_label=old_slot.class_label
   where old_slot.id=r.student_id and old_slot.ngay=d.d and old_slot.class_label=r.class_label
    and a_actual.status in ('co_mat','hoc_online','di_muon','ve_som')
    and (a_actual.source in ('zoom','van_tay','quan_ly') or coalesce(a_actual.time_in,'')<>'' or coalesce(a_actual.time_out,'')<>''))
 ),
 dk2 as (
  select r.*,exists(select 1 from mtm_hw_private.schedule_moves m where m.student_id=r.id and m.from_date=r.ngay and m.from_class=r.class_label
    and m.cancelled_at is null and not (m.to_date=r.ngay and m.to_class=r.class_label)) chuyen_di
  from (select distinct on (ngay,class_label,start_hm,id) * from allrows order by ngay,class_label,start_hm,id,case nguon when 'Chuyển đến' then 1 else 2 end) r
  join hs schedule_hs on schedule_hs.id=r.id
  where (mtm_hw_private.nghi_tu(r.id) is null or r.ngay < mtm_hw_private.nghi_tu(r.id))
   and (not mtm_hw_private.student_is_paused(r.id,r.ngay)
    or exists(select 1 from mtm_hw_private.attendance a_actual where a_actual.student_id=r.id and a_actual.session_date=r.ngay and a_actual.class_label=r.class_label
     and a_actual.status in ('co_mat','hoc_online','di_muon','ve_som')
     and (a_actual.source in ('zoom','van_tay','quan_ly') or coalesce(a_actual.time_in,'')<>'' or coalesce(a_actual.time_out,'')<>'')))

   and (r.nguon='Lịch riêng chuẩn' or not schedule_hs.is_xps or schedule_hs.lr is null or r.ngay<schedule_hs.lr_from
    or (mtm_hw_private.vn_wd(r.ngay) in (select jsonb_array_elements_text(schedule_hs.lr->'days')::int) and r.start_hm=schedule_hs.lr->>'start')
    or exists(select 1 from mtm_hw_private.attendance a_history where a_history.student_id=r.id and a_history.session_date=r.ngay and a_history.class_label=r.class_label)
    or exists(select 1 from mtm_hw_private.schedule_moves m_history where m_history.student_id=r.id and m_history.to_date=r.ngay and m_history.to_class=r.class_label and m_history.cancelled_at is null))
 )
 select dk2.ngay,dk2.class_label,dk2.start_hm||'-'||dk2.end_hm,dk2.mode,btrim(regexp_replace(hs.full_name,'\s*[\(\[].*$','')),mtm_hw_private.lop_tai(hs.id,hs.lop,dk2.ngay),
  case when dk2.chuyen_di then 'Đã chuyển đi' else dk2.nguon end,
  case when dk2.chuyen_di then 'Chuyển buổi'
   when a.status='ve_som' and a.source in ('hoc_sinh','phu_huynh') and coalesce(a.time_in,'')='' and coalesce(a.time_out,'')='' then 'Đã xin về sớm'
   when a.status in ('co_mat','hoc_online','di_muon','ve_som') then 'Có mặt'
   when a.status='vang_phep' then 'Vắng có phép'
   when a.status='vang' then 'Vắng không phép'
   when (dk2.ngay+dk2.end_hm::time) > (select t from nowvn) then 'Chưa học'
   when coalesce(dk2.con,'')<>'' then 'Chưa học (còn ca '||dk2.con||')' when (dk2.ngay+dk2.end_hm::time) > (select t from nowvn)-interval '45 minutes' then 'Chờ QL xác nhận'
   -- Chỉ kết luận vắng khi có bản ghi điểm danh rõ ràng; raw có thể chưa đủ hoặc chưa ghép.
   else 'Chờ QL xác nhận' end,
  case when a.status='ve_som' and a.source in ('hoc_sinh','phu_huynh') and coalesce(a.time_in,'')='' and coalesce(a.time_out,'')='' then '' when a.status='hoc_online' then 'Online' when a.status in ('co_mat','di_muon','ve_som') then 'Offline' else '' end,
  case a.source when 'van_tay' then 'Vân tay' when 'zoom' then 'Zoom' when 'quan_ly' then 'Quản lý' when 'phu_huynh' then 'Phụ huynh'
   when 'hoc_sinh' then 'Học sinh' when 'chuyen_buoi' then 'Chuyển buổi' else
    '' end,
  a.time_in,a.time_out,
  concat_ws('; ',nullif(case when a.status='di_muon' then 'Đi muộn' when a.status='ve_som' then 'Về sớm' end,''),
   nullif(case when a.note like 'Zoom%' or a.note='Vân tay' then null else a.note end,'')),
  b.title,b.first_score,b.best_score,b.n,b.first_late,hs.id
 from dk2 join hs on hs.id=dk2.id
 left join mtm_hw_private.attendance a on a.student_id=dk2.id and a.session_date=dk2.ngay and a.class_label=dk2.class_label
 left join lateral (
  select coalesce(l.exam->>'title',l.code) title,
   (select o.score from mtm_hw_private.btvn_report_receipts(hs.id,l.code) o where o.submitted_at is not null order by o.submitted_at limit 1) first_score,
   (select max(o.score) from mtm_hw_private.btvn_report_receipts(hs.id,l.code) o) best_score,
   (select count(*)::int from mtm_hw_private.btvn_report_receipts(hs.id,l.code) o where o.submitted_at is not null) n,
   (select coalesce((o.receipt->>'late')::boolean,false) from mtm_hw_private.btvn_report_receipts(hs.id,l.code) o where o.submitted_at is not null order by o.submitted_at limit 1) first_late
  from mtm_hw_private.btvn_lessons l
  where l.active and l.kind='btvn' and hs.class_id=any(l.class_ids)
   and coalesce(l.material->'classDates'->>(select c3.label from mtm_hw_private.classes c3 where c3.id=hs.class_id),l.material->>'date')::date < dk2.ngay
  order by coalesce(l.material->'classDates'->>(select c3.label from mtm_hw_private.classes c3 where c3.id=hs.class_id),l.material->>'date')::date desc limit 1) b on true
$function$
;
CREATE OR REPLACE FUNCTION mtm_hw_private.btvn_rank_rows(p_cohort text, p_kind text, p_period text, p_class text, p_student uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare d date;lo date;hi date;out_rows jsonb;
begin
 if p_cohort is null or p_cohort not in ('2K9','2K10','2K11','2K12','2K13','2K14') or p_kind is null or p_kind not in ('btvn-tuan','btvn-thang','kiem-tra-thang') then raise exception 'Invalid rank request';end if;
 if p_period is null then d=(current_timestamp at time zone 'Asia/Ho_Chi_Minh')::date;
 elsif p_kind='btvn-tuan' and p_period~'^\d{4}-\d{2}-\d{2}$' then d=p_period::date;
 elsif p_kind<>'btvn-tuan' and p_period~'^\d{4}-\d{2}$' then d=(p_period||'-01')::date;
 else raise exception 'Invalid rank period';end if;
 lo=case when p_kind='btvn-tuan' then date_trunc('week',d::timestamp)::date else date_trunc('month',d::timestamp)::date end;
 hi=case when p_kind='btvn-tuan' then lo+7 else (lo+interval '1 month')::date end;
 if p_period is not null and p_kind='btvn-tuan' and d<>lo then raise exception 'Week must start Monday';end if;
 with eligible as (
  select s.id,s.full_name,c.label,s.owner_id,s.class_id from mtm_hw_private.students s join mtm_hw_private.classes c on c.id=s.class_id
  join mtm_hw_private.btvn_roster_scope scope on scope.singleton and scope.owner_id=s.owner_id
  where s.active and c.active and coalesce(s.source_identity,'') not like 'qa:%' and not exists(select 1 from mtm_hw_private.student_trial t where t.student_id=s.id) and upper(substring(c.label from '^[^ ]+'))=p_cohort and (p_class is null or c.label=p_class)
 ), assigned as (
  select s.*,l.code,l.kind,l.closes_at,coalesce(l.material->'classDates'->>s.label,l.material->>'date')::date lesson_day
  from eligible s join mtm_hw_private.btvn_lessons l on l.owner_id=s.owner_id and l.active and s.class_id=any(l.class_ids)
  where l.kind<>'btvn' or current_timestamp>=mtm_hw_private.btvn_opens_at(l.material,s.label)
 ), scored as (
  select a.*,best.score,best.at,best.secs,coalesce(mtm_hw_private.btvn_override_due(a.id,a.code),w.next_actual_class_at,w.expected_due_at,mtm_hw_private.btvn_planned_due(a.label,a.lesson_day)) due_at,
   exists(select 1 from mtm_hw_private.btvn_report_receipts(a.id,a.code) r where r.submitted_at>=extract(epoch from '2026-10-15 00:00:00+07'::timestamptz)*1000
    and not exists(select 1 from mtm_hw_private.btvn_rank_exclusions e where e.student_id=a.id and e.lesson_code=a.code)) has_receipt
  from assigned a left join mtm_hw_private.btvn_work w on w.student_id=a.id and w.lesson_code=a.code
  left join lateral (select r.score,r.submitted_at at,case when jsonb_typeof(r.receipt->'elapsedSeconds')='number' and (r.receipt->>'elapsedSeconds')::numeric between 0 and 86400 then (r.receipt->>'elapsedSeconds')::numeric end secs from mtm_hw_private.btvn_report_receipts(a.id,a.code) r
   where r.score is not null and r.submitted_at>=extract(epoch from '2026-10-15 00:00:00+07'::timestamptz)*1000
    and not exists(select 1 from mtm_hw_private.btvn_rank_exclusions e where e.student_id=a.id and e.lesson_code=a.code)
   order by case when a.kind='btvn' then r.score end desc,case when a.kind='btvn' then r.submitted_at end desc,r.submitted_at asc limit 1) best on true
  where (case when a.kind='btvn' then coalesce((to_timestamp(best.at/1000) at time zone 'Asia/Ho_Chi_Minh')::date,(coalesce(mtm_hw_private.btvn_override_due(a.id,a.code),w.next_actual_class_at,w.expected_due_at,mtm_hw_private.btvn_planned_due(a.label,a.lesson_day)) at time zone 'Asia/Ho_Chi_Minh')::date,a.lesson_day) else a.lesson_day end)>=greatest(lo,'2026-10-15'::date) and (case when a.kind='btvn' then coalesce((to_timestamp(best.at/1000) at time zone 'Asia/Ho_Chi_Minh')::date,(coalesce(mtm_hw_private.btvn_override_due(a.id,a.code),w.next_actual_class_at,w.expected_due_at,mtm_hw_private.btvn_planned_due(a.label,a.lesson_day)) at time zone 'Asia/Ho_Chi_Minh')::date,a.lesson_day) else a.lesson_day end)<hi and (a.kind<>'btvn' or best.score is not null or coalesce(mtm_hw_private.btvn_override_due(a.id,a.code),w.next_actual_class_at,w.expected_due_at,mtm_hw_private.btvn_planned_due(a.label,a.lesson_day))>=(select to_timestamp(min((r->>'submittedAt')::numeric)/1000) from mtm_hw_private.btvn_work bw join eligible e on e.id=bw.student_id cross join lateral jsonb_array_elements(coalesce(bw.receipts,'[]')) r where r->>'submittedAt' is not null and (r->>'submittedAt')::numeric>=extract(epoch from '2026-10-15 00:00:00+07'::timestamptz)*1000))
 ), homework as (
  select id,full_name,label,avg(coalesce(score,0)) score,count(score)::integer submitted,count(*)::integer total,max(at) at,sum(secs) secs
  from scored where kind='btvn' and (score is not null or (not has_receipt and (due_at is null or due_at<=current_timestamp)))
  group by id,full_name,label having count(score)>0
 ), web as (
  select distinct on(id) id,score,at from scored where kind='kiem-tra-thang' and closes_at<=current_timestamp and score is not null order by id,lesson_day desc,code
 ), monthly as (
  select s.id,s.full_name,s.label,coalesce(w.score,p.score) score,1 submitted,1 total,w.at,null::numeric secs from eligible s
  left join web w on w.id=s.id left join mtm_hw_private.btvn_monthly_scores p on p.student_id=s.id and p.month=lo
  where hi>'2026-10-15'::date and coalesce(w.score,p.score) is not null
 ), ranked as (
  select row_number() over(order by score desc,submitted desc,secs asc nulls last,at asc nulls last,id) rank,id,full_name,label,score,submitted,total,secs
  from (select * from homework where p_kind<>'kiem-tra-thang' union all select * from monthly where p_kind='kiem-tra-thang') x
 ) select coalesce(jsonb_agg(jsonb_build_object(
  'rank',r.rank,'fullName',btrim(regexp_replace(r.full_name,'\s*[\(\[].*$','')),'className',r.label,
  'school',coalesce(mtm_hw_private.public_school(a.school),mtm_hw_private.public_school(s.school)),
  'avatar',coalesce(a.avatar,'orbit'),
  'photo',case when not coalesce(a.photo_hidden,false) and a.photo<>'' and mtm_hw_private.valid_public_photo(a.photo) then a.photo else null end,
  'schoolClass',nullif(nullif(btrim(coalesce(s.school_class,'')),''),'Chưa cập nhật'),'score',round(r.score,2),'seconds',round(r.secs),'submitted',r.submitted,'total',r.total) order by r.rank),'[]') into out_rows
 from ranked r join mtm_hw_private.students s on s.id=r.id left join mtm_hw_private.student_appearance a on a.student_id=r.id
 where (p_student is null and r.rank<=10) or r.id=p_student or p_student='00000000-0000-0000-0000-000000000000'::uuid;
 return out_rows;
end$function$
;
CREATE OR REPLACE FUNCTION public.mtm_btvn_sheet_csv(p_tab text)
 RETURNS text
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare head text; body text; c text; k text; now_vn text;
begin
 now_vn=mtm_hw_private.vn_ts(current_timestamp);
 if p_tab='diem' then
  head = 'Lớp,Học sinh,Ngày buổi,Bài,Hạn nộp,Trạng thái,Số lần vào làm,Vào làm lần đầu,Nộp lần đầu,Điểm lần 1 (xếp hạng),Điểm cao nhất (BTVN),Số lần nộp,Lần 1 nộp muộn,Cập nhật lúc';
  select string_agg(concat_ws(',',mtm_hw_private.csvq(x.label),mtm_hw_private.csvq(x.full_name),mtm_hw_private.csvq(mtm_hw_private.vn_date(x.lesson_day)),
    mtm_hw_private.csvq(x.title),mtm_hw_private.csvq(mtm_hw_private.vn_time(extract(epoch from x.due_at)*1000)),
    mtm_hw_private.csvq(case when x.n_sub>0 then 'Đã nộp' when x.n_att>0 then 'Đang làm' else 'Chưa làm' end),
    x.n_att::text,mtm_hw_private.csvq(mtm_hw_private.vn_time(x.first_start)),mtm_hw_private.csvq(mtm_hw_private.vn_time(x.first_at)),
    mtm_hw_private.csvq(mtm_hw_private.vn_num(x.first_score)),mtm_hw_private.csvq(mtm_hw_private.vn_num(x.best_score)),x.n_sub::text,
    mtm_hw_private.csvq(case when x.n_sub=0 then '' when x.first_late then 'Muộn' else 'Đúng hạn' end),mtm_hw_private.csvq(now_vn)),
    E'\n' order by x.label,x.lesson_day desc,x.full_name) into body
  from (
   select c.label,btrim(regexp_replace(s.full_name,'\s*[\(\[].*$','')) full_name,
    coalesce(l.material->'classDates'->>c.label,l.material->>'date')::date lesson_day,coalesce(l.exam->>'title',l.code) title,
    coalesce(mtm_hw_private.btvn_override_due(s.id,l.code),w.next_actual_class_at,mtm_hw_private.btvn_schedule_planned_due(s.id,l.code),w.expected_due_at,mtm_hw_private.btvn_planned_due(c.label,coalesce(l.material->'classDates'->>c.label,l.material->>'date')::date)) due_at,
    (select count(*) from jsonb_array_elements(case when jsonb_typeof(w.drafts)='array' then w.drafts else '[]' end) d) n_att,
    (select min((d->>'startedAt')::numeric) from jsonb_array_elements(case when jsonb_typeof(w.drafts)='array' then w.drafts else '[]' end) d) first_start,
    r.n_sub,r.first_at,r.first_score,r.best_score,r.first_late
   from mtm_hw_private.students s join mtm_hw_private.classes c on c.id=s.class_id
   join mtm_hw_private.btvn_roster_scope scope on scope.singleton and scope.owner_id=s.owner_id
   join mtm_hw_private.btvn_lessons l on s.class_id=any(l.class_ids) and l.owner_id=s.owner_id
   left join mtm_hw_private.btvn_work w on w.student_id=s.id and w.lesson_code=l.code
   left join lateral (
    select count(*) n_sub,min(o.submitted_at) first_at,max(o.score) best_score,
     (array_agg(o.score order by o.submitted_at))[1] first_score,
     (array_agg(coalesce((o.receipt->>'late')::boolean,false) order by o.submitted_at))[1] first_late
    from mtm_hw_private.btvn_report_receipts(s.id,l.code) o where o.submitted_at is not null) r on true
   where s.active and c.active and l.active and l.kind='btvn' and coalesce(s.source_identity,'') not like 'qa:%'
    and coalesce(l.material->'classDates'->>c.label,l.material->>'date')::date>='2026-10-01'
    and current_timestamp>=mtm_hw_private.btvn_opens_at(l.material,c.label)
  ) x;
 elsif p_tab='xephang' then
  head = 'Khối,Bảng,Hạng,Học sinh,Lớp,Trường,Điểm,Bài đã nộp,Tổng bài,Cập nhật lúc';
  body = '';
  foreach c in array array['2K9','2K10','2K11','2K12','2K13','2K14'] loop
   foreach k in array array['btvn-tuan','btvn-thang'] loop
    select body||coalesce(string_agg(concat_ws(',',mtm_hw_private.csvq(c),mtm_hw_private.csvq(case k when 'btvn-tuan' then 'Tuần này' else 'Tháng này' end),
      e->>'rank',mtm_hw_private.csvq(e->>'fullName'),mtm_hw_private.csvq(e->>'className'),mtm_hw_private.csvq(e->>'school'),
      mtm_hw_private.csvq(mtm_hw_private.vn_num((e->>'score')::numeric)),coalesce(e->>'submitted',''),coalesce(e->>'total',''),mtm_hw_private.csvq(now_vn))||E'\n',''),'')
    into body from jsonb_array_elements(mtm_hw_private.btvn_rank_rows(c,k,null,null,null)) e;
   end loop;
  end loop;
  body = rtrim(body,E'\n');
 else raise exception 'Invalid tab';
 end if;
 return head||E'\n'||coalesce(body,'');
end$function$
;
CREATE OR REPLACE FUNCTION public.mtm_dd_api(p jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare act text=p->>'action'; st jsonb; mid bigint; rr jsonb; res jsonb='[]'::jsonb; d date; cls text; fcls text; n int=0;
begin
 if act='find' then return mtm_hw_private.dd_find_student(p->>'student',p->>'class');

 elsif act='move' then
  st=mtm_hw_private.dd_find_student(p->>'student',coalesce(p->>'fromClass',p->>'toClass'));
  if st ? 'error' then return st; end if;
  if (p->>'fromDate') is null or (p->>'toDate') is null or coalesce(p->>'toClass','')='' then
   return jsonb_build_object('error','need fromDate,toDate,toClass'); end if;
  fcls=coalesce(nullif(p->>'fromClass',''),st->>'className');
  insert into mtm_hw_private.schedule_moves(student_id,from_class,from_date,to_class,to_date,reason,confirmed_by,source_msg)
  values((st->>'id')::uuid,fcls,(p->>'fromDate')::date,p->>'toClass',(p->>'toDate')::date,p->>'reason',p->>'confirmedBy',p->>'sourceMsg') returning id into mid;
  perform mtm_hw_private.dd_put((st->>'id')::uuid,fcls,(p->>'fromDate')::date,'chuyen_buoi','chuyen_buoi',null,null,
   'Chuyển sang '||(p->>'toClass')||' '||to_char((p->>'toDate')::date,'DD/MM'),mid);
  perform mtm_hw_private.dd_put((st->>'id')::uuid,p->>'toClass',(p->>'toDate')::date,'du_kien','chuyen_buoi',null,null,
   'Chuyển từ '||fcls||' '||to_char((p->>'fromDate')::date,'DD/MM'),mid);
  return jsonb_build_object('ok',true,'moveId',mid,'student',st);

 elsif act='cancel_move' then
  update mtm_hw_private.schedule_moves set cancelled_at=now() where id=(p->>'moveId')::bigint and cancelled_at is null;
  delete from mtm_hw_private.attendance where move_id=(p->>'moveId')::bigint and source='chuyen_buoi';
  return jsonb_build_object('ok',true);

 elsif act='mark' then
  for rr in select x from jsonb_array_elements(coalesce(p->'rows','[]'::jsonb)) x loop
   st=case when coalesce(rr->>'studentId','') ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then coalesce((select jsonb_build_object('id',s.id,'fullName',s.full_name,'className',c.label) from mtm_hw_private.students s join mtm_hw_private.classes c on c.id=s.class_id where s.id=(rr->>'studentId')::uuid and s.active and coalesce(s.source_identity,'') not like 'qa:%'),jsonb_build_object('error','not_found')) else mtm_hw_private.dd_find_student(rr->>'student',rr->>'class') end;
   if st ? 'error' then res=res||jsonb_build_array(jsonb_build_object('student',rr->>'student','result',st));
   else res=res||jsonb_build_array(jsonb_build_object('student',st->>'fullName','result',
     mtm_hw_private.dd_put((st->>'id')::uuid,coalesce(nullif(rr->>'class',''),st->>'className'),(rr->>'date')::date,
      rr->>'status',rr->>'source',rr->>'timeIn',rr->>'timeOut',rr->>'note',null)));
   end if;
  end loop;
  return jsonb_build_object('ok',true,'results',res);

 elsif act='raw' then
  -- Bản ghi gốc Zoom/vân tay: {source, date, room, fileRef, rows:[{name, timeIn, timeOut, minutes, segments, class}]}
  for rr in select x from jsonb_array_elements(coalesce(p->'rows','[]'::jsonb)) x loop
   st=mtm_hw_private.dd_find_student(rr->>'name',rr->>'class');
   insert into mtm_hw_private.attendance_raw(source,session_date,room,raw_name,time_in,time_out,minutes,segments,student_id,class_label,file_ref)
   values(p->>'source',(p->>'date')::date,coalesce(p->>'room',''),rr->>'name',rr->>'timeIn',rr->>'timeOut',(rr->>'minutes')::numeric,rr->>'segments',
    case when st ? 'error' then null else (st->>'id')::uuid end,case when st ? 'error' then null else st->>'className' end,p->>'fileRef')
   on conflict(source,session_date,room,raw_name,time_in) do update set time_out=excluded.time_out,minutes=excluded.minutes,segments=excluded.segments,
    student_id=coalesce(excluded.student_id,mtm_hw_private.attendance_raw.student_id),class_label=coalesce(excluded.class_label,mtm_hw_private.attendance_raw.class_label);
   n=n+1;
  end loop;
  return jsonb_build_object('ok',true,'rows',n);

 elsif act='session' then
  cls=p->>'class'; d=(p->>'date')::date;
  return coalesce((select jsonb_agg(q.x order by q.x->>'fullName') from (
   select jsonb_build_object('fullName',btrim(regexp_replace(s.full_name,'\s*[\(\[].*$','')),'homeClass',c.label,
    'movedIn',m_in.id is not null,'movedOut',m_out.id is not null,
    'status',coalesce(at.status,case when m_out.id is not null then 'chuyen_buoi' end),'source',at.source,
    'timeIn',at.time_in,'timeOut',at.time_out,'note',at.note,
    'btvn',(select jsonb_agg(jsonb_build_object('title',coalesce(l.exam->>'title',l.code),'date',coalesce(l.material->'classDates'->>c.label,l.material->>'date'),
       'best',(select max(o.score) from mtm_hw_private.btvn_report_receipts(s.id,l.code) o),
       'first',(select o.score from mtm_hw_private.btvn_report_receipts(s.id,l.code) o where o.submitted_at is not null order by o.submitted_at limit 1),
       'submissions',(select count(*) from mtm_hw_private.btvn_report_receipts(s.id,l.code) o where o.submitted_at is not null)))
     from mtm_hw_private.btvn_lessons l where l.active and l.kind='btvn' and s.class_id=any(l.class_ids)
      and coalesce(l.material->'classDates'->>c.label,l.material->>'date')::date between coalesce(m_in.from_date,d)-6 and coalesce(m_in.from_date,d))) x
   from mtm_hw_private.students s join mtm_hw_private.classes c on c.id=s.class_id
   left join mtm_hw_private.schedule_moves m_in on m_in.student_id=s.id and m_in.to_class=cls and m_in.to_date=d and m_in.cancelled_at is null
   left join mtm_hw_private.schedule_moves m_out on m_out.student_id=s.id and m_out.from_class=cls and m_out.from_date=d and m_out.cancelled_at is null
   left join mtm_hw_private.attendance at on at.student_id=s.id and at.session_date=d and at.class_label=cls
   where s.active and coalesce(s.source_identity,'') not like 'qa:%' and (c.label=cls or m_in.id is not null)) q),'[]'::jsonb);

 elsif act='moves' then
  return coalesce((select jsonb_agg(jsonb_build_object('id',m.id,'fullName',s.full_name,'from',m.from_class||' '||m.from_date,'to',m.to_class||' '||m.to_date,
    'reason',m.reason,'confirmedBy',m.confirmed_by,'at',m.created_at,'cancelled',m.cancelled_at is not null) order by m.id desc)
   from mtm_hw_private.schedule_moves m join mtm_hw_private.students s on s.id=m.student_id
   where m.from_date>=coalesce((p->>'since')::date,current_date-14) or m.to_date>=coalesce((p->>'since')::date,current_date-14)),'[]'::jsonb);
 end if;
 return jsonb_build_object('error','unknown action');
end$function$
;
CREATE OR REPLACE FUNCTION public.mtm_btvn_scorebook_before_sync063(p_from date DEFAULT '2026-10-15'::date, p_apply boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select coalesce(jsonb_agg(jsonb_build_object('studentId',s.id,'fullName',s.full_name,'className',c.label,'lessonCode',l.code,'title',l.exam->>'title','date',coalesce(l.material->'classDates'->>c.label,l.material->>'date'),'kind',l.kind,'opensAt',extract(epoch from mtm_hw_private.btvn_opens_at(l.material,c.label))*1000,'dueAt',extract(epoch from w.next_actual_class_at)*1000,'expectedDueAt',extract(epoch from w.expected_due_at)*1000,'attempts',(select coalesce(jsonb_agg(jsonb_build_object('startedAt',(dr->>'startedAt')::numeric,'submittedAt',(dr->>'submittedAt')::numeric) order by (dr->>'startedAt')::numeric),'[]') from jsonb_array_elements(case when jsonb_typeof(w.drafts)='array' then w.drafts else '[]' end) dr),'receipts',(select coalesce(jsonb_agg(receipt),'[]') from jsonb_array_elements(coalesce(w.receipts,'[]')) receipt where (receipt->>'submittedAt')::numeric>=extract(epoch from '2026-10-15T00:00:00+07:00'::timestamptz)*1000 and (l.kind<>'btvn' or (receipt->>'submittedAt')::numeric between extract(epoch from mtm_hw_private.btvn_opens_at(l.material,c.label))*1000 and extract(epoch from statement_timestamp())*1000))) order by c.label,s.full_name,l.code),'[]')
 from mtm_hw_private.students s join mtm_hw_private.classes c on c.id=s.class_id
 join mtm_hw_private.btvn_roster_scope scope on scope.singleton and scope.owner_id=s.owner_id
 join mtm_hw_private.btvn_lessons l on s.class_id=any(l.class_ids) and l.owner_id=s.owner_id
 left join mtm_hw_private.btvn_work w on w.student_id=s.id and w.lesson_code=l.code
 where s.active and c.active and l.active and coalesce(s.source_identity,'') not like 'qa:%'
 and coalesce(l.material->'classDates'->>c.label,l.material->>'date')::date>=greatest(coalesce(p_from,'2026-10-01'::date),'2026-10-01'::date)
$function$
;
select mtm_test100.refresh_reports() refreshed_reports;
commit;
