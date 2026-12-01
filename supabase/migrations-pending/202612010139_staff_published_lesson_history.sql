-- Management-only readback of canonical published homework and tests.
begin;
set local lock_timeout='5s';
set local statement_timeout='30s';

create function mtm_hw_private.staff_published_history_guard139(p_day date)
returns void language plpgsql stable set search_path='' as $function$
begin
 if not exists(select 1 from public.mtm_staff s where s.user_id=auth.uid()
     and s.active and not s.must_change_password and s.role in ('ql','admin'))
    or not exists(select 1 from mtm_hw_private.btvn_publish_scope s where s.singleton) then
  raise exception 'STAFF_PUBLISHED_HISTORY_FORBIDDEN' using errcode='42501';
 end if;
 if p_day is null or not isfinite(p_day)
    or p_day>=date_trunc('week',statement_timestamp() at time zone 'Asia/Ho_Chi_Minh')::date then
  raise exception 'STAFF_PUBLISHED_HISTORY_INVALID_DAY' using errcode='22023';
 end if;
end
$function$;

create function mtm_hw_private.staff_published_history_source139(source_exam jsonb,source_version text)
returns boolean language sql immutable set search_path='' as $function$
 select case
  when source_version ~ '^[a-f0-9]{64}$' and jsonb_typeof(source_exam->'questions')='array'
  then jsonb_array_length(source_exam->'questions') between 1 and 300
  else false
 end
$function$;

create function mtm_hw_private.staff_published_history_upload_receipt139(u mtm_hw_private.lesson_uploads,p_class_id uuid)
returns boolean language sql immutable set search_path='' as $function$
 select coalesce(u.homework_path is not null
   and u.checkpoint->'publish_receipts'->(p_class_id::text)->>'lesson_code'='web-'||replace(u.id::text,'-','')
   and u.checkpoint->'publish_receipts'->(p_class_id::text)->'receipt'->>'status' in ('da_dang','already_published'),false)
$function$;

-- Share the same exact class/date/lesson match between the list and the viewer.
create function mtm_hw_private.staff_published_history_matches139(p_day date,p_class_id uuid,p_lesson_code text)
returns table(class_id uuid,class_name text,lesson mtm_hw_private.btvn_lessons,start_time text,has_second boolean)
language sql stable set search_path='' as $function$
 select c.id,c.label,l,
  case when snapshot.matches_class and snapshot.upload_day=snapshot.requested_day
    and u.start_times->>c.id::text ~ '^([01][0-9]|2[0-3]):[0-5][0-9](:[0-5][0-9])?$'
    then left(u.start_times->>c.id::text,5) end,
  -- SQL102 commits this row with a new publication or adds it to an exact
  -- active primary version. A later add has no original-upload checkpoint.
  l.kind='btvn' and mtm_hw_private.staff_published_history_source139(p.exam,p.source_version)
 from mtm_hw_private.btvn_publish_scope sc
 join mtm_hw_private.classes c on c.owner_id=sc.owner_id and c.id=any(sc.class_ids)
   and c.active and not c.is_test
 join mtm_hw_private.btvn_lessons l on l.owner_id=sc.owner_id and c.id=any(l.class_ids)
   and l.active and l.publish_status='da_dang' and not l.is_test
 left join mtm_hw_private.lesson_uploads u on u.id=case when l.code ~ '^web-[a-f0-9]{32}$' then substr(l.code,5)::uuid end
 left join mtm_hw_private.btvn_second_papers p on p.lesson_code=l.code
 cross join lateral (select not u.is_test and c.id=any(u.class_ids) as matches_class,
   coalesce(u.class_dates->>c.id::text,u.lesson_date::text) as upload_day,
   to_char(p_day,'YYYY-MM-DD') as requested_day) snapshot
 where sc.singleton
   and (p_class_id is null or c.id=p_class_id)
   and (p_lesson_code is null or l.code=p_lesson_code)
   and l.code ~ '^[a-z0-9][a-z0-9-]{0,159}$'
   and l.kind in ('btvn','kiem-tra','kiem-tra-thang')
   and (l.kind<>'kiem-tra' or (l.assessment_id is not null and cardinality(l.class_ids)=1))
   and mtm_hw_private.lesson_history_day109(l.material,c.label)=p_day
   and mtm_hw_private.staff_published_history_source139(l.exam,l.source_version)
   -- Preserve the active assignment while a newer intake processes or fails.
   -- Apply SQL110's version ordering to eligible publications for this class,
   -- with the exact canonical row and the receipt written together by the publisher.
   and not exists(
    select 1 from mtm_hw_private.lesson_uploads n
    join mtm_hw_private.btvn_lessons replacement on replacement.code='web-'||replace(n.id::text,'-','')
     and replacement.owner_id=l.owner_id and replacement.kind=l.kind and replacement.active
     and replacement.publish_status='da_dang' and not replacement.is_test and c.id=any(replacement.class_ids)
    where snapshot.matches_class and n.id<>u.id and not n.is_test and n.work_kind=u.work_kind
     and n.class_ids @> array[c.id]
     -- An older grouped upload can lack a class date. Its published per-class
     -- date overrides the upload's representative day for that class.
     and (snapshot.upload_day=snapshot.requested_day
       or (u.class_dates->>c.id::text is null and l.material->'classDates'->>c.label=snapshot.requested_day))
     and (coalesce(n.class_dates->>c.id::text,n.lesson_date::text)=snapshot.requested_day
       or (n.class_dates->>c.id::text is null and replacement.material->'classDates'->>c.label=snapshot.requested_day))
     and ((l.kind='btvn' and u.work_kind='homework'
       and ((n.group_key=u.group_key and n.version>u.version) or n.created_at>u.created_at))
      or (l.kind='kiem-tra' and u.work_kind='exam' and l.assessment_id=u.assessment_id
       and n.assessment_id=u.assessment_id and replacement.assessment_id=u.assessment_id
       and cardinality(replacement.class_ids)=1 and n.version>u.version))
     and mtm_hw_private.lesson_history_day109(replacement.material,c.label)=p_day
     and mtm_hw_private.staff_published_history_source139(replacement.exam,replacement.source_version)
     and mtm_hw_private.staff_published_history_upload_receipt139(n,c.id)
   )
