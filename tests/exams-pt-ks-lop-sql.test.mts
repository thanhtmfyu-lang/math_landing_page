// 30/11/2026: danh sách kỳ khảo sát theo lớp cho HS MTM (BTVN bắt buộc). Schema thật (PGlite), dữ liệu giả.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {baselineDatabase} from '../scripts/is-test-db.mjs';
const {db}=await baselineDatabase();
const q=(sql:string,args:any[]=[])=>db.query(sql,args);
await db.exec(readFileSync('supabase/migrations-pending/202610270100_is_test.sql','utf8'));
const mig=readFileSync('supabase/migrations-pending/202611300120_ks_hs_mtm.sql','utf8');await db.exec(mig);await db.exec(mig);
const owner='11111111-1111-4111-8111-111111111111',c12='44444444-4444-4444-8444-444444444441',c11='44444444-4444-4444-8444-444444444442';
const a='22222222-2222-4222-8222-222222222221',b='22222222-2222-4222-8222-222222222222',c='22222222-2222-4222-8222-222222222223',thu='22222222-2222-4222-8222-222222222224',nghi='22222222-2222-4222-8222-222222222225';
await q('insert into auth.users values($1)',[owner]);
await q("insert into mtm_hw_private.classes(id,owner_id,label,grade) values($1,$3,'2K9 9+',12),($2,$3,'2K10 9+',11)",[c12,c11,owner]);
let k=0;const hs=(id:string,lop:string,ten:string,test=false,active=true)=>q("insert into mtm_hw_private.students(id,owner_id,class_id,full_name,school,school_class,public_alias,parent_phone,is_test,active) values($1,$2,$3,$4,'S','12A','MTM-00000000000'||$5,'090000000'||$5,$6,$7)",[id,owner,lop,ten,String(++k),test,active]);
await hs(a,c12,'HS giả A');await hs(b,c12,'HS giả B');await hs(c,c11,'HS giả C');await hs(thu,c12,'HS thử',true);await hs(nghi,c11,'HS nghỉ',false,false);
await q("insert into mtm_phong_thi.dang_ky_dot(dot,khoi,stt,sbd,ten,truong,sdt_phu_huynh,tra_cuu,ip,hoc_sinh_mtm,hoc_sinh) values('ks-hk1-2026',12,1,'KS26-12-0001','HS giả A','THPT Giả','0900000001',repeat('a',64),repeat('b',64),true,$1)",[a]);
const luot=(n:string,hsId:string|null,sbd:string|null,diem:number,quaGio=false)=>q("insert into mtm_phong_thi.luot(nonce,de,loai,nguoi,hoc_sinh,diem,thang,dung,tong,giay,qua_gio,chi_tiet,dot,sbd) values($1,'khao-sat-hk1-lop12','thpt','nguoi-gia',$2,$3,10,1,22,3000,$4,'{}','ks-hk1-2026',$5)",[n,hsId,diem,quaGio,sbd]);
await luot('nonce-ks-0001',null,'KS26-12-0001',8.5);   // A nộp bằng SBD
await luot('nonce-ks-0002',c,null,6,true);           // C nộp quá giờ: chưa tính
const r=(await q("select public.mtm_pt_ks_lop('ks-hk1-2026') r")).rows[0] as any;const d=r.r;
assert.deepEqual(d.tong,{hs:3,daDangKy:1,daNop:1,dich:150});
const l12=d.lop.find((x:any)=>x.lop==='2K9 9+'),l11=d.lop.find((x:any)=>x.lop==='2K10 9+');
assert.equal(l12.daNop,1);assert.deepEqual(l12.chuaNop,[{ten:'HS giả B',sbd:null}]);assert.equal(Number(l12.daNopDs[0].diem),8.5);
assert.equal(l11.hs,1);assert.equal(l11.daNop,0);assert.deepEqual(l11.chuaNop.map((x:any)=>x.ten),['HS giả C']);
for(const role of ['anon','authenticated'])assert.equal((await q("select has_function_privilege($1,'public.mtm_pt_ks_lop(text)','execute') v",[role])).rows[0].v,false);
console.log('pt-ks-lop: ok');await db.close();
