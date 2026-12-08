-- DIEM-HS-WEB-BOT-20261208: one read model; no grade/receipt/roster mutation.
begin;
set local lock_timeout='2s';
set local statement_timeout='20s';
create or replace function mtm_hw_private.student_grade_report(p_student uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $f$
declare s mtm_hw_private.students;c mtm_hw_private.classes;hw jsonb;papers jsonb;
begin
 select * into s from mtm_hw_private.students where id=p_student and active;
 select * into c from mtm_hw_private.classes where id=s.class_id and owner_id=s.owner_id and active;
 if s.id is null or c.id is null
  or coalesce(mtm_hw_private.nghi_tu(s.id)<=(statement_timestamp() at time zone 'Asia/Ho_Chi_Minh')::date,false)
  or mtm_hw_private.student_is_paused(s.id,(statement_timestamp() at time zone 'Asia/Ho_Chi_Minh')::date)
 then raise exception 'Student unavailable' using errcode='42501';end if;
 select coalesce(jsonb_agg(payload order by lesson_day desc,code),'[]'::jsonb) into hw from (
  select l.code,coalesce(l.material->'classDates'->>ac.label,l.material->>'date') as lesson_day,
   jsonb_build_object('lessonCode',l.code,'title',coalesce(nullif(l.material->>'homeworkTitle',''),nullif(l.material->>'title',''),'Bài tập về nhà'),
    'date',coalesce(l.material->'classDates'->>ac.label,l.material->>'date'),
    'assignedAt',extract(epoch from mtm_hw_private.btvn_opens_at(l.material,ac.label))*1000,
    'dueAt',extract(epoch from coalesce(mtm_hw_private.btvn_override_due(s.id,l.code),w.expected_due_at,
      mtm_hw_private.btvn_planned_due(ac.label,coalesce(l.material->'classDates'->>ac.label,l.material->>'date')::date)))*1000,
    'bestScore',a.best,'submittedAt',a.submitted,
    'status',case when a.best>=7 then 'Đạt' when a.best is not null then 'Chưa đạt – làm lại để cải thiện'
      when a.submitted is not null then 'Đang chấm' else 'Chưa làm' end,
    'attempts',coalesce(a.attempts,'[]'::jsonb)) as payload
  from mtm_hw_private.btvn_lessons l
  cross join lateral (select mtm_hw_private.btvn_access_class(s.id,l.code) label) ac
  left join mtm_hw_private.btvn_work w on w.student_id=s.id and w.lesson_code=l.code
  left join lateral (
   select max(r.score) best,max(r.submitted_at) submitted,
    jsonb_agg(jsonb_build_object('number',coalesce((r.receipt->>'attemptNumber')::int,1),
      'submittedAt',r.submitted_at,'score',r.score,
      'questions',coalesce((select jsonb_agg(jsonb_build_object('number',q.n,'part',case q.row->>'type' when 'TN' then 'Trắc nghiệm' when 'DS' then 'Đúng sai' when 'TLN' then 'Trả lời ngắn' else 'Tự luận' end,
       'earned',case when q.row->>'status'='graded' and (q.row->'earned'->>'denominator')::numeric>0 then round((q.row->'earned'->>'numerator')::numeric/(q.row->'earned'->>'denominator')::numeric,4) end,
       'maximum',case when (q.row->'maxScore'->>'denominator')::numeric>0 then round((q.row->'maxScore'->>'numerator')::numeric/(q.row->'maxScore'->>'denominator')::numeric,4) end)
       order by q.n) from jsonb_array_elements(coalesce(r.receipt->'mtm'->'rows','[]'::jsonb)) with ordinality q(row,n)), '[]'::jsonb))
     order by r.submitted_at desc) attempts
   from mtm_hw_private.btvn_report_receipts(s.id,l.code) r
  ) a on true
  where l.owner_id=s.owner_id and l.active and l.publish_status='da_dang' and l.kind='btvn'
   and (not l.is_test or s.is_test) and ac.label is not null
   and mtm_hw_private.btvn_opens_at(l.material,ac.label)<=statement_timestamp()
 ) rows;
 -- Only canonical official monthly records. Online auto-grades are never read here.
 select coalesce(jsonb_agg(payload order by month_key desc,paper_no),'[]'::jsonb) into papers from (
  select distinct on (month_key,paper_no) month_key,paper_no,
   jsonb_build_object('month',month_key,'paper',paper_no,'score',score,'status',case when score is null then 'Đang chấm' else 'Đã có điểm' end) as payload
  from (
   select substring(p.test_code from '^thi-thang-([0-9]{4}-[0-9]{2})-ma-[12]$') as month_key,
    right(p.test_code,1)::int as paper_no,case when count(*)=1 and max(p.unit)='điểm' and max(p.max_score)=10 and max(p.score) between 7 and 10 then max(p.score) end score,0 priority
   from mtm_hw_private.paper_scores p where p.student_id=s.id and p.superseded_by is null
    and p.test_code ~ '^thi-thang-[0-9]{4}-[0-9]{2}-ma-[12]$'
   group by p.test_code
   union all
   select substring(l.code from '^thi-thang-([0-9]{4}-[0-9]{2})-'),right(l.code,1)::int,null::numeric,1
   from mtm_hw_private.btvn_lessons l where l.owner_id=s.owner_id and s.class_id=any(l.class_ids)
    and l.active and (not l.is_test or s.is_test) and l.kind='kiem-tra-thang'
    and l.code ~ '^thi-thang-[0-9]{4}-[0-9]{2}-.+-thi-ma-[12]$'
    and l.opens_at<=statement_timestamp()
  ) candidates order by month_key,paper_no,priority
 ) official;
 return jsonb_build_object('generatedAt',extract(epoch from statement_timestamp())*1000,'homework',hw,'monthly',papers);
end $f$;
revoke all on function mtm_hw_private.student_grade_report(uuid) from public,anon,authenticated,service_role,mtm_btvn_publisher;
create or replace function public.mtm_student_grades(p_session text)
returns jsonb language plpgsql security definer set search_path='' as $f$
begin return mtm_hw_private.student_grade_report(mtm_hw_private.btvn_student(p_session));end $f$;
revoke all on function public.mtm_student_grades(text) from public,anon,authenticated,mtm_btvn_publisher;
grant execute on function public.mtm_student_grades(text) to service_role;
create or replace function public.mtm_zalo_grades(p_zalo_id text,p_child_name text default null,p_class_name text default null)
returns jsonb language plpgsql stable security definer set search_path='' as $f$
declare ids uuid[];
begin
 -- Zalo ID must be obtained by a trusted tool from the incoming private chat, never from message text.
 select array_agg(distinct s.id) into ids
 from mtm_hw_private.parent_zalo z join mtm_hw_private.parent_links l on l.phone=z.phone
 join mtm_hw_private.students s on s.id=l.student_id and s.active
 join mtm_hw_private.classes c on c.id=s.class_id and c.owner_id=s.owner_id and c.active
 where z.zalo_id=p_zalo_id and (p_child_name is null or normalize(btrim(s.full_name),NFC)=normalize(btrim(p_child_name),NFC))
  and (p_class_name is null or c.label=p_class_name);
 if coalesce(cardinality(ids),0)<>1 then
  return jsonb_build_object('status','Cần xác minh','message','Phụ huynh cho thầy họ tên và lớp của con đã ghép với Zalo này ạ. Có thể xem tại https://minhthanhmath.vn/phu-huynh.');end if;
 return jsonb_build_object('status','ok','report',mtm_hw_private.student_grade_report(ids[1]));
end $f$;
revoke all on function public.mtm_zalo_grades(text,text,text) from public,anon,authenticated,mtm_btvn_publisher;
grant execute on function public.mtm_zalo_grades(text,text,text) to service_role;
create or replace function public.mtm_parent_grades(p_session text,p_student_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $f$
declare ph text=mtm_hw_private.ph_session_phone(p_session);
begin
 if ph is null or not exists(select 1 from mtm_hw_private.parent_links l where l.phone=ph and l.student_id=p_student_id) then
  raise exception 'Not your child' using errcode='42501';end if;
 return mtm_hw_private.student_grade_report(p_student_id);
end $f$;
revoke all on function public.mtm_parent_grades(text,uuid) from public,anon,authenticated,mtm_btvn_publisher;
grant execute on function public.mtm_parent_grades(text,uuid) to service_role;
-- QA UI can display only the authenticated parent's already linked children, including is_test.
-- It does not turn a real account into a test account or affect any report exclusions.
create or replace function public.mtm_parent_grade_children(p_session text)
returns jsonb language sql stable security definer set search_path='' as $f$
 select public.mtm_ph_children(p_session)
$f$;
revoke all on function public.mtm_parent_grade_children(text) from public,anon,authenticated,mtm_btvn_publisher;
grant execute on function public.mtm_parent_grade_children(text) to service_role;
commit;
