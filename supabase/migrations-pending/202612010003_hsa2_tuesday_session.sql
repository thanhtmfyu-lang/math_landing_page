-- Scope: HSA.2 Tuesday session read only, effective 2026-12-01.
begin;
set local lock_timeout='5s';
set local statement_timeout='30s';
do $guard$ begin
 if md5(pg_get_functiondef('public.mtm_dd_api15(jsonb)'::regprocedure))<>'d4f9faf8cc8a5d716e20f108dc782135'
 then raise exception 'HSA2 session API source changed';end if;
end $guard$;
CREATE OR REPLACE FUNCTION public.mtm_dd_api15(p jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare body jsonb=p; act text=p->>'action'; src text; phash text; existing mtm_hw_private.sync_commands;
 cid uuid; res jsonb='{}'::jsonb; summary jsonb; stat text; err text; oldctx text; events_n bigint; standard boolean=false;
 exec_n integer=1; failure_type text;
 mutating text[]=array['move','cancel_move','mark','raw','alias','tkb','guardian_upsert','transfer','cancel_transfer','student_upsert',
  'student_deactivate','student_reactivate','feedback_add','pin_reset','profile_update','phone_add','btvn_extend','btvn_allow_late','btvn_retry','btvn_override_cancel',
  'student_profile_update','paper_score_record','class_upsert','sync_tick','sync_requeue','student_schedule_set','student_schedule_cancel','student_pause','student_pause_cancel','lifecycle_retry','student_trial_set'];
begin
 -- Các action giám sát không đi qua API cũ, do đó không áp lệnh chuyển/nghỉ đến hạn.
 -- HSA2-CA-T3-20261201: the legacy session read lists all home-class members.
 -- For the added Tuesday slot, return only the canonical effective roster.
 if act='session' and body->>'class'='2K9 HSA (THỨ 5)'
  and coalesce(body->>'date','') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
  if (body->>'date')::date>=date '2026-12-01' and extract(isodow from (body->>'date')::date)=2 then
   return coalesce((select jsonb_agg(x order by x->>'fullName')
    from jsonb_array_elements(public.mtm_dd_api14(body)) x
    where exists(select 1 from mtm_hw_private.hv_ca_rows_real100((body->>'date')::date,(body->>'date')::date) r
     where r.ca_lop=body->>'class' and r.gio='19:00-22:00' and r.hoc_sinh=x->>'fullName')),'[]'::jsonb);
  end if;
 end if;
 if act='sync_status' then return mtm_hw_private.sync_status(p); end if;
 if act='sync_claim' then return mtm_hw_private.sync_claim(p); end if;
 if act='sync_ack' then return mtm_hw_private.sync_ack(p); end if;
 if act='sync_execute' then
  standard=true; body=p->'command'; src=p->>'sourceMsg';
  if jsonb_typeof(body)<>'object' or body is null then return jsonb_build_object('error','need_command'); end if;
  act=body->>'action';
  if not (act=any(mutating)) or act is null then return jsonb_build_object('error','unsupported_command'); end if;
  if coalesce(body->>'sourceMsg','')<>'' and body->>'sourceMsg' is distinct from src then return jsonb_build_object('error','source_mismatch'); end if;
  body=body||jsonb_build_object('sourceMsg',src);
 else src=body->>'sourceMsg'; end if;
 if coalesce(src,'')='' then
  if standard then return jsonb_build_object('error','need_source_msg'); end if;
  -- Client cũ còn chạy; trigger vẫn tạo outbox với source_missing=true.
  return mtm_hw_private.sync_dispatch(body);
 end if;
 if not (act=any(mutating)) then return mtm_hw_private.sync_dispatch(body); end if;
 if length(src)>300 or src ~ E'[\\r\\n]' then return jsonb_build_object('error','invalid_source_msg'); end if;
 phash=encode(extensions.digest((body-'sourceMsg')::text,'sha256'),'hex');
 perform pg_advisory_xact_lock(hashtextextended('mtm-sync:'||src,0));
 select * into existing from mtm_hw_private.sync_commands where source_msg=src;
 if found then
  if existing.payload_hash<>phash or existing.action<>act then return jsonb_build_object('error','source_conflict','commandId',existing.id); end if;
  if existing.status='failed' and existing.failure_kind='transient' and existing.execution_attempts<3 then
   update mtm_hw_private.sync_commands set status='running',execution_attempts=execution_attempts+1,
    last_sqlstate=null,failure_kind=null,result_summary='{}',completed_at=null where id=existing.id
    returning execution_attempts into exec_n;
   cid=existing.id;
  else
   return existing.result_summary||jsonb_build_object('duplicate',true,'commandId',existing.id,'syncStatus',existing.status);
  end if;
 else
  insert into mtm_hw_private.sync_commands(source_msg,action,payload_hash) values(src,act,phash) returning id into cid;
 end if;
 oldctx=coalesce(current_setting('mtm.sync_command_id',true),'');
 perform set_config('mtm.sync_command_id',cid::text,true);
 begin
  res=mtm_hw_private.sync_dispatch(body);
  if res is null or jsonb_typeof(res)<>'object' then raise exception using errcode='PZ002',message='dispatch_result_invalid';end if;
  stat=case when res ? 'error' then 'rejected' when jsonb_path_exists(res,'$.**.error') then 'partial' else 'applied' end;
  if stat='rejected' or (standard and stat='partial') then raise exception using errcode='PZ001',message='standard_command_rejected';end if;
 exception when sqlstate 'PZ001' then
  res=coalesce(res,'{}'::jsonb)||jsonb_build_object('ok',false,'rolledBack',true);
  if not (res ? 'error') then res=res||jsonb_build_object('error','batch_rejected');end if;
  stat='rejected';
 when sqlstate '40001' or sqlstate '40P01' or sqlstate '55P03' or sqlstate '57014' then
  get stacked diagnostics err=returned_sqlstate;
  res=jsonb_build_object('error','command_failed','sqlstate',err);stat='failed';failure_type='transient';
 when others then
  get stacked diagnostics err=returned_sqlstate;
  res=jsonb_build_object('error','command_failed','sqlstate',err);stat='failed';failure_type='permanent';
 end;
 perform set_config('mtm.sync_command_id',oldctx,true);
 select count(*) into events_n from mtm_hw_private.sync_events where command_id=cid;
 if stat in ('rejected','failed') then
  -- Biến PL/pgSQL còn giữ giá trị sau savepoint rollback. Không trả/lưu bất kỳ ID hay số đếm nghiệp vụ nào từ res cũ.
  summary=jsonb_strip_nulls(jsonb_build_object('ok',false,'error',coalesce(res->>'error','command_'||stat),
   'sourceError',case when res->>'error' ~ '^[A-Za-z0-9_ -]{1,80}$' then res->>'error' end,
   'eventCount',0,'rolledBack',true,'sqlstate',err,'failureKind',failure_type,'executionAttempts',exec_n,
   'retryable',stat='failed' and failure_type='transient' and exec_n<3,
   'retryExhausted',stat='failed' and failure_type='transient' and exec_n>=3));
  res=summary;
 else
  summary=jsonb_build_object('ok',stat='applied','eventCount',events_n,'executionAttempts',exec_n);
  -- Chỉ giữ ID/đếm/phiên bản đã thật sự được ghi, không giữ tên hoặc nội dung cá nhân từ response cũ.
  summary=summary||coalesce((select jsonb_object_agg(k,v) from jsonb_each(res) x(k,v)
   where k in ('studentId','classId','moveId','transferId','leaveId','overrideId','scoreId','ruleId','pauseId','deliveryId','version','created','applied','transfersApplied','leavesApplied','trial','lifecycleQuarantined','lifecycleReadyRetry','retryNumber','retryWindow','lifetimeAttempts')
    and (jsonb_typeof(v) in ('number','boolean') or (jsonb_typeof(v)='string' and (v#>>'{}') ~ '^[0-9a-f-]{36}$'))),'{}'::jsonb);
  if res->'student'->>'id' ~ '^[0-9a-f-]{36}$' then summary=summary||jsonb_build_object('studentId',res->'student'->'id');end if;
 end if;
 update mtm_hw_private.sync_commands set status=stat,result_summary=summary,last_sqlstate=err,failure_kind=failure_type,completed_at=clock_timestamp() where id=cid;
 if stat in ('rejected','failed') then return res||jsonb_build_object('commandId',cid,'syncStatus',stat);end if;
 return res||jsonb_build_object('commandId',cid,'syncStatus',stat,'eventCount',events_n,'propagation','pending_readback');
end$function$
;
commit;
