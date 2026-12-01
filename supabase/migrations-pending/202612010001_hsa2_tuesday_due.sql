-- HSA2-CA-T3-20261201. Source: gui-codex/20261201-2045-P0-HSA2-THEM-CA-T3.md.
-- Changes only the HSA.2 planning function; no stored homework deadlines are updated.
begin;
set local lock_timeout='5s';
set local statement_timeout='30s';
do $guard$ begin
 if md5(pg_get_functiondef('mtm_hw_private.btvn_planned_due(text,date,integer,jsonb)'::regprocedure))<>'5541ad399bbeeb9f4907493d803dc4a0'
 then raise exception 'HSA2 source changed; reconcile before applying';end if;
end $guard$;
CREATE OR REPLACE FUNCTION mtm_hw_private.btvn_planned_due(p_label text, p_day date, p_slot integer DEFAULT NULL::integer, p_rules jsonb DEFAULT NULL::jsonb)
 RETURNS timestamp with time zone
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
declare cfg jsonb=coalesce(p_rules,'{"timezone":"Asia/Ho_Chi_Minh","notes":["Cặp T4-T5 mở sau T4; 2K10 Thứ 3, 6 hạn cùng thứ tuần sau theo hai giả định trong thiết kế đợt 24."],"classes":{"2K9 9+":{"sessions":[{"weekday":1,"start":"17:30","end":"19:30"},{"weekday":3,"start":"17:30","end":"19:30"},{"weekday":5,"start":"17:30","end":"19:30"}],"open":{"type":"paired","sourceLabel":"2K9 9+","days":{"1":1,"2":1,"3":3,"4":3,"5":5,"6":5}},"due":{"type":"map","days":{"1":{"weekday":1,"weeks":1},"2":{"weekday":1,"weeks":1},"3":{"weekday":3,"weeks":1},"4":{"weekday":3,"weeks":1},"5":{"weekday":5,"weeks":1},"6":{"weekday":5,"weeks":1}}}},"2K14":{"sessions":[{"weekday":1,"start":"18:00","end":"20:00"},{"weekday":4,"start":"09:00","end":"11:00"}],"open":{"type":"after_session"},"due":{"type":"same_weekday_next_week"}},"2K10 XPT":{"sessions":[{"weekday":1,"start":"19:30","end":"21:30"},{"weekday":6,"start":"15:30","end":"17:30"}],"open":{"type":"after_session"},"due":{"type":"same_weekday_next_week"}},"2K9 XPT":{"sessions":[{"weekday":1,"start":"19:30","end":"21:30"},{"weekday":2,"start":"19:30","end":"21:30"},{"weekday":4,"start":"19:30","end":"21:30"}],"open":{"type":"after_session"},"due":{"type":"map","days":{"1":{"weekday":1,"weeks":1},"2":{"weekday":2,"weeks":1},"4":{"weekday":4,"weeks":1}}}},"2K9 8+":{"sessions":[{"weekday":2,"start":"17:30","end":"19:30"},{"weekday":4,"start":"17:30","end":"19:30"},{"weekday":6,"start":"17:30","end":"19:30"}],"open":{"type":"paired","sourceLabel":"2K9 9+","days":{"1":1,"2":1,"3":3,"4":3,"5":5,"6":5}},"due":{"type":"map","days":{"1":{"weekday":2,"weeks":1},"2":{"weekday":2,"weeks":1},"3":{"weekday":4,"weeks":1},"4":{"weekday":4,"weeks":1},"5":{"weekday":6,"weeks":1},"6":{"weekday":6,"weeks":1}}}},"2K10 9+":{"sessions":[{"weekday":2,"start":"19:30","end":"21:30"},{"weekday":5,"start":"19:30","end":"21:30"},{"weekday":7,"start":"08:00","end":"10:00"}],"open":{"type":"paired","sourceLabel":"2K10 9+","days":{"7":5}},"due":{"type":"slot_by_attendance"}},"2K13":{"sessions":[{"weekday":2,"start":"20:00","end":"22:00"},{"weekday":5,"start":"20:00","end":"22:00"}],"open":{"type":"after_session"},"due":{"type":"same_weekday_next_week"}},"2K11 8+":{"sessions":[{"weekday":3,"start":"19:30","end":"21:30"},{"weekday":7,"start":"15:30","end":"17:30"}],"open":{"type":"after_session"},"due":{"type":"same_weekday_next_week"}},"2K11 XPT":{"sessions":[{"weekday":3,"start":"19:30","end":"21:30"},{"weekday":6,"start":"13:30","end":"15:30"}],"open":{"type":"after_session"},"due":{"type":"same_weekday_next_week"}},"HSA.2":{"sessions":[{"weekday":4,"start":"14:30","end":"17:30"}],"open":{"type":"after_session"},"due":{"type":"next_session"}},"2K12":{"sessions":[{"weekday":4,"start":"18:00","end":"20:00"},{"weekday":7,"start":"15:00","end":"17:00"}],"open":{"type":"after_session"},"due":{"type":"same_weekday_next_week"}},"2K15":{"sessions":[{"weekday":4,"start":"18:00","end":"20:00"},{"weekday":7,"start":"14:00","end":"16:00"}],"open":{"type":"after_session"},"due":{"type":"same_weekday_next_week"}},"2K11 9+":{"sessions":[{"weekday":4,"start":"19:30","end":"21:30"},{"weekday":7,"start":"13:30","end":"15:30"}],"open":{"type":"after_session"},"due":{"type":"same_weekday_next_week"}},"2K10 8+":{"sessions":[{"weekday":5,"start":"19:30","end":"21:30"},{"weekday":7,"start":"10:00","end":"12:00"}],"open":{"type":"after_session"},"due":{"type":"same_weekday_next_week"}},"TSA":{"sessions":[{"weekday":7,"start":"14:00","end":"17:00"}],"open":{"type":"after_session"},"due":{"type":"same_weekday_next_week"}},"HSA":{"sessions":[{"weekday":7,"start":"17:00","end":"20:00"}],"open":{"type":"after_session"},"due":{"type":"next_session"}},"2K9 HSA (THỨ 5)":{"sessions":[{"weekday":4,"start":"14:30","end":"17:30"}],"open":{"type":"after_session"},"due":{"type":"next_session"}},"2K10 Thứ 3, 6":{"sessions":[{"weekday":2,"start":"19:30","end":"21:30"},{"weekday":5,"start":"19:30","end":"21:30"}],"open":{"type":"after_session"},"due":{"type":"same_weekday_next_week"}},"2K9 HSA (CN)":{"sessions":[{"weekday":7,"start":"17:00","end":"20:00"}],"open":{"type":"after_session"},"due":{"type":"next_session"}}}}'::jsonb);r jsonb;w integer=extract(isodow from p_day);target integer=w;days integer=7;first_day integer;next_day integer;tm text;m jsonb;
begin
 r=cfg->'classes'->p_label;if r is null then return null;end if;
 -- HSA2-CA-T3-20261201: effective by lesson day, including caller-supplied schedules.
 if p_label in ('2K9 HSA (THỨ 5)','HSA.2') then
  r=jsonb_set(r,'{sessions}',case when p_day>=date '2026-12-01'
   then '[{"weekday":2,"start":"19:00","end":"22:00"},{"weekday":4,"start":"14:30","end":"17:30"}]'::jsonb
   else '[{"weekday":4,"start":"14:30","end":"17:30"}]'::jsonb end);
 end if;
 case r->'due'->>'type'
 when 'same_weekday_next_week' then null;
 when 'map' then m=r->'due'->'days'->w::text;if m is null then return null;end if;target=(m->>'weekday')::integer;days=target-w+7*(m->>'weeks')::integer;
 when 'pair_next' then first_day=(r->'open'->'days'->>w::text)::integer;if first_day is null then return null;end if;next_day=case when first_day=5 then 1 else first_day+2 end;target=next_day+case when p_label='2K9 8+' then 1 else 0 end;days=case when next_day<=first_day then 7 else 0 end+target-w;
 when 'slot_by_attendance' then if w<>2 then if p_slot is null or p_slot not in (5,7) then return null;end if;target=p_slot;days=target-w+7;end if;
 when 'next_session' then select (x->>'weekday')::integer,case when ((x->>'weekday')::integer-w+7)%7=0 then 7 else ((x->>'weekday')::integer-w+7)%7 end into target,days from jsonb_array_elements(r->'sessions')x order by 2 limit 1;
 else raise exception 'Invalid due rule';end case;
 select x->>'start' into tm from jsonb_array_elements(r->'sessions')x where (x->>'weekday')::integer=target order by x->>'start' desc limit 1;
 if tm is null then return null;end if;
 -- 00 v3 (20/10/2026): hạn = 30 phút trước giờ bắt đầu buổi hạn (quy định trung tâm). Không còn nhánh riêng tuần 19–25/10.
 return ((p_day+days)::text||'T'||tm||':00+07:00')::timestamptz - interval '30 minutes';
end $function$
;
do $test$ begin
 if mtm_hw_private.btvn_planned_due('2K9 HSA (THỨ 5)',date '2026-11-26') is distinct from timestamptz '2026-12-03 14:00+07'
 or mtm_hw_private.btvn_planned_due('2K9 HSA (THỨ 5)',date '2026-12-01') is distinct from timestamptz '2026-12-03 14:00+07'
 or mtm_hw_private.btvn_planned_due('2K9 HSA (THỨ 5)',date '2026-12-03') is distinct from timestamptz '2026-12-08 18:30+07'
 or mtm_hw_private.btvn_planned_due('HSA.2',date '2026-12-31') is distinct from timestamptz '2027-01-05 18:30+07'
 then raise exception 'HSA2 due regression';end if;
end $test$;
commit;
