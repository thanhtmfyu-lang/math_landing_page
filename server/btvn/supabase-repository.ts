import {isTimedAssessment} from './assessment-policy';
import {studentGrades,applyStudentGrades} from './student-grades';
import {randomBytes} from 'node:crypto';
import {HomeworkService,HomeworkError,GATE_ERROR} from './service';
import {MemoryHomeworkRepository,scoresCsv,type StudentWork} from './repository';
import type {HomeworkState,HomeworkLesson,LessonMaterial,GateInput} from '../../src/native/homework/btvn-contract';
import type {PracticeExam} from '../../src/native/exams/data';
import type {Answers} from '../../src/native/exams/store';
import {publicClassNames} from './class-config';
import {hydratePrivateAssets,PrivatePdfUnavailableError,SIGNED_ASSET_SECONDS,type PrivateAsset} from './private-assets';
import {lessonOpensAt} from './opening-policy';
import {homeworkLessonCard} from './lesson-card';
import {validOfficialHomeworkScore} from '../../src/native/homework/grading-policy';
import {thiThangBlock,visibleThiThangCards} from './thi-thang';

export interface RpcTransport {rpc(name:string,args:Record<string,unknown>):Promise<{data:unknown;error:null|{code?:string;message?:string}}>}
export type DurableSnapshot={paperChoice?:HomeworkState["paperChoice"];revision:number;work:StudentWork;exam?:PracticeExam;material?:LessonMaterial;lessons:LessonMaterial[];officialGrades?:Record<string,number>};
const monthlyCards=(lessons:LessonMaterial[],now:number,className:string)=>lessons.map(l=>homeworkLessonCard(l,className,now));
/** Server-only. Không liệt kê học sinh, không giữ mã thô trong repository.
 * Mỗi request đọc snapshot có quyền; CAS DB là điểm commit duy nhất.
 * Edge Function giữ resolver cũ + limiter chung; transport phải trỏ đúng Edge đã có. */
