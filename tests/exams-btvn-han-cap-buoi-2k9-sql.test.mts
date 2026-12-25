// 25/12/2026: hạn BTVN 2K9 9+/8+ theo cặp buổi, 2K9 XPT T3→T5 (lịch hạn cố định anh Thành 10–11/11). Schema thật (PGlite), dữ liệu giả.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {baselineDatabase} from '../scripts/is-test-db.mjs';
import {plannedDueAt} from '../server/btvn/class-rules';

const {db}=await baselineDatabase();
const q=(sql:string,args:any[]=[])=>db.query(sql,args);
await db.exec(readFileSync('supabase/migrations-pending/202610270100_is_test.sql','utf8'));
// Luật đang chạy trên DB thật trước bản sửa = thân hàm v3 + bản vá cùng thứ 2K9 (29/10) + hạn tự ghi (106).
const v3=readFileSync('supabase/migrations-pending/202610200075_btvn_due_rules_v3.sql','utf8');
await db.exec(v3.slice(v3.indexOf('create or replace function mtm_hw_private.btvn_planned_due'),v3.indexOf('end $plan$;')+'end $plan$;'.length));
await db.exec(readFileSync('supabase/migrations-pending/20261029_1215_han_btvn_cung_thu_2k9.sql','utf8'));
await db.exec(readFileSync('supabase/migrations-pending/202611080106_btvn_han_tu_ghi.sql','utf8'));

const owner='11111111-1111-4111-8111-111111111111';
const c9='44444444-4444-4444-8444-444444444441',c8='44444444-4444-4444-8444-444444444442',cx='44444444-4444-4444-8444-444444444443';
const an='22222222-2222-4222-8222-222222222221',binh='22222222-2222-4222-8222-222222222222',chi='22222222-2222-4222-8222-222222222223',xpt='22222222-2222-4222-8222-222222222224';
await q('insert into auth.users values($1)',[owner]);
await q(`insert into mtm_hw_private.classes(id,owner_id,label,grade) values($1,$4,'2K9 9+',12),($2,$4,'2K9 8+',12),($3,$4,'2K9 XPT',12)`,[c9,c8,cx,owner]);
for(const [id,cls] of [[an,c9],[binh,c9],[chi,c8],[xpt,cx]] as const)
  await q("insert into mtm_hw_private.students(id,owner_id,class_id,full_name,school,school_class,public_alias,is_test) values($1,$2,$3,$4,'Synthetic','12A',$5,false)",[id,owner,cls,'HS '+id.slice(-2),'MTM-'+id.slice(-12).toUpperCase()]);
const lesson=(code:string,cls:string[],material:object)=>q("insert into mtm_hw_private.btvn_lessons(code,owner_id,class_ids,material,exam,active,publish_status,kind,is_test) values($1,$2,$3,$4,$5,true,'da_dang','btvn',false)",
 [code,owner,cls,JSON.stringify(material),JSON.stringify({title:'BTVN '+code})]);
const due=async(sid:string,code:string)=>{const r=(await q("select to_char(expected_due_at at time zone 'Asia/Ho_Chi_Minh','YYYY-MM-DD HH24:MI') d from mtm_hw_private.btvn_work where student_id=$1 and lesson_code=$2",[sid,code])).rows[0] as any;return r?r.d:undefined;};

// Bài đăng trước bản sửa (ngày xa trong tương lai để test không phụ thuộc ngày chạy): nhận hạn sai "cùng thứ tuần sau".
await lesson('bai-t6',[c9],{date:'2030-01-04'});
await lesson('bai-cap-t7',[c9,c8],{date:'2030-01-04',classDates:{'2K9 9+':'2030-01-04','2K9 8+':'2030-01-05'}});
await lesson('bai-xpt-t3',[cx],{date:'2030-01-01'});
await lesson('bai-qua-han',[c9],{date:'2026-11-13'});
assert.equal(await due(an,'bai-t6'),'2030-01-11 17:00');
assert.equal(await due(chi,'bai-cap-t7'),'2030-01-12 17:00');
assert.equal(await due(xpt,'bai-xpt-t3'),'2030-01-08 19:00');
assert.equal(await due(an,'bai-qua-han'),'2026-11-20 17:00');
await q("update mtm_hw_private.btvn_work set expected_due_at='2030-01-12T10:00:00+07:00' where student_id=$1 and lesson_code='bai-t6'",[binh]);

const migration=readFileSync('supabase/migrations-pending/202612251530_han_btvn_cap_buoi_2k9.sql','utf8');
await db.exec(migration);await db.exec(migration); // chạy lại vô hại

// Bài còn mở đang giữ hạn tự tính cũ: dời sang buổi cặp kế tiếp.
assert.equal(await due(an,'bai-t6'),'2030-01-07 17:00');
assert.equal(await due(an,'bai-cap-t7'),'2030-01-07 17:00');
assert.equal(await due(chi,'bai-cap-t7'),'2030-01-08 17:00');
assert.equal(await due(xpt,'bai-xpt-t3'),'2030-01-03 19:00');
// Hạn ghi tay và bài đã qua hạn giữ nguyên.
assert.equal(await due(binh,'bai-t6'),'2030-01-12 10:00');
assert.equal(await due(an,'bai-qua-han'),'2026-11-20 17:00');
// Bài đăng sau bản sửa tự lấy luật mới; 8+ ghi ngày cặp 9+ vẫn ra thứ của 8+.
await lesson('bai-moi-t2',[c9,c8],{date:'2030-01-07'});
assert.equal(await due(an,'bai-moi-t2'),'2030-01-09 17:00');
assert.equal(await due(chi,'bai-moi-t2'),'2030-01-10 17:00');
await lesson('bai-moi-xpt-t5',[cx],{date:'2030-01-03'});
assert.equal(await due(xpt,'bai-moi-xpt-t5'),'2030-01-08 19:00');

// SQL và web (server/btvn/class-rules.json) cho cùng một hạn trên cả tuần.
const sqlDue=async(label:string,day:string)=>((await q("select to_char(mtm_hw_private.btvn_planned_due($1,$2::date) at time zone 'Asia/Ho_Chi_Minh','YYYY-MM-DD\"T\"HH24:MI:00+07:00') d",[label,day])).rows[0] as any).d;
for(const label of ['2K9 9+','2K9 8+','2K9 XPT'])for(const day of ['2026-12-21','2026-12-22','2026-12-23','2026-12-24','2026-12-25','2026-12-26']){
  const web=plannedDueAt(label,day);if(web===null)continue;
  assert.equal(await sqlDue(label,day),web,label+' '+day);
}
assert.equal(plannedDueAt('2K9 9+','2026-12-25'),'2026-12-28T17:00:00+07:00');
assert.equal(plannedDueAt('2K9 8+','2026-12-26'),'2026-12-29T17:00:00+07:00');
console.log('ĐẠT hạn cặp buổi 2K9: dời bài còn mở, giữ hạn ghi tay + bài qua hạn, bài mới đúng luật, SQL khớp web, chạy lại vô hại.');
