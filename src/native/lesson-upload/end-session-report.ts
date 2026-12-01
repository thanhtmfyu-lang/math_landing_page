import type {LessonSession} from './model';
import {historyAttendance,historyAttendanceSource,historyDate,historyScore,historyStudentName,historyWorkStatus,type StaffHistoryHomework,type StaffHistoryPage,type StaffHistoryQuery,type StaffHistoryRow} from './staff-history';

export type AttendanceEvidenceSource='van_tay'|'zoom';
type Observation={line:number;name:string;timeIn?:string;timeOut?:string};
type Flag={source:AttendanceEvidenceSource;line:number;name?:string;reason:string};
type Evidence={observations:Observation[];flags:Flag[]};
export type EndSessionRow={studentId:string;name:string;attendance:string;timeIn?:string;timeOut?:string;homework:StaffHistoryHomework[];exams:StaffHistoryHomework[];sources:string[]};
export type EndSessionDraft={session:LessonSession;rows:EndSessionRow[];flags:Flag[];matchedFingerprint:number;matchedZoom:number};
export type EndSessionHistoryLoader=(query:StaffHistoryQuery)=>Promise<StaffHistoryPage>;

const zone='+07:00';
const dayPattern=/^\d{4}-\d{2}-\d{2}$/;
const clockPattern=/^(?:[01]?\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/;
const clock=(value:string|undefined|null)=>value&&clockPattern.test(value)?(value[1]===':'?'0'+value:value):undefined;
const minutes=(value:string)=>Number(value.slice(0,2))*60+Number(value.slice(3,5));
const cleanName=(value:string)=>value.trim().replace(/\s+/g,' ').normalize('NFC');
const nameKey=(value:string)=>cleanName(value).toLocaleLowerCase('vi');
const fold=(value:string)=>nameKey(value).normalize('NFD').replace(/\p{Diacritic}/gu,'').replace(/đ/g,'d');
const sameClass=(value:string,expected:string)=>fold(value).replace(/\s*\+/g,'+')===fold(expected).replace(/\s*\+/g,'+');
const hasNames=(value:string)=>/^[\p{L}\p{M}][\p{L}\p{M}'’ .-]{1,119}$/u.test(value)&&value.split(' ').length>=2;

export const endSessionKey=(session:LessonSession)=>JSON.stringify([session.class_id,session.lesson_date,session.start_time,session.end_time]);

export function finishedEndSessions(sessions:LessonSession[],now=Date.now()){
 const unique=new Map<string,LessonSession>();
 for(const session of sessions)unique.set(endSessionKey(session),session);
 const all=[...unique.values()];
 return all.filter(session=>{
  const {class_id,lesson_date,start_time,end_time}=session;
  const ends=Date.parse(`${lesson_date}T${end_time}${zone}`);
  return end_time>start_time&&ends<=now&&all.filter(item=>item.class_id===class_id&&item.lesson_date===lesson_date).length===1;
 }).sort((a,b)=>`${b.lesson_date}T${b.start_time}`.localeCompare(`${a.lesson_date}T${a.start_time}`)||a.class_name.localeCompare(b.class_name,'vi'));
}

function validDate(value:string){
 if(!dayPattern.test(value))return false;
 const date=new Date(value+'T00:00:00Z');
 return Number.isFinite(date.valueOf())&&date.toISOString().slice(0,10)===value;
}
function dateOrder(value:string,dayFirst=true){
 if(validDate(value))return value;
 const match=value.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
 if(!match)return;
 const [,first,second,year]=match;
 const month=dayFirst?second:first,day=dayFirst?first:second;
 const iso=`${year}-${month.padStart(2,'0')}-${day.padStart(2,'0')}`;
 if(validDate(iso))return iso;
}
function delimited(line:string){
 const delimiter=line.includes('\t')?'\t':line.includes('|')?'|':line.includes(';')?';':',';
 if(!line.includes(delimiter))return;
 const parts=delimiter===','?line.match(/("(?:[^"]|"")*"|[^,]*)(,|$)/g)?.filter(Boolean).map(item=>item.replace(/,$/,'')):line.split(delimiter);
 return parts?.map(value=>value.trim().replace(/^"(.*)"$/,'$1').replace(/""/g,'"'));
}
function fingerprintHeader(columns:string[]){
 const names=columns.map(fold);
 const date=names.findIndex(name=>['ngay','ngay cham cong','date','ngay quet'].includes(name));
 const name=names.findIndex(value=>['ho ten','ten','ho va ten','ten nhan vien','name'].includes(value));
 const group=names.findIndex(value=>['lop','class','ten lop'].includes(value));
 const timeIn=names.findIndex(value=>['vao 1','gio vao','time in','check in'].includes(value));
 const timeOut=names.findIndex(value=>['ra 1','gio ra','time out','check out'].includes(value));
 return [date,name,group,timeIn].some(index=>index<0)?undefined:{date,name,group,timeIn,timeOut};
}
function isNearSession(time:string,session:LessonSession,margin:number){
 const value=minutes(time);
 return value>=minutes(session.start_time)-margin&&value<=minutes(session.end_time)+margin;
}

export function parseAttendanceEvidence(text:string,source:AttendanceEvidenceSource,session:LessonSession):Evidence{
 const observations:Observation[]=[],flags:Flag[]=[];
 let header:ReturnType<typeof fingerprintHeader>;
 let bounds:[string,string]|undefined;
 for(const [index,raw] of text.split(/\r?\n/).entries()){
  const line=index+1;
  const value=raw.replace(/^\uFEFF/,'').trim();
  if(!value)continue;
  if(source==='zoom'){
   const name=cleanName(value.replace(/^\d{1,3}[.)]\s+/,'').replace(/\s*\((?:co-host|host|me|tôi|chủ trì|đồng chủ trì|you)\)\s*$/i,''));
   if(/^(?:participants?|người tham gia|danh sách người tham gia|search|tìm kiếm|mute all|tắt tiếng tất cả|invite|mời|unmute|rename)(?:\s*\(\d+\))?$/i.test(name))continue;
   if(hasNames(name))observations.push({line,name});
   else flags.push({source,line,reason:'Dòng này chưa đọc được thành họ tên.'});
   continue;
  }
  const period=value.match(/Từ ngày\s+(\d{1,2}[/\-]\d{1,2}[/\-]\d{4})\s+Đến ngày\s+(\d{1,2}[/\-]\d{1,2}[/\-]\d{4})/i);
  if(period){
   const start=dateOrder(period[1]),end=dateOrder(period[2]);
   if(start&&end)bounds=[start,end];
   continue;
  }
  const columns=delimited(value);
  const columnsHeader=columns&&fingerprintHeader(columns);
  if(columnsHeader){header=columnsHeader;continue;}
  const legacy=value.match(/^(\d{1,2}\/\d{1,2}\/\d{4})\s+\S+\s+\d+\s+(2k\d+)\s+([89]\+|XPT)\s+(.+?)\s+(2k\d+)\s+Chưa SX\s+(\d{1,2}:\d{2})(?:\s+(\d{1,2}:\d{2})(?=\s|$))?/i);
  if(!columns&&!legacy&&!/^\d/.test(value))continue;
  let dateValue:string|undefined,group:string|undefined,nameValue:string|undefined,enter:string|undefined,exit:string|undefined;
  if(legacy){
   if(legacy[2].toLowerCase()!==legacy[5].toLowerCase()){flags.push({source,line,reason:'Khối và bộ phận trên bản ghi chưa khớp.'});continue;}
   dateValue=legacy[1];group=`${legacy[2]} ${legacy[3]}`;nameValue=legacy[4];enter=legacy[6];exit=legacy[7];
  }else if(columns&&header){
   dateValue=columns[header.date];group=columns[header.group];nameValue=columns[header.name];enter=columns[header.timeIn];exit=columns[header.timeOut];
  }else if(columns&&columns.length>=4&&columns.length<=5){
   [dateValue,group,nameValue,enter,exit]=columns;
  }
  const date=dateOrder(dateValue??'');
  // Some machine reports store rows month-first although their period is day-first.
  const other=legacy&&dateOrder(dateValue??'',false);
  const candidates=[...new Set([date,other].filter(candidate=>candidate&&(!bounds||candidate>=bounds[0]&&candidate<=bounds[1])))];
  if(candidates.length===1&&candidates[0]!==session.lesson_date)continue;
  if(group&&!sameClass(group,session.class_name))continue;
  const name=cleanName(nameValue??'');
  const timeIn=clock(enter),timeOut=clock(exit);
  if(candidates.length!==1||!group||!hasNames(name)||!timeIn||(exit&&!timeOut)){
   flags.push({source,line,name:name||undefined,reason:'Chưa đọc chắc ngày, lớp, họ tên hoặc giờ quét.'});continue;
  }
  if(!isNearSession(timeIn,session,45)||(timeOut&&(!isNearSession(timeOut,session,45)||minutes(timeOut)<minutes(timeIn)))){
   flags.push({source,line,name,reason:'Giờ quét nằm ngoài khoảng của ca hoặc giờ ra sớm hơn giờ vào.'});continue;
  }
  observations.push({line,name,timeIn,timeOut});
 }
 return {observations,flags};
}

async function loadSessionHistory(load:EndSessionHistoryLoader,session:LessonSession,workKind:'homework'|'exam',signal?:AbortSignal){
 const rows:StaffHistoryRow[]=[];
 const request:StaffHistoryQuery={mode:'session',work_kind:workKind,class_id:session.class_id,from_date:session.lesson_date,to_date:session.lesson_date,page:1,page_size:100};
 const seen=new Set<string>();
 let total:number|undefined;
 for(let page=1;page<=20;page++){
  signal?.throwIfAborted?.();
  const result=await load({...request,page});
  if(result.page!==page||result.page_size!==request.page_size||(total!==undefined&&total!==result.total))throw Error('Bảng điểm thay đổi khi đang tải. Vui lòng tạo lại báo cáo.');
  total=result.total;
  for(const row of result.rows){
   if(row.class_id!==session.class_id||row.lesson_date!==session.lesson_date||seen.has(row.record_id))throw Error('Bảng điểm chưa trả đúng lớp hoặc buổi đã chọn.');
   seen.add(row.record_id);
   if(row.start_time===null||row.start_time===undefined)continue;
   if(row.start_time.slice(0,5)!==session.start_time.slice(0,5))throw Error('Bảng điểm có nhiều ca chưa phân biệt được. Vui lòng đối soát lại lịch.');
   rows.push(row);
  }
  if(seen.size>=total){
   if(seen.size!==total||result.has_more===true)throw Error('Bảng điểm thay đổi khi đang tải. Vui lòng tạo lại báo cáo.');
   return rows;
  }
  if(!result.rows.length||result.has_more===false)break;
 }
 throw Error('Chưa tải được toàn bộ bảng điểm của ca.');
}

function uniqueByStudent(rows:StaffHistoryRow[]){
 const byId=new Map(rows.map(row=>[row.student_id,row]));
 if(byId.size!==rows.length)throw Error('Danh sách ca có học sinh trùng hồ sơ. Vui lòng đối soát lại bảng điểm.');
 return byId;
}
function matchEvidence(evidence:Evidence,source:AttendanceEvidenceSource,names:Map<string,Set<string>>,matched:Map<string,Observation[]>,flags:Flag[]){
 for(const observation of evidence.observations){
  const ids=names.get(nameKey(observation.name));
  if(!ids||ids.size!==1){
   flags.push({source,line:observation.line,name:observation.name,reason:ids?'Trùng tên trong danh sách của ca.':'Chưa khớp tên trong danh sách của ca.'});continue;
  }
  const [id]=ids;
  const existing=matched.get(id)??[];
  if(!existing.some(item=>item.timeIn===observation.timeIn&&item.timeOut===observation.timeOut))matched.set(id,[...existing,observation]);
 }
}

export async function prepareEndSessionReport(load:EndSessionHistoryLoader,session:LessonSession,fingerprint:string,zoom:string,signal?:AbortSignal):Promise<EndSessionDraft>{
 const [homework,exams]=await Promise.all([loadSessionHistory(load,session,'homework',signal),loadSessionHistory(load,session,'exam',signal)]);
 const homeworkByStudent=uniqueByStudent(homework),examByStudent=uniqueByStudent(exams);
 if(!homeworkByStudent.size)throw Error('Chưa có danh sách học sinh chính thức trong ca này.');
 if(homeworkByStudent.size!==examByStudent.size||[...examByStudent.keys()].some(id=>!homeworkByStudent.has(id)))throw Error('Danh sách BTVN và đề kiểm tra chưa khớp. Vui lòng tạo lại báo cáo.');
 const names=new Map<string,Set<string>>();
 for(const row of homework)for(const name of [row.display_name,row.student_name]){
  if(!name?.trim())continue;
  const key=nameKey(name);
  const ids=names.get(key)??new Set();
  ids.add(row.student_id);names.set(key,ids);
 }
 const machine=parseAttendanceEvidence(fingerprint,'van_tay',session),online=parseAttendanceEvidence(zoom,'zoom',session);
 const flags=[...machine.flags,...online.flags];
 if(fingerprint.trim()&&!machine.observations.length&&!machine.flags.length)flags.push({line:0,source:'van_tay',reason:'Chưa tìm thấy bản ghi có ngày, lớp và giờ phù hợp với ca đã chọn.'});
 if(zoom.trim()&&!online.observations.length&&!online.flags.length)flags.push({line:0,source:'zoom',reason:'Ảnh chưa có dòng họ tên để đối chiếu.'});
 const fingerprintMatches=new Map<string,Observation[]>(),zoomMatches=new Map<string,Observation[]>();
 matchEvidence(machine,'van_tay',names,fingerprintMatches,flags);
 matchEvidence(online,'zoom',names,zoomMatches,flags);
 const rows=homework.map(row=>{
  const name=historyStudentName(row);
  const tap=fingerprintMatches.get(row.student_id)??[],zoomRows=zoomMatches.get(row.student_id)??[];
  const sources=[...tap.length?['Vân tay']:[],...zoomRows.length?['Ảnh Zoom']:[]];
  const existing=historyAttendance(row.attendance_status);
  const observed=!!sources.length;
  const known=!!row.attendance_status&&row.attendance_status!=='du_kien';
  const recordedIn=clock(row.attendance_time_in),recordedOut=clock(row.attendance_time_out);
  const timeConflict=!!((recordedIn&&tap[0]?.timeIn&&minutes(recordedIn)!==minutes(tap[0].timeIn))||
   (recordedOut&&tap[0]?.timeOut&&minutes(recordedOut)!==minutes(tap[0].timeOut)));
  const conflict=observed&&(timeConflict||tap.length>1||(tap.length>0&&zoomRows.length>0)||
   (known&&(!['co_mat','hoc_online','di_muon','ve_som','present','late'].includes(row.attendance_status??'')||
    (tap.length>0&&row.attendance_status==='hoc_online')||(zoomRows.length>0&&row.attendance_status==='co_mat'))));
  if(conflict)flags.push({line:tap[0]?.line??zoomRows[0].line,source:tap.length?'van_tay':'zoom',name,reason:'Các nguồn điểm danh chưa thống nhất. Báo cáo đánh dấu cần xác minh.'});
  const attendance=conflict?'Cần xác minh':known?existing:tap.length?'Có mặt':zoomRows.length?'Có trên ảnh Zoom':'Chưa ghi nhận';
  const timeIn=conflict?undefined:recordedIn??tap[0]?.timeIn;
  const timeOut=conflict?undefined:recordedOut??tap[0]?.timeOut;
  const canonicalSource=historyAttendanceSource(row.attendance_source);
  if(known&&canonicalSource&&!sources.includes(canonicalSource))sources.unshift('Sổ điểm danh: '+canonicalSource);
  return {studentId:row.student_id,name,attendance,timeIn,timeOut,homework:row.homework,exams:examByStudent.get(row.student_id)!.homework,sources};
 });
 return {session,rows,flags,matchedFingerprint:fingerprintMatches.size,matchedZoom:zoomMatches.size};
}

export function formatReportWork(items:StaffHistoryHomework[]){
 return items.map(item=>{
  const score=item.status!=='not_released'&&item.score!==null?historyScore(item.score)+'/10':historyWorkStatus(item.status);
  return `${item.title} – ${score}`;
 }).join('\n')||'Chưa có dữ liệu';
}

export function classReportText({session,rows}:EndSessionDraft){
 const lines=rows.map(row=>[
  row.name,row.attendance,row.timeIn||'—',row.timeOut||'—',formatReportWork(row.homework),formatReportWork(row.exams),
 ].map(value=>value.replace(/[\r\n]+/g,' · ').replace(/\|/g,'/')).join(' | '));
 return [
  'Minh Thành Math · Tổng hợp cuối ca',
  `Lớp ${session.class_name} · ${historyDate(session.lesson_date)} · ${session.start_time}–${session.end_time}`,
  '',
  'Học sinh | Điểm danh | Giờ vào | Giờ ra | BTVN giao trước ca | Đề kiểm tra trong ngày',
  ...lines,
 ].join('\n');
}

function csvCell(value:string){
 const safe=/^[\s]*[=+@\-]/.test(value)||/^[\t\r\n]/.test(value)?"'"+value:value;
 return '"'+safe.replace(/"/g,'""')+'"';
}

export function endSessionCsv(draft:EndSessionDraft){
 const {session}=draft;
 const rows=[
  ['Lớp','Ngày','Bắt đầu','Kết thúc','Học sinh','Điểm danh','Giờ vào','Giờ ra','BTVN giao trước ca','Đề kiểm tra trong ngày'],
  ...draft.rows.map(row=>[session.class_name,historyDate(session.lesson_date),session.start_time,session.end_time,row.name,row.attendance,row.timeIn??'',row.timeOut??'',formatReportWork(row.homework),formatReportWork(row.exams)]),
 ];
 return '\uFEFF'+rows.map(row=>row.map(csvCell).join(',')).join('\r\n');
}