$function$;

create function public.mtm_staff_published_lesson_history(p_day date)
returns jsonb language plpgsql stable security definer set search_path='' as $function$
declare entries jsonb;
begin
 perform mtm_hw_private.staff_published_history_guard139(p_day);
 select coalesce(jsonb_agg(jsonb_build_object(
   'lessonCode',item.lesson_code,'classId',item.class_id,'className',item.class_name,
   'startTime',item.start_time,'title',item.title,'kind',item.kind,'hasSecondPaper',item.has_second
  ) order by item.start_time nulls last,item.class_name,item.title,item.lesson_code,item.class_id),'[]'::jsonb)
 into entries
 from (
  select m.class_id,m.class_name,(m.lesson).code lesson_code,m.start_time,
   coalesce(nullif(btrim((m.lesson).exam->>'title'),''),nullif(btrim((m.lesson).material->>'title'),''),(m.lesson).code) title,
   case when (m.lesson).kind='btvn' then 'homework' else 'exam' end kind,
   m.has_second
  from mtm_hw_private.staff_published_history_matches139(p_day,null,null) m
 ) item;
 return jsonb_build_object('day',p_day,'entries',entries);
end
$function$;

-- Keep the question/asset projection of SQL120, with no dependency on an
-- upload receipt. The caller must first authorize an exact canonical row.
create function mtm_hw_private.staff_published_history_questions139(
 source_exam jsonb,source_assets jsonb,lesson_code text,source_version text
) returns jsonb language plpgsql immutable set search_path='' as $function$
declare preview jsonb; questions jsonb; sections jsonb;
 question_pdf jsonb; question_document jsonb; question_assets jsonb;
