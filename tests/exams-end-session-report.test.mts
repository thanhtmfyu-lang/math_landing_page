import assert from 'node:assert/strict';
import {test} from 'node:test';
import {classReportText,endSessionCsv,finishedEndSessions,parseAttendanceEvidence,prepareEndSessionReport} from '../src/native/lesson-upload/end-session-report';
import type {LessonSession} from '../src/native/lesson-upload/model';
import type {StaffHistoryQuery,StaffHistoryRow} from '../src/native/lesson-upload/staff-history';

const session:LessonSession={class_id:'qa-class',class_name:'2K9 9+',lesson_date:'2026-11-25',teacher_key:'qa',start_time:'17:30',end_time:'19:00'};
const workNight=Date.parse('2026-11-25T19:30:00+07:00');
const students=['Học Sinh Mẫu Một','Học Sinh Mẫu Hai','Học Sinh Mẫu Ba','Học Sinh Mẫu Bốn'];
function row(index:number,values:Partial<StaffHistoryRow>={}):StaffHistoryRow{
 return {student_id:`qa-student-${index}`,student_name:students[index],record_id:`qa-row-${index}`,class_id:session.class_id,class_name:session.class_name,lesson_date:session.lesson_date,start_time:session.start_time,attendance_status:null,homework:[],...values};
}
function loadRows(homework:StaffHistoryRow[],exam:StaffHistoryRow[]){
 return async (query:StaffHistoryQuery)=>{
  assert.equal(query.class_id,session.class_id);
  assert.equal(query.from_date,session.lesson_date);
  assert.equal(query.to_date,session.lesson_date);
  assert.equal(query.mode,'session');
  const all=query.work_kind==='homework'?homework:exam;
  const start=(query.page-1)*query.page_size,end=start+query.page_size;
  return {classes:[],page:query.page,page_size:query.page_size,total:all.length,has_more:end<all.length,rows:all.slice(start,end)};
 };
}

test('chooses ended sessions and suppresses ambiguous same-class day slots',()=>{
 assert.deepEqual(finishedEndSessions([session,session],workNight),[session]);
 assert.deepEqual(finishedEndSessions([session],Date.parse('2026-11-25T18:59:59+07:00')),[]);
 assert.deepEqual(finishedEndSessions([session,{...session,start_time:'20:00',end_time:'21:00'}],workNight),[]);
});

test('reads the known fingerprint PDF text and validates bounded dates and times',()=>{
 const text=[
  'BÁO CÁO GIỜ CHẤM CÔNG',
  'Từ ngày 25/11/2026 Đến ngày 25/11/2026',
  `11/25/2026 Wed 99 2K9 9+ ${students[0]} 2K9 Chưa SX 17:25 19:04 01:39`,
  `25/11/2026 Wed 98 2K9 8+ ${students[1]} 2K9 Chưa SX 17:25`,
  `25/11/2026 Wed 97 2K9 9+ ${students[2]} 2K9 Chưa SX 08:10`,
  '25/11/2026 ambiguous export',
 ].join('\n');
 const result=parseAttendanceEvidence(text,'van_tay',session);
 assert.deepEqual(result.observations,[{line:3,name:students[0],timeIn:'17:25',timeOut:'19:04'}]);
 assert.deepEqual(result.flags.map(issue=>issue.line),[5,6]);
});

test('matches unique names, joins source-scoped scores and withholds uncertain labels',async()=>{
 const homework=students.map((_,index)=>row(index,index===0?{homework:[{assignment_id:'qa-hw',title:'Bài mẫu A',lesson_date:'2026-11-23',score:7.5,status:'submitted'}]}:{}));
 const exams=students.map((_,index)=>row(index,index===0?{homework:[{assignment_id:'qa-exam',title:'Đề mẫu B',work_kind:'exam',score:null,status:'not_released'}]}:{}));
 const machine=[
  'Ngày,Lớp,Họ và tên,Giờ vào,Giờ ra',
  `25/11/2026,"2K9 9+","${students[0]}",17:24,19:04`,
  `25/11/2026,2K9 9+,${students[3]},17:32,`,
 ].join('\n');
 const zoom=['Participants (3)',`${students[1]} (Host)`,students[3],'Tên Chưa Khớp'].join('\n');
 const draft=await prepareEndSessionReport(loadRows(homework,exams),session,machine,zoom);
 assert.deepEqual(draft.rows.map(item=>item.attendance),['Có mặt','Có trên ảnh Zoom','Chưa ghi nhận','Cần xác minh']);
 assert.equal(draft.matchedFingerprint,2);
 assert.equal(draft.matchedZoom,2);
 assert.equal(draft.rows[1].timeIn,undefined);
 assert.equal(draft.rows[3].timeIn,undefined);
 assert.equal(draft.flags.length,2);
 const text=classReportText(draft);
 const [heading,scope,,columns,...members]=text.split('\n');
 assert.equal(heading,'Minh Thành Math · Tổng hợp cuối ca');
 assert.match(scope,/2K9 9\+.*25\/11\/2026.*17:30.*19:00/);
 assert.equal(columns.split(' | ').length,6);
 assert.equal(members.length,students.length);
 assert.ok(members.every(line=>line.split(' | ').length===6));
 for(const name of students)assert.equal(text.split(name).length,2);
 assert.match(text,/Học Sinh Mẫu Một.*Có mặt.*17:24.*19:04/);
 assert.match(text,/Học Sinh Mẫu Hai.*Có trên ảnh Zoom/);
 assert.match(text,/Học Sinh Mẫu Ba.*Chưa ghi nhận/);
 assert.match(text,/Học Sinh Mẫu Bốn.*Cần xác minh/);
 assert.match(text,/Bài mẫu A – 7,5\/10/);
 assert.match(text,/Đề mẫu B – Chưa công bố kết quả/);
 assert.doesNotMatch(text,/qa-student|Tên Chưa Khớp|Participants/);
 const csv=endSessionCsv({...draft,rows:[{...draft.rows[0],name:'=1+2'}]});
 assert.ok(csv.startsWith('\uFEFF'));
 assert.match(csv,/"'=1\+2"/);
 assert.doesNotMatch(csv,/qa-student|Tên Chưa Khớp/);
});

test('does not merge duplicate roster names or accept records from another slot',async()=>{
 const duplicate=[row(0),row(1,{student_name:students[0]})];
 const draft=await prepareEndSessionReport(loadRows(duplicate,duplicate),session,'',students[0]);
 assert.equal(draft.matchedZoom,0);
 assert.match(draft.flags[0].reason,/Trùng tên/);
 const otherSlot=row(0,{start_time:'19:30'});
 await assert.rejects(prepareEndSessionReport(loadRows([otherSlot],[otherSlot]),session,'',''),/nhiều ca/);
 await assert.rejects(prepareEndSessionReport(loadRows([row(0)],[row(1)]),session,'',''),/chưa khớp/);
});

test('reads every history page and excludes assignment-only rows without a slot',async()=>{
 const all=Array.from({length:102},(_,index)=>row(index,{student_name:`Học Sinh Mẫu ${index}`}));
 const supplemental=row(500,{student_name:'Dòng Không Có Ca',start_time:null});
 const draft=await prepareEndSessionReport(loadRows([...all,supplemental],all),session,'','');
 assert.equal(draft.rows.length,102);
 assert.ok(draft.rows.every(item=>item.name!=='Dòng Không Có Ca'));
});
