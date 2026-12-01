import assert from 'node:assert/strict';
import {plannedDueAt,classRules,rulesFromSchedule} from '../server/btvn/class-rules';
import {classSlots,SCHEDULE_SNAPSHOT} from '../server/schedule/lich-lop';
const labels=['HSA.2','2K9 HSA (THỨ 5)'];
const cases=[
 ['2026-11-26','2026-12-03T14:00:00+07:00'],
 ['2026-12-01','2026-12-03T14:00:00+07:00'],
 ['2026-12-03','2026-12-08T18:30:00+07:00'],
 ['2026-12-08','2026-12-10T14:00:00+07:00'],
 ['2026-12-31','2027-01-05T18:30:00+07:00'],
];
for(const label of labels){
 assert.deepEqual(classSlots(SCHEDULE_SNAPSHOT,label).map(s=>[s.weekday,s.start]),[[2,'19:00'],[4,'14:30']]);
 for(const [day,due] of cases)assert.equal(plannedDueAt(label,day),due);
 // Both old caches and new live schedules obey the effective lesson date.
 const old=rulesFromSchedule(SCHEDULE_SNAPSHOT.filter(r=>!(r.lop==='HSA.2'&&r.thu==='T3')));
 for(const [day,due] of cases)assert.equal(plannedDueAt(label,day,undefined,old),due);
}
assert.equal(plannedDueAt('2K9 HSA (CN)','2026-12-06'),'2026-12-13T16:30:00+07:00');
assert.equal(plannedDueAt('2K9 XPT','2026-12-01'),'2026-12-08T19:00:00+07:00');
console.log('HSA.2: 2 slots, old/new schedule caches, cutoff, next-session deadlines, year boundary and unrelated classes passed.');
