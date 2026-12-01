-- Only the added HSA.2 class slot; preserve Thursday and every other class.
begin;
set local lock_timeout='5s';
set local statement_timeout='15s';
do $guard$ begin
 -- This is a live-data migration, not a schema initializer. The pre-100
 -- synthetic baseline intentionally has no is_test column or real class rows.
 if not exists(select 1 from information_schema.columns where table_schema='mtm_hw_private' and table_name='timetable' and column_name='is_test')
 then raise exception 'HSA2 timetable requires the production timetable schema';end if;
 perform pg_advisory_xact_lock(hashtextextended('HSA2-CA-T3-20261201:timetable',0));
 if (select count(*) from mtm_hw_private.timetable where class_label='2K9 HSA (THỨ 5)' and weekday=4 and start_hm='14:30' and end_hm='17:30' and not is_test)<>1
 then raise exception 'HSA2 Thursday slot changed';end if;
 if exists(select 1 from mtm_hw_private.timetable where class_label='2K9 HSA (THỨ 5)' and weekday=2 and (start_hm<>'19:00' or end_hm<>'22:00'))
 then raise exception 'HSA2 Tuesday slot conflict';end if;
 insert into mtm_hw_private.timetable(class_label,weekday,start_hm,end_hm,mode,teacher)
 select class_label,2,'19:00','22:00',mode,teacher from mtm_hw_private.timetable
 where class_label='2K9 HSA (THỨ 5)' and weekday=4 and start_hm='14:30' and not is_test
 and not exists(select 1 from mtm_hw_private.timetable where class_label='2K9 HSA (THỨ 5)' and weekday=2 and start_hm='19:00');
 if (select count(*) from mtm_hw_private.timetable where class_label='2K9 HSA (THỨ 5)' and weekday=2 and start_hm='19:00' and end_hm='22:00' and not is_test)<>1
 then raise exception 'HSA2 Tuesday slot assertion';end if;
end $guard$;
commit;