begin
 if not mtm_hw_private.staff_published_history_source139(source_exam,source_version) then
  raise exception 'STAFF_PUBLISHED_HISTORY_NOT_FOUND' using errcode='P0002';
 end if;
 select jsonb_agg(
  mtm_hw_private.lesson_preview_scalars120(q,array[
    'id','kind','sourceRef','prompt','text','sourcePdfPage','maxMillipoints','mode','convertedFrom'
  ]) || jsonb_strip_nulls(jsonb_build_object(
    'choices',mtm_hw_private.lesson_preview_array120(q->'choices','string'),
    'statements',mtm_hw_private.lesson_preview_array120(q->'statements','string'),
    'pointsByCorrectCount',mtm_hw_private.lesson_preview_array120(q->'pointsByCorrectCount','number'),
    'maxPoints',case when jsonb_typeof(q->'maxPoints')='object'
      then mtm_hw_private.lesson_preview_scalars120(q->'maxPoints',array['numerator','denominator']) end,
    'sourceContent',case when crops<>'[]'::jsonb then jsonb_build_object('questions',crops) end
  )) order by position)
 into questions from jsonb_array_elements(source_exam->'questions') with ordinality src(q,position)
 cross join lateral (select mtm_hw_private.lesson_preview_crops120(q->'sourceContent'->'questions') crops) image;

 preview:=mtm_hw_private.lesson_preview_scalars120(source_exam,array[
  'id','title','grade','period','durationMinutes','questionCount','versionHash','rubricVersion','sourceHash','sourceRef',
  'publicationVerified','questionDisplayVerified','rubricVerified','answerKeyVerified','answerKeyVersion','sourceComplete'
 ]) || jsonb_build_object('responseMode','questions-only','questions',questions);
 if jsonb_typeof(source_exam->'sections')='array' then
  select jsonb_agg(mtm_hw_private.lesson_preview_scalars120(s,array['label','kind','count']) order by position)
  into sections from jsonb_array_elements(source_exam->'sections') with ordinality src(s,position);
  if sections is not null then preview:=preview||jsonb_build_object('sections',sections);end if;
 end if;
 if jsonb_typeof(source_exam->'sourceMaterial')='object' then
  preview:=preview||jsonb_build_object('sourceMaterial',
   mtm_hw_private.lesson_preview_scalars120(source_exam->'sourceMaterial',array['title','publisher','version','locator']));
 end if;
 preview:=preview||jsonb_build_object('sourceInstructions',mtm_hw_private.lesson_preview_crops120(source_exam->'sourceInstructions'));

 question_pdf:=source_exam->'sourcePdf';
 if question_pdf->'verified'='true'::jsonb and question_pdf->>'sha256' ~ '^[0-9a-f]{64}$'
  and question_pdf->>'url'='/exam-assets/'||(question_pdf->>'sha256')||'.pdf' then
  preview:=preview||jsonb_build_object('sourcePdf',
   mtm_hw_private.lesson_preview_scalars120(question_pdf,array['url','sha256','bytes','totalPages','verified'])
   ||jsonb_strip_nulls(jsonb_build_object('questionPages',mtm_hw_private.lesson_preview_array120(question_pdf->'questionPages','number'))));
 end if;
 question_document:=source_exam->'mtmDocuments'->'questions';
 if question_document->>'sha256' ~ '^[0-9a-f]{64}$'
  and question_document->>'url'='/exam-assets/'||(question_document->>'sha256')||'.pdf' then
  preview:=preview||jsonb_build_object('mtmDocuments',jsonb_build_object('questions',
   mtm_hw_private.lesson_preview_scalars120(question_document,array['url','sha256'])));
 end if;

 with refs(path,digest) as (
  select crop->>'path',crop->>'sha256' from jsonb_array_elements(preview->'sourceInstructions') crop
  union
  select crop->>'path',crop->>'sha256' from jsonb_array_elements(questions) q
  cross join lateral jsonb_array_elements(coalesce(q->'sourceContent'->'questions','[]'::jsonb)) crop
  union
  select ltrim(preview->'sourcePdf'->>'url','/'),preview->'sourcePdf'->>'sha256'
  union
  select ltrim(preview->'mtmDocuments'->'questions'->>'url','/'),preview->'mtmDocuments'->'questions'->>'sha256'
 )
 select coalesce(jsonb_agg(mtm_hw_private.lesson_preview_scalars120(a,array[
  'path','sha256','storage_path','content_type','bytes'
 ]) order by ref.path),'[]'::jsonb) into question_assets
 from jsonb_array_elements(case when jsonb_typeof(source_assets)='array' then source_assets else '[]'::jsonb end) a
 join refs ref on ref.path=a->>'path' and ref.digest=a->>'sha256'
 where a->>'storage_path'='btvn/'||lesson_code||'/'||source_version||'/'||ref.path
  and (case when ref.path like '%.pdf' then a->>'content_type'='application/pdf' else a->>'content_type'='image/png' end)
  and jsonb_typeof(a->'bytes')='number' and a->'bytes' >= '8'::jsonb and a->'bytes' <= '15728640'::jsonb;
 return jsonb_build_object('exam',preview,'assets',question_assets);
