/** Execute the canonical published-history migration in scratch PostgreSQL. */
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';

const db=new PGlite();
const dir=process.env.MTM_ROOT+'/supabase/migrations-pending/';
const uid=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const [manager,admin,teacher,disabled,locked,unlisted,owner,otherOwner]=[1,2,3,4,5,6,7,8].map(uid);
const [a,b,inactive,qa,otherClass,unscoped,upload]=[11,12,13,14,15,16,17].map(uid);
const day='2020-01-09',dayB='2020-01-10';
const source='a'.repeat(64),secondSource='b'.repeat(64),imageSha='c'.repeat(64),pdfSha='d'.repeat(64);
const questionPath='crop/q1.png',pdfPath='exam-assets/'+pdfSha+'.pdf',answerPath='crop/private-solution.png';
const secret='FIXTURE_TEACHER_KEY_MUST_NOT_APPEAR';
const nativeCode=(id:string)=>'web-'+id.replaceAll('-','');
const webCode=nativeCode(upload);
const readSource=(file:string)=>readFileSync(dir+file,'utf8');
const storedDay=readSource('202611130109_lesson_staff_history.sql')
  .match(/create or replace function mtm_hw_private\.lesson_history_day109\([\s\S]*?\$\$;/)?.[0];
assert(storedDay);

function exam(title:string){
  const crop={path:questionPath,sha256:imageSha,sourcePage:1,width:240,height:140};
  return {
    id:'published-fixture',title,versionHash:source,questionCount:1,teacherNotes:secret,
    sourceInstructions:[{...crop,privateUrl:secret}],
    sourcePdf:{url:'/'+pdfPath,sha256:pdfSha,bytes:1200,verified:true,totalPages:1,questionPages:[1],solution:secret},
    mtmDocuments:{questions:{url:'/'+pdfPath,sha256:pdfSha},solutions:{url:secret}},
    questions:[{id:'q1',kind:'mc',prompt:'Tính 3 + 4.',choices:['4','5','6','7'],answer:'D',solution:secret,
      sourceContent:{questions:[crop],solutions:[{...crop,path:answerPath}]}}],
  };
}

function assets(code:string,version:string){
  const asset=(path:string,sha256:string,content_type:string)=>({
    path,sha256,content_type,storage_path:'btvn/'+code+'/'+version+'/'+path,bytes:1200,
  });
  return [
    asset(questionPath,imageSha,'image/png'),asset(pdfPath,pdfSha,'application/pdf'),
    asset(answerPath,imageSha,'image/png'),
    {...asset(questionPath,imageSha,'image/png'),storage_path:'btvn/foreign/'+version+'/'+questionPath},
    {...asset(questionPath,'e'.repeat(64),'image/png')},
  ];
}

type LessonOptions={
  kind?:'btvn'|'kiem-tra'|'kiem-tra-thang';
  ownerId?:string;
  active?:boolean;
  test?:boolean;
  status?:string;
  title?:string;
  hash?:string;
};
async function putLesson(code:string,classes:string[],material:object,options:LessonOptions={}){
  const kind=options.kind??'btvn';
  await db.query(`insert into mtm_hw_private.btvn_lessons
    (code,owner_id,kind,assessment_id,is_test,active,publish_status,class_ids,material,exam,assets,source_version)
    values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,[
    code,options.ownerId??owner,kind,kind==='kiem-tra'?uid(51):null,options.test??false,options.active??true,
    options.status??'da_dang',classes,JSON.stringify(material),JSON.stringify(exam(options.title??code)),
    JSON.stringify(assets(code,options.hash??source)),options.hash??source,
  ]);
}

function publishCheckpoint(code:string,classes:string[],status='da_dang'){
  return JSON.stringify({publish_receipts:Object.fromEntries(classes.map(classId=>[classId,{lesson_code:code,receipt:{status}}]))});
}

async function putHomeworkUpload(id:string,classes:string[],date:string,version:number,options:{classDates?:Record<string,string>;materialsOnly?:boolean}={}){
  await db.query(`insert into mtm_hw_private.lesson_uploads
    (id,work_kind,is_test,class_ids,class_dates,class_names,start_times,lesson_date,group_key,version,created_at,homework_path)
    values($1,'homework',false,$2,$3,'{}',$4,$5,$6,$7,$8,$9)`,[
    id,classes,JSON.stringify(options.classDates??Object.fromEntries(classes.map(classId=>[classId,date]))),
    JSON.stringify({[a]:'14:30:00',[b]:'16:40:00'}),date,'fixture-group-'+version,version,
    `${date}T00:0${version}:00Z`,options.materialsOnly?null:'fixture-paper-1.pdf',
  ]);
}

async function asRead(role:'authenticated'|'anon'|'service_role',actor:string,query:string,params:unknown[]){
  return db.transaction(async tx=>{
    await tx.exec('set transaction read only; set local role '+role);
    await tx.query("select set_config('request.jwt.claim.sub',$1,true)",[actor]);
    return (await tx.query<{data:any}>(query,params)).rows[0].data;
  });
}
const history=(date:string,actor=manager,role:'authenticated'|'anon'|'service_role'='authenticated')=>
  asRead(role,actor,'select public.mtm_staff_published_lesson_history($1) data',[date]);
const preview=(date:string,classId:string,code:string,paper=1,actor=manager,role:'authenticated'|'anon'|'service_role'='authenticated')=>
  asRead(role,actor,'select public.mtm_staff_published_history_preview($1,$2,$3,$4) data',[date,classId,code,paper]);

try{
  await db.exec(`
    create role authenticated;
    create role anon;
    create role service_role bypassrls;
    alter default privileges grant execute on functions to anon,authenticated,service_role;
    create schema auth;
    create schema mtm_hw_private;
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid
    $$;
    create table public.mtm_staff(user_id uuid primary key,role text not null,teacher_key text,active boolean not null,must_change_password boolean not null);
    create table mtm_hw_private.classes(id uuid primary key,owner_id uuid not null,label text not null,active boolean not null,is_test boolean not null);
    create table mtm_hw_private.btvn_publish_scope(singleton boolean primary key,owner_id uuid not null,class_ids uuid[] not null);
    create table mtm_hw_private.lesson_uploads(id uuid primary key,work_kind text,assessment_id uuid,is_test boolean not null,
      class_ids uuid[] not null,class_dates jsonb not null,class_names jsonb not null,start_times jsonb not null,
      lesson_date date not null,teacher_key text,group_key text,version int,created_at timestamptz,title text,
      homework_path text,homework2_path text,checkpoint jsonb not null default '{}');
    create table mtm_hw_private.lesson_upload_steps(upload_id uuid,step int,status text,primary key(upload_id,step));
    create table mtm_hw_private.lesson_upload_paper2_steps(like mtm_hw_private.lesson_upload_steps including all);
    create table mtm_hw_private.btvn_lessons(code text primary key,owner_id uuid not null,kind text not null,
      assessment_id uuid,is_test boolean not null,active boolean not null,publish_status text not null,
      class_ids uuid[] not null,material jsonb not null,exam jsonb,assets jsonb,source_version text);
    create table mtm_hw_private.btvn_second_papers(lesson_code text primary key,exam jsonb,assets jsonb,source_version text);
  `);
  await db.exec(storedDay);
  await db.exec(readSource('202611200120_lesson_published_preview.sql'));
  await db.exec(readSource('202612010139_staff_published_lesson_history.sql'));

  await db.query(`insert into public.mtm_staff values
    ($1,'ql',null,true,false),($2,'admin',null,true,false),($3,'gv','teacher-fixture',true,false),
    ($4,'ql',null,false,false),($5,'ql',null,true,true)`,[manager,admin,teacher,disabled,locked]);
  await db.query(`insert into mtm_hw_private.classes values
    ($1,$7,'Lớp thử A',true,false),($2,$7,'Lớp thử B',true,false),
    ($3,$7,'Lớp ngừng',false,false),($4,$7,'Lớp QA',true,true),
    ($5,$8,'Lớp ngoài trung tâm',true,false),($6,$7,'Lớp ngoài phạm vi',true,false)`,
  [a,b,inactive,qa,otherClass,unscoped,owner,otherOwner]);
  await db.query('insert into mtm_hw_private.btvn_publish_scope values(true,$1,$2)',[owner,[a,b,inactive,qa,otherClass]]);

  await putLesson('btvn-legacy',[a,b],{date:'2020-01-08',classDates:{'Lớp thử A':day,'Lớp thử B':dayB}});
  await putLesson('legacy-monthly',[a],{date:day},{kind:'kiem-tra-thang'});
  await putLesson('native-exam',[a],{date:day},{kind:'kiem-tra'});
  await putLesson(webCode,[a],{date:day},{title:'BTVN có giờ đã lưu'});
  await putHomeworkUpload(upload,[a],day,1);
  await db.query('update mtm_hw_private.lesson_uploads set checkpoint=$2 where id=$1',[upload,publishCheckpoint(webCode,[a])]);
  await db.query('insert into mtm_hw_private.btvn_second_papers values($1,$2,$3,$4)',
    ['btvn-legacy',JSON.stringify(exam('BTVN giấy 2')),JSON.stringify(assets('btvn-legacy',secondSource)),secondSource]);
  await db.query('insert into mtm_hw_private.btvn_second_papers values($1,$2,$3,$4)',
    ['native-exam',JSON.stringify(exam('Giấy ngoài phạm vi')),JSON.stringify(assets('native-exam',secondSource)),secondSource]);
  await db.query("insert into mtm_hw_private.lesson_upload_steps values($1,6,'xong')",[upload]);
  await putLesson('label-only',[otherClass],{date:day,classNames:['Lớp thử A']});
  await putLesson('foreign-owner',[a],{date:day},{ownerId:otherOwner});
  await putLesson('out-of-scope',[unscoped],{date:day});
  await putLesson('class-inactive',[inactive],{date:day});
  await putLesson('lesson-inactive',[a],{date:day},{active:false});
  await putLesson('waiting-review',[a],{date:day},{status:'cho_duyet'});
  await putLesson('legacy-test-in-real-class',[a],{date:day},{test:true});
  await putLesson('scope-mismatch-qa-class',[qa],{date:day});
  await putLesson('invalid-date',[a],{date:day,classDates:{'Lớp thử A':'2020-02-30'}});
  await putLesson('invalid-source',[a],{date:day},{hash:'invalid'});

  const list=await history(day);
  assert.equal(list.day,day);
  assert.deepEqual(list.entries.map((entry:{lessonCode:string})=>entry.lessonCode),[webCode,'btvn-legacy','legacy-monthly','native-exam']);
  assert.equal(list.entries[0].startTime,'14:30');
  assert.equal(list.entries[0].hasSecondPaper,false);
  assert.equal(list.entries[1].startTime,null);
  assert.equal(list.entries[1].hasSecondPaper,true);
  assert.equal(list.entries[2].kind,'exam');
  assert.equal(list.entries[3].hasSecondPaper,false);
  assert.deepEqual(Object.keys(list.entries[1]).sort(),['classId','className','hasSecondPaper','kind','lessonCode','startTime','title']);
  assert.deepEqual(await history(day,admin),list);
  const paired=await history(dayB);
  assert.deepEqual(paired.entries.map((entry:{lessonCode:string;classId:string})=>[entry.lessonCode,entry.classId]),[['btvn-legacy',b]]);
  assert.deepEqual((await history('2020-01-08')).entries,[]);

  const questions=await preview(day,a,'btvn-legacy');
  assert.equal(questions.day,day);
  assert.equal(questions.lessonCode,'btvn-legacy');
  assert.equal(questions.classId,a);
  assert.equal(questions.kind,'homework');
  assert.equal(questions.exam.responseMode,'questions-only');
  assert.deepEqual(questions.exam.questions[0].choices,['4','5','6','7']);
  assert.deepEqual(questions.exam.sourcePdf.questionPages,[1]);
  assert.equal(questions.exam.mtmDocuments.questions.url,'/'+pdfPath);
  assert.deepEqual(questions.assets.map((asset:{path:string})=>asset.path),[questionPath,pdfPath]);
  assert(!JSON.stringify(questions).includes(secret));
  assert(!Object.hasOwn(questions,'uploadId'));
  assert(!Object.hasOwn(questions.exam.questions[0],'answer'));
  assert(!Object.hasOwn(questions.exam.mtmDocuments,'solutions'));

  const second=await preview(dayB,b,'btvn-legacy',2,admin);
  assert.equal(second.title,'BTVN giấy 2');
  assert.equal(second.sourceVersion,secondSource);
  assert(second.assets.every((asset:{storage_path:string})=>asset.storage_path.includes('/'+secondSource+'/')));
  assert.equal((await preview(day,a,'legacy-monthly')).kind,'exam');
  assert.equal((await preview(day,a,'native-exam')).kind,'exam');
  await assert.rejects(preview(day,a,'native-exam',2),{code:'P0002'});
  await assert.rejects(preview(day,a,'legacy-monthly',2),{code:'P0002'});
  await assert.rejects(preview(day,a,webCode,2),{code:'P0002'});
  assert.equal((await preview(day,a,webCode)).title,'BTVN có giờ đã lưu');
  const materialsUpload=uid(21);
  await putHomeworkUpload(materialsUpload,[a],day,2,{materialsOnly:true});
  await db.query('update mtm_hw_private.lesson_uploads set checkpoint=$2 where id=$1',
    [materialsUpload,publishCheckpoint(webCode,[a],'updated')]);
  assert.equal((await history(day)).entries[0].hasSecondPaper,false);
  // Model SQL102's later variant commit on the existing native lesson, with
  // no paper-2 checkpoint on either the original or materials-only upload.
  await db.query('insert into mtm_hw_private.btvn_second_papers values($1,$2,$3,$4)',
    [webCode,JSON.stringify(exam('BTVN web đề 2')),JSON.stringify(assets(webCode,secondSource)),secondSource]);
  assert.equal((await history(day)).entries[0].hasSecondPaper,true);
  const addedPaper=await preview(day,a,webCode,2);
  assert.equal(addedPaper.sourceVersion,secondSource);
  assert(addedPaper.assets.every((asset:{storage_path:string})=>asset.storage_path.startsWith('btvn/'+webCode+'/'+secondSource+'/')));

  const replacementDay='2020-01-13',sharedDayB='2020-01-14';
  const [sharedUpload,replacementUpload,pendingUpload,replacementUploadB]=[18,19,20,22].map(uid);
  const sharedCode=nativeCode(sharedUpload),replacementCode=nativeCode(replacementUpload);
  await putHomeworkUpload(sharedUpload,[a,b],replacementDay,1,{classDates:{}});
  await putLesson(sharedCode,[a,b],{date:replacementDay,classDates:{'Lớp thử B':sharedDayB}});
  await db.query('update mtm_hw_private.lesson_uploads set checkpoint=$2 where id=$1',
    [sharedUpload,publishCheckpoint(sharedCode,[a,b])]);
  await putHomeworkUpload(replacementUpload,[a],replacementDay,2,{classDates:{}});
  const archivedPairs=async(date:string)=>((await history(date)).entries as {lessonCode:string;classId:string}[])
    .map(entry=>[entry.classId,entry.lessonCode]);
  assert.deepEqual(await archivedPairs(replacementDay),[[a,sharedCode]]);
  assert.deepEqual(await archivedPairs(sharedDayB),[[b,sharedCode]]);
  assert.equal((await history(replacementDay)).entries[0].startTime,'14:30');
  assert.equal((await history(sharedDayB)).entries[0].startTime,null);
  assert.equal((await preview(replacementDay,a,sharedCode)).lessonCode,sharedCode);
  await db.query("insert into mtm_hw_private.lesson_upload_steps values($1,6,'loi')",[replacementUpload]);
  assert.deepEqual(await archivedPairs(replacementDay),[[a,sharedCode]]);
  await putLesson(replacementCode,[a],{date:replacementDay},{active:false,status:'cho_duyet'});
  await db.query('update mtm_hw_private.lesson_uploads set checkpoint=$2 where id=$1',
    [replacementUpload,publishCheckpoint(replacementCode,[a])]);
  assert.deepEqual(await archivedPairs(replacementDay),[[a,sharedCode]]);
  await db.query("update mtm_hw_private.btvn_lessons set active=true,publish_status='da_dang' where code=$1",[replacementCode]);
  await db.query('update mtm_hw_private.lesson_uploads set checkpoint=$2 where id=$1',
    [replacementUpload,publishCheckpoint(replacementCode,[b])]);
  assert.equal((await preview(replacementDay,a,sharedCode)).lessonCode,sharedCode);
  await db.query('update mtm_hw_private.lesson_uploads set checkpoint=$2 where id=$1',
    [replacementUpload,publishCheckpoint(replacementCode,[a],'already_published')]);
  await putHomeworkUpload(pendingUpload,[a],replacementDay,3);
  assert.deepEqual(await archivedPairs(replacementDay),[[a,replacementCode]]);
  assert.deepEqual(await archivedPairs(sharedDayB),[[b,sharedCode]]);
  assert.equal((await preview(replacementDay,a,replacementCode)).lessonCode,replacementCode);
  await assert.rejects(preview(replacementDay,a,sharedCode),{code:'P0002'});
  assert.equal((await preview(sharedDayB,b,sharedCode)).lessonCode,sharedCode);

  const replacementCodeB=nativeCode(replacementUploadB);
  await putHomeworkUpload(replacementUploadB,[b],replacementDay,4,{classDates:{}});
  await putLesson(replacementCodeB,[b],{date:replacementDay,classDates:{'Lớp thử B':sharedDayB}});
  await db.query('update mtm_hw_private.lesson_uploads set checkpoint=$2 where id=$1',
    [replacementUploadB,publishCheckpoint(replacementCodeB,[b])]);
  assert.deepEqual(await archivedPairs(replacementDay),[[a,replacementCode]]);
  assert.deepEqual(await archivedPairs(sharedDayB),[[b,replacementCodeB]]);
  await assert.rejects(preview(sharedDayB,b,sharedCode),{code:'P0002'});
  assert.equal((await preview(sharedDayB,b,replacementCodeB)).lessonCode,replacementCodeB);

  await assert.rejects(preview(day,b,'btvn-legacy'),{code:'P0002'});
  await assert.rejects(preview(dayB,a,'btvn-legacy'),{code:'P0002'});
  await assert.rejects(preview(day,a,'btvn-legacy',3),{code:'22023'});
  for(const code of ['label-only','foreign-owner','out-of-scope','class-inactive','lesson-inactive',
    'waiting-review','legacy-test-in-real-class','scope-mismatch-qa-class','invalid-date','invalid-source']){
    await assert.rejects(preview(day,a,code),{code:'P0002'});
  }
  for(const actor of [teacher,disabled,locked,unlisted,'']){
    await assert.rejects(history(day,actor),{code:'42501'});
    await assert.rejects(preview(day,a,'btvn-legacy',1,actor),{code:'42501'});
  }
  for(const role of ['anon','service_role'] as const){
    await assert.rejects(history(day,manager,role),{code:'42501'});
    await assert.rejects(preview(day,a,'btvn-legacy',1,manager,role),{code:'42501'});
  }
  for(const role of ['anon','authenticated','service_role']){
    const entry=await db.query<{can_execute:boolean}>(`select has_function_privilege($1,
      'mtm_hw_private.staff_published_history_questions139(jsonb,jsonb,text,text)','execute') can_execute`,[role]);
    assert.equal(entry.rows[0].can_execute,false);
  }
  await db.exec("set timezone='America/Los_Angeles'");
  const boundary=(await db.query<{monday:string;sunday:string}>(`select date_trunc('week',now() at time zone 'Asia/Ho_Chi_Minh')::date::text monday,
    (date_trunc('week',now() at time zone 'Asia/Ho_Chi_Minh')::date-1)::text sunday`)).rows[0];
  await assert.rejects(history(boundary.monday),{code:'22023'});
  await assert.rejects(preview(boundary.monday,a,webCode),{code:'22023'});
  await assert.rejects(history('infinity'),{code:'22023'});
  assert.equal((await history(boundary.sunday)).day,boundary.sunday);
  console.log('Canonical staff history SQL: native per-class replacement, missing upload dates, pending and failed intakes, late paper-2 commit, legacy, question-only assets, roles and VN historical window passed.');
}finally{
  await db.close();
}
