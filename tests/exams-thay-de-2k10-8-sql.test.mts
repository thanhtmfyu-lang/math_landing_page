// 04/12/2026: thay đề 2 bài thi tháng 2K10 8+ bằng bản -v2 (chép exam/assets, tắt khóa tạm). Schema thật (PGlite), dữ liệu giả.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {baselineDatabase} from '../scripts/is-test-db.mjs';
const {db}=await baselineDatabase();
const q=(sql:string,args:any[]=[])=>db.query(sql,args);
await db.exec(readFileSync('supabase/migrations-pending/202610270100_is_test.sql','utf8'));
const mig=readFileSync('supabase/migrations-pending/202612040140_thay_de_2k10_8_thang12.sql','utf8');
const owner='11111111-1111-4111-8111-111111111111',lop='44444444-4444-4444-8444-444444444441',hs='22222222-2222-4222-8222-222222222221';
await q('insert into auth.users values($1)',[owner]);
await q("insert into mtm_hw_private.classes(id,owner_id,label,grade) values($1,$2,'2K10 8+',11)",[lop,owner]);
await q("insert into mtm_hw_private.students(id,owner_id,class_id,full_name,school,school_class,public_alias,parent_phone) values($1,$2,$3,'HS giả','S','11A','MTM-000000000001','0900000001')",[hs,owner,lop]);
const ver=(c:string)=>c.repeat(64);
const bai=(code:string,v:string,exam:string,opens:string)=>q(`insert into mtm_hw_private.btvn_lessons(code,owner_id,class_ids,material,exam,active,publish_status,source_version,assets,kind,opens_at,closes_at)
 values($1,$2,array[$3::uuid],jsonb_build_object('lessonCode',$1::text,'classNames',jsonb_build_array('2K10 8+')),jsonb_build_object('id',$5::text),true,'da_dang',$4,
 jsonb_build_array(jsonb_build_object('path','a.png','storage_path','btvn/'||$1||'/'||$4||'/a.png')),'kiem-tra-thang',$6::timestamptz,$6::timestamptz+interval '2 hours')`,[code,owner,lop,v,exam,opens]);
for(const m of ['1','2']){const g='thi-thang-2026-12-2k10-8-thi-ma-'+m;
 await bai(g,ver('a'),'cu-'+m,'2026-12-04T19:30:00+07:00');await bai(g+'-v2',ver('b'),'moi-'+m,'2027-12-31T00:00:00+07:00');}
// Bài gốc đã có lượt nộp thì dừng, không đổi gì.
await q("insert into mtm_hw_private.btvn_work(student_id,lesson_code,receipts) values($1,'thi-thang-2026-12-2k10-8-thi-ma-2','[{\"attemptId\":\"x\"}]')",[hs]);
await assert.rejects(db.exec(mig),/THAY_DE_DA_CO_LUOT_NOP/);await db.exec('rollback');
assert.equal((await q("select exam->>'id' e from mtm_hw_private.btvn_lessons where code='thi-thang-2026-12-2k10-8-thi-ma-1'")).rows[0].e,'cu-1');
await q("update mtm_hw_private.btvn_work set receipts='[]' where lesson_code='thi-thang-2026-12-2k10-8-thi-ma-2'");
await db.exec(mig);
const r=(await q("select code,exam->>'id' e,source_version,active,publish_status,material->>'lessonCode' lc,opens_at,assets->0->>'storage_path' sp from mtm_hw_private.btvn_lessons order by code")).rows as any[];
const by=Object.fromEntries(r.map(x=>[x.code,x]));
for(const m of ['1','2']){const g='thi-thang-2026-12-2k10-8-thi-ma-'+m;
 assert.equal(by[g].e,'moi-'+m);assert.equal(by[g].source_version,ver('b'));assert.equal(by[g].active,true);assert.equal(by[g].lc,g);
 assert.equal(new Date(by[g].opens_at).toISOString(),'2026-12-04T12:30:00.000Z');assert.ok(by[g].sp.startsWith('btvn/'+g+'-v2/'));
 assert.equal(by[g+'-v2'].active,false);assert.equal(by[g+'-v2'].publish_status,'cho_duyet');}
// Chạy lại: cùng phiên bản thì dừng (đã thay rồi).
await assert.rejects(db.exec(mig),/THAY_DE/);await db.exec('rollback');
console.log('thay-de-2k10-8: ok');
