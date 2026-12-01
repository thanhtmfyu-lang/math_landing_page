import {createClient} from '@supabase/supabase-js';
import {requireBackend,safeConfig,loginEmail} from '../admin/backend';
import type {UploadDashboard} from './model';
import {readPublishedLessonPreview,type PublishedLessonPreviewData,type PublishedLessonPreviewRequest} from './published-preview';
import {publishedHistoryForDay,publishedHistoryRequest,type PublishedHistoryEntry} from './published-history';
import {cleanHistoryQuery,validateHistoryPage,validateHistoryQuery,type StaffHistoryPage,type StaffHistoryQuery} from './staff-history';
import {validateStaffStudentWork,type StaffStudentWorkRequest} from './staff-student-work';
import {LessonSubmitError} from './submission-receipt';
import {lessonDashboardRequest,qaIntakePayload,scopeQaIntakeDashboard} from './qa-intake';
import {selfQaDashboard} from './qa-self-intake';
export {LessonSubmitError} from './submission-receipt';
export async function staffHistory(owner:string,query:StaffHistoryQuery):Promise<StaffHistoryPage>{
 const issue=validateHistoryQuery(query);if(issue)throw Error(issue);
 const {client,assertOwner}=await staffRequest(owner);
 const r=await client.rpc('mtm_staff_history',{p:cleanHistoryQuery(query)});await assertOwner();
 if(r.error){if(r.error.code==='42501')throw new StaffAccessError('Tài khoản chưa có quyền xem lịch sử của lớp này.');throw Error('Chưa tải được điểm và điểm danh. Kiểm tra khoảng ngày hoặc thử lại.');}
 return validateHistoryPage(r.data as StaffHistoryPage,query.work_kind);
}
export async function staffStudentWork(owner:string,request:StaffStudentWorkRequest,signal?:AbortSignal){
 const {client,assertOwner}=await staffRequest(owner);
 const call=client.rpc('mtm_staff_student_work',{p:request});
 const result=await (signal?call.abortSignal(signal):call);
 await assertOwner();
 if(result.error){
  if(result.error.code==='42501'||result.error.code==='PGRST301')throw new StaffAccessError('Tài khoản chưa có quyền xem bài làm này.');
  throw Error('Chưa tải được bài làm. Kiểm tra kết nối rồi thử lại.');
 }
 return validateStaffStudentWork(result.data,request);
}
export async function retryLesson(owner:string,uploadId:string){
 const {client,assertOwner}=await staffRequest(owner);
 const r=await client.rpc('mtm_lesson_upload_api',{p:{action:'request_retry',upload_id:uploadId}});await assertOwner();
 if(r.error)throw Error(r.error.code==='42501'?'Tài khoản chưa có quyền xử lý bài của lớp này.':'Chưa cập nhật được yêu cầu xử lý lại. Bài đang lưu vẫn được giữ nguyên.');
 if(r.data?.ok!==true||r.data.upload_id!==uploadId)throw Error('Chưa nhận được biên nhận xử lý lại. Bấm Cập nhật để kiểm tra.');
 return r.data as {ok:true;accepted:boolean;status:string;upload_id:string;reason?:string;next_retry_at?:string|null};
}
export class StaffAccessError extends Error{}
/** A captured access token keeps a delayed request from using another staff member's session. */
async function staffRequest(expectedOwner:string){
 const b=requireBackend(),{data:{session},error}=await b.auth.getSession();if(error||!session||session.user.id!==expectedOwner)throw new StaffAccessError('Phiên đăng nhập đã đổi. Đăng nhập lại trước khi lên bài.');
 const config=safeConfig({VITE_MTM_SUPABASE_URL:import.meta.env.VITE_MTM_SUPABASE_URL,VITE_MTM_SUPABASE_PUBLISHABLE_KEY:import.meta.env.VITE_MTM_SUPABASE_PUBLISHABLE_KEY});if(!config)throw Error('Chưa có kết nối cổng giáo viên.');
 const client=createClient(config.url,config.key,{accessToken:async()=>session.access_token,auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
 const {data:{user},error:userError}=await b.auth.getUser(session.access_token);if(userError||user?.id!==expectedOwner)throw new StaffAccessError('Phiên đăng nhập hết hạn. Đăng nhập lại để tiếp tục.');
 const assertOwner=async()=>{const current=await b.auth.getSession();if(current.data.session?.user.id!==expectedOwner)throw Error('Tài khoản đã thay đổi. Dữ liệu cũ không được đưa sang tài khoản mới.');};
 await assertOwner();return {client,assertOwner,accessToken:session.access_token};
}
export async function staffSignIn(name:string,password:string){const {error}=await requireBackend().auth.signInWithPassword({email:loginEmail(name),password});if(error)throw Error(error.status===429?'Đăng nhập đang bị giới hạn. Vui lòng thử lại sau.':'Tên đăng nhập hoặc mật khẩu chưa đúng, hoặc chưa kết nối được máy chủ.');}
export async function lessonDashboard(owner:string,options:{qa?:boolean;selfQa?:boolean}={}):Promise<UploadDashboard>{
 const {client,assertOwner}=await staffRequest(owner);
 const r=options.selfQa
   ?await client.rpc('mtm_lesson_upload_self_qa',{p:{action:'dashboard'}})
   :await client.rpc('mtm_lesson_upload_api',{p:lessonDashboardRequest(options.qa)});
 await assertOwner();
 if(r.error){
  if(r.error.code==='42501'||r.error.code==='PGRST301')throw new StaffAccessError('Tài khoản chưa được cấp quyền hoặc phiên đăng nhập đã hết hạn.');
  throw Error(options.selfQa?'Chưa mở được ca thử riêng.':'Chưa tải được lịch và tiến độ. Kiểm tra tài khoản được cấp quyền hoặc thử lại.');
 }
 if(!r.data?.staff||!['gv','ql','admin'].includes(r.data.staff.role)||r.data.staff.user_id!==owner)throw new StaffAccessError('Tài khoản chưa được cấp quyền giáo viên/quản lý.');
 if(options.selfQa)return selfQaDashboard(r.data);
 return options.qa?scopeQaIntakeDashboard(r.data as UploadDashboard):r.data as UploadDashboard;
}
export async function loadPublishedLessonHistory(owner:string,day:string,weekStart:string,signal:AbortSignal):Promise<PublishedHistoryEntry[]>{
 const request=publishedHistoryRequest(day,weekStart);
 if(!request)throw Error('Chọn một ngày trước tuần hiện tại.');
 const {client,assertOwner}=await staffRequest(owner);
 const staff=await client.rpc('mtm_lesson_staff').abortSignal(signal);
 await assertOwner();
 if(staff.error)throw Error('Chưa xác nhận được quyền tra cứu bài đã đăng.');
 if(staff.data?.user_id!==owner||!['ql','admin'].includes(staff.data.role)||staff.data.must_change_password!==false)
  throw new StaffAccessError('Tra cứu bài đã đăng cần tài khoản quản lý.');
 const result=await client.rpc('mtm_lesson_upload_api',{p:request}).abortSignal(signal);
 await assertOwner();
 if(result.error)throw Error('Chưa tải được bài đã đăng của ngày đã chọn. Thử tra cứu lại.');
 const dashboard=result.data as UploadDashboard|undefined;
 if(!dashboard?.staff||dashboard.staff.user_id!==owner||!['ql','admin'].includes(dashboard.staff.role)||
   dashboard.week_start!==day||dashboard.week_end!==day||!Array.isArray(dashboard.sessions)||!Array.isArray(dashboard.uploads))
  throw Error('Máy chủ chưa xác nhận đúng ngày tra cứu.');
 return publishedHistoryForDay(dashboard,day);
}
export async function loadPublishedLessonPreview(owner:string,request:PublishedLessonPreviewRequest,signal?:AbortSignal):Promise<PublishedLessonPreviewData>{
 const {accessToken,assertOwner}=await staffRequest(owner);
 const result=await fetch('/api/btvn',{
  method:'POST',cache:'no-store',credentials:'omit',signal,
  headers:{'Content-Type':'application/json',Authorization:'Bearer '+accessToken},
  body:JSON.stringify({action:'lesson-published-preview',...request}),
 }).catch(error=>{
  if(signal?.aborted)throw error;
  throw Error('Chưa kết nối được cổng giáo viên. Thử mở lại.');
 });
 if(result.status===401||result.status===403)throw new StaffAccessError('Tài khoản chưa có quyền xem bài của lớp này.');
 if(result.status===404)throw Error('Bản bài này hiện không còn được giao cho lớp đã chọn.');
 if(!result.ok)throw Error('Chưa tải được bản đã đăng. Thử mở lại sau ít phút.');
 const preview=readPublishedLessonPreview(await result.json().catch(()=>null),request);
 await assertOwner();
 if(!preview)throw Error('Máy chủ chưa trả đúng bản bài cần kiểm tra.');
 return preview;
}
export async function uploadLessonFile(owner:string,batch:string,kind:string,file:File){const {client,assertOwner}=await staffRequest(owner),path=`${owner}/${batch}/${kind}.pdf`;const r=await client.storage.from('mtm-lesson-private').upload(path,file,{contentType:'application/pdf',upsert:false});await assertOwner();if(r.error)throw Error('Chưa tải được tệp riêng tư. Các tệp đã chọn vẫn được giữ để thử lại.');return path;}
export async function submitLesson(owner:string,payload:Record<string,unknown>,options:{qa?:boolean;selfQa?:boolean}={}){
 const prepared=options.qa?qaIntakePayload(payload):payload;
 const {client,assertOwner}=await staffRequest(owner);
 let r;
 try{r=await client.rpc(options.selfQa?'mtm_lesson_upload_self_qa':'mtm_lesson_upload_api',
   {p:options.selfQa?{...prepared,action:'create'}:{action:'create',...prepared}});}
 catch{throw new LessonSubmitError('Chưa nhận được xác nhận của máy chủ. Gửi lại cùng yêu cầu để kiểm tra, không tạo bản khác.','unknown');}
 try{await assertOwner();}catch{throw new LessonSubmitError('Tài khoản đã thay đổi trong lúc gửi. Đăng nhập lại đúng tài khoản để kiểm tra bản vừa gửi.','unknown');}
 if(r.error){
  if(!r.error.code)throw new LessonSubmitError('Kết nối bị gián đoạn khi lưu bài. Gửi lại cùng yêu cầu để kiểm tra.','unknown');
  const messages:Record<string,string>={
   INVALID_ASSESSMENT_CONFIG:'Giờ mở, giờ đóng hoặc thời lượng kiểm tra chưa hợp lệ. Kiểm tra thời gian đã chọn.',
   INVALID_EXAM_CONFIG:'Ngày, giờ mở hoặc giờ đóng kiểm tra chưa hợp lệ.',
   INVALID_EXAM_WINDOW:'Giờ đóng phải sau giờ mở bài kiểm tra.',
   INVALID_EXAM_DURATION:'Thời lượng phải từ 1 đến 240 phút và vừa trong khoảng mở bài.',
   EXAM_REQUIRES_ONE_CLASS:'Mỗi đề kiểm tra giao cho một lớp đã chọn.',
   EXAM_SOURCES_REQUIRED:'Gửi đề kiểm tra cùng tệp đáp án hoặc đáp án đã nhập.',
   EXAM_SINGLE_PAPER_REQUIRED:'Tạo đề kiểm tra khác nếu cần thêm một đề riêng.',
   ASSESSMENT_ALREADY_STARTED:'Đã có học sinh bắt đầu đề này. Tạo đề kiểm tra khác để giữ nguyên bài đang làm và kết quả cũ.',
   ASSESSMENT_OWNER_SCOPE_MISMATCH:'Đề này không thuộc tài khoản, lớp hoặc buổi được phép chỉnh sửa.',
   INVALID_ASSESSMENT_METADATA:'Chưa xác định được loại hoặc mã đề kiểm tra. Tải lại lịch sử trước khi gửi.',
   INVALID_ASSESSMENT_TITLE:'Điền tên đề kiểm tra, tối đa 200 ký tự.',
   INVALID_ASSESSMENT_SOURCE:'Gửi một đề kiểm tra cùng đáp án cho một lớp.',
   INVALID_WORK_KIND:'Loại bài chưa hợp lệ. Chọn BTVN hoặc Đề kiểm tra.',
   ASSESSMENT_SCOPE_MISMATCH:'Đề kiểm tra không thuộc lớp hoặc buổi được phân quyền.',
   ASSESSMENT_UPLOAD_REQUIRED:'Gửi đủ đề và đáp án của phiên bản kiểm tra này.',
   FULL_HOMEWORK_REUPLOAD_REQUIRED:'Bản BTVN trước đang xử lý. Gửi lại đủ đề và đáp án cùng học liệu bổ sung.',
   HOMEWORK_REQUIRED_WITH_ANSWERS:'Gửi đáp án cùng đề BTVN để AI đối chiếu đúng phiên bản.',
   INVALID_HOMEWORK_DEADLINE:'Hạn nộp chưa hợp lệ. Chọn thời điểm sau giờ kết thúc buổi học.',
   CLASS_SCOPE_MISMATCH:'Lớp hoặc hạn nộp chưa khớp lịch được phân quyền. Tải lại lịch để kiểm tra.',
   CLIENT_REQUEST_CONFLICT:'Yêu cầu này đã được lưu với nội dung khác. Cần kiểm tra lịch sử trước khi gửi bản mới.',
   INVALID_CLIENT_REQUEST_ID:'Mã yêu cầu chưa hợp lệ. Cần tải lại và kiểm tra lịch sử trước khi gửi.',
   SELF_QA_UNAVAILABLE:'Ca thử này chưa mở hoặc đã hết thời gian gửi bài.',
   SELF_QA_TAKEN:'Ca thử đã có BTVN. Tải lại để xem bài đang có.',
   SELF_QA_SCOPE:'Dữ liệu không khớp lớp, buổi hoặc hai tệp của ca thử.',
   SELF_QA_WORKER_UNAVAILABLE:'Bộ xử lý chưa sẵn sàng. Tệp vẫn được giữ để thử lại.',
  };
  throw new LessonSubmitError(messages[r.error.message]??'Chưa lưu được buổi học. Kiểm tra lớp, buổi, giáo viên và phần cần làm rồi thử lại.',r.error.message==='CLIENT_REQUEST_CONFLICT'?'unknown':'rejected');
 }
 if(r.data?.ok!==true||typeof r.data?.upload_id!=='string'||!Number.isInteger(r.data?.version))throw new LessonSubmitError('Máy chủ chưa trả biên nhận hợp lệ. Gửi lại cùng yêu cầu để kiểm tra.','unknown');
 return r.data as {ok:true;upload_id:string;version:number;already_received?:boolean;due_at_by_class?:Record<string,string>};
}