end
$function$;

create function public.mtm_staff_published_history_preview(p_day date,p_class_id uuid,p_lesson_code text,p_paper integer)
returns jsonb language plpgsql stable security definer set search_path='' as $function$
declare found_lesson record; lesson mtm_hw_private.btvn_lessons;
 second mtm_hw_private.btvn_second_papers; source_exam jsonb; source_assets jsonb; source_version text;
 projection jsonb;
begin
 perform mtm_hw_private.staff_published_history_guard139(p_day);
 if p_class_id is null or coalesce(p_lesson_code,'') !~ '^[a-z0-9][a-z0-9-]{0,159}$'
    or p_paper is null or p_paper not in (1,2) then
  raise exception 'STAFF_PUBLISHED_HISTORY_INVALID_REQUEST' using errcode='22023';
 end if;
 select m.* into found_lesson from mtm_hw_private.staff_published_history_matches139(p_day,p_class_id,p_lesson_code) m;
 if not found then raise exception 'STAFF_PUBLISHED_HISTORY_NOT_FOUND' using errcode='P0002';end if;
 lesson:=found_lesson.lesson;
 if p_paper=2 then
  if found_lesson.has_second is not true then raise exception 'STAFF_PUBLISHED_HISTORY_NOT_FOUND' using errcode='P0002';end if;
  select p.* into second from mtm_hw_private.btvn_second_papers p where p.lesson_code=lesson.code;
  if not found then raise exception 'STAFF_PUBLISHED_HISTORY_NOT_FOUND' using errcode='P0002';end if;
  source_exam:=second.exam;source_assets:=second.assets;source_version:=second.source_version;
 else
  source_exam:=lesson.exam;source_assets:=lesson.assets;source_version:=lesson.source_version;
 end if;
 projection:=mtm_hw_private.staff_published_history_questions139(source_exam,source_assets,lesson.code,source_version);
 return jsonb_build_object(
  'day',p_day,'classId',p_class_id,'className',found_lesson.class_name,
  'kind',case when lesson.kind='btvn' then 'homework' else 'exam' end,
  'paper',p_paper,'lessonCode',lesson.code,'sourceVersion',source_version,
  'title',coalesce(nullif(btrim(projection->'exam'->>'title'),''),nullif(btrim(lesson.material->>'title'),''),lesson.code)
 )||projection;
end
$function$;

-- This installation can grant new functions to additional roles by default.
do $acl$
declare f record;g record;role_name text;
begin
 for f in select p.oid::regprocedure signature,p.proowner,p.proacl from pg_proc p
  where p.oid in (
   'mtm_hw_private.staff_published_history_guard139(date)'::regprocedure,
   'mtm_hw_private.staff_published_history_source139(jsonb,text)'::regprocedure,
   'mtm_hw_private.staff_published_history_upload_receipt139(mtm_hw_private.lesson_uploads,uuid)'::regprocedure,
   'mtm_hw_private.staff_published_history_matches139(date,uuid,text)'::regprocedure,
   'mtm_hw_private.staff_published_history_questions139(jsonb,jsonb,text,text)'::regprocedure,
   'public.mtm_staff_published_lesson_history(date)'::regprocedure,
   'public.mtm_staff_published_history_preview(date,uuid,text,integer)'::regprocedure
  ) loop
  for g in select distinct grantee from aclexplode(coalesce(f.proacl,acldefault('f',f.proowner))) where grantee<>f.proowner loop
   role_name:=case when g.grantee=0 then 'public' else quote_ident((select rolname from pg_roles where oid=g.grantee)) end;
   execute format('revoke all on function %s from %s',f.signature,role_name);
  end loop;
 end loop;
end
$acl$;
grant execute on function public.mtm_staff_published_lesson_history(date),
 public.mtm_staff_published_history_preview(date,uuid,text,integer) to authenticated;
notify pgrst,'reload schema';
commit;
