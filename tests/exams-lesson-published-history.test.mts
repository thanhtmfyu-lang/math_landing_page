import assert from 'node:assert/strict';
import {isHistoricalDay,lastHistoricalDay,readPublishedHistory} from '../src/native/lesson-upload/published-history';

const weekStart='2026-11-30';
const day='2026-11-26';
assert.equal(isHistoricalDay(day,weekStart),true);
assert.equal(lastHistoricalDay(weekStart),'2026-11-29');
assert.equal(lastHistoricalDay('2026-01-01'),'2025-12-31');
assert.equal(lastHistoricalDay('2026-02-30'),'');
for(const invalid of [weekStart,'2026-12-01','2026-02-30','2026-1-02','']){
  assert.equal(isHistoricalDay(invalid,weekStart),false);
}

const homework={
  lessonCode:'btvn-legacy',classId:'414b1411-9c5c-40c9-a3d6-9b8985dab6a2',
  className:'Lớp thử A',startTime:null,title:'Bài tập thử',kind:'homework',hasSecondPaper:true,
};
const exam={
  ...homework,lessonCode:'web-kiem-tra',startTime:'14:30',title:'Đề thử',kind:'exam',hasSecondPaper:false,
};
assert.deepEqual(readPublishedHistory({day,entries:[homework,exam]},day),[homework,exam]);
assert.deepEqual(readPublishedHistory({day,entries:[]},day),[]);
assert.equal(readPublishedHistory({day,entries:[]},'2026-11-25'),null);
assert.equal(readPublishedHistory({day,entries:[homework,homework]},day),null);
assert.equal(readPublishedHistory({day,entries:[{...exam,hasSecondPaper:true}]},day),null);
assert.equal(readPublishedHistory({day,entries:[{...homework,startTime:'99:00'}]},day),null);
assert.equal(readPublishedHistory({day,entries:[{...homework,lessonCode:'../../answers'}]},day),null);
assert.equal(readPublishedHistory({day,entries:[{...homework,classId:'incomplete'}]},day),null);
assert.deepEqual(readPublishedHistory({day,entries:[{...homework,ignored:'non-contract'}]},day),[homework]);
console.log('Lịch sử xác nhận chính xác ngày lịch, lớp, mã bản đã giao và hai loại bài.');
