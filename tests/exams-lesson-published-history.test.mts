import assert from 'node:assert/strict';
import type {LessonSession,LessonUpload,UploadDashboard} from '../src/native/lesson-upload/model';
import {lastHistoricalDay,publishedHistoryForDay,publishedHistoryRequest} from '../src/native/lesson-upload/published-history';

const weekStart='2026-11-30';
const day='2026-11-26';
assert.deepEqual(publishedHistoryRequest(day,weekStart),{action:'dashboard',from:day,to:day});
assert.equal(lastHistoricalDay(weekStart),'2026-11-29');
assert.equal(lastHistoricalDay('2026-01-01'),'2025-12-31');
assert.equal(lastHistoricalDay('2026-02-30'),'');
for(const invalid of [weekStart,'2026-12-01','2026-02-30','2026-1-02','']){
  assert.equal(publishedHistoryRequest(invalid,weekStart),null);
}

const session:LessonSession={
  class_id:'class-a',class_name:'Lớp thử A',lesson_date:day,teacher_key:'teacher-a',start_time:'14:30:00',end_time:'16:00:00',
};
const step6={step:6,status:'xong' as const,detail:null};
const homework:LessonUpload={
  id:'homework',class_ids:['class-a','class-b'],class_dates:{'class-a':day,'class-b':'2026-11-25'},
  lesson_date:'2026-11-25',teacher_key:'teacher-a',title:'Bài thử theo cặp lớp',task_scope:'Các câu thử',
  version:2,created_at:'2026-11-25T10:00:00Z',steps:[step6],homework2_uploaded:true,paper2_steps:[step6],
};
const exam:LessonUpload={
  ...homework,id:'exam-a',class_ids:['class-a'],class_dates:{'class-a':day},lesson_date:day,
  work_kind:'exam',assessment_id:'test-a',homework2_uploaded:false,version:1,title:'Kiểm tra thử A',
};
const data:UploadDashboard={
  staff:{user_id:'manager',short_name:'ql',display_name:'Quản lý thử',role:'ql',teacher_key:null},
  teachers:[],week_start:day,week_end:day,
  sessions:[session,session,{...session,class_id:'class-b',class_name:'Lớp thử B',lesson_date:'2026-11-25'}],
  uploads:[
    homework,exam,{...exam,id:'exam-b',assessment_id:'test-b',title:'Kiểm tra thử B'},
    {...homework,id:'old-homework',version:1},
    {...homework,id:'other-teacher',teacher_key:'teacher-b',version:3},
    {...exam,id:'exam-c',assessment_id:'test-c',steps:[]},
  ],
};

const entries=publishedHistoryForDay(data,day);
assert.deepEqual(entries.map(e=>e.id),['homework','exam-a','exam-b']);
assert.deepEqual(entries[0],{
  id:'homework',classId:'class-a',className:'Lớp thử A',startTime:'14:30',
  title:homework.title,version:2,kind:'homework',hasSecondPaper:true,
});
assert.equal(entries[1].kind,'exam');
assert.equal(entries[1].hasSecondPaper,false);
assert.deepEqual(publishedHistoryForDay(data,'2026-11-27'),[]);
const incomplete=publishedHistoryForDay({
  ...data,uploads:[...data.uploads,{...homework,id:'new-partial',version:3,paper2_steps:[]}],
},day);
assert.deepEqual(incomplete.map(e=>e.id),['exam-a','exam-b']);
console.log('Lịch sử bài đã đăng dùng đúng ngày, lớp, giáo viên, loại bài và phiên bản hiện hành.');
