import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
const db=new PGlite();
const baseline=readFileSync(new URL('../supabase/tests/fixtures/hsa2_due_before_20261201.sql',import.meta.url),'utf8');
let sql=readFileSync(new URL('../supabase/migrations-pending/202612010001_hsa2_tuesday_due.sql',import.meta.url),'utf8');
await db.exec('create schema mtm_hw_private;');
await db.exec(baseline);
const scalar=async(q,p=[])=>Object.values((await db.query(q,p)).rows[0])[0];
// PGlite and production PostgreSQL may format function bodies differently. Pin the
// identical baseline within this isolated database; production keeps its live hash.
const md5=await scalar("select md5(pg_get_functiondef('mtm_hw_private.btvn_planned_due(text,date,integer,jsonb)'::regprocedure))");
sql=sql.replace(/<>\'[0-9a-f]{32}\'/,"<>'"+md5+"'");
const labels=['2K9 HSA (THỨ 5)','HSA.2','2K9 HSA (CN)','2K9 XPT','2K10 8+'];
const dates=['2026-11-19','2026-11-26','2026-12-01','2026-12-03','2026-12-31'];
const before=new Map();
for(const l of labels)for(const d of dates)before.set(l+d,await scalar('select mtm_hw_private.btvn_planned_due($1,$2::date)::text',[l,d]));
await db.exec(sql);
let count=0;
for(const l of labels)for(const d of dates){
 const due=await scalar('select mtm_hw_private.btvn_planned_due($1,$2::date)::text',[l,d]);
 if(!['HSA.2','2K9 HSA (THỨ 5)'].includes(l)||d<'2026-12-01')assert.equal(due,before.get(l+d));
 count++;
}
const cfg={classes:{'HSA.2':{sessions:[{weekday:2,start:'19:00',end:'22:00'},{weekday:4,start:'14:30',end:'17:30'}],due:{type:'next_session'}}}};
assert.equal(Date.parse(await scalar("select mtm_hw_private.btvn_planned_due('HSA.2','2026-11-26',null,$1::jsonb)::text",[JSON.stringify(cfg)])),Date.parse('2026-12-03T14:00:00+07:00'));
await assert.rejects(()=>db.exec(sql),/source changed/);
await db.exec('rollback');
await db.exec("create table mtm_hw_private.timetable(class_label text,weekday int,start_hm text,end_hm text,mode text,teacher text,is_test boolean default false);");
await db.exec("insert into mtm_hw_private.timetable values ('2K9 HSA (THỨ 5)',4,'14:30','17:30','Offline','Teacher',false),('Other',2,'18:00','20:00','Offline','Other teacher',false)");
const timetable=readFileSync(new URL('../supabase/migrations-pending/202612010002_hsa2_tuesday_timetable.sql',import.meta.url),'utf8');
await db.exec(timetable);await db.exec(timetable);
assert.equal(await scalar('select count(*)::int from mtm_hw_private.timetable'),3);
assert.equal(await scalar("select count(*)::int from mtm_hw_private.timetable where class_label='Other' and start_hm='18:00'"),1);
await db.exec("update mtm_hw_private.timetable set end_hm='21:30' where class_label='2K9 HSA (THỨ 5)' and weekday=2");
await assert.rejects(()=>db.exec(timetable),/Tuesday slot conflict/);await db.exec('rollback');
await db.exec('create table mtm_hw_private.sync_commands(id uuid,payload_hash text,action text,status text,failure_kind text,execution_attempts integer,result_summary jsonb);');
await db.exec(readFileSync(new URL('../supabase/tests/fixtures/hsa2_api15_before_20261201.sql',import.meta.url),'utf8'));
await db.exec(`create function public.mtm_dd_api14(p jsonb) returns jsonb language sql as $$select jsonb_agg(jsonb_build_object('fullName','QA '||n)) from generate_series(1,8)n$$;
 create function mtm_hw_private.sync_dispatch(p jsonb) returns jsonb language sql as $$select public.mtm_dd_api14(p)$$;
 create function mtm_hw_private.hv_ca_rows_real100(date,date) returns table(ca_lop text,gio text,hoc_sinh text) language sql as $$select '2K9 HSA (THỨ 5)'::text,'19:00-22:00'::text,'QA '||n from generate_series(1,7)n$$;`);
let sessionSql=readFileSync(new URL('../supabase/migrations-pending/202612010003_hsa2_tuesday_session.sql',import.meta.url),'utf8');
const sessionMd5=await scalar("select md5(pg_get_functiondef('public.mtm_dd_api15(jsonb)'::regprocedure))");
sessionSql=sessionSql.replace(/<>\'[0-9a-f]{32}\'/,"<>'"+sessionMd5+"'");await db.exec(sessionSql);
for(const [label,day,count] of [['2K9 HSA (THỨ 5)','2026-12-01',7],['2K9 HSA (THỨ 5)','2026-12-08',7],['2K9 HSA (THỨ 5)','2026-12-03',8],['2K9 HSA (THỨ 5)','2026-11-24',8],['Other','2026-12-01',8]]){
 assert.equal(await scalar('select jsonb_array_length(public.mtm_dd_api15($1::jsonb))',[JSON.stringify({action:'session',class:label,date:day})]),count);
}
await db.close();
console.log(`PASS SQL: ${count} due regression cases, timetable isolation/idempotence/conflict rejection and 5 Tuesday session-filter cases.`);
