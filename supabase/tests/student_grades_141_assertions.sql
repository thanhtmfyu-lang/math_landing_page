create temporary table grade_qa141(name text,passed boolean) on commit drop;
do $qa$
declare o uuid=(select owner_id from mtm_hw_private.classes where active limit 1);
 c uuid=gen_random_uuid();a uuid=gen_random_uuid();b uuid=gen_random_uuid();tok text=mtm_hw_private.random_token();r jsonb;code text='qa-grade141-'||gen_random_uuid()::text;
begin
 insert into mtm_hw_private.classes(id,owner_id,label,grade,active,is_test) values(c,o,'2K9 QA GRADES 141 '||c::text,12,true,true);
 insert into mtm_hw_private.students(id,owner_id,class_id,full_name,school,school_class,public_alias,active,is_test) values
 (a,o,c,'QA Grade A','QA','12A','MTM-'||upper(substr(md5(a::text),1,12)),true,true),(b,o,c,'QA Grade B','QA','12A','MTM-'||upper(substr(md5(b::text),1,12)),true,true);
 insert into mtm_hw_private.btvn_identity_sessions(digest,student_id,expires_at) values(mtm_hw_private.token_digest('btvn-identity',tok),a,clock_timestamp()+interval '2 minutes');
 insert into mtm_hw_private.btvn_lessons(code,owner_id,class_ids,material,exam,active,publish_status,source_version,is_test,kind)
 values(code,o,array[c],jsonb_build_object('lessonCode',code,'title','QA Homework','date','2026-12-01','opensAt',1796100000000,'classNames',jsonb_build_array('2K9 QA GRADES 141 '||c::text)),
  '{"id":"qa-grade141","questions":[]}'::jsonb,true,'da_dang','qa141',true,'btvn');
 insert into mtm_hw_private.btvn_work(student_id,lesson_code,drafts,receipts,revision,expected_due_at)
 values(a,code,'[]',jsonb_build_array(
 jsonb_build_object('attemptId','qa1','attemptNumber',1,'submittedAt',1796400000000,'score',5.0),
 jsonb_build_object('attemptId','qa2','attemptNumber',2,'submittedAt',1796500000000,'score',9.0),
 jsonb_build_object('attemptId','qa3','attemptNumber',3,'submittedAt',1796600000000,'score',7.0)),0,'2026-12-03T12:00:00Z') on conflict(student_id,lesson_code) do update set receipts=excluded.receipts,expected_due_at=excluded.expected_due_at;
 r=public.mtm_student_grades(tok);
 if (r->'homework'->0->>'bestScore')::numeric is distinct from 9 then raise exception 'BEST_SCORE';end if;
 if jsonb_array_length(r->'homework')<>1 or jsonb_array_length(r->'homework'->0->'attempts')<>3 then raise exception 'REPORT_SCOPE_OR_ATTEMPTS';end if;
 insert into grade_qa141 values('BTVN highest score includes attempts after due date',true);
 if jsonb_array_length(mtm_hw_private.student_grade_report(b)->'homework'->0->'attempts')<>0 then raise exception 'CROSS_STUDENT';end if;
 insert into grade_qa141 values('Student A session has no student B scores',true);
 begin perform public.mtm_student_grades(repeat('0',64));raise exception 'INVALID_SESSION_ACCEPTED';exception when sqlstate '42501' then null;end;
 insert into grade_qa141 values('Unknown session denied',true);
 insert into mtm_hw_private.paper_scores(student_id,test_code,test_date,subject,score,max_score,unit,source_msg)
 values(a,'thi-thang-2026-12-ma-1','2026-12-01','QA Monthly',7.35,10,'điểm','qa141');
 r=public.mtm_student_grades(tok);
 if (r->'monthly'->0->>'score')::numeric is distinct from 7.35 then raise exception 'MONTHLY_OFFICIAL';end if;
 if jsonb_array_length(mtm_hw_private.student_grade_report(b)->'monthly')<>0 then raise exception 'MONTHLY_CROSS';end if;
 insert into grade_qa141 values('Monthly reads canonical official score only for its student',true);
 insert into mtm_hw_private.paper_scores(student_id,test_code,test_date,subject,score,max_score,unit,source_msg)
 values(a,'thi-thang-2026-12-ma-1','2026-12-02','QA Monthly',8,10,'điểm','qa141-duplicate');
 r=public.mtm_student_grades(tok);
 if r->'monthly'->0->'score'<>'null'::jsonb then raise exception 'AMBIGUOUS_MONTHLY';end if;
 insert into grade_qa141 values('Ambiguous active official records fail closed as pending',true);
 insert into mtm_hw_private.btvn_lessons(code,owner_id,class_ids,material,exam,active,publish_status,source_version,is_test,kind,opens_at,closes_at)
 values('thi-thang-2026-11-'||c::text||'-thi-ma-2',o,array[c],jsonb_build_object('title','QA Monthly','date','2026-11-01','classNames',jsonb_build_array('2K9 QA GRADES 141 '||c::text)),
 '{"id":"qa-monthly","questions":[]}'::jsonb,true,'da_dang','qa141',true,'kiem-tra-thang','2026-11-01T12:00:00Z','2026-11-01T14:00:00Z');
 r=public.mtm_student_grades(tok);
 if not exists(select 1 from jsonb_array_elements(r->'monthly') m where m->>'month'='2026-11' and m->'score'='null'::jsonb and m->>'status'='Đang chấm') then raise exception 'MONTHLY_PENDING';end if;
 insert into grade_qa141 values('Exam without a canonical official score is pending',true);


 if has_function_privilege('anon','public.mtm_student_grades(text)','EXECUTE')
 or has_function_privilege('authenticated','public.mtm_student_grades(text)','EXECUTE')
 or has_function_privilege('anon','public.mtm_zalo_grades(text,text,text)','EXECUTE') then raise exception 'PUBLIC_GRADES';end if;
 insert into grade_qa141 values('Anonymous and authenticated cannot call service-only grade RPCs',true);
 if r::text ~ 'answer|correctAnswer|student_phone|parent_phone|fullName|rank|source_identity' then raise exception 'PRIVATE_PROJECTION';end if;
 insert into grade_qa141 values('No contact data, names, ranks or answer keys in report',true);
 if public.mtm_zalo_grades('qa-unlinked')->>'status'<>'Cần xác minh' then raise exception 'ZALO_UNKNOWN';end if;
 insert into grade_qa141 values('Unlinked Zalo cannot obtain grades',true);
 update mtm_hw_private.students set active=false where id=a;
 begin perform public.mtm_student_grades(tok);raise exception 'INACTIVE_ACCEPTED';exception when sqlstate '42501' then null;end;
 insert into grade_qa141 values('Inactive student denied even with valid session',true);
end $qa$;
select * from grade_qa141 order by name;
