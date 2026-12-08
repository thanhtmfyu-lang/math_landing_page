import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
const db=new PGlite();
try{
 await db.exec(`create role anon;create role authenticated;create role service_role;create role mtm_btvn_publisher;
 create schema mtm_hw_private;
 create table mtm_hw_private.classes(id uuid primary key,owner_id uuid,label text);
 create table mtm_hw_private.students(id uuid primary key,owner_id uuid,class_id uuid);
 create table mtm_hw_private.btvn_lessons(code text primary key,owner_id uuid,kind text,material jsonb);
 create table mtm_hw_private.synthetic_receipts(student_id uuid,lesson text,receipt jsonb,score numeric,submitted_at numeric);
 create function mtm_hw_private.btvn_official_receipts(uuid,text) returns table(receipt jsonb,score numeric,submitted_at numeric) language sql as $$select receipt,score,submitted_at from mtm_hw_private.synthetic_receipts where student_id=$1 and lesson=$2$$;
 create function mtm_hw_private.btvn_access_class(uuid,text) returns text language sql as $$select 'Synthetic QA'::text$$;
 create function mtm_hw_private.btvn_opens_at(jsonb,text) returns timestamptz language sql as $$select ($1->'classOpensAt'->>$2)::timestamptz$$;`);
 const migration=readFileSync('supabase/migrations-pending/202612080140_btvn_always_open_reports.sql','utf8');
 const helper=migration.slice(migration.indexOf('CREATE OR REPLACE FUNCTION mtm_hw_private.btvn_report_receipts'),migration.indexOf('CREATE OR REPLACE FUNCTION mtm_hw_private.j39_due_rows'));
 assert.match(helper,/REVOKE ALL/);await db.exec(helper);
 const owner='11111111-1111-4111-8111-111111111111',cid='22222222-2222-4222-8222-222222222222',sid='33333333-3333-4333-8333-333333333333';
 const opens=Date.parse('2026-12-01T21:00:00+07:00'),due=opens+3600000,cutoff=due+3600000;
 await db.query('insert into mtm_hw_private.classes values($1,$2,$3)',[cid,owner,'Synthetic QA']);
 await db.query('insert into mtm_hw_private.students values($1,$2,$3)',[sid,owner,cid]);
 for(const [code,kind] of [['synthetic-btvn','btvn'],['synthetic-exam','kiem-tra']]){
  await db.query('insert into mtm_hw_private.btvn_lessons values($1,$2,$3,$4)',[code,owner,kind,JSON.stringify({classOpensAt:{'Synthetic QA':new Date(opens).toISOString()}})]);
  for(const [at,score] of [[opens-1,10],[opens,4],[due+1,8],[cutoff,9],[cutoff+1,10]])await db.query('insert into mtm_hw_private.synthetic_receipts values($1,$2,$3,$4,$5)',[sid,code,'{}',score,at]);
 }
 const values=async(code:string)=> (await db.query('select score from mtm_hw_private.btvn_report_receipts($1,$2,$3) order by submitted_at',[sid,code,new Date(cutoff).toISOString()])).rows.map(r=>Number(r.score));
 assert.deepEqual(await values('synthetic-btvn'),[4,8,9]);
 assert.deepEqual(await values('synthetic-exam'),[10,4,8,9,10]);
 assert.equal((await db.query('select max(score) best from mtm_hw_private.btvn_report_receipts($1,$2,$3)',[sid,'synthetic-btvn',new Date(cutoff).toISOString()])).rows[0].best,'9');
 assert.equal((await db.query("select has_function_privilege('anon','mtm_hw_private.btvn_report_receipts(uuid,text,timestamptz)','execute') allowed")).rows[0].allowed,false);
 console.log('L01c SQL: assignment and cutoff inclusive; late best accepted; outside window excluded; other kinds and anonymous denial preserved.');
}finally{await db.close();}
