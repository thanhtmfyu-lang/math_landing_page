import type {GradeReport,GradeHomework,GradeMonthly} from '../../src/native/homework/grades-contract';
import type {HomeworkState} from '../../src/native/homework/btvn-contract';
import {concealMonthlySolutions} from './monthly-policy';
export type GradesRpc=(name:string,args:Record<string,unknown>)=>Promise<unknown>;
const score=(v:unknown,min=0):number|null=>typeof v==='number'&&Number.isFinite(v)&&v>=min&&v<=10?v:null;
/** Project again at the server boundary. An RPC regression cannot expose extra fields. */
export function projectGradeReport(value:any):GradeReport{
 if(!value||!Array.isArray(value.homework)||!Array.isArray(value.monthly))throw Error('Grade report unavailable');
 return {generatedAt:Number(value.generatedAt),homework:value.homework.map((h:any):GradeHomework=>{
  const best=score(h.bestScore),submitted=typeof h.submittedAt==='number'?h.submittedAt:null;
  return {lessonCode:String(h.lessonCode),title:String(h.title),date:String(h.date),assignedAt:Number(h.assignedAt),dueAt:typeof h.dueAt==='number'?h.dueAt:null,bestScore:best,submittedAt:submitted,
   status:best===null?submitted===null?'Chưa làm':'Đang chấm':best>=7?'Đạt':'Chưa đạt – làm lại để cải thiện',
   attempts:(Array.isArray(h.attempts)?h.attempts:[]).map((a:any)=>({number:Number(a.number),submittedAt:Number(a.submittedAt),score:score(a.score),questions:(Array.isArray(a.questions)?a.questions:[]).map((q:any)=>({number:Number(q.number),part:String(q.part),earned:score(q.earned),maximum:score(q.maximum)}))}))};
 }),monthly:value.monthly.map((m:any):GradeMonthly=>{const s=score(m.score,7);return {month:String(m.month),paper:Number(m.paper),score:s,status:s===null?'Đang chấm':'Đã có điểm'};})};
}
export async function studentGrades(rpc:GradesRpc,session:string){return projectGradeReport(await rpc('mtm_student_grades',{p_session:session}));}
/** Old lesson and receipt surfaces follow the same report as the new grade tables. */
export function applyStudentGrades(state:HomeworkState,grades:GradeReport):HomeworkState{
 const monthly=(code:string)=>{const m=/^thi-thang-(\d{4}-\d{2})-.+-thi-ma-([12])$/.exec(code);return m?grades.monthly.find(p=>p.month===m[1]&&p.paper===Number(m[2]))?.score??null:null;};
 const lessons=state.lessons?.map(l=>{
  if(l.kind==='kiem-tra-thang')return {...l,bestScore:monthly(l.lessonCode),pendingGrading:monthly(l.lessonCode)===null};
  const h=grades.homework.find(h=>h.lessonCode===l.lessonCode.replace(/-de-[12]$/,''));return l.kind==='btvn'||l.kind===undefined?h?{...l,bestScore:h.bestScore,submittedAt:h.submittedAt,pendingGrading:h.bestScore===null&&h.submittedAt!==null}:{...l,bestScore:null,submittedAt:null}:l;
 });
 let next={...state,lessons};
 if(state.kind==='kiem-tra-thang'){
  const official=monthly(state.lessonCode);
  next={...next,bestScore:official,solutionsAvailable:false,exam:state.exam?concealMonthlySolutions(state.exam):null,
   receipts:state.receipts.map(r=>({attemptId:r.attemptId,attemptNumber:r.attemptNumber,submittedAt:r.submittedAt,elapsedSeconds:r.elapsedSeconds,late:r.late,timedOut:r.timedOut,score:official,gradingPending:official===null,...(official!==null?{officialScore:official}:{})}))};
 }
 return next;
}