export const PIN_SETUP='PIN_SETUP',PIN_REQUIRED='PIN_REQUIRED';
export class SupabaseHomeworkRepository {
  constructor(private db:RpcTransport,private edge:(body:Record<string,unknown>)=>Promise<any>,private clock=Date.now,private signAsset?:(path:string,seconds:number)=>Promise<string>,private gradeReportEnabled=false){}
  async login(gate:GateInput,details?:{classMismatch?:boolean}){
    const keys=gate&&typeof gate==='object'?Object.keys(gate):[];
    if(keys.length===1&&keys[0]==='studentCode'&&typeof (gate as any).studentCode==='string'){
      const code=(gate as {studentCode:string}).studentCode.replace(/^HS-/i,'');
      const resolved=await this.edge({operation:'resolve',code});
      if(!resolved?.ok||!resolved.challenge)throw new HomeworkError(401,GATE_ERROR);
      const confirmed=await this.edge({operation:'confirm',challenge:resolved.challenge});
      if(!confirmed?.ok||!confirmed.session)throw new HomeworkError(401,GATE_ERROR);
      return confirmed.session as string;
    }
    const base=keys.filter(k=>k!=='pin'&&k!=='newPin');
    if(base.length!==3||!['fullName','phone','className'].every(k=>base.includes(k)))throw new HomeworkError(401,GATE_ERROR);
    const result=await this.edge({operation:'forgot',...gate});
    // 18/10 mã PIN 6 số: lần đầu phải đặt PIN; sai 5 lần khoá 15 phút.
    if(result?.pin==='setup')throw new HomeworkError(428,PIN_SETUP);
    if(result?.pin==='required')throw new HomeworkError(428,PIN_REQUIRED);
    if(result?.pin==='phone')throw new HomeworkError(422,'Số điện thoại chưa khớp hồ sơ lớp nên chưa tạo được mã PIN. Em nhập đúng số đã đăng ký, hoặc nhắn trợ lý lớp qua Zalo 0967365413 để cập nhật số.');
    if(result?.pin==='weak')throw new HomeworkError(422,'Mã PIN quá dễ đoán. Em chọn 6 số khác, không dùng 123456 hay 6 số giống nhau.');
    if(result?.pin==='wrong')throw new HomeworkError(422,'Sai mã PIN. Em còn '+Number(result.remaining??0)+' lần thử trước khi bị khoá 15 phút.');
    if(result?.pin==='locked')throw new HomeworkError(423,'Sai mã PIN quá 5 lần. Em chờ 15 phút, hoặc nhắn trợ lý lớp qua Zalo 0967365413 để đặt lại PIN.');
    if(!result?.ok||!result.session)throw new HomeworkError(401,GATE_ERROR);
    if(details)details.classMismatch=result.classMismatch===true;
    return result.session as string;
  }
  private async rpc<T>(name:string,args:Record<string,unknown>):Promise<T>{
    const out=await this.db.rpc(name,args);
    if(out.error?.message==='PAPER_CHOICE_LOCKED')throw new HomeworkError(409,'Đã chọn đề, không đổi được');
    if(out.error)throw new HomeworkError(out.error.code==='42501'?401:out.error.code==='40001'?409:503,out.error.code==='42501'?GATE_ERROR:out.error.code==='40001'?'Bài đã thay đổi ở tab khác. Tải lại để tiếp tục.':'Chưa kết nối được máy chủ. Em thử lại sau.');return out.data as T;
  }
  async grades(session:string){return studentGrades((name,args)=>this.rpc(name,args),session);}
  async logout(session:string){await this.rpc('mtm_btvn_logout',{p_session:session});}
  async remember(session:string){return (await this.rpc<boolean>('mtm_btvn_remember',{p_session:session}))===true;}
  async classNames(qaClassId?:string){
    if(qaClassId!==undefined&&!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(qaClassId))throw new HomeworkError(400,GATE_ERROR);
    return publicClassNames(await this.rpc<unknown>(qaClassId?'mtm_btvn_qa_class116':'mtm_btvn_classes',qaClassId?{p_class_id:qaClassId}:{}));
  }
  async issueMissingCode(studentId:string,days=90){return this.rpc<{ok:boolean;code?:string;preserved?:boolean}>('mtm_btvn_issue_missing_code',{p_student_id:studentId,p_days:days});}
  async scoresFile(lessonCode:string){const rows=await this.rpc<StudentWork[]>('mtm_btvn_admin_scores',{p_lesson:lessonCode});return scoresCsv(rows,lessonCode);}
  async reconcileDue(lessonCode:string,studentId:string,startsAt:number,sourceIdentity:string){
    if(!Number.isFinite(startsAt)||startsAt<=0||!sourceIdentity)throw new Error('Thiếu ca thực học đã xác minh');
    return this.rpc('mtm_btvn_set_due',{p_student_id:studentId,p_lesson:lessonCode,p_starts_at:new Date(startsAt).toISOString(),p_source_identity:sourceIdentity});
  }
  async call(session:string,action:'state'|'select'|'start'|'save'|'submit',lessonCode?:string,attemptId?:string,answers?:Answers,clientRevision?:number,baseRevision?:number):Promise<HomeworkState>{
    // Read the canonical choice before asking SQL for a different variant.
    // The SQL guard uses serialization failure; PostgREST can retry that error
    // until the read timeout hides its message. The canonical read is authorized
    // by the same session. Keep the SQL guard as the final race fence.
    if(action==='select'&&lessonCode&&/-de-[12]$/.test(lessonCode)){
      const base=lessonCode.replace(/-de-[12]$/,''),requested=Number(lessonCode.at(-1));
      const choice=(await this.rpc<DurableSnapshot>('mtm_btvn_read',{p_session:session,p_lesson:base})).paperChoice;
      if(choice?.count===2&&choice.locked&&choice.paper!==requested)throw new HomeworkError(409,'Đã chọn đề, không đổi được');
    }
    // Hai lần thử lại chỉ khi CAS báo xung đột; mọi lỗi quyền/lưu khác dừng ngay.
    for(let retry=0;retry<3;retry++){
      const snapshot=await this.rpc<DurableSnapshot>('mtm_btvn_read',{p_session:session,p_lesson:lessonCode??null});
      const grades=this.gradeReportEnabled?await this.grades(session):null;
      if(grades)snapshot.lessons=applyStudentGrades({lessons:snapshot.lessons} as HomeworkState,grades).lessons!;
      const now=this.clock(),className=snapshot.work.student.className,fullName=snapshot.work.student.fullName;
      // Thẻ từ DB giữ lượt bắt đầu của mọi mã; lượt đang chọn cũng lấy từ work.
      snapshot.lessons=snapshot.lessons.map(lesson=>lesson.lessonCode===snapshot.material?.lessonCode&&snapshot.work.drafts.length?{...lesson,startedAt:snapshot.work.drafts[0].startedAt}:lesson);
      // Thi kết thúc tháng: đã bắt đầu một mã thì chặn mã kia, kể cả xem đề.
      const blocked=snapshot.material?thiThangBlock(snapshot.material.lessonCode,snapshot.lessons as HomeworkLesson[],fullName,className):null;
      snapshot.lessons=visibleThiThangCards(snapshot.lessons as HomeworkLesson[],fullName,className);
      if(blocked){
        if(lessonCode||action!=='state')throw new HomeworkError(409,blocked);
        return {serverNow:now,exam:null,fullName,className,lessonCode:'',dueAt:null,maxAttempts:5,attemptsUsed:0,draft:null,receipts:[],bestScore:null,demo:false,lessons:monthlyCards(snapshot.lessons,now,className) as HomeworkState['lessons']};
      }
      if(snapshot.material&&now<lessonOpensAt(snapshot.material,className)){
        if(action!=='state'&&action!=='select')throw new HomeworkError(409,'Bài chưa mở. BTVN chỉ mở làm sau buổi học.');
        return {serverNow:now,exam:null,kind:snapshot.material.kind,opensAt:lessonOpensAt(snapshot.material,className),closesAt:snapshot.material.closesAt,solutionsAvailable:false,canStart:false,fullName:snapshot.work.student.fullName,className,lessonCode:snapshot.material.lessonCode,dueAt:snapshot.work.student.effectiveDueAt??snapshot.work.student.nextActualClassAt??null,maxAttempts:isTimedAssessment(snapshot.material)?1:5,attemptsUsed:0,draft:null,receipts:[],bestScore:null,demo:false,lessons:monthlyCards(snapshot.lessons,now,className) as HomeworkState['lessons']};
      }
      if(!snapshot.exam||!snapshot.material){
        if(snapshot.lessons.length||snapshot.exam||snapshot.material)throw new HomeworkError(503,'Dữ liệu buổi học chưa sẵn sàng.');
        if(action!=='state')throw new HomeworkError(404,'Lớp em chưa có BTVN trên web.');
        return {serverNow:now,exam:null,fullName:snapshot.work.student.fullName,className:snapshot.work.student.className,lessonCode:'',dueAt:null,maxAttempts:5,attemptsUsed:0,draft:null,receipts:[],bestScore:null,demo:false,lessons:[]};
      }
      const monthly=isTimedAssessment(snapshot.material);
      const code=randomBytes(16).toString('hex'),work={...snapshot.work,student:{...snapshot.work.student,studentCode:code}};
      const memory=new MemoryHomeworkRepository([]);memory.put(work);
      const service=new HomeworkService(memory,snapshot.exam,0,'private',snapshot.material.lessonCode,this.clock,[snapshot.material]);
      const token=service.login({studentCode:code},'internal');
      if((action==='save'||action==='submit')&&(!answers||typeof answers!=='object'||Array.isArray(answers)))throw new HomeworkError(400,'Chưa nhận được bản đáp án hợp lệ. Giữ trang mở và gửi lại bài đang giữ.');
      let next=action==='start'?service.start(token):action==='save'?service.save(token,attemptId??'',answers!,clientRevision,baseRevision):action==='submit'?service.submit(token,attemptId??'',answers!,clientRevision,baseRevision):service.state(token);
      next.demo=false;next.serverNow=this.clock();next.paperChoice=snapshot.paperChoice;
      if(monthly){next.kind=snapshot.material.kind;next.assessmentId=snapshot.material.assessmentId;next.examType=snapshot.material.examType;next.durationMinutes=snapshot.exam.durationMinutes;next.opensAt=snapshot.material.opensAt;next.closesAt=snapshot.material.closesAt;next.canStart=now<snapshot.material.closesAt!;next.essayUploadAvailable=snapshot.exam.questions.some(q=>q.kind==='self');}
      // Điểm chấm tay do RPC owner cung cấp, chỉ ghép vào response. Không sửa
      // biên nhận gốc hoặc ghi metadata này trở lại giao dịch commit.
      if(!monthly||now>=(snapshot.material.closesAt??Infinity)){
        next.receipts=next.receipts.map(receipt=>{
          const score=snapshot.officialGrades?.[receipt.attemptId];
          return validOfficialHomeworkScore(score)?{...receipt,gradingPending:false,officialScore:score}:receipt;
        });
        const official=next.receipts.filter(receipt=>!receipt.gradingPending).map(receipt=>receipt.officialScore??receipt.score).filter(validOfficialHomeworkScore);
        if(official.length&&next.receipts.some(receipt=>validOfficialHomeworkScore(receipt.officialScore)))next.bestScore=Math.max(...official);
      }
      // Hạn/điểm mỗi thẻ lấy từ snapshot có quyền, không suy từ lịch lớp.
      // Start trả ngay lựa chọn vừa tạo, không chờ lần tải trang tiếp theo.
      const progress=snapshot.lessons.map(lesson=>lesson.lessonCode===snapshot.material!.lessonCode?{...lesson,startedAt:next.draft?.startedAt??null}:lesson);
      next.lessons=monthlyCards(visibleThiThangCards(progress as HomeworkLesson[],fullName,className),now,className) as HomeworkState['lessons'];
      if(grades)next=applyStudentGrades(next,grades);
      if(action==='state'||action==='select'||action==='start'){
        if(this.signAsset&&next.exam){
          const assets=await this.rpc<PrivateAsset[]>('mtm_btvn_assets',{p_session:session,p_lesson:snapshot.material.lessonCode}),signedAt=this.clock();
          const graded=!!next.draft&&next.draft.submittedAt!==null&&next.receipts.some(receipt=>receipt.attemptId===next.draft!.attemptId);
          try{next.exam=await hydratePrivateAssets(next.exam,assets,this.signAsset,{allowUnavailablePdfs:graded});}
          catch(error){
            if(!(error instanceof PrivatePdfUnavailableError))throw error;
            const previous=snapshot.work.drafts.at(-1),newAttempt=action==='start'&&next.draft?.submittedAt===null&&next.draft.attemptId!==previous?.attemptId;
            throw new HomeworkError(503,newAttempt||!previous?'Chưa tải đủ đề. Đồng hồ chưa chạy. Em thử lại sau.':'Chưa tải đủ đề. Lượt đang làm vẫn được giữ. Em thử tải lại.');
          }
          next.assetWarnings=next.exam.assetWarnings;next.assetsExpiresAt=signedAt+SIGNED_ASSET_SECONDS*1000;
        }
        // Start kiểm PDF câu hỏi trước commit: lỗi không để lại đồng hồ/lượt mới.
        if(action!=='start'){next.serverNow=this.clock();return next;}
      }
      const updated=memory.get(code)!;
      const committed=await this.rpc<{ok:boolean}>('mtm_btvn_commit',{p_session:session,p_lesson:snapshot.material.lessonCode,p_revision:snapshot.revision,p_drafts:updated.drafts,p_receipts:updated.receipts});
      if(committed.ok){
        // Save chỉ xác nhận bản vừa commit, không đọc/ký lại đề và tài sản.
        if(action==='save'&&next.draft?.submittedAt===null)return {...next,serverNow:this.clock(),exam:null,lessons:undefined,saveOnly:true,revision:snapshot.revision+1};
        if(action==='start'){next.serverNow=this.clock();if(next.paperChoice)next.paperChoice={...next.paperChoice,locked:true};return next;}
        return this.call(session,'state',snapshot.material.lessonCode);
      }
    }
    throw new HomeworkError(409,'Bài đã thay đổi ở tab khác. Tải lại để tiếp tục.');
  }
}
