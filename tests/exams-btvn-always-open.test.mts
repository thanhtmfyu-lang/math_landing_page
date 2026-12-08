import assert from 'node:assert/strict';
import {HomeworkService} from '../server/btvn/service';
import {MemoryHomeworkRepository} from '../server/btvn/repository';
import {bestReceipt,buildScorebook,type ScoreRow} from '../server/btvn/scorebook';
import {displayHomeworkDeadline} from '../src/native/homework/presentation';
import examJson from '../server/btvn/demo-exam.json';
import type {PracticeExam} from '../src/native/exams/data';

const start=Date.parse('2026-12-01T22:00:00+07:00');let now=start;
const exam=examJson as PracticeExam;
const repo=new MemoryHomeworkRepository([{studentCode:'synthetic-L01c',fullName:'Synthetic QA',phone:'',className:'Synthetic QA',nextActualClassAt:start+60000}]);
const svc=new HomeworkService(repo,exam,0,'synthetic-class','synthetic-homework',()=>now);
let token=svc.login({studentCode:'synthetic-L01c'},'synthetic');
const first=svc.start(token),id=first.draft!.attemptId,question=exam.questions.find(q=>q.kind==='mc')!;
now+=9*24*3600000;
token=svc.login({studentCode:'synthetic-L01c'},'synthetic-relogin');
assert.equal(svc.start(token).draft!.attemptId,id,'past the due date and old attempt clock must resume the same draft');
const saved=svc.save(token,id,{[question.id]:'A'});
assert.equal(saved.draft!.submittedAt,null,'saving after the former clock cannot auto-submit');
assert.equal(saved.draft!.answers[question.id],'A');
const sent=svc.submit(token,id,{[question.id]:'B'});
assert.equal(sent.draft!.answers[question.id],'B','the explicit late submission must retain the current answer');
assert.equal(sent.receipts.length,1);assert.equal(sent.receipts[0].late,true);assert.equal(sent.receipts[0].timedOut,false);
assert.ok(typeof sent.receipts[0].score==='number');
assert.equal(svc.submit(token,id,{}).receipts.length,1,'idempotent acknowledgement retains one receipt');

const opens=Date.parse('2026-12-01T21:00:00+07:00'),due=opens+3600000,cutoff=due+3600000;
const row:ScoreRow={studentId:'synthetic',fullName:'Synthetic QA',className:'Synthetic QA',lessonCode:'synthetic-homework',title:'Synthetic homework',date:'2026-12-01',kind:'btvn',opensAt:opens,dueAt:due,receipts:[
 {score:10,submittedAt:opens-1,late:false},{score:5,submittedAt:due-1,late:false},
 {score:8,submittedAt:due+1,late:true},{score:9,submittedAt:cutoff,late:true},
 {score:10,submittedAt:cutoff+1,late:true},
]};
assert.equal(bestReceipt(row,due)!.score,5);
assert.equal(bestReceipt(row,cutoff)!.score,9,'inclusive cutoff takes the best late attempt, excludes before assignment and after cutoff');
assert.match(buildScorebook([row],cutoff)[0].values[1][1],/^9 \(muộn\)$/);
assert.equal(bestReceipt({...row,kind:'kiem-tra'},cutoff)!.score,10,'other assessment reporting retains its previous policy');
const card:any={kind:'btvn',dueAt:due};
assert.match(displayHomeworkDeadline(card,undefined,cutoff),/Đã qua hạn – vẫn nộp được/);
assert.match(displayHomeworkDeadline({...card,kind:'kiem-tra',closesAt:due},undefined,cutoff),/^Đóng:/);
console.log('L01c: late start/resume/save/submit, immutable receipt, bounded best-score and assessment controls passed.');
