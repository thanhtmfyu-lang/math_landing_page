-- Reconcile source with the function already applied on 2026-12-08 21:08 UTC+7.
-- Source-only migration-pending; do not apply again to the current database.
create or replace function public.mtm_zalo_grades(p_zalo_id text,p_child_name text default null,p_class_name text default null)
returns jsonb language plpgsql stable security definer set search_path='' as $f$
declare ids uuid[]; audience text;
begin
 -- The caller must derive Zalo ID from authenticated host metadata, never tool args or prose.
 if nullif(btrim(p_zalo_id),'') is null then
  return jsonb_build_object('status','Cần xác minh');
 end if;
 with bound as (
  select g.student_id,'student'::text audience
   from mtm_hw_private.guardians g
   where g.zalo_uid_hs=p_zalo_id and g.status_hs='đủ' and g.confirmed_on is not null
  union
  select g.student_id,'parent'::text
   from mtm_hw_private.guardians g
   where g.zalo_uid_ph=p_zalo_id and g.status_ph='đủ' and g.confirmed_on is not null
  union
  select l.student_id,'parent'::text
   from mtm_hw_private.parent_zalo z join mtm_hw_private.parent_links l on l.phone=z.phone
   where z.zalo_id=p_zalo_id
 ), allowed as (
  select distinct s.id,b.audience from bound b
   join mtm_hw_private.students s on s.id=b.student_id and s.active
   join mtm_hw_private.classes c on c.id=s.class_id and c.owner_id=s.owner_id and c.active
   where (p_child_name is null or normalize(btrim(s.full_name),NFC)=normalize(btrim(p_child_name),NFC))
    and (p_class_name is null or normalize(btrim(c.label),NFC)=normalize(btrim(p_class_name),NFC))
 ) select array_agg(distinct id),case when bool_or(allowed.audience='parent') then 'parent' else 'student' end into ids,audience from allowed;
 if coalesce(cardinality(ids),0)<>1 then
  return jsonb_build_object('status','Cần xác minh');
 end if;
 return jsonb_build_object('status','ok','audience',audience,'report',mtm_hw_private.student_grade_report(ids[1]));
end $f$;
revoke all on function public.mtm_zalo_grades(text,text,text) from public,anon,authenticated,mtm_btvn_publisher;
grant execute on function public.mtm_zalo_grades(text,text,text) to service_role;
